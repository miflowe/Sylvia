import { describe, expect, it } from "vitest";
import { alertFeeds, feedStatus, feedStatuses, FEEDS, purpleAirDue, recordRun } from "./feedHealth";

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 28, h, m)).toISOString();

describe("feed health", () => {
  it("keeps the last good time and the first failure while a feed is failing", () => {
    const good = recordRun(undefined, "purpleair", { ok: true, items: 125 }, at(0));
    const bad1 = recordRun(good, "purpleair", { ok: false, items: 0, note: "402" }, at(3));
    const bad2 = recordRun(bad1, "purpleair", { ok: false, items: 0, note: "402" }, at(6));
    expect(bad2).toMatchObject({ lastOkAt: at(0), failingSince: at(3), lastRunAt: at(6), note: "402" });
    expect(recordRun(bad2, "purpleair", { ok: true, items: 3 }, at(9))).toEqual({ id: "purpleair", lastRunAt: at(9), lastOkAt: at(9), items: 3 });
  });

  it("tolerates one bad run, then reports the feed as down with its last good time", () => {
    const h = recordRun(recordRun(undefined, "firms", { ok: true, items: 0 }, at(0)), "firms", { ok: false, items: 0 }, at(1));
    expect(feedStatus("firms", h, at(1)).state).toBe("ok");
    expect(feedStatus("firms", h, at(4))).toEqual({ id: "firms", label: "Satellite heat", state: "down", lastOkAt: at(0) });
  });

  it("treats no detections as working, and a stopped scheduler as down", () => {
    const h = recordRun(undefined, "firms", { ok: true, items: 0 }, at(0));
    expect(feedStatus("firms", h, at(2)).state).toBe("ok");
    expect(feedStatus("firms", h, at(9)).state).toBe("down");
  });

  it("is down straight away if it has never worked, and unknown before it has run", () => {
    expect(feedStatus("fdr", recordRun(undefined, "fdr", { ok: false, items: 0 }, at(0)), at(0, 1)).state).toBe("down");
    expect(feedStatuses([], at(0)).every((s) => s.state === "unknown")).toBe(true);
    expect(feedStatuses([], at(0))).toHaveLength(Object.keys(FEEDS).length);
  });

  it("only counts BC's notice feed for homes in BC", () => {
    expect(alertFeeds("CA-BC")).toContain("bc-orders");
    expect(alertFeeds("CA-ON")).not.toContain("bc-orders");
  });

  it("reads paid sensors often only when the air is poor", () => {
    expect(purpleAirDue(undefined, false)).toBe(true);
    expect(purpleAirDue(15, false)).toBe(false);
    expect(purpleAirDue(15, true)).toBe(true);
    expect(purpleAirDue(180, false)).toBe(true);
  });
});
