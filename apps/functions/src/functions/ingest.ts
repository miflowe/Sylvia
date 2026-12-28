import { app, type InvocationContext } from "@azure/functions";
import { feedStatuses, PILOT_AREAS, purpleAirDue } from "@sylvia/core";
import { INGESTS, type IngestResult } from "../lib/ingest";
import { allHealth, poorAirIn, readHealth, saveRun } from "../lib/store";

type Ingest = keyof typeof INGESTS;

async function run(feed: Ingest, context: InvocationContext): Promise<IngestResult> {
  let r: IngestResult;
  try {
    r = await INGESTS[feed]();
  } catch (e) {
    context.error(`ingest ${feed} threw`, e);
    r = { feed, ok: false, fetched: 0, failed: 0, note: e instanceof Error ? e.message : String(e) };
  }
  const line = `ingest ${r.feed}: ${r.ok ? "ok" : "FAILED"}, ${r.fetched} fetched, ${r.failed} failed${r.note ? ` (${r.note})` : ""}`;
  if (r.ok) context.log(line);
  else context.warn(line);
  await saveRun(feed, { ok: r.ok, items: r.fetched, note: r.note });
  return r;
}

/** Skips a paid sensor read when the air is clean and the last read was recent. */
async function purpleAirNow(): Promise<boolean> {
  const last = await readHealth("purpleair").catch(() => undefined);
  const minutes = last && (Date.now() - Date.parse(last.lastRunAt)) / 60000;
  return purpleAirDue(minutes, await poorAirIn(PILOT_AREAS.map((a) => a.bbox)).catch(() => false));
}

// Schedules (NCRONTAB, UTC). FIRMS changes fastest; AQHI is published hourly; PurpleAir runs every 15 minutes only in poor air.
app.timer("ingestFirms", { schedule: "0 */15 * * * *", handler: async (_t, c) => {
    await run("firms", c);
  } });
app.timer("ingestPurpleAir", { schedule: "0 5,20,35,50 * * * *", handler: async (_t, c) => {
    if (await purpleAirNow()) await run("purpleair", c);
  } });
app.timer("ingestCwfis", { schedule: "0 10 * * * *", handler: async (_t, c) => {
    await run("cwfis", c);
  } });
app.timer("ingestFireDanger", { schedule: "0 17 */3 * * *", handler: async (_t, c) => {
    await run("fdr", c);
  } });
app.timer("ingestNamedFires", { schedule: "0 12,42 * * * *", handler: async (_t, c) => {
    await run("fires", c);
  } });
app.timer("ingestAqhi", { schedule: "0 25 * * * *", handler: async (_t, c) => {
    await run("aqhi", c);
  } });

// Raises the alarm: Azure Monitor emails the team when a FEED_DOWN line appears, or when FEED_CHECK stops (infra/resources.bicep).
app.timer("checkFeeds", { schedule: "0 9,24,39,54 * * * *", handler: async (_t, c) => {
    const down = feedStatuses(await allHealth(), new Date().toISOString()).filter((s) => s.state === "down");
    for (const s of down) c.warn(`FEED_DOWN ${s.id} last good ${s.lastOkAt ?? "never"}`);
    c.log(`FEED_CHECK ${down.length} down`);
  } });

// Manual run for testing and after deploys: POST /api/ingest?feed=firms (needs the function key).
app.http("ingestNow", {
  route: "ingest",
  methods: ["POST"],
  authLevel: "function",
  handler: async (req, context) => {
    const feed = req.query.get("feed");
    const feeds = feed && feed in INGESTS ? [feed as Ingest] : (Object.keys(INGESTS) as Ingest[]);
    const results = [];
    for (const f of feeds) results.push(await run(f, context));
    return { jsonBody: results };
  },
});
