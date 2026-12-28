"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FIRE_DANGER, homeOutlook, SMOKE_THRESHOLDS, smokeLine, SOURCES, timeZoneFor, type Conditions, type FeedId, type HomeNotice, type NextStep, type Place, type SmokeForecast } from "@sylvia/core";
import { Icon } from "@/components/Icon";
import { HillScene, useHill } from "@/components/HillScene";
import { Sheet } from "@/components/Sheet";
import { syncAlerts } from "@/lib/alerts";
import { getLocation } from "@/lib/device";
import { AskSylvia } from "./AskSylvia";
import styles from "./home.module.css";

const PLACE_KEY = "sylvia.place";
const SENSITIVE_KEY = "sylvia.sensitive";

function load<T>(key: string): T | undefined {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : undefined;
  } catch {
    return undefined;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const rtf = new Intl.RelativeTimeFormat("en-CA", { numeric: "auto" });
function ago(iso?: string): string {
  if (!iso) return "";
  const mins = Math.round((Date.parse(iso) - Date.now()) / 60000);
  if (Math.abs(mins) < 60) return rtf.format(mins, "minute");
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 48) return rtf.format(hours, "hour");
  return new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}

const isDown = (c: Conditions, id: FeedId) => !!c.down?.some((d) => d.id === id);

type Detail = "air" | "fire" | "weather" | "danger" | "forecast";

