"use client";
import { useEffect, useRef, useState } from "react";
import type * as Atlas from "azure-maps-control";
import { buildTimeline, mapOutlook, nearbyItems, replayAt, type Alert, type Place, type FeedId, type ReplayTimeline } from "@sylvia/core";
import { OrderStrip } from "@/components/HillPage";
import { PlaceBar, useHill } from "@/components/HillScene";
import { Icon } from "@/components/Icon";
import hill from "@/components/hill.module.css";
import { useLook } from "@/lib/look";
import { DetailCard, type Selected } from "./DetailCard";
import { LayerSheet } from "./LayerSheet";
import { HEAT_AGE } from "./TimeBar";
import { ReplayAlert, ReplayBar, ReplayHeader } from "./ReplayBar";
import { ReportSheet } from "./ReportSheet";
import { isDark } from "@/lib/theme";
import styles from "./map.module.css";

type Group = "Fire" | "Smoke" | "Official" | "Plants";
const GROUPS: Group[] = ["Fire", "Smoke", "Official", "Plants"];
type LayerId = "evac" | "named" | "reports" | "fires" | "hotspots" | "aqhi" | "pm25" | "nodes" | "sightings";
const LAYERS: { id: LayerId; label: string; swatch: string; group: Group }[] = [
  { id: "evac", label: "Evacuation areas", swatch: "#9c1c1c", group: "Official" },
  { id: "named", label: "Named fires", swatch: "linear-gradient(90deg, #9c1c1c 0 34%, #e07a2c 34% 67%, #4f7d3a 67%)", group: "Fire" },
  // Reports of flames and glow follow Fire; smoke and ash follow Smoke (see reportFilter).
  { id: "reports", label: "Resident reports", swatch: "#6b7570", group: "Fire" },
  { id: "fires", label: "Fire areas", swatch: "#d9480f", group: "Fire" },
  { id: "hotspots", label: "Satellite heat", swatch: "#e8771a", group: "Fire" },
  { id: "aqhi", label: "Air quality", swatch: "#245f80", group: "Smoke" },
  { id: "pm25", label: "Smoke sensors", swatch: "#7a5fb3", group: "Smoke" },
  { id: "nodes", label: "Sylvia Nodes", swatch: "radial-gradient(circle, #173a29 0 45%, #f2b632 46%)", group: "Smoke" },
  { id: "sightings", label: "Invasive plant sightings", swatch: "#66904f", group: "Plants" },
];

// The feeds behind each layer. A layer with a broken feed says "unavailable" instead of a count that looks like "none".
const LAYER_FEEDS: Partial<Record<LayerId, FeedId[]>> = {
  evac: ["bc-orders", "alert-ready"], named: ["fires"], fires: ["cwfis"], hotspots: ["firms"], aqhi: ["aqhi"], pm25: ["purpleair"],
};

// Microsoft's prebuilt SDK, copied into public/ by scripts/copy-atlas.mjs (bundling it breaks under Turbopack).
const ATLAS_VERSION = "3.7.4";
let atlasPromise: Promise<typeof Atlas> | undefined;
function loadAtlas(): Promise<typeof Atlas> {
  atlasPromise ??= new Promise((resolve, reject) => {
    const base = `/vendor/azure-maps/${ATLAS_VERSION}`;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `${base}/atlas.min.css`;
    document.head.appendChild(link);
    const script = document.createElement("script");
    script.src = `${base}/atlas.min.js`;
    script.onload = () => resolve((window as unknown as { atlas: typeof Atlas }).atlas);
    script.onerror = () => reject(new Error("Couldn't load the map."));
    document.head.appendChild(script);
  });
  return atlasPromise;
}

// Half a 44 px touch target. Point layers that a tap can pick, by id.
const TAP_RADIUS = 22;
const POINT_LAYERS = ["reports", "named", "nodes", "aqhi", "pm25", "pm25-group", "fires-point", "sightings", "hotspots", "replay-heat"];
// Official evacuation areas win over estimated fire areas when a tap lands on both.
const AREA_LAYERS = ["evac-fill", "fires-fill", "replay-fill"];

// Official stage of control, from most to least urgent.
const FIRE_STATUS_COLOUR = ["match", ["get", "status"], "Out of control", "#9c1c1c", "Being held", "#e07a2c", "Under control", "#4f7d3a", "#6b7570"] as unknown as string;

const HOUR = 3600 * 1000;
// Fresh heat is darker and bigger; older detections fade. Shared by live and replay heat.
const heatColor = ["step", ["get", "ageH"], HEAT_AGE[0].color, HEAT_AGE[0].upTo, HEAT_AGE[1].color, HEAT_AGE[1].upTo, HEAT_AGE[2].color] as unknown as string;
const heatRadius = ["step", ["get", "ageH"], 6, 3, 5, 12, 4] as unknown as number;

// Environment Canada's FireWork forecast of surface smoke PM2.5, as map tiles (transparent below 1 µg/m³).
// Same rule as the wide layout in map.module.css.
const WIDE = "(min-width: 768px) and (min-height: 600px) and (min-device-width: 768px)";
const HOUR_NOW = () => Math.ceil(Date.now() / HOUR) * HOUR;
const smokeTiles = (aheadH: number) =>
  "https://geo.weather.gc.ca/geomet?service=WMS&version=1.3.0&request=GetMap&layers=RAQDPS.Sfc_PM2.5-WildfireSmokePlume&styles=PM2.5_0to100ugm3_Dis" +
  `&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true&time=${new Date(HOUR_NOW() + aheadH * HOUR).toISOString().replace(".000", "")}`;

