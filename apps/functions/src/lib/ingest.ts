// One function per feed. Each fetches, parses, and upserts. `ok` means the source really answered: an empty result from a
// working source is fine, but an error must never look like "nothing nearby".
import { FIRE_DANGER_TOWNS, PILOT_AREAS, REGION_BBOX, type FeedId, type Observation } from "@sylvia/core";
import { hasFeatures, isFirmsCsv, parseAqhi, parseBcFires, parseCwfisPerimeters, parseFireDanger, parseFirmsCsv, parseOntarioFires, parsePurpleAir } from "./feeds";
import { upsertObservations } from "./store";

export interface IngestResult {
  feed: FeedId;
  ok: boolean;
  fetched: number;
  failed: number;
  note?: string;
}

const UA = { "user-agent": "Sylvia/0.1 (Imagine Cup student project; github.com/miflowe/Sylvia)" };
const regionBoxes = Object.values(REGION_BBOX);
const get = (url: string, headers: Record<string, string> = {}) => fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(30_000) });

/** GeoJSON features from a source, or an error saying what went wrong. */
async function features(url: string): Promise<{ features: never[] }> {
  const res = await get(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  if (!hasFeatures(body)) throw new Error("no feature list in the answer");
  return body;
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Saves what arrived. Any problem marks the run as not ok, but good data is still kept. */
async function store(feed: FeedId, items: Observation[], problems: string[] = []): Promise<IngestResult> {
  const failed = await upsertObservations(items);
  if (failed) problems.push(`${failed} not saved`);
  return { feed, ok: problems.length === 0, fetched: items.length, failed, ...(problems.length ? { note: problems.join("; ") } : {}) };
}

/** VIIRS hotspots from the three satellites, last 24 h, Ontario and BC. A region is covered if any satellite answered. */
export async function ingestFirms(): Promise<IngestResult> {
  const key = process.env.FIRMS_MAP_KEY;
  if (!key) return { feed: "firms", ok: false, fetched: 0, failed: 0, note: "FIRMS_MAP_KEY not set" };
  const items: Observation[] = [];
  const problems: string[] = [];
  for (const [region, [w, s, e, n]] of Object.entries(REGION_BBOX)) {
    let answered = 0;
    let last = "";
    for (const sat of ["VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT", "VIIRS_SNPP_NRT"]) {
      try {
        const res = await get(`https://firms.modaps.eosdis.nasa.gov/api/area/csv/${key}/${sat}/${w},${s},${e},${n}/1`);
        const body = await res.text();
        if (!res.ok || !isFirmsCsv(body)) {
          last = res.ok ? "not a CSV answer" : `HTTP ${res.status}`;
          continue;
        }
        items.push(...parseFirmsCsv(body));
        answered++;
      } catch (err) {
        last = err instanceof Error ? err.name : "failed"; // the address holds the key, so never log the full error
      }
    }
    if (!answered) problems.push(`${region}: ${last}`);
  }
  return store("firms", items, problems);
}

/** Satellite-derived fire perimeters from CWFIS, Ontario and BC. */
export async function ingestCwfis(): Promise<IngestResult> {
  const items: Observation[] = [];
  const problems: string[] = [];
  for (const [w, s, e, n] of regionBoxes) {
    const url =
      "https://cwfis.cfs.nrcan.gc.ca/geoserver/public/ows?service=WFS&version=2.0.0&request=GetFeature" +
      `&typeNames=public:m3_polygons_current&outputFormat=application/json&srsName=EPSG:4326&bbox=${w},${s},${e},${n},EPSG:4326`;
    try {
      items.push(...parseCwfisPerimeters(await features(url)));
    } catch (err) {
      problems.push(why(err));
    }
  }
  return store("cwfis", items, problems);
}

/** Official fire danger for towns in the pilot areas, kept so an outage can show the last reading. */
export async function ingestFireDanger(): Promise<IngestResult> {
  const now = new Date().toISOString();
  const items: Observation[] = [];
  const problems: string[] = [];
  for (const town of FIRE_DANGER_TOWNS) {
    const q = new URLSearchParams({
      service: "WFS", version: "2.0.0", request: "GetFeature", typeNames: "public:fdr_current_shp", outputFormat: "application/json",
      propertyName: "GRIDCODE", cql_filter: `INTERSECTS(the_geom,SRID=4326;POINT(${town.lon} ${town.lat}))`,
    });
    try {
      const reading = parseFireDanger(town, await features(`https://cwfis.cfs.nrcan.gc.ca/geoserver/public/ows?${q}`), now);
      if (reading) items.push(reading);
    } catch (err) {
      problems.push(`${town.name}: ${why(err)}`);
      if (problems.length === 3 && !items.length) break; // the source is down; don't wait on every town
    }
  }
  return store("fdr", items, problems);
}

/** Named fires with their official stage of control: BC Wildfire Service and Ontario MNR. Fires that are out are left off. */
export async function ingestNamedFires(): Promise<IngestResult> {
  const items: Observation[] = [];
  const problems: string[] = [];
  const bc =
    "https://delivery.maps.gov.bc.ca/arcgis/rest/services/mpcm/bcgwpub/MapServer/502/query" +
    "?where=FIRE_STATUS%3C%3E%27Out%27&outFields=FIRE_NUMBER,INCIDENT_NAME,GEOGRAPHIC_DESCRIPTION,FIRE_STATUS,CURRENT_SIZE,FIRE_URL,FIRE_OF_NOTE_IND,IGNITION_DATE&outSR=4326&f=geojson";
  const on =
    "https://ws.lioservices.lrc.gov.on.ca/arcgis1/rest/services/MNRF/Ontario_Fires_Map/MapServer/0/query" +
    "?where=FIELD_STAGE_OF_CONTROL_STATUS%3C%3E%27EX%27&outFields=FIELD_AGENCY_FIRE_ID,FIELD_STAGE_OF_CONTROL_STATUS,FIELD_FIRE_SIZE,FIELD_STATUS_DATE&outSR=4326&f=geojson";
  for (const [name, url, parse] of [["BC", bc, parseBcFires], ["ON", on, parseOntarioFires]] as const) {
    try {
      items.push(...parse(await features(url)));
    } catch (err) {
      problems.push(`${name}: ${why(err)}`);
    }
  }
  return store("fires", items, problems);
}

/** Latest AQHI observations for stations in Ontario and BC. There are always stations, so none at all is a problem. */
export async function ingestAqhi(): Promise<IngestResult> {
  const items: Observation[] = [];
  const problems: string[] = [];
  for (const [w, s, e, n] of regionBoxes) {
    const url = `https://api.weather.gc.ca/collections/aqhi-observations-realtime/items?f=json&latest=true&limit=1000&bbox=${w},${s},${e},${n}`;
    try {
      const found = parseAqhi(await features(url));
      if (!found.length) problems.push("no stations");
      items.push(...found);
    } catch (err) {
      problems.push(why(err));
    }
  }
  return store("aqhi", items, problems);
}

/** Street-level PM2.5 from PurpleAir, pilot areas only (each sensor read costs API points). */
export async function ingestPurpleAir(): Promise<IngestResult> {
  const key = process.env.PURPLEAIR_API_KEY;
  if (!key || key === "not-set") return { feed: "purpleair", ok: false, fetched: 0, failed: 0, note: "PURPLEAIR_API_KEY not set" };
  const items: Observation[] = [];
  for (const area of PILOT_AREAS) {
    const [w, s, e, n] = area.bbox;
    const params = new URLSearchParams({
      fields: "pm2.5_cf_1_a,pm2.5_cf_1_b,humidity,latitude,longitude,last_seen",
      location_type: "0", // outdoor
      max_age: "3600",
      nwlng: String(w),
      nwlat: String(n),
      selng: String(e),
      selat: String(s),
    });
    const res = await get(`https://api.purpleair.com/v1/sensors?${params}`, { "X-API-Key": key });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return { feed: "purpleair", ok: false, fetched: 0, failed: 0, note: `PurpleAir ${res.status} ${body.error ?? ""}`.trim() };
    }
    items.push(...parsePurpleAir(await res.json()));
  }
  return store("purpleair", items, items.length ? [] : ["no sensors in either pilot area"]);
}

export const INGESTS = { firms: ingestFirms, cwfis: ingestCwfis, fdr: ingestFireDanger, fires: ingestNamedFires, aqhi: ingestAqhi, purpleair: ingestPurpleAir };
