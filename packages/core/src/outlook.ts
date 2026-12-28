/**
 * The one sentence at the top of Home, and the mood of the picture behind it. Chosen by rules, most urgent first, so
 * the headline never says something is clear when it is only unknown. Official orders are relayed with the agency named.
 */
import type { Conditions } from "./conditions";
import { THRESHOLDS } from "./rules";
import { timeZoneFor, whenPhrase } from "./smoke";

export type Mood = "calm" | "watch" | "smoke" | "order";

export interface Outlook {
  mood: Mood;
  /** Handwritten greeting. Left out when something official or close is happening. */
  hi?: string;
  title: string;
  sub: string;
  night: boolean;
}

/** Height of the sun above the horizon in degrees (good to about a degree, enough for a picture). */
export function sunElevation(at: { lat: number; lon: number }, date: Date): number {
  const rad = Math.PI / 180;
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const days = (date.getTime() - start) / 86400000;
  const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (days + 10)) * rad;
  const solarHour = date.getUTCHours() + date.getUTCMinutes() / 60 + at.lon / 15;
  const angle = 15 * (solarHour - 12) * rad;
  return Math.asin(Math.sin(at.lat * rad) * Math.sin(decl) + Math.cos(at.lat * rad) * Math.cos(decl) * Math.cos(angle)) / rad;
}

function greeting(now: Date, timeZone: string, dark: boolean): string {
  const hour = Number(new Intl.DateTimeFormat("en-CA", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
  return hour < 5 ? "good night" : hour < 12 ? "good morning" : hour < 17 && !dark ? "good afternoon" : hour < 21 ? "good evening" : "good night";
}

export function homeOutlook(c: Conditions, sensitive: boolean, now = new Date()): Outlook {
  const zone = timeZoneFor(c.at.lon, c.regionCode);
  const night = sunElevation(c.at, now) < -4;
  const hi = greeting(now, zone, night);
  const isDown = (id: string) => c.down?.some((d) => d.id === id);
  const h = c.hotspots;

  const order = c.notices?.find((n) => n.kind === "order");
  if (order) {
    return { mood: "order", night, title: "Evacuation order for your area.", sub: `${order.agency} issued it for ${order.areaName}. Follow their instructions now.` };
  }
  const alert = c.notices?.[0];
  if (alert) {
    return { mood: "watch", night, title: "Evacuation alert for your area.", sub: `${alert.agency} issued it for ${alert.areaName}. Be ready to leave on short notice.` };
  }

  const heat = isDown("firms")
    ? "Satellite heat isn't available right now."
    : h.count
      ? `${h.count === 1 ? "One heat spot" : `${h.count} heat spots, the nearest`} ${Math.round(h.nearestKm ?? 0)} km away, not confirmed.`
      : `No satellite heat within ${h.radiusKm} km.`;
  const near = h.count > 0 && h.nearestKm !== undefined ? h.nearestKm : Infinity;
  const closeHeat: Outlook = {
    mood: "watch",
    night,
    title: `Heat detected ${Math.max(1, Math.round(near))} km from home.`,
    sub: "Seen by satellite and not confirmed. Watch for smoke and check official alerts.",
  };
  if (near <= THRESHOLDS.warningKm) return closeHeat;

  const who = sensitive ? "sensitive" : "general";
  const smokeComing = !!c.smoke && c.smoke.level !== "none";
  if ((c.aqhi && c.aqhi.value >= THRESHOLDS.aqhi[who]) || (c.pm25 && c.pm25.median >= THRESHOLDS.pm25[who])) {
    // Poor air isn't always wildfire smoke, so only say "smoky" when the smoke forecast agrees.
    return { mood: "smoke", hi: "take it easy today", night, title: smokeComing ? "Smoky air today." : "Poor air today.", sub: "Keep windows closed and take it easy outside." };
  }
  if (near <= THRESHOLDS.advisoryKm) return closeHeat;
  if (c.smoke?.level === "moderate" || c.smoke?.level === "heavy") {
    return { mood: "watch", hi, night, title: `${c.smoke.level === "heavy" ? "Heavy smoke" : "Smoke"} is forecast ${whenPhrase(c.smoke.firstAt!, now.toISOString(), zone)}.`, sub: heat };
  }

  const air = c.aqhi ? (Math.round(c.aqhi.value) <= 3 ? "Good air today" : "Fair air today") : undefined;
  const smoke = !c.smoke
    ? undefined
    : c.smoke.level === "none"
      ? "no smoke on the way"
      : `light smoke is possible ${whenPhrase(c.smoke.firstAt!, now.toISOString(), zone)}`;
  const title =
    air && smoke
      ? `${air}, ${c.smoke!.level === "none" ? "and" : "but"} ${smoke}.`
      : air
        ? `${air}.`
        : smoke
          ? `${smoke[0]!.toUpperCase()}${smoke.slice(1)}.`
          : "Air readings aren't available right now.";
  return { mood: "calm", hi, night, title, sub: !air && smoke ? `No air quality reading near you. ${heat}` : heat };
}

/** The sentence on the map: what is close to home. Never says "nothing" when the satellite feed isn't working. */
export function mapOutlook(c: Conditions, look: Outlook): { title: string; sub: string } {
  if (look.mood !== "calm") return { title: look.title, sub: look.sub };
  const h = c.hotspots;
  if (c.down?.some((d) => d.id === "firms")) return { title: "Heat data isn't available.", sub: "Satellite heat can't be checked right now. Look at official sources." };
  return {
    title: "Nothing close to home.",
    sub: h.count ? `The nearest heat is ${Math.round(h.nearestKm ?? 0)} km away, not confirmed.` : `No satellite heat within ${h.radiusKm} km.`,
  };
}