// Natural Resources Canada's Fire Weather Index for today (CWFIS), as map tiles.
const FWI_TILES =
  "https://cwfis.cfs.nrcan.gc.ca/geoserver/public/wms?service=WMS&version=1.3.0&request=GetMap&layers=public:fwi_current&styles=" +
  "&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true";

interface Replay {
  name: string;
  dateLabel: string;
  home: { name: string; lat: number; lon: number };
  timeline: ReplayTimeline;
  fires: { id: string; name: string; lat: number; lon: number; from: string }[];
}

const REPORT_GROUP: Record<string, Group> = { flames: "Fire", glow: "Fire", smoke: "Smoke", ash: "Smoke" };
/** Shows only the reports that belong to the groups that are on. */
function reportFilter(groups: Record<Group, boolean>) {
  const kinds = Object.keys(REPORT_GROUP).filter((k) => groups[REPORT_GROUP[k]!]);
  return ["in", ["get", "reportKind"], ["literal", kinds]] as unknown as Atlas.BubbleLayerOptions["filter"];
}
const house = (label: string) => `<svg width="34" height="34" viewBox="0 0 34 34" role="img" aria-label="${label}"><path d="M4 17L17 5L30 17V29H4Z" fill="#fff" stroke="#173a29" stroke-width="3" stroke-linejoin="round"/></svg>`;

/**
 * Fits Microsoft's map to the hillside: the land takes the scene's colour while rivers and lakes stay clear, and the
 * names of regional electoral areas ("Thompson-Nicola J (Copper Desert Country)") make way for real towns. This uses the
 * drawing engine inside the pinned SDK version, so if it ever changes the map simply keeps its stock look.
 */
