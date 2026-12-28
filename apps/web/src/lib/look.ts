"use client";
import { useEffect, useState } from "react";
import { homeOutlook, sunElevation, type Conditions, type Outlook, type Place } from "@sylvia/core";

// The latest readings, kept while the app is open, so every tab shows the same day without asking again.
const FRESH_MS = 5 * 60 * 1000;
let latest: { key: string; at: number; c: Conditions } | undefined;
const keyFor = (p: Place, sensitive: boolean) => `${p.lat},${p.lon},${sensitive}`;

export function rememberConditions(p: Place, sensitive: boolean, c: Conditions) {
  latest = { key: keyFor(p, sensitive), at: Date.now(), c };
}

function saved<T>(key: string): T | undefined {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? undefined;
  } catch {
    return undefined;
  }
}

export interface Look {
  /** False until the saved home has been read. */
  ready: boolean;
  place?: Place;
  sensitive: boolean;
  c?: Conditions;
  outlook: Outlook;
  snow: boolean;
  wind?: { kmh: number; from: string };
}

const CALM: Outlook = { mood: "calm", title: "", sub: "", night: false };

/** The mood, home and readings for any tab. */
export function useLook(): Look {
  const [state, setState] = useState<{ ready: boolean; place?: Place; sensitive: boolean; c?: Conditions }>({ ready: false, sensitive: false });
  useEffect(() => {
    let gone = false;
    const place = saved<Place>("sylvia.place");
    const sensitive = saved<boolean>("sylvia.sensitive") ?? false;
    const hit = place && latest?.key === keyFor(place, sensitive) ? latest : undefined;
    setState({ ready: true, place, sensitive, c: hit?.c });
    if (place && (!hit || Date.now() - hit.at > FRESH_MS)) {
      const q = new URLSearchParams({ lat: String(place.lat), lon: String(place.lon), name: place.name, sensitive: sensitive ? "1" : "0", brief: "1" });
      if (place.regionCode) q.set("region", place.regionCode);
      fetch(`/api/conditions?${q}`)
        .then((r) => (r.ok ? r.json() : undefined))
        .then((c: Conditions | undefined) => {
          if (!c || gone) return;
          rememberConditions(place, sensitive, c);
          setState({ ready: true, place, sensitive, c });
        })
        .catch(() => {});
    }
    return () => {
      gone = true;
    };
  }, []);
  const { c, place } = state;
  const outlook = c ? homeOutlook(c, state.sensitive) : { ...CALM, night: !!place && sunElevation(place, new Date()) < -4 };
  return { ...state, outlook, snow: (c?.weather?.snowCm ?? 0) >= 2, wind: c?.weather && { kmh: c.weather.windKmh, from: c.weather.windFrom } };
}
