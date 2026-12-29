// `pnpm data:replay`: builds the Westside Road (August 2026) replay event, with two separate fires, from archived public data and uploads it to
// the `replayEvents` container. Inputs are committed in data/replay/quilpituk-creek-2026/ so anyone can rebuild it.
//
// Honesty rules: every frame uses only data observed by that time. BC publishes evacuation order and alert *dates*
// (stored at 12:00 UTC), not times, so those frames say "date only". Satellite heat carries the name of the nearest BC
// fire record, because heat from one fire must never be presented as another.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { CosmosClient } from "@azure/cosmos";
import { distanceKm, OFFICIAL_SOURCES, pointInArea, type AreaGeometry, type OfficialNotice } from "@sylvia/core";

const dir = fileURLToPath(new URL("../replay/quilpituk-creek-2026/", import.meta.url));
const AGENCY = "Regional District of Central Okanagan";

// --- Archived satellite detections (NASA FIRMS VIIRS NRT, 3 satellites) ---
const [header, ...rows] = readFileSync(dir + "firms.csv", "utf8").trim().split(/\r?\n/);
const cols = header!.split(",");
const col = (r: string[], n: string) => r[cols.indexOf(n)]!;
const detections = rows
  .map((l) => l.split(","))
  .map((r) => {
    const t = col(r, "acq_time").padStart(4, "0");
    return { lat: Number(col(r, "latitude")), lon: Number(col(r, "longitude")), observedAt: `${col(r, "acq_date")}T${t.slice(0, 2)}:${t.slice(2)}:00Z` };
  })
  .sort((a, b) => a.observedAt.localeCompare(b.observedAt));

// --- The two fires, from BC Wildfire Service's public fire points (read 2026-12-28) ---
const FIRES = [
  { id: "K41351", name: "Bradley Creek FSR wildfire", lat: 50.3073, lon: -119.4108, startDate: "2026-07-31", cause: "Person", sizeHa: 2658.1 },
  { id: "K51402", name: "Quilpituk Creek wildfire", lat: 50.0931, lon: -119.5055, startDate: "2026-08-01", cause: "Person", sizeHa: 1275.7 },
].map((f) => ({ ...f, url: `https://wildfiresituation.nrs.gov.bc.ca/incidents?fireYear=2026&incidentNumber=${f.id}` }));
const fireOf = (d: { lat: number; lon: number }) => FIRES.slice().sort((a, b) => distanceKm(a, d) - distanceKm(b, d))[0]!;

// --- Official order and alert areas (BC historical orders, event K51402) ---
interface OrderFeature {
  geometry: AreaGeometry;
  properties: { ORDER_ALERT_NAME: string; START_ALERT_DATE: number | null; START_ORDER_DATE: number | null; MULTI_SOURCED_HOMES: number };
}
const orders = (JSON.parse(readFileSync(dir + "orders.geojson", "utf8")) as { features: OrderFeature[] }).features;

// Home: inside the area with the most homes (alerted Aug 1, ordered Aug 2).
const main = orders.slice().sort((a, b) => b.properties.MULTI_SOURCED_HOMES - a.properties.MULTI_SOURCED_HOMES)[0]!;
const ring = (main.geometry.type === "Polygon" ? main.geometry.coordinates[0] : main.geometry.coordinates[0]![0])!;
const centre = { lon: ring.reduce((s, p) => s + p[0]!, 0) / ring.length, lat: ring.reduce((s, p) => s + p[1]!, 0) / ring.length };
if (!pointInArea(centre, main.geometry)) throw new Error("Home point is not inside the order area; pick another point.");
const home = { name: "Westside Road, near Kelowna (replay home)", lat: Math.round(centre.lat * 1000) / 1000, lon: Math.round(centre.lon * 1000) / 1000 };

const iso = (ms: number) => new Date(ms).toISOString();
function officialsAt(at: string): OfficialNotice[] {
  const out: OfficialNotice[] = [];
  orders.forEach((f, i) => {
    const p = f.properties;
    const ordered = p.START_ORDER_DATE !== null && iso(p.START_ORDER_DATE) <= at;
    const alerted = p.START_ALERT_DATE !== null && iso(p.START_ALERT_DATE) <= at;
    if (!ordered && !alerted) return;
    out.push({
      id: `bc-hist:K51402:${i}`,
      kind: ordered ? "order" : "alert",
      agency: AGENCY,
      areaName: p.ORDER_ALERT_NAME,
      issuedAt: iso((ordered ? p.START_ORDER_DATE : p.START_ALERT_DATE)!),
      url: OFFICIAL_SOURCES.bc.url,
      coversHome: pointInArea(home, f.geometry),
      source: { name: "BC historical evacuation orders and alerts", url: "https://catalogue.data.gov.bc.ca/" },
    });
  });
  return out.filter((o) => o.coversHome);
}