function dressMap(map: Atlas.Map, dark: boolean) {
  try {
    type Engine = { getStyle(): { layers: { id: string; type: string; "source-layer"?: string }[] }; moveLayer(id: string, before: string): void; setPaintProperty(id: string, name: string, v: unknown): void; getFilter(id: string): unknown; setFilter(id: string, f: unknown): void };
    const engine = (map as unknown as { _getMap(): Engine })._getMap();
    const layers = engine.getStyle().layers;
    const water = dark ? "#17405a" : "#7cc0da";
    const fill = layers.find((l) => l.type === "fill" && l.id.endsWith("generic_water_feature_fill"));
    if (fill) {
      engine.moveLayer("tint", fill.id);
      engine.setPaintProperty(fill.id, "fill-color", water);
    }
    const line = layers.find((l) => l.type === "line" && l.id.endsWith("generic_water_feature_line"));
    if (line) engine.setPaintProperty(line.id, "line-color", water);
    const name = ["to-string", ["get", "name"]];
    const letters = Array.from({ length: 26 }, (_, i) => ` ${String.fromCharCode(65 + i)}`);
    const isTown = ["all", ["!", ["in", "(", name]], ["!", ["in", ["slice", name, -2], ["literal", letters]]]];
    for (const l of layers.filter((x) => x.type === "symbol" && x["source-layer"] === "populated_place")) {
      const old = engine.getFilter(l.id);
      engine.setFilter(l.id, old ? ["all", old, isTown] : isTown);
    }
  } catch (e) {
    console.warn("Map kept its stock colours", e);
  }
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";

export function FireMap() {
  const el = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<Partial<Record<LayerId, Atlas.layer.Layer[]>>>({});
  const ring = useRef<Atlas.source.DataSource | undefined>(undefined);
  const [visible, setVisible] = useState<Record<LayerId, boolean>>({ evac: true, named: true, reports: true, fires: true, hotspots: true, aqhi: true, pm25: true, nodes: true, sightings: true });
  const [groups, setGroups] = useState<Record<Group, boolean>>({ Fire: true, Smoke: true, Official: true, Plants: true });
  const [layersOpen, setLayersOpen] = useState(false);
  const tint = useRef<Atlas.layer.PolygonLayer | undefined>(undefined);
  const look = useLook();
  const { mood, night } = look.outlook;
  useHill({ mood, night, snow: look.snow });
  const [counts, setCounts] = useState<Partial<Record<LayerId, number>>>({});
  const [around, setAround] = useState<Parameters<typeof nearbyItems>[1]>({});
  const [down, setDown] = useState<FeedId[]>([]);
  const [selected, setSelected] = useState<Selected | undefined>();
  const [status, setStatus] = useState("Loading the map…");
  const [heatHours, setHeatHours] = useState(24);
  const smokeLayer = useRef<Atlas.layer.TileLayer | undefined>(undefined);
  const [smokeOn, setSmokeOn] = useState(false);
  const [smokeAhead, setSmokeAhead] = useState(24);
  const fwiLayer = useRef<Atlas.layer.TileLayer | undefined>(undefined);
  const [fwiOn, setFwiOn] = useState(false);
  const [reporting, setReporting] = useState(false);
  const reload = useRef<() => void>(() => {});
  // Replay mode: an archived fire plays on the map with the same alert rules as live.
  const mapRef = useRef<Atlas.Map | undefined>(undefined);
  const atlasRef = useRef<typeof Atlas | undefined>(undefined);
  const placeRef = useRef<Place | undefined>(undefined);
  const replayRefs = useRef<{ heat: Atlas.source.DataSource; area: Atlas.source.DataSource; layers: Atlas.layer.Layer[]; marker?: Atlas.HtmlMarker } | undefined>(undefined);
  const fireMarkers = useRef<Atlas.HtmlMarker[]>([]);
  const [replay, setReplay] = useState<Replay | undefined>();
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [replayAlerts, setReplayAlerts] = useState<Alert[]>([]);
  const [caption, setCaption] = useState("");
  const [alertOpen, setAlertOpen] = useState(false);
  const seenAlerts = useRef(new Set<string>());
  const holdUntil = useRef(0);

  useEffect(() => {
    let map: Atlas.Map | undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      const atlas = await loadAtlas();
      const { key } = (await fetch("/api/map/key").then((r) => r.json())) as { key: string };
      if (cancelled || !el.current) return;
      let place: Place | undefined;
      try {
        place = JSON.parse(localStorage.getItem("sylvia.place") ?? "null") ?? undefined;
      } catch {}
      placeRef.current = place;
      const dark = isDark();

      map = new atlas.Map(el.current, {
        center: place ? [place.lon, place.lat] : [-105, 52],
        zoom: place ? 7 : 3.4,
        style: dark ? "night" : "road_shaded_relief",
        language: "en-US",
        view: "Auto",
        showFeedbackLink: false,
        authOptions: { authType: atlas.AuthenticationType.subscriptionKey, subscriptionKey: key },
      });

      map.events.add("ready", () => {
        if (!map) return;
        // Development only: lets tests drive the map from the browser console.
        if (process.env.NODE_ENV !== "production") (window as unknown as { __sylviaMap?: Atlas.Map }).__sylviaMap = map;
        mapRef.current = map;
        // Home sits in the clear part of the map, below the words at the top.
        if (place) map.setCamera({ center: [place.lon, place.lat], zoom: 7, centerOffset: [0, matchMedia(WIDE).matches ? 0 : -62], type: "jump" });
        atlasRef.current = atlas;
        const controlStyle = (dark ? "dark" : "light") as Atlas.ControlStyle;
        map.controls.add([new atlas.control.ZoomControl({ style: controlStyle, zoomDelta: 1 }), new atlas.control.CompassControl({ style: controlStyle, rotationDegreesDelta: 15 })], { position: atlas.ControlPosition.BottomRight });

        // The hill's colours over Microsoft's map, under its labels, so the map belongs to the same place as Home.
        const land = new atlas.source.DataSource();
        land.add(new atlas.data.Polygon([[[-179, 20], [-20, 20], [-20, 84], [-179, 84], [-179, 20]]]));
        map.sources.add(land);
        tint.current = new atlas.layer.PolygonLayer(land, "tint", { fillColor: css("--h1"), fillOpacity: dark ? 0.35 : 0.3 });
        map.layers.add(tint.current, "labels");
        dressMap(map, dark);
        // Distance from home, so "47 km away" means something at a glance.
        if (place) {
          const rings = new atlas.source.DataSource();
          for (const km of [25, 50]) {
            const path = atlas.math.getRegularPolygonPath([place.lon, place.lat], km, 90, atlas.math.DistanceUnits.kilometers, 0);
            rings.add(new atlas.data.LineString(path));
            rings.add(new atlas.data.Feature(new atlas.data.Point(atlas.math.getDestination([place.lon, place.lat], 180, km, atlas.math.DistanceUnits.kilometers)), { label: `${km} km` }));
          }
          map.sources.add(rings);
          map.layers.add([
            new atlas.layer.LineLayer(rings, "rings", { strokeColor: dark ? "#f0f5ec" : "#0e2f33", strokeOpacity: 0.55, strokeWidth: 1.5, strokeDashArray: [2, 3], filter: ["==", ["geometry-type"], "LineString"] as unknown as Atlas.LineLayerOptions["filter"] }),
            new atlas.layer.SymbolLayer(rings, "rings-label", {
              iconOptions: { image: "none" },
              filter: ["==", ["geometry-type"], "Point"] as unknown as Atlas.SymbolLayerOptions["filter"],
              textOptions: { textField: ["get", "label"], size: 13, font: ["SegoeUi-Bold"], color: dark ? "#f0f5ec" : "#0e2f33", haloColor: dark ? "#11231b" : "#d8e8da", haloWidth: 2, anchor: "top", offset: [0, 0.3] },
            }),
          ]);
        }

        // Smoke sensors bunch up in towns, so nearby ones merge into a group that splits apart as you zoom in.
        const sources = Object.fromEntries(
          LAYERS.map((l) => [l.id, new atlas.source.DataSource(undefined, l.id === "pm25" ? { cluster: true, clusterRadius: 36, clusterMaxZoom: 12 } : undefined)]),
        ) as Record<LayerId, Atlas.source.DataSource>;
        Object.values(sources).forEach((s) => map!.sources.add(s));
        type Filter = Atlas.BubbleLayerOptions["filter"];
        const isPoint = ["==", ["geometry-type"], "Point"] as unknown as Filter;
        const isPolygon = ["any", ["==", ["geometry-type"], "Polygon"], ["==", ["geometry-type"], "MultiPolygon"]] as unknown as Filter;
        const ember = "#d9480f";
        const isGroup = ["has", "point_count"] as unknown as Filter;
        const isSingle = ["!", ["has", "point_count"]] as unknown as Filter;

        const isOrder = ["==", ["get", "noticeKind"], "order"] as unknown as boolean;
        layerRefs.current = {
          evac: [
            new atlas.layer.PolygonLayer(sources.evac, "evac-fill", { fillColor: ["case", isOrder, "#9c1c1c", "#e8b931"] as unknown as string, fillOpacity: 0.2 }),
            new atlas.layer.LineLayer(sources.evac, "evac-line", { strokeColor: ["case", isOrder, "#9c1c1c", "#b98a12"] as unknown as string, strokeWidth: 2, strokeDashArray: [3, 2] }),
          ],
          named: [
            new atlas.layer.BubbleLayer(sources.named, "named", { color: FIRE_STATUS_COLOUR, radius: 9, strokeColor: "#ffffff", strokeWidth: 3 }),
            new atlas.layer.SymbolLayer(sources.named, "named-label", {
              iconOptions: { image: "none" },
              minZoom: 7,
              textOptions: { textField: ["get", "name"], size: 12, font: ["SegoeUi-Bold"], color: "#3a1a0a", haloColor: "#ffffff", haloWidth: 2, anchor: "top", offset: [0, 1] },
            }),
          ],
          reports: [
            new atlas.layer.BubbleLayer(sources.reports, "reports", {
              color: ["match", ["get", "reportKind"], "flames", "#d9480f", "glow", "#c99a06", "ash", "#3f4441", "#6b7570"] as unknown as string,
              radius: 11,
              strokeColor: "#ffffff",
              strokeWidth: 2,
            }),
            new atlas.layer.SymbolLayer(sources.reports, "reports-label", {
              iconOptions: { image: "none" },
              textOptions: { textField: ["to-string", ["get", "people"]], color: "#ffffff", size: 11, font: ["SegoeUi-Bold"], anchor: "center", offset: [0, 0], allowOverlap: true, ignorePlacement: true },
            }),
          ],
          fires: [
            new atlas.layer.PolygonLayer(sources.fires, "fires-fill", { fillColor: ember, fillOpacity: 0.25, filter: isPolygon }),
            new atlas.layer.LineLayer(sources.fires, "fires-line", { strokeColor: ember, strokeWidth: 1.5, filter: isPolygon }),
            new atlas.layer.BubbleLayer(sources.fires, "fires-point", { color: ember, radius: 7, strokeColor: "#ffffff", strokeWidth: 1, filter: isPoint }),
          ],
          // ageH is set when the data loads.
          hotspots: [
            new atlas.layer.BubbleLayer(sources.hotspots, "hotspots", {
              color: heatColor,
              radius: heatRadius,
              strokeColor: "#5a2a00",
              strokeWidth: 1,
              opacity: 0.95,
            }),
          ],
          aqhi: [
            new atlas.layer.BubbleLayer(sources.aqhi, "aqhi", { color: "#245f80", radius: 13, strokeColor: "#ffffff", strokeWidth: 1.5 }),
            new atlas.layer.SymbolLayer(sources.aqhi, "aqhi-label", {
              iconOptions: { image: "none" },
              textOptions: { textField: ["to-string", ["round", ["get", "value"]]], color: "#ffffff", size: 13, font: ["SegoeUi-Bold"], anchor: "center", offset: [0, 0], allowOverlap: true, ignorePlacement: true },
            }),
          ],
          pm25: [
            new atlas.layer.BubbleLayer(sources.pm25, "pm25", { color: "#7a5fb3", radius: 9, strokeColor: "#ffffff", strokeWidth: 1, filter: isSingle }),
            new atlas.layer.SymbolLayer(sources.pm25, "pm25-label", {
              iconOptions: { image: "none" },
              filter: isSingle,
              textOptions: { textField: ["to-string", ["round", ["get", "value"]]], color: "#ffffff", size: 11, font: ["SegoeUi-Bold"], anchor: "center", offset: [0, 0], allowOverlap: true, ignorePlacement: true },
            }),
            // A group is white with a purple ring and shows how many sensors it holds, so it never reads as a PM2.5 value.
            new atlas.layer.BubbleLayer(sources.pm25, "pm25-group", {
              color: "#ffffff",
              radius: ["step", ["get", "point_count"], 13, 10, 16, 50, 19] as unknown as number,
              strokeColor: "#7a5fb3",
              strokeWidth: 3,
              filter: isGroup,
            }),
            new atlas.layer.SymbolLayer(sources.pm25, "pm25-group-label", {
              iconOptions: { image: "none" },
              filter: isGroup,
              textOptions: { textField: ["get", "point_count_abbreviated"], color: "#5b4391", size: 12, font: ["SegoeUi-Bold"], anchor: "center", offset: [0, 0], allowOverlap: true, ignorePlacement: true },
            }),
          ],
          nodes: [
            new atlas.layer.BubbleLayer(sources.nodes, "nodes", { color: "#173a29", radius: 12, strokeColor: "#f2b632", strokeWidth: 4 }),
            new atlas.layer.SymbolLayer(sources.nodes, "nodes-label", {
              iconOptions: { image: "none" },
              textOptions: { textField: ["case", ["has", "value"], ["to-string", ["round", ["get", "value"]]], ""], color: "#ffffff", size: 11, font: ["SegoeUi-Bold"], anchor: "center", offset: [0, 0], allowOverlap: true, ignorePlacement: true },
            }),
          ],
          sightings: [new atlas.layer.BubbleLayer(sources.sightings, "sightings", { color: "#66904f", radius: 7, strokeColor: "#ffffff", strokeWidth: 1.5 })],
        };
        for (const id of ["evac", "fires", "hotspots", "named", "pm25", "aqhi", "nodes", "sightings", "reports"] as LayerId[]) {
          for (const layer of layerRefs.current[id]!) map.layers.add(layer);
        }
        // Smoke forecast tiles sit under every data layer; off until the chip is turned on.
        smokeLayer.current = new atlas.layer.TileLayer({ tileUrl: smokeTiles(24), tileSize: 256, opacity: 0.55, visible: false }, "smoke-forecast");
        map.layers.add(smokeLayer.current, "fires-fill");
        fwiLayer.current = new atlas.layer.TileLayer({ tileUrl: FWI_TILES, tileSize: 256, opacity: 0.35, visible: false }, "fwi");
        map.layers.add(fwiLayer.current, "smoke-forecast");

        // Replay layers stay hidden until a replay starts.
        const replayHeat = new atlas.source.DataSource();
        const replayArea = new atlas.source.DataSource();
        map.sources.add([replayHeat, replayArea]);
        const replayLayers = [
          new atlas.layer.PolygonLayer(replayArea, "replay-fill", { fillColor: ember, fillOpacity: 0.3, visible: false }),
          new atlas.layer.LineLayer(replayArea, "replay-line", { strokeColor: ember, strokeWidth: 2, strokeDashArray: [2, 1.5], visible: false }),
          new atlas.layer.BubbleLayer(replayHeat, "replay-heat", { color: heatColor, radius: heatRadius, strokeColor: "#5a2a00", strokeWidth: 1, opacity: 0.95, visible: false }),
        ];
        map.layers.add(replayLayers);
        replayRefs.current = { heat: replayHeat, area: replayArea, layers: replayLayers };

        // Ring around the tapped point, so it's clear which dot in a cluster the card is about.
        ring.current = new atlas.source.DataSource();
        map.sources.add(ring.current);
        map.layers.add(new atlas.layer.BubbleLayer(ring.current, "selected", { color: "transparent", radius: 18, strokeColor: dark ? "#ffffff" : "#0e2f33", strokeWidth: 3 }));

        // One tap handler for the whole map. A finger covers ~44 px, far more than a 8 px heat dot, so a tap picks
        // the nearest point within TAP_RADIUS; fire areas count only when no point is near. Empty map closes the card.
        type Hit = Atlas.Shape | Atlas.data.Feature<Atlas.data.Geometry, Record<string, unknown>>;
        const propsOf = (s: Hit) => ("getProperties" in s ? s.getProperties() : s.properties) as Selected;
        const pointOf = (s: Hit) => ("getCoordinates" in s ? s.getCoordinates() : s.geometry.coordinates) as Atlas.data.Position;
        map.events.add("click", (e: Atlas.MapMouseEvent) => {
          if (!map || !e.pixel || !e.position) return;
          const [x, y] = e.pixel;
          const corners = map.pixelsToPositions([[x - TAP_RADIUS, y + TAP_RADIUS], [x + TAP_RADIUS, y - TAP_RADIUS]]);
          const box = atlas.data.BoundingBox.fromPositions(corners);
          const points = map.layers.getRenderedShapes(box, POINT_LAYERS) as Hit[];
          let best: { hit: Hit; d: number } | undefined;
          for (const hit of points) {
            const [px, py] = map.positionsToPixels([pointOf(hit)])[0];
            const d = Math.hypot(px - x, py - y);
            if (d <= TAP_RADIUS && (!best || d < best.d)) best = { hit, d };
          }
          const area = best ? undefined : (map.layers.getRenderedShapes(e.position, AREA_LAYERS) as Hit[])[0];
          const group = best && (propsOf(best.hit) as unknown as { cluster?: boolean; cluster_id?: number });
          if (group?.cluster && group.cluster_id !== undefined) {
            // Tapping a group zooms in until it splits into single sensors.
            const center = pointOf(best!.hit);
            sources.pm25.getClusterExpansionZoom(group.cluster_id).then((zoom) => map?.setCamera({ center, zoom, type: "ease", duration: 350 }));
            setSelected(undefined);
            ring.current?.clear();
            return;
          }
          const hit = best?.hit ?? area;
          setSelected(hit ? { ...propsOf(hit), position: best ? pointOf(best.hit) : e.position } : undefined);
          ring.current?.setShapes(best ? [new atlas.data.Point(pointOf(best.hit))] : []);
        });

        if (place) {
          map.markers.add(new atlas.HtmlMarker({ position: [place.lon, place.lat], htmlContent: house("Your home"), anchor: "center" }));
        }

        // Only the newest request may update the map: a slow earlier one must not overwrite where you've moved to.
        let latest = 0;
        const load = async () => {
          const cam = map!.getCamera();
          const [w, s, e, n] = cam.bounds as [number, number, number, number];
          const ticket = ++latest;
          try {
            const res = await fetch(`/api/map?bbox=${w.toFixed(3)},${s.toFixed(3)},${e.toFixed(3)},${n.toFixed(3)}&zoom=${Math.floor(cam.zoom ?? 0)}`);
            const body = await res.json();
            if (ticket !== latest) return;
            if (!res.ok) throw new Error(body.error);
            const next: Partial<Record<LayerId, number>> = {};
            const now = Date.now();
            for (const h of body.hotspots.features) h.properties.ageH = (now - Date.parse(h.properties.observedAt)) / 3.6e6;
            for (const id of Object.keys(sources) as LayerId[]) {
              sources[id].setShapes(body[id]);
              next[id] = body[id].features.length;
            }
            setCounts(next);
            setDown(((body.down ?? []) as { id: FeedId }[]).map((d) => d.id));
            setStatus("");
          } catch (err) {
            setStatus(err instanceof Error && err.message ? err.message : "Couldn't load map data.");
          }
        };
        reload.current = load;
        map.events.add("moveend", () => {
          clearTimeout(timer);
          timer = setTimeout(load, 400);
        });
        load();
      });
    })().catch(() => setStatus("Couldn't load the map."));

    return () => {
      cancelled = true;
      clearTimeout(timer);
      map?.dispose();
    };
  }, []);

  useEffect(() => {
    for (const id of Object.keys(visible) as LayerId[]) {
      const inGroup = id === "reports" ? groups.Fire || groups.Smoke : groups[LAYERS.find((l) => l.id === id)!.group];
      layerRefs.current[id]?.forEach((l) => l.setOptions({ visible: visible[id] && inGroup && !replay }));
    }
    layerRefs.current.reports?.forEach((l) => l.setOptions({ filter: reportFilter(groups) } as Atlas.BubbleLayerOptions));
  }, [visible, groups, counts, replay]);

  // The mood can arrive after the map does (or change), so the tint follows it.
  useEffect(() => {
    tint.current?.setOptions({ fillColor: css("--h1"), fillOpacity: mood === "order" ? 0.66 : mood === "smoke" ? 0.55 : isDark() ? 0.35 : 0.3 });
  }, [mood, night, look.snow, counts]);

  useEffect(() => {
    smokeLayer.current?.setOptions({ visible: smokeOn && groups.Smoke && !replay, tileUrl: smokeTiles(smokeAhead) });
  }, [smokeOn, smokeAhead, groups.Smoke, replay, counts]);

  useEffect(() => {
    fwiLayer.current?.setOptions({ visible: fwiOn && groups.Fire && !replay });
  }, [fwiOn, groups.Fire, replay, counts]);

  // "Around you" is about home, not the current view, so moving the map doesn't change it.
  const homeLat = look.place?.lat;
  const homeLon = look.place?.lon;
  useEffect(() => {
    if (homeLat === undefined || homeLon === undefined || !matchMedia(WIDE).matches) return;
    let gone = false;
    const load = () =>
      fetch(`/api/map?bbox=${(homeLon - 2.2).toFixed(2)},${(homeLat - 1.4).toFixed(2)},${(homeLon + 2.2).toFixed(2)},${(homeLat + 1.4).toFixed(2)}&zoom=6`)
        .then((r) => (r.ok ? r.json() : undefined))
        .then((body) => body && !gone && setAround(body))
        .catch(() => {});
    load();
    const t = setInterval(load, 5 * 60 * 1000);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [homeLat, homeLon]);

  async function startReplay() {
    setStatus("Loading the replay…");
    try {
      const [first] = (await fetch("/api/replay").then((r) => r.json())) as { id: string }[];
      const res = await fetch(`/api/replay?id=${encodeURIComponent(first!.id)}`);
      if (!res.ok) throw new Error();
      const ev = await res.json();
      const timeline = buildTimeline(ev.frames);
      seenAlerts.current = new Set();
      holdUntil.current = 0;
      setSelected(undefined);
      ring.current?.clear();
      setReplay({ name: ev.name, dateLabel: ev.dateLabel, home: ev.home, timeline, fires: ev.fires ?? [] });
      setT(timeline.start);
      setPlaying(true);
      setStatus("");
    } catch {
      setStatus("Couldn't load the replay.");
    }
  }

  function exitReplay() {
    setReplay(undefined);
    setPlaying(false);
    setSelected(undefined);
    ring.current?.clear();
  }

  // Entering or leaving a replay: show its layers and home, and move the camera.
  useEffect(() => {
    const map = mapRef.current;
    const atlas = atlasRef.current;
    const r = replayRefs.current;
    if (!map || !atlas || !r) return;
    r.layers.forEach((l) => l.setOptions({ visible: !!replay }));
    if (replay) {
      r.marker = new atlas.HtmlMarker({ position: [replay.home.lon, replay.home.lat], htmlContent: house("The home in this replay"), anchor: "center" });
      map.markers.add(r.marker);
      // Frame the whole fire and the replay home, clear of the alert banner and the bottom bar.
      const pts = [...replay.timeline.detections.map((d) => [d.location.lon, d.location.lat]), [replay.home.lon, replay.home.lat]];
      map.setCamera({ bounds: atlas.data.BoundingBox.fromPositions(pts), padding: matchMedia("(min-width: 768px) and (min-height: 600px) and (min-device-width: 768px)").matches ? { top: 190, bottom: 60, left: 70, right: 150 } : { top: 190, bottom: 250, left: 40, right: 80 }, maxZoom: 11, type: "fly", duration: 1200 });
    } else {
      if (r.marker) map.markers.remove(r.marker);
      fireMarkers.current.forEach((m) => map.markers.remove(m));
      fireMarkers.current = [];
      r.marker = undefined;
      r.heat.clear();
      r.area.clear();
      setReplayAlerts([]);
      const place = placeRef.current;
      if (place) map.setCamera({ center: [place.lon, place.lat], zoom: 7, type: "fly", duration: 1000 });
    }
  }, [replay]);

  // What was known at time t: heat so far, the estimated area, and the alerts the live rules would raise.
  useEffect(() => {
    const atlas = atlasRef.current;
    const r = replayRefs.current;
    if (!replay || !atlas || !r) return;
    let sensitive = false;
    try {
      sensitive = JSON.parse(localStorage.getItem("sylvia.sensitive") ?? "false");
    } catch {}
    const s = replayAt(replay.timeline, replay.home, t, sensitive);
    r.heat.setShapes(
      s.hotspots.map((h) => new atlas.data.Feature(new atlas.data.Point([h.location.lon, h.location.lat]), { kind: "hotspot", observedAt: h.observedAt, frp: null, satellite: "", confidence: "", ageH: h.ageH, fireName: h.fire })),
    );
    const firstSeen = replay.timeline.detections[0]?.observedAt ?? "";
    r.area.setShapes(s.outlines.map((ring) => new atlas.data.Feature(new atlas.data.Polygon([ring]), { kind: "fire", areaHa: null, firstSeen, lastSeen: new Date(t).toISOString(), replay: true })));
    // Each fire gets its own name on the map, once it was known, so heat from one is never read as the other.
    fireMarkers.current.forEach((m) => mapRef.current?.markers.remove(m));
    fireMarkers.current = replay.fires
      .filter((f) => Date.parse(f.from) <= t)
      .map((f) => {
        const el = document.createElement("span");
        el.className = styles.fireName!;
        el.textContent = f.name.replace(/ wildfire$/, "");
        return new atlas.HtmlMarker({ position: [f.lon, f.lat], htmlContent: el, anchor: "left", pixelOffset: [16, 0] });
      });
    fireMarkers.current.forEach((m) => mapRef.current?.markers.add(m));
    // A new alert holds the playback for a moment so it can be read.
    const fresh = s.alerts.filter((a) => !seenAlerts.current.has(a.key ?? a.title));
    fresh.forEach((a) => seenAlerts.current.add(a.key ?? a.title));
    if (fresh.length) {
      holdUntil.current = Date.now() + 2500;
      setAlertOpen(false);
    }
    setReplayAlerts(s.alerts);
    setCaption(s.caption);
  }, [replay, t]);

  // Playback: one hour of the fire every 450 ms.
  useEffect(() => {
    if (!replay || !playing) return;
    const end = replay.timeline.end;
    const id = setInterval(() => {
      if (Date.now() < holdUntil.current) return;
      setT((prev) => Math.min(end, prev + HOUR));
    }, 450);
    return () => clearInterval(id);
  }, [replay, playing]);

  useEffect(() => {
    if (replay && t >= replay.timeline.end) setPlaying(false);
  }, [replay, t]);

  useEffect(() => {
    layerRefs.current.hotspots?.[0]?.setOptions({ filter: ["<=", ["get", "ageH"], heatHours] } as Atlas.BubbleLayerOptions);
  }, [heatHours, counts]);

  const isDown = (id: LayerId) => !!LAYER_FEEDS[id]?.some((f) => down.includes(f));
  const missing = LAYERS.filter((l) => groups[l.group] && isDown(l.id)).map((l) => l.label.toLowerCase());
  const groupCount = (g: Group) => LAYERS.filter((l) => l.group === g).reduce((n, l) => n + (counts[l.id] ?? 0), 0);
  const words = look.c ? mapOutlook(look.c, look.outlook) : { title: look.place ? `Around ${look.place.name}` : "Fires and smoke", sub: look.place ? "" : "Set your home on the Home tab to see distances." };
  // The dots in words, for the groups that are on (bigger screens only: phones keep the room for the map).
  const shown = Object.fromEntries(LAYERS.filter((l) => visible[l.id] && groups[l.group]).map((l) => [l.id, around[l.id]]));
  const nearby = look.place ? nearbyItems(look.place, shown) : [];
  const showOnMap = (n: (typeof nearby)[number]) => {
    const center = [n.at.lon, n.at.lat];
    mapRef.current?.setCamera({ center, zoom: Math.max(8, mapRef.current.getCamera().zoom ?? 8), type: "ease", duration: 500 });
    const atlas = atlasRef.current;
    if (atlas) ring.current?.setShapes([new atlas.data.Point(center)]);
  };
  const sheetGroups = GROUPS.map((g) => ({
    name: g,
    rows: [
      ...LAYERS.filter((l) => l.group === g).map((l) => ({
        id: l.id, label: l.label, swatch: l.swatch, on: visible[l.id] && groups[g], count: counts[l.id], down: isDown(l.id),
        onToggle: () => {
          // Switching a layer on also switches its group on, so it never stays hidden.
          const next = !(visible[l.id] && groups[g]);
          setVisible((v) => ({ ...v, [l.id]: next }));
          if (next) setGroups((o) => ({ ...o, [g]: true }));
        },
      })),
      ...(g === "Fire" ? [{ id: "fwi", label: "Fire Weather Index", swatch: "linear-gradient(90deg, #2b44ff, #2fd12f, #ffff2e, #e0a000, #ff2a2a)", on: fwiOn && groups.Fire, onToggle: () => { setFwiOn(!(fwiOn && groups.Fire)); setGroups((o) => ({ ...o, Fire: true })); } }] : []),
      ...(g === "Smoke" ? [{ id: "smoke", label: "Smoke forecast", swatch: "linear-gradient(90deg, #22c4f0, #ffe933, #ff3333)", on: smokeOn && groups.Smoke, onToggle: () => { setSmokeOn(!(smokeOn && groups.Smoke)); setGroups((o) => ({ ...o, Smoke: true })); } }] : []),
    ],
  }));

  return (
    <div className={styles.wrap}>
      <div className={styles.stage}>
        <div ref={el} className={styles.map} role="region" aria-label="Map of fires, smoke and air quality" />
        <div className={styles.top}>
          {replay ? (
            <>
              <ReplayHeader name={replay.name} dateLabel={replay.dateLabel} onExit={exitReplay} />
              {!selected && <ReplayAlert alerts={replayAlerts} open={alertOpen} onToggle={() => setAlertOpen((o) => !o)} />}
            </>
          ) : null}
        </div>
        {status && <p className={styles.status} aria-live="polite">{status}</p>}
      </div>

      <aside className={`${hill.low} ${styles.panel}`} aria-label="Map controls">
        {/* Over the map on phones, at the top of the panel on bigger screens. */}
        {replay ? (
          <h1 className="sr-only">Map</h1>
        ) : (
          <div className={styles.words}>
            {look.place && <PlaceBar name={look.place.name} right={look.c?.weather && `${look.c.weather.tempC}°`} />}
            <h1 className={styles.title}>{words.title}</h1>
            {words.sub && <p className={styles.sub}>{words.sub}</p>}
          </div>
        )}
        {selected ? (
          <DetailCard item={selected} onClose={() => { setSelected(undefined); ring.current?.clear(); }} />
        ) : replay ? (
          <>
          <ReplayBar
            start={replay.timeline.start}
            end={replay.timeline.end}
            t={t}
            playing={playing}
            caption={caption}
            onPlay={() => {
              if (!playing && t >= replay.timeline.end) setT(replay.timeline.start);
              setPlaying((p) => !p);
            }}
            onScrub={(next) => {
              setPlaying(false);
              setT(next);
            }}
          />
          {/* Bigger screens have room for the whole story; choosing a moment jumps to it. */}
          <ol className={styles.moments} aria-label="Moments in this replay">
            {replay.timeline.captions.filter((c) => c.from >= replay.timeline.start).map((c) => (
              <li key={c.from}>
                <button type="button" aria-current={c.text === caption ? "step" : undefined} onClick={() => { setPlaying(false); setT(c.from); }}>
                  <small>{new Date(c.from).toLocaleString("en-CA", { timeZone: "America/Vancouver", month: "short", day: "numeric", ...(/date only/.test(c.text) ? {} : { hour: "numeric", minute: "2-digit" }) })}</small>
                  {c.text}
                </button>
              </li>
            ))}
          </ol>
          </>
        ) : (
          <>
            {mood === "order" && <OrderStrip />}
            <div className={styles.groups} role="group" aria-label="Map layers">
              {GROUPS.map((g) => (
                <button key={g} type="button" className={styles.group} aria-pressed={groups[g]} onClick={() => setGroups((o) => ({ ...o, [g]: !o[g] }))}>
                  {g}
                  {Object.keys(counts).length > 0 && <span className={styles.groupCount}>{groupCount(g)}</span>}
                </button>
              ))}
            </div>
            {missing.length > 0 && <p className={styles.missing}>Not available right now: {missing.join(", ")}.</p>}
            {nearby.length > 0 && (
              <section className={styles.around} aria-labelledby="around">
                <h2 id="around" className="sectionTitle">Around you</h2>
                <ul>
                  {nearby.map((n) => (
                    <li key={n.id}>
                      <button type="button" onClick={() => showOnMap(n)}>
                        <span className={styles.swatch} style={{ background: LAYERS.find((l) => l.id === n.layer)!.swatch }} aria-hidden="true" />
                        <span className={styles.aroundText}>
                          {n.title}
                          <small>{n.note}</small>
                        </span>
                        <span className={styles.aroundKm}>{n.here ? "Covers home" : n.km < 1 ? "At home" : `${n.km} km`}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <button type="button" className={hill.action} onClick={() => setReporting(true)}>
              Report what you see
            </button>
            <div className={styles.quiet}>
              <button type="button" onClick={() => setLayersOpen(true)}>
                All layers
              </button>
              <button type="button" onClick={startReplay}>
                <Icon name="play" size={16} /> Replay a past fire
              </button>
            </div>
          </>
        )}
      </aside>
      <LayerSheet
        open={layersOpen}
        onClose={() => setLayersOpen(false)}
        groups={sheetGroups}
        heat={{ hours: heatHours, onHours: setHeatHours }}
        smoke={smokeOn && groups.Smoke ? { aheadH: smokeAhead, at: HOUR_NOW() + smokeAhead * HOUR, onAhead: setSmokeAhead } : undefined}
        fwi={fwiOn && groups.Fire}
      />
      <ReportSheet
        open={reporting}
        onClose={() => setReporting(false)}
        mapCentre={() => {
          // Before the map has loaded, the home place stands in for the map centre.
          const c = mapRef.current?.getCamera().center;
          const home = placeRef.current;
          return c ? { lon: c[0]!, lat: c[1]! } : home ? { lon: home.lon, lat: home.lat } : undefined;
        }}
        onSent={() => reload.current()}
      />
    </div>
  );
}
