/**
 * Is each data source actually working? An empty answer and a broken source look the same on a map, so every feed run
 * is recorded and anything that has gone quiet is shown as unavailable, never as "none nearby".
 */

export const FEEDS = {
  firms: { label: "Satellite heat", maxAgeMin: 180 },
  cwfis: { label: "Mapped fire areas", maxAgeMin: 360 },
  fdr: { label: "Fire danger", maxAgeMin: 24 * 60 },
  fires: { label: "Named fires", maxAgeMin: 180 },
  aqhi: { label: "Air quality", maxAgeMin: 240 },
  // Read every 3 hours on calm days, so one missed read isn't an outage.
  purpleair: { label: "Smoke sensors", maxAgeMin: 7 * 60 },
  "bc-orders": { label: "BC evacuation notices", maxAgeMin: 30 },
  "alert-ready": { label: "Alert Ready notices", maxAgeMin: 30 },
} as const;
export type FeedId = keyof typeof FEEDS;

/** One document per feed in the `feedHealth` container (partition key: id). */
export interface FeedHealth {
  id: FeedId;
  lastRunAt: string;
  lastOkAt?: string;
  /** First failed run since the last good one. */
  failingSince?: string;
  items: number;
  /** Why the last run failed. For the team, never shown to people. */
  note?: string;
}

export interface FeedStatus {
  id: FeedId;
  label: string;
  state: "ok" | "down" | "unknown";
  lastOkAt?: string;
}

export function recordRun(prev: FeedHealth | undefined, id: FeedId, run: { ok: boolean; items: number; note?: string }, now: string): FeedHealth {
  if (run.ok) return { id, lastRunAt: now, lastOkAt: now, items: run.items };
  return {
    id,
    lastRunAt: now,
    ...(prev?.lastOkAt ? { lastOkAt: prev.lastOkAt } : {}),
    failingSince: prev?.failingSince ?? now,
    items: run.items,
    ...(run.note ? { note: run.note.slice(0, 200) } : {}),
  };
}

/** Down once the last good run is older than the feed allows, so one failed run isn't an outage. */
export function feedStatus(id: FeedId, h: FeedHealth | undefined, now: string): FeedStatus {
  const { label, maxAgeMin } = FEEDS[id];
  if (!h) return { id, label, state: "unknown" };
  const since = h.lastOkAt ?? h.failingSince;
  const quietMin = since ? (Date.parse(now) - Date.parse(since)) / 60000 : 0;
  // A feed that has never worked has nothing to show, so it is down from its first failure.
  const down = h.lastOkAt ? quietMin > maxAgeMin : !!h.failingSince;
  return { id, label, state: down ? "down" : "ok", ...(h.lastOkAt ? { lastOkAt: h.lastOkAt } : {}) };
}

export const feedStatuses = (docs: FeedHealth[], now: string): FeedStatus[] =>
  (Object.keys(FEEDS) as FeedId[]).map((id) => feedStatus(id, docs.find((d) => d.id === id), now));

/** Feeds that alerts for a home depend on. BC's own notice feed only matters in BC. */
export function alertFeeds(regionCode?: string): FeedId[] {
  return ["firms", "aqhi", "purpleair", "alert-ready", ...(regionCode === "CA-BC" ? (["bc-orders"] as const) : [])];
}

/** PurpleAir charges for every sensor read: every 15 minutes when the air is poor, every 3 hours when it's clean. */
export const purpleAirDue = (minutesSinceLastRun: number | undefined, poorAir: boolean): boolean =>
  minutesSinceLastRun === undefined || minutesSinceLastRun >= (poorAir ? 14 : 179);