// --- Frames: quiet day before, each satellite pass on Aug 1, the official alert and order dates ---
const frameTimes: { at: string; label: string; dateOnly?: boolean }[] = [
  { at: "2026-07-31T20:00:00Z", label: "Jul 31, 1 p.m. PDT · No satellite heat yet" },
  { at: "2026-08-01T09:20:00Z", label: "Aug 1, 2:20 a.m. PDT · Satellites see Bradley Creek, 21 km away" },
  { at: "2026-08-01T11:30:00Z", label: "Aug 1, 4:30 a.m. PDT · More passes over Bradley Creek" },
  { at: "2026-08-01T12:00:00Z", label: "Aug 1 · Official alert for a second fire, Quilpituk Creek (date only)", dateOnly: true },
  { at: "2026-08-01T21:30:00Z", label: "Aug 1, 2:30 p.m. PDT · Bradley Creek keeps growing" },
  { at: "2026-08-02T08:55:00Z", label: "Aug 2, 1:55 a.m. PDT · Satellites first see Quilpituk Creek" },
  { at: "2026-08-02T12:00:00Z", label: "Aug 2 · Official evacuation order, Quilpituk Creek (date only)", dateOnly: true },
];
const frames = frameTimes.map((f) => ({
  ...f,
  hotspots: detections
    .filter((d) => d.observedAt <= f.at && Date.parse(f.at) - Date.parse(d.observedAt) <= 12 * 3600e3)
    .filter((d) => distanceKm(home, d) <= 25)
    .map((d) => ({ location: { lat: d.lat, lon: d.lon }, observedAt: d.observedAt, fire: fireOf(d).name })),
  officials: officialsAt(f.at),
}));

// The labels above are claims about which fire was seen when, so the build stops if the data stops backing them up.
const firstHeat = (id: string) => detections.find((d) => fireOf(d).id === id && distanceKm(FIRES.find((f) => f.id === id)!, d) < 6)?.observedAt ?? "";
const [bradley, quilpituk] = [firstHeat("K41351"), firstHeat("K51402")];
const alertDate = iso(main.properties.START_ALERT_DATE!);
if (!(bradley && bradley <= frames[1]!.at && quilpituk > frames[4]!.at && quilpituk <= frames[5]!.at && alertDate < quilpituk)) {
  throw new Error(`Replay labels don't match the data: Bradley ${bradley}, Quilpituk ${quilpituk}, alert ${alertDate}`);
}

const event = {
  id: "quilpituk-creek-2026",
  eventId: "quilpituk-creek-2026",
  name: "Quilpituk Creek and Bradley Creek wildfires",
  dateLabel: "Aug 2026",
  regionCode: "CA-BC",
  summary: "Two separate fires burned near Westside Road, north of Kelowna. Satellites saw Bradley Creek first, 21 km from this home. Quilpituk Creek, the closer fire, was already under an official alert before satellites saw it.",
  // `from`: when the map may show the name, so the replay never gets ahead of what was known.
  fires: FIRES.map((f) => ({ ...f, from: f.id === "K51402" ? alertDate : bradley })),
  home,
  sources: [
    { name: "NASA FIRMS (VIIRS NOAA-20, NOAA-21, Suomi NPP, near real-time archive)", url: "https://firms.modaps.eosdis.nasa.gov/" },
    { name: "BC Wildfire Service fire records (K41351 and K51402)", url: "https://wildfiresituation.nrs.gov.bc.ca/" },
    { name: "BC historical evacuation orders and alerts (event K51402)", url: "https://catalogue.data.gov.bc.ca/" },
  ],
  frames,
};
writeFileSync(dir + "event.json", JSON.stringify(event, null, 1));
console.log(`home ${home.lat},${home.lon}; frames: ${frames.map((f) => `${f.hotspots.length}h/${f.officials.map((o) => o.kind).join("+") || "-"}`).join(" | ")}`);

if (process.argv.includes("--upload")) {
  const sh = (c: string) => execSync(c, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
  const endpoint = sh("azd env get-value COSMOS_ENDPOINT");
  const name = new URL(endpoint).hostname.split(".")[0];
  const key = sh(`az cosmosdb keys list -g ${sh("azd env get-value AZURE_RESOURCE_GROUP")} -n ${name} --query primaryMasterKey -o tsv`);
  await new CosmosClient({ endpoint, key }).database("sylvia").container("replayEvents").items.upsert(event);
  console.log("uploaded to replayEvents");
}
