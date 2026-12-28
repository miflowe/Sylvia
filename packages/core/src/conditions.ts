import type { FireDanger } from "./observations";

type Src = { name: string; url: string };

/** Everything the Home screen shows for one place. Every part carries its source and time. */
import type { SmokeForecast } from "./smoke";
import type { FeedId } from "./feedHealth";
import type { NextStep } from "./nextStep";

/** An official evacuation order or alert that covers the home. */
export interface HomeNotice {
  kind: "order" | "alert";
  agency: string;
  areaName: string;
  issuedAt: string;
  url: string;
  source: Src;
}

export interface Conditions {
  at: { lat: number; lon: number };
  regionCode?: string;
  /** `lastKnown` is set when the official source can't be reached: an earlier reading from a town nearby. */
  fireDanger: { level: FireDanger; source: Src; observedAt?: string; lastKnown?: { place: string } } | { level: null; reason: string; source: Src; unreachable?: boolean };
  aqhi?: { value: number; risk: string; message: string; station: string; distanceKm: number; observedAt: string; source: Src };
  pm25?: { median: number; label: string; sensors: number; observedAt: string; source: Src };
  pm25Note?: string;
  /** Official notices covering this home, orders first. Relayed as published. */
  notices?: HomeNotice[];
  /** Sources that have stopped working. Their readings are unavailable, which is not the same as "none nearby". */
  down?: { id: FeedId; label: string; lastOkAt?: string }[];
  hotspots: { count: number; nearestKm?: number; latestAt?: string; radiusKm: number; source: Src };
  fires: { count: number; nearestKm?: number; areaHa?: number; lastSeen?: string; radiusKm: number; source: Src };
  weather?: { tempC: number; humidity: number; windKmh: number; windFrom: string; snowCm?: number; observedAt: string; source: Src };
  /** Wildfire smoke forecast for the next 2 days (ECCC FireWork). */
  smoke?: SmokeForecast;
  /** Sylvia's plain-language summary (persona voice; this is not an alert). */
  summary?: string;
  /** One thing to do now, chosen by rules (nextStep.ts), not by AI. */
  step?: NextStep;
  generatedAt: string;
}

export interface Place {
  name: string;
  lat: number;
  lon: number;
  regionCode?: string;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export function compass(deg: number): string {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
}

/** The facts Sylvia may use in her Home summary. */
export function conditionsFacts(c: Conditions, placeName: string, sensitive: boolean): string {
  const lines = [`Place: ${placeName}.`];
  const fd = c.fireDanger;
  const isDown = (id: FeedId) => c.down?.some((d) => d.id === id);
  lines.push(
    !fd.level
      ? `Official fire danger: unknown. ${fd.reason}.`
      : fd.lastKnown
        ? `Official fire danger: the last reading available was ${fd.level} at ${fd.lastKnown.place} on ${fd.observedAt?.slice(0, 10)}. It may have changed; say it is an earlier reading.`
        : `Official fire danger: ${fd.level} (Natural Resources Canada).`,
  );
  if (c.aqhi) lines.push(`Air Quality Health Index: ${Math.round(c.aqhi.value)} (${c.aqhi.risk} risk) at ${c.aqhi.station}, ${c.aqhi.distanceKm} km away. Advice: ${c.aqhi.message}`);
  else if (!c.pm25) lines.push("Air quality right now: no reading near this home, so it is unknown. Never describe the air as clean, clear or good. The smoke forecast is a forecast, not a reading.");
  if (c.pm25) lines.push(`Street-level PM2.5 from ${c.pm25.sensors} sensors: ${c.pm25.median} µg/m³ (${c.pm25.label}).`);
  else if (isDown("purpleair")) lines.push("Street-level smoke sensors: unavailable right now, so sensor smoke is unknown.");
  lines.push(
    isDown("firms")
      ? "Satellite heat detections: unavailable right now, so heat nearby is unknown. Do not say there is none."
      : c.hotspots.count
      ? `Satellite heat detections within ${c.hotspots.radiusKm} km in the last 24 hours: ${c.hotspots.count}, nearest about ${c.hotspots.nearestKm} km. These are unconfirmed and can include other heat sources.`
      : `No satellite heat detections within ${c.hotspots.radiusKm} km in the last 24 hours.`,
  );
  lines.push(
    isDown("cwfis")
      ? "Mapped fire areas: unavailable right now, so this is unknown. Do not say there are none."
      : c.fires.count
      ? `Mapped fire areas within ${c.fires.radiusKm} km this season: ${c.fires.count}, nearest about ${c.fires.nearestKm} km (last active ${c.fires.lastSeen?.slice(0, 10)}).`
      : `No mapped fire areas within ${c.fires.radiusKm} km.`,
  );
  if (c.weather) lines.push(`Weather: ${c.weather.tempC} °C, humidity ${c.weather.humidity}%, wind ${c.weather.windKmh} km/h from the ${c.weather.windFrom}.`);
  if (c.smoke) {
    lines.push(
      c.smoke.level === "none"
        ? "Wildfire smoke forecast (Environment Canada FireWork), next 2 days: no smoke expected."
        : `Wildfire smoke forecast (Environment Canada FireWork), next 2 days: ${c.smoke.level}, peaking near ${c.smoke.peakUgm3} µg/m³ at ${c.smoke.peakAt}, starting around ${c.smoke.firstAt}.`,
    );
  }
  if (sensitive) lines.push("The person is sensitive to smoke.");
  return lines.join("\n");
}
