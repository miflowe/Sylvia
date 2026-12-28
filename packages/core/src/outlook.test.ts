import { describe, expect, it } from "vitest";
import type { Conditions } from "./conditions";
import { SOURCES } from "./observations";
import { homeOutlook, mapOutlook, sunElevation } from "./outlook";
import { FIREWORK_SOURCE, type SmokeLevel } from "./smoke";

const noon = new Date("2026-12-28T20:00:00Z"); // noon in Kamloops
const aqhi = (value: number) => ({ value, risk: "", message: "", station: "K", distanceKm: 1, observedAt: "", source: SOURCES.aqhi });
const smoke = (level: SmokeLevel) => ({ level, peakUgm3: 0, points: [], issuedAt: "", source: FIREWORK_SOURCE, ...(level === "none" ? {} : { firstAt: "2026-12-29T17:00:00Z" }) });
const heat = (count: number, nearestKm?: number) => ({ count, nearestKm, radiusKm: 50, source: SOURCES.firms });
const base: Conditions = {
  at: { lat: 50.67, lon: -120.33 }, regionCode: "CA-BC", fireDanger: { level: "Low", source: SOURCES.cwfis },
  hotspots: heat(0), fires: { count: 0, radiusKm: 100, source: SOURCES.cwfis }, aqhi: aqhi(1), smoke: smoke("none"), generatedAt: "",
};
const notice = (kind: "order" | "alert") => ({ kind, agency: "Regional District of Central Okanagan", areaName: "Westside Road", issuedAt: "", url: "", source: { name: "", url: "" } });
const at = (extra: Partial<Conditions>, sensitive = false) => homeOutlook({ ...base, ...extra }, sensitive, noon);

describe("home outlook", () => {
  it("puts an official order above everything and names the agency", () => {
    const o = at({ notices: [notice("alert"), notice("order")], aqhi: aqhi(10), hotspots: heat(5, 2) });
    expect(o).toMatchObject({ mood: "order", title: "Evacuation order for your area." });
    expect(o.sub).toMatch(/Regional District of Central Okanagan/);
    expect(o.hi).toBeUndefined();
    expect(at({ notices: [notice("alert")] })).toMatchObject({ mood: "watch", title: "Evacuation alert for your area." });
  });
  it("ranks close heat, then poor air, then heat farther out", () => {
    expect(at({ hotspots: heat(2, 6), aqhi: aqhi(9) }).title).toBe("Heat detected 6 km from home.");
    expect(at({ hotspots: heat(2, 18), aqhi: aqhi(9) }).mood).toBe("smoke");
    expect(at({ hotspots: heat(2, 18) })).toMatchObject({ mood: "watch", title: "Heat detected 18 km from home." });
  });
  it("only calls poor air smoky when smoke is forecast, and warns sensitive people sooner", () => {
    expect(at({ aqhi: aqhi(8) }).title).toBe("Poor air today.");
    expect(at({ aqhi: aqhi(8), smoke: smoke("moderate") }).title).toBe("Smoky air today.");
    expect(at({ aqhi: aqhi(5) }).mood).toBe("calm");
    expect(at({ aqhi: aqhi(5) }, true).mood).toBe("smoke");
  });
  it("describes a calm day", () => {
    expect(at({ hotspots: heat(1, 46.9) })).toMatchObject({ mood: "calm", hi: "good afternoon", title: "Good air today, and no smoke on the way.", sub: "One heat spot 47 km away, not confirmed." });
    expect(at({ smoke: smoke("moderate") }).title).toBe("Smoke is forecast tomorrow morning.");
    expect(at({ smoke: smoke("light") }).title).toBe("Good air today, but light smoke is possible tomorrow morning.");
  });
  it("never calls unknown air good or unknown heat none", () => {
    const o = at({ aqhi: undefined, down: [{ id: "firms", label: "Satellite heat" }] });
    expect(o.title).toBe("No smoke on the way.");
    expect(o.sub).toBe("No air quality reading near you. Satellite heat isn't available right now.");
    expect(at({ aqhi: undefined, smoke: undefined }).title).toBe("Air readings aren't available right now.");
  });
  it("knows night from day", () => {
    expect(sunElevation(base.at, noon)).toBeGreaterThan(10);
    expect(homeOutlook(base, false, new Date("2026-12-29T07:00:00Z"))).toMatchObject({ night: true, hi: "good night" });
    const kenora = { ...base, at: { lat: 49.77, lon: -94.49 }, regionCode: "CA-ON" };
    expect(homeOutlook(kenora, false, new Date("2026-12-28T22:59:00Z")).hi).toBe("good evening"); // 4:59 p.m., after dark
    expect(homeOutlook(base, false, new Date("2026-07-02T03:00:00Z")).night).toBe(false); // 8 p.m. in July
  });
});

describe("map outlook", () => {
  const map = (extra: Partial<Conditions>) => { const c = { ...base, ...extra }; return mapOutlook(c, homeOutlook(c, false, noon)); };
  it("says what is close, and never says nothing when it can't see", () => {
    expect(map({ hotspots: heat(1, 47) })).toEqual({ title: "Nothing close to home.", sub: "The nearest heat is 47 km away, not confirmed." });
    expect(map({ down: [{ id: "firms", label: "Satellite heat" }] }).title).toBe("Heat data isn't available.");
    expect(map({ hotspots: heat(3, 8) }).title).toBe("Heat detected 8 km from home.");
    expect(map({ notices: [notice("order")] }).title).toBe("Evacuation order for your area.");
  });
});