export function HomeDashboard() {
  const [place, setPlace] = useState<Place | undefined>();
  const [ready, setReady] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sensitive, setSensitive] = useState(false);
  const [conditions, setConditions] = useState<Conditions | undefined>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<Detail | undefined>();

  useEffect(() => {
    setPlace(load<Place>(PLACE_KEY));
    setSensitive(load<boolean>(SENSITIVE_KEY) ?? false);
    setReady(true);
  }, []);

  const refresh = useCallback(async (p: Place, s: boolean) => {
    setLoading(true);
    setError("");
    try {
      const q = new URLSearchParams({ lat: String(p.lat), lon: String(p.lon), name: p.name, sensitive: s ? "1" : "0" });
      if (p.regionCode) q.set("region", p.regionCode);
      const res = await fetch(`/api/conditions?${q}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Couldn't load conditions.");
      setConditions(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load conditions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (place) refresh(place, sensitive);
  }, [place, sensitive, refresh]);

  const choose = (p: Place) => {
    save(PLACE_KEY, p);
    setConditions(undefined);
    setPlace(p);
    setPicking(false);
    syncAlerts(p, sensitive).catch(() => {});
  };

  if (!ready) return <Loading />;
  if (!place || picking) return <PlacePicker onChoose={choose} onCancel={place ? () => setPicking(false) : undefined} />;

  const c = conditions;
  if (!c) return <Loading place={place} error={error} onChange={() => setPicking(true)} onRetry={() => refresh(place, sensitive)} />;
  return <Hillside c={c} place={place} sensitive={sensitive} loading={loading} detail={detail} setDetail={setDetail} onChange={() => setPicking(true)} />;
}

function PlaceBar({ name, onChange, right }: { name: string; onChange: () => void; right?: string }) {
  return (
    <div className={styles.placeBar}>
      <button type="button" className={styles.place} onClick={onChange} aria-label={`${name}. Change place`}>
        <span>{name}</span>
        <Icon name="chevronDown" size={18} />
      </button>
      {right && <span>{right}</span>}
    </div>
  );
}

/** The hill while readings load, or when they couldn't. */
function Loading({ place, error, onChange, onRetry }: { place?: Place; error?: string; onChange?: () => void; onRetry?: () => void }) {
  useHill({ mood: "calm", night: false, snow: false });
  return (
    <div className={styles.home}>
      <HillScene mood="calm" night={false}>
        {place && onChange && <PlaceBar name={place.name} onChange={onChange} />}
        {place && (
          <div aria-live="polite">
            <h1 className={styles.title}>{error ? "I couldn't check just now." : `Checking near ${place.name}…`}</h1>
            {error && <p className={styles.sub}>{error}</p>}
          </div>
        )}
      </HillScene>
      <div className={styles.low}>
        {error && (
          <button type="button" className={styles.action} onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}

const STEP_KEY = "sylvia.step";
const WEEK_MS = 7 * 24 * 3600 * 1000;

function Hillside({ c, place, sensitive, loading, detail, setDetail, onChange }: { c: Conditions; place: Place; sensitive: boolean; loading: boolean; detail?: Detail; setDetail: (d?: Detail) => void; onChange: () => void }) {
  const look = homeOutlook(c, sensitive);
  const snow = (c.weather?.snowCm ?? 0) >= 2;
  useHill({ mood: look.mood, night: look.night, snow });
  const [doneStep, setDoneStep] = useState(() => load<{ id: string; at: number }>(STEP_KEY));
  const stepDone = !!c.step && doneStep?.id === c.step.id && Date.now() - doneStep.at < WEEK_MS;
  const toggleStep = () => {
    const next = stepDone || !c.step ? undefined : { id: c.step.id, at: Date.now() };
    save(STEP_KEY, next ?? null);
    setDoneStep(next);
  };
  const noNotices = isDown(c, "alert-ready") || (c.regionCode === "CA-BC" && isDown(c, "bc-orders"));
  const notice = c.notices?.[0];
  const local = localFireSource(c);

  return (
    <>
      <div className={styles.home}>
        <HillScene mood={look.mood} night={look.night} lit={stepDone} wind={c.weather && { kmh: c.weather.windKmh, from: c.weather.windFrom }}>
          <PlaceBar name={place.name} onChange={onChange} right={c.weather && `${c.weather.tempC}°`} />
          <div aria-live="polite">
            {look.hi && <p className={styles.hi}>{look.hi}</p>}
            <h1 className={styles.title}>{look.title}</h1>
            <p className={styles.sub}>{look.sub}</p>
          </div>
        </HillScene>

        <div className={styles.low}>
          {notice && <NoticeActions n={notice} />}
          {noNotices && !notice && (
            <p className={styles.warn}>
              Evacuation notices can&apos;t be checked right now. Look at {local ? <a href={local.url} target="_blank" rel="noreferrer">{local.name}</a> : "your local official sources"} instead.
            </p>
          )}
          {c.step && notice?.kind !== "order" && <StepCard step={c.step} done={stepDone} onToggle={toggleStep} />}

          <ul className={styles.rows}>
            <Row
              label="Air quality"
              value={c.aqhi ? `${Math.round(c.aqhi.value)}, ${c.aqhi.risk.toLowerCase()} risk` : isDown(c, "aqhi") ? "Not available right now" : "No station near you"}
              foot={c.aqhi ? `Environment Canada, ${ago(c.aqhi.observedAt)}` : c.pm25 ? `Sensors nearby read ${c.pm25.median} µg/m³` : ""}
              onOpen={() => setDetail("air")}
            />
            <Row
              label="Smoke forecast"
              value={!c.smoke ? "Not available right now" : { none: "None for 2 days", light: "Light", moderate: "Moderate", heavy: "Heavy" }[c.smoke.level]}
              foot={c.smoke ? `Environment Canada, ${ago(c.smoke.issuedAt)}` : ""}
              onOpen={c.smoke ? () => setDetail("forecast") : undefined}
            />
            <Row
              label="Heat nearby"
              value={isDown(c, "firms") && !c.hotspots.count ? "Not available right now" : c.hotspots.count ? `${c.hotspots.count}, nearest ${Math.round(c.hotspots.nearestKm ?? 0)} km` : `None within ${c.hotspots.radiusKm} km`}
              foot={isDown(c, "firms") ? "Heat data is out of date" : c.hotspots.count ? "NASA satellite, not confirmed" : "NASA satellite, last 24 hours"}
              onOpen={() => setDetail("fire")}
            />
            <Row
              label="Fire danger"
              value={c.fireDanger.level ? `${c.fireDanger.level}${c.fireDanger.lastKnown ? " (earlier)" : ""}` : c.fireDanger.unreachable ? "Not available right now" : "Not rated here"}
              foot={c.fireDanger.level ? `Natural Resources Canada, ${ago(c.fireDanger.observedAt)}` : c.fireDanger.unreachable ? "The federal site isn't responding" : "Natural Resources Canada"}
              onOpen={() => setDetail("danger")}
            />
            {c.weather && (
              <Row label="Wind" value={`${c.weather.windKmh} km/h from the ${WIND_FROM[c.weather.windFrom] ?? c.weather.windFrom}`} foot={`Open-Meteo, ${ago(c.weather.observedAt)}`} onOpen={() => setDetail("weather")} />
            )}
          </ul>

          <AskSylvia place={place} sensitive={sensitive} summary={c.summary} />

          <p className={styles.footnote}>
            {sensitive && (
              <>
                You get earlier smoke advice. <Link href="/profile">Change this</Link>.{" "}
              </>
            )}
            Sylvia adds to official alerts and never replaces them. In an emergency, call 911. {loading ? "Updating…" : `Updated ${ago(c.generatedAt)}.`} <a href="/terms">Safety notice</a>
          </p>
        </div>
      </div>

      <Sheet title={detailTitle[detail ?? "air"]} open={!!detail} onClose={() => setDetail(undefined)}>
        {detail === "air" && <AirDetail c={c} />}
        {detail === "fire" && <FireDetail c={c} />}
        {detail === "weather" && c.weather && <WeatherDetail c={c} />}
        {detail === "danger" && <DangerDetail c={c} />}
        {detail === "forecast" && c.smoke && <ForecastDetail f={c.smoke} place={place} sensitive={sensitive} />}
      </Sheet>
    </>
  );
}

const WIND_FROM: Record<string, string> = { N: "north", NE: "northeast", E: "east", SE: "southeast", S: "south", SW: "southwest", W: "west", NW: "northwest" };
const localFireSource = (c: Conditions) => (c.regionCode === "CA-BC" ? SOURCES.bcws : c.regionCode === "CA-ON" ? SOURCES.ontarioFires : undefined);

/** An official notice covering this home: where to read it, and who to call. Never routes. */
function NoticeActions({ n }: { n: HomeNotice }) {
  return (
    <section className={styles.notice} aria-label="Official notice">
      <a className={styles.action} href={n.url} target="_blank" rel="noreferrer">
        Read the official {n.kind}
      </a>
      <ul className={styles.rows}>
        <li className={styles.row}><span className={styles.rowLabel}>In danger now?</span><span className={styles.rowValue}><a href="tel:911">Call 911</a></span></li>
        <li className={styles.row}><span className={styles.rowLabel}>{n.kind === "order" ? "Take with you" : "Pack now"}</span><span className={styles.rowValue}>Medications, ID, phone, pets</span></li>
        <li className={styles.row}><span className={styles.rowLabel}>Issued</span><span className={styles.rowValue}>{ago(n.issuedAt)}<small>{n.source.name}</small></span></li>
      </ul>
    </section>
  );
}

function Row({ label, value, foot, onOpen }: { label: string; value: string; foot?: string; onOpen?: () => void }) {
  const body = (
    <>
      <span className={styles.rowLabel}>{label}</span>
      <span className={styles.rowValue}>
        {value}
        {foot && <small>{foot}</small>}
      </span>
      {onOpen && <Icon name="chevronRight" size={18} className={styles.rowMore} />}
    </>
  );
  return <li>{onOpen ? <button type="button" className={styles.row} onClick={onOpen}>{body}</button> : <div className={styles.row}>{body}</div>}</li>;
}

const detailTitle: Record<Detail, string> = {
  air: "Air Quality Health Index",
  fire: "Fire activity",
  weather: "Weather now",
  danger: "Official fire danger",
  forecast: "Wildfire smoke forecast",
};

function Source({ s, at }: { s: { name: string; url: string }; at?: string }) {
  return (
    <p className={styles.source}>
      <a href={s.url} target="_blank" rel="noreferrer">{s.name}</a>
      {at && ` · ${ago(at)}`}
    </p>
  );
}

function DangerDetail({ c }: { c: Conditions }) {
  const fd = c.fireDanger;
  const local = localFireSource(c);
  if (!fd.level) {
    return (
      <>
        <p>{fd.reason}.</p>
        {fd.unreachable && local && (
          <p>
            You can also check <a href={local.url} target="_blank" rel="noreferrer">{local.name}</a>.
          </p>
        )}
        <Source s={fd.source} />
      </>
    );
  }
  const index = FIRE_DANGER.indexOf(fd.level);
  return (
    <>
      <p className={styles.sheetBig}>{fd.level}</p>
      <ol className={styles.scale} aria-label={`Fire danger scale, ${fd.lastKnown ? "last known" : "current"} level ${fd.level}`}>
        {FIRE_DANGER.map((l, i) => (
          <li key={l} className={`${styles.step} ${styles[`fdr${i}`]}`} aria-current={i === index ? "true" : undefined}>
            <span>{l}</span>
          </li>
        ))}
      </ol>
      {fd.lastKnown && <p>This is the last official reading, from {fd.lastKnown.place}. The federal site isn&apos;t responding, so today&apos;s level may be different.</p>}
      <Source s={fd.source} at={fd.observedAt} />
    </>
  );
}

/** One thing to do now, picked by rules (core nextStep.ts). Ticking it lights the windows of the house on the hill. */
function StepCard({ step, done, onToggle }: { step: NextStep; done: boolean; onToggle: () => void }) {
  return (
    <section className={styles.do}>
      <div>
        <h2 className={styles.doWhen}>{done ? "Done. The lights are on." : step.when === "Today" ? "Do this today" : "One thing to do this week"}</h2>
        <p className={styles.doText}>{step.text}</p>
        <p className={styles.doWhy}>
          {step.why}{" "}
          {step.link && (
            <>
              <Link href={step.link.href}>{step.link.label}</Link>
              {" · "}
            </>
          )}
          <a href={step.source.url} target="_blank" rel="noreferrer">{step.source.name}</a>
        </p>
      </div>
      <button type="button" className={styles.tick} aria-pressed={done} aria-label={`Done: ${step.text}`} onClick={onToggle}>
        <Icon name="check" size={24} />
      </button>
    </section>
  );
}

function AirDetail({ c }: { c: Conditions }) {
  const a = c.aqhi;
  if (!a)
    return (
      <>
        <p>{isDown(c, "aqhi") ? "Air quality readings aren't available right now." : "No AQHI station within 120 km of here."}</p>
        <SmokeDetail c={c} />
      </>
    );
  return (
    <>
      <p className={styles.sheetBig}>
        {Math.round(a.value)} <span>{a.risk} risk</span>
      </p>
      <p>{a.message}</p>
      <p className="muted">{a.station}, {a.distanceKm} km away</p>
      <Source s={a.source} at={a.observedAt} />
      <SmokeDetail c={c} />
    </>
  );
}

function FireDetail({ c }: { c: Conditions }) {
  const h = c.hotspots;
  const f = c.fires;
  return (
    <>
      <dl className={styles.facts}>
        <div>
          <dt>Heat detected by satellite, last 24 h</dt>
          <dd>{h.count ? `${h.count} within ${h.radiusKm} km · nearest ${h.nearestKm} km` : isDown(c, "firms") ? "Not available right now" : `None within ${h.radiusKm} km`}</dd>
        </div>
        <div>
          <dt>Mapped fire areas this season</dt>
          <dd>
            {f.count
              ? `${f.count} within ${f.radiusKm} km · nearest ${f.nearestKm} km${f.areaHa ? `, ${Math.round(f.areaHa).toLocaleString("en-CA")} ha` : ""}${f.lastSeen ? `, last active ${ago(f.lastSeen)}` : ""}`
              : isDown(c, "cwfis") ? "Not available right now" : `None within ${f.radiusKm} km`}
          </dd>
        </div>
      </dl>
      <p className="muted">Satellite heat detections are unconfirmed and can include other heat sources.</p>
      <Source s={h.source} at={h.latestAt} />
      <Source s={f.source} />
      <Link href="/map" className="btn btnOutline">
        <Icon name="map" size={20} /> See them on the map
      </Link>
    </>
  );
}

function WeatherDetail({ c }: { c: Conditions }) {
  const w = c.weather!;
  return (
    <>
      <dl className={styles.wx}>
        <div><dt>Temperature</dt><dd>{w.tempC} °C</dd></div>
        <div><dt>Humidity</dt><dd>{w.humidity}%</dd></div>
        <div><dt>Wind</dt><dd>{w.windKmh} km/h {w.windFrom}</dd></div>
      </dl>
      <p className="muted">Dry, windy days help fires spread faster.</p>
      <Source s={w.source} at={w.observedAt} />
    </>
  );
}

function SmokeDetail({ c }: { c: Conditions }) {
  const p = c.pm25;
  if (!p) return <p className="muted">{c.pm25Note}</p>;
  return (
    <>
      <h3 className={styles.sheetHead}>Smoke sensors nearby</h3>
      <p className={styles.sheetBig}>
        {p.median} <span>µg/m³</span>
      </p>
      <p>{p.label} · median of {p.sensors} sensor{p.sensors === 1 ? "" : "s"} within 10 km</p>
      <p className="muted">PurpleAir readings are corrected with the US EPA formula, because raw values read high, especially in smoke.</p>
      <Source s={p.source} at={p.observedAt} />
    </>
  );
}

const issued = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

function ForecastDetail({ f, place, sensitive }: { f: SmokeForecast; place: Place; sensitive: boolean }) {
  const tz = timeZoneFor(place.lon, place.regionCode);
  const top = Math.max(f.peakUgm3, SMOKE_THRESHOLDS.heavy + 5);
  const label = (iso: string) => new Date(iso).toLocaleString("en-CA", { timeZone: tz, weekday: "short", hour: "numeric" });
  const tone = (v: number) => (v >= SMOKE_THRESHOLDS.heavy ? "var(--alert-evacuate)" : v >= SMOKE_THRESHOLDS.moderate ? "var(--alert-warning)" : v >= SMOKE_THRESHOLDS.light ? "var(--alert-advisory)" : "var(--sky)");
  return (
    <>
      <p>{smokeLine(f, place.name, new Date().toISOString(), tz, sensitive)}</p>
      <ol className={styles.bars} aria-label="Wildfire smoke PM2.5 forecast, every 3 hours">
        {f.points.map((p) => (
          <li key={p.at} title={`${label(p.at)}: ${Math.round(p.ugm3)} µg/m³`}>
            <span className={styles.bar} style={{ height: `${Math.max(3, (p.ugm3 / top) * 100)}%`, background: tone(p.ugm3) }} />
            <span className="sr-only">{`${label(p.at)}: ${Math.round(p.ugm3)} µg/m³`}</span>
          </li>
        ))}
      </ol>
      <p className={styles.barAxis} aria-hidden="true">
        <span>{label(f.points[0]!.at)}</span>
        <span>{label(f.points.at(-1)!.at)}</span>
      </p>
      <p className="muted">
        PM2.5 from wildfire smoke, µg/m³. Light from {SMOKE_THRESHOLDS.light}, moderate from {SMOKE_THRESHOLDS.moderate}, heavy from {SMOKE_THRESHOLDS.heavy}. A computer
        forecast: real smoke can arrive earlier, later or not at all, so keep checking the Air Quality Health Index.
      </p>
      <p className={styles.source}>
        <a href={f.source.url} target="_blank" rel="noreferrer">{f.source.name}</a> · model run {issued(f.issuedAt)}
      </p>
    </>
  );
}

function PlacePicker({ onChoose, onCancel }: { onChoose: (p: Place) => void; onCancel?: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (query.trim().length < 2) return setResults([]);
    const t = setTimeout(async () => {
      const res = await fetch(`/api/places?q=${encodeURIComponent(query.trim())}`);
      if (res.ok) setResults(await res.json());
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  async function useMine() {
    setBusy(true);
    setMessage("");
    try {
      const at = await getLocation();
      const res = await fetch(`/api/places?lat=${at.lat}&lon=${at.lon}`);
      onChoose(await res.json());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Couldn't get your location.");
    } finally {
      setBusy(false);
    }
  }

  useHill({ mood: "calm", night: false, snow: false });
  return (
    <div className={styles.home}>
      <HillScene mood="calm" night={false}>
        <p className={styles.hi}>{onCancel ? "somewhere new" : "hello"}</p>
        <h1 className={styles.title}>Where&apos;s home?</h1>
        <p className={styles.sub}>I&apos;ll check smoke, air and fire near you. Your location stays on this device.</p>
      </HillScene>
      <div className={styles.low}>
      <button type="button" className={styles.action} onClick={useMine} disabled={busy}>
        <Icon name="locate" size={20} /> {busy ? "Finding you…" : "Use my location"}
      </button>
      {message && <p role="alert" className={styles.error}>{message}</p>}

      <div className={styles.search}>
        <label htmlFor="place-search" className={styles.label}>Or search for a town or address</label>
        <div className={styles.inputWrap}>
          <Icon name="search" size={20} className={styles.inputIcon} />
          <input id="place-search" className={styles.input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Kenora, Kamloops, Thunder Bay…" autoComplete="off" />
        </div>
        {results.length > 0 && (
          <ul className="list">
            {results.map((r) => (
              <li key={`${r.lat},${r.lon}`}>
                <button type="button" className="listRow" onClick={() => onChoose({ ...r, lat: Math.round(r.lat * 100) / 100, lon: Math.round(r.lon * 100) / 100 })}>
                  <span className="listIcon"><Icon name="pin" size={20} /></span>
                  <span className="listText"><span className="listTitle">{r.name}</span></span>
                  <Icon name="chevronRight" size={20} className="chevron" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {onCancel ? (
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      ) : (
        <p className="muted">
          Sylvia is not an emergency service and adds to official alerts. By using it you agree to the <a href="/terms">terms</a> and{" "}
          <a href="/privacy">privacy policy</a>.
        </p>
      )}
      </div>
    </div>
  );
}
