import { describe, expect, it } from "vitest";
import { conditionsFacts, type Conditions } from "./conditions";
import { nextStep, SEASON_STEPS, seasonFor } from "./nextStep";
import { SOURCES } from "./observations";

const base: Conditions = {
  at: { lat: 50.67, lon: -120.33 },
  regionCode: "CA-BC",
  fireDanger: { level: "Low", source: SOURCES.cwfis },
  hotspots: { count: 0, radiusKm: 50, source: SOURCES.firms },
  fires: { count: 0, radiusKm: 100, source: SOURCES.cwfis },
  generatedAt: "2026-12-28T12:00:00Z",
};
const dec = new Date("2026-12-28T12:00:00Z");
const aug = new Date("2026-08-05T12:00:00Z");
const aqhi = (value: number) => ({ value, risk: "", message: "", station: "K", distanceKm: 1, observedAt: "", source: SOURCES.aqhi });

describe("next step", () => {
  it("never suggests yard work in winter or under snow", () => {
    for (let w = 0; w < 10; w++) {
      const step = nextStep(base, false, new Date(dec.getTime() + w * 7 * 86400e3));
      if (seasonFor(new Date(dec.getTime() + w * 7 * 86400e3)) === "winter") expect(SEASON_STEPS.winter.map((s) => s.id)).toContain(step.id);
    }
    expect(seasonFor(new Date("2026-04-10T00:00:00Z"), { tempC: 1, snowCm: 12 })).toBe("winter");
    expect(SEASON_STEPS.winter.map((s) => s.text).join(" ")).not.toMatch(/leaves|gutter|lawn|prune/i);
  });

  it("changes from week to week", () => {
    const ids = [0, 1, 2, 3, 4].map((w) => nextStep(base, false, new Date(dec.getTime() + w * 7 * 86400e3)).id);
    expect(new Set(ids).size).toBe(5);
  });

  it("puts poor air first, and sooner for people sensitive to smoke", () => {
    expect(nextStep({ ...base, aqhi: aqhi(5) }, false, aug).id).not.toBe("poor-air");
    expect(nextStep({ ...base, aqhi: aqhi(5) }, true, aug).id).toBe("poor-air");
    expect(nextStep({ ...base, aqhi: aqhi(8) }, false, aug).id).toBe("poor-air");
  });

  it("points to the right province's fire bans on dangerous days, but not from an old reading", () => {
    const hot = (extra: object) => ({ ...base, fireDanger: { level: "Extreme" as const, source: SOURCES.cwfis, ...extra } });
    expect(nextStep(hot({}), false, aug)).toMatchObject({ id: "fire-bans", source: { name: "BC Wildfire Service fire bans" } });
    expect(nextStep({ ...hot({}), regionCode: "CA-ON" }, false, aug).source.name).toMatch(/Ontario/);
    expect(nextStep(hot({ lastKnown: { place: "Kamloops" }, observedAt: "2026-08-04T12:00:00Z" }), false, aug).id).not.toBe("fire-bans");
  });

  it("never tells anyone to leave, stay or take a route, and never says fireproof", () => {
    const all = Object.values(SEASON_STEPS).flat().map((s) => `${s.text} ${s.why}`).join(" ");
    expect(all).not.toMatch(/evacuate|fireproof|route|highway/i);
  });
});

describe("facts given to the AI", () => {
  it("says a reading is unknown instead of leaving it out", () => {
    const facts = conditionsFacts({ ...base, down: [{ id: "firms", label: "Satellite heat" }, { id: "purpleair", label: "Smoke sensors" }] }, "Kenora", false);
    expect(facts).toMatch(/Air quality right now: no reading/);
    expect(facts).toMatch(/heat nearby is unknown/);
    expect(facts).not.toMatch(/No satellite heat detections/);
  });
  it("labels an earlier fire danger reading", () => {
    const facts = conditionsFacts({ ...base, fireDanger: { level: "High", source: SOURCES.cwfis, observedAt: "2026-08-01T00:00:00Z", lastKnown: { place: "Kamloops" } } }, "Kamloops", false);
    expect(facts).toMatch(/last reading available was High at Kamloops on 2026-08-01/);
  });
});
