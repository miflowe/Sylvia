/** "Around you" beside the map: what the dots mean in words, nearest first, with official notices on top. */
import { distanceKm, pointInArea, type AreaGeometry, type LatLon } from "./geo";

export interface NearbyItem {
  id: string;
  layer: string;
  title: string;
  note: string;
  km: number;
  /** The area covers home. */
  here: boolean;
  at: LatLon;
}

interface Feature {
  id?: string;
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown>;
}

const PER_LAYER: Record<string, number> = { evac: 3, named: 3, reports: 2, hotspots: 1, fires: 2, nodes: 2, aqhi: 1, sightings: 2 };
const REPORT_WORDS: Record<string, string> = { smoke: "Smoke reported", flames: "Flames reported", ash: "Ash reported", glow: "Glow reported" };

function words(layer: string, p: Record<string, unknown>, count: number): { title: string; note: string } {
  switch (layer) {
    case "evac":
      return { title: String(p.areaName ?? "Evacuation area"), note: `Evacuation ${p.noticeKind === "order" ? "order" : "alert"}, ${p.agency}` };
    case "named":
      return { title: String(p.name ?? "Wildfire"), note: `${p.status}, ${p.agency}` };
    case "reports":
      return { title: REPORT_WORDS[String(p.reportKind)] ?? "Resident report", note: `By ${p.people === 1 ? "1 person" : `${p.people} people`}, unverified` };
    case "hotspots":
      return { title: count === 1 ? "Heat spot" : `Heat, nearest of ${count}`, note: p.fireName ? `Likely part of ${p.fireName}` : "NASA satellite, not confirmed" };
    case "fires":
      return { title: "Mapped fire area", note: typeof p.areaHa === "number" ? `About ${Math.round(p.areaHa).toLocaleString("en-CA")} ha, from satellites` : "From satellites" };
    case "nodes":
      return { title: String(p.name ?? "Sylvia Node"), note: typeof p.value === "number" ? `Sylvia Node, PM2.5 ${Math.round(p.value)} µg/m³` : "Sylvia Node" };
    case "aqhi":
      return { title: `Air quality ${Math.round(Number(p.value))}`, note: String(p.label ?? "Nearest station") };
    default:
      return { title: String(p.commonName ?? "Invasive plant"), note: "Invasive plant sighting" };
  }
}

export function nearbyItems(home: LatLon, layers: Record<string, { features: Feature[] } | undefined>, limit = 8): NearbyItem[] {
  const out: NearbyItem[] = [];
  for (const [layer, max] of Object.entries(PER_LAYER)) {
    const features = layers[layer]?.features ?? [];
    const seen = new Set<string>();
    features
      .map((f) => {
        if (f.geometry.type === "Point") {
          const [lon, lat] = f.geometry.coordinates as [number, number];
          return { f, at: { lat, lon }, here: false, km: distanceKm(home, { lat, lon }) };
        }
        // Areas: distance to the nearest corner of the outline, or "here" when it covers home.
        const area = f.geometry as AreaGeometry;
        const rings = (area.type === "Polygon" ? [area.coordinates] : area.coordinates).flat(1) as number[][][];
        const near = rings.flat(1).map(([lon, lat]) => ({ lat: lat!, lon: lon! })).map((at) => ({ at, km: distanceKm(home, at) })).sort((a, b) => a.km - b.km)[0]!;
        const here = pointInArea(home, area);
        return { f, at: near.at, here, km: here ? 0 : near.km };
      })
      .sort((a, b) => a.km - b.km)
      .forEach(({ f, at, here, km }) => {
        const w = words(layer, f.properties, features.length);
        // One notice can be drawn as several pieces; it's still one notice.
        const key = layer === "evac" ? `${w.title}|${w.note}` : String(f.id ?? `${at.lat},${at.lon}`);
        if (seen.size >= max || seen.has(key)) return;
        seen.add(key);
        out.push({ id: `${layer}:${key}`, layer, ...w, km: Math.round(km), here, at });
      });
  }
  return out.sort((a, b) => Number(b.layer === "evac") - Number(a.layer === "evac") || a.km - b.km).slice(0, limit);
}
