import { describe, expect, it } from "vitest";
import { nearbyItems } from "./nearby";

const home = { lat: 50.67, lon: -120.33 };
const pt = (lon: number, lat: number, properties: object, id = `${lon}`) => ({ id, geometry: { type: "Point", coordinates: [lon, lat] }, properties: properties as Record<string, unknown> });
const box = (w: number, s: number, d: number, properties: object, id: string) => ({ id, geometry: { type: "Polygon", coordinates: [[[w, s], [w + d, s], [w + d, s + d], [w, s + d], [w, s]]] }, properties: properties as Record<string, unknown> });
const evac = { noticeKind: "alert", areaName: "Area One", agency: "TNRD" };

describe("around you", () => {
  it("puts official notices first, then the nearest things", () => {
    const items = nearbyItems(home, {
      aqhi: { features: [pt(-120.33, 50.67, { value: 1.8, label: "Kamloops" }), pt(-119.5, 49.9, { value: 3, label: "Kelowna" })] },
      hotspots: { features: [pt(-120.8262, 50.9571, {}, "a"), pt(-119, 52, {}, "b")] },
      evac: { features: [box(-121.3, 50.3, 0.1, evac, "1"), box(-121.5, 50.3, 0.1, evac, "2")] },
    });
    expect(items.map((i) => i.layer)).toEqual(["evac", "aqhi", "hotspots"]);
    expect(items[0]).toMatchObject({ title: "Area One", note: "Evacuation alert, TNRD", here: false });
    expect(items[1]).toMatchObject({ title: "Air quality 2", note: "Kamloops", km: 0 });
    expect(items[2]).toMatchObject({ title: "Heat, nearest of 2", note: "NASA satellite, not confirmed", km: 47 });
  });
  it("says when an area covers home, and labels reports as unverified", () => {
    const items = nearbyItems(home, { evac: { features: [box(-120.5, 50.5, 0.4, { ...evac, noticeKind: "order" }, "1")] }, reports: { features: [pt(-120.3, 50.7, { reportKind: "smoke", people: 1 })] } });
    expect(items[0]).toMatchObject({ here: true, km: 0, note: "Evacuation order, TNRD" });
    expect(items[1]).toMatchObject({ title: "Smoke reported", note: "By 1 person, unverified" });
  });
  it("handles an empty map", () => {
    expect(nearbyItems(home, {})).toEqual([]);
  });
});
