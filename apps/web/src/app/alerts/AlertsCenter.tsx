"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { alertFeeds, FEEDS, type FeedStatus, type Place } from "@sylvia/core";
import { AlertBanner, type AlertItem } from "@/components/AlertBanner";
import { Icon } from "@/components/Icon";
import { HillPage } from "@/components/HillPage";
import { useLook } from "@/lib/look";
import { pushSupport, turnOffAlerts, turnOnAlerts, type PushSupport } from "@/lib/alerts";
import { withDevice } from "@/lib/device";
import { ReplayPanel } from "./ReplayPanel";
import hill from "@/components/hill.module.css";
import styles from "./alerts.module.css";

function load<T>(key: string): T | undefined {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : undefined;
  } catch {
    return undefined;
  }
}

const LEVELS = [
  { n: 1, name: "Advisory", text: "Smoke or heat detected nearby. From Sylvia, unverified." },
  { n: 2, name: "Warning", text: "Fire activity close to home, or an official evacuation alert. Be ready to leave." },
  { n: 3, name: "Official order", text: "A government evacuation order for your area, passed on word for word with the agency named." },
] as const;

export function AlertsCenter() {
  const look = useLook();
  const [place, setPlace] = useState<Place | undefined>();
  const [sensitive, setSensitive] = useState(false);
  const [support, setSupport] = useState<PushSupport>("ok");
  const [subscribed, setSubscribed] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[] | undefined>();
  const [feeds, setFeeds] = useState<FeedStatus[] | "failed" | undefined>();
  const [historyFailed, setHistoryFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const res = await fetch("/api/alerts", await withDevice());
    // Keep what was already showing: a failed check is not an empty history.
    setHistoryFailed(!res.ok);
    if (!res.ok) return setAlerts((a) => a ?? []);
    const body = (await res.json()) as { alerts: AlertItem[]; subscribed: boolean };
    setAlerts(body.alerts);
    setSubscribed(body.subscribed);
  }, []);

  useEffect(() => {
    setPlace(load<Place>("sylvia.place"));
    setSensitive(load<boolean>("sylvia.sensitive") ?? false);
    setSupport(pushSupport());
    refresh();
    fetch("/api/feeds")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((b: { feeds: FeedStatus[] }) => setFeeds(b.feeds))
      .catch(() => setFeeds("failed"));
    // Pick up alerts that arrive while the tab is open (new pushes, replay steps).
    const t = setInterval(refresh, 20000);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  async function toggle() {
    setBusy(true);
    setMessage("");
    try {
      if (subscribed) {
        await turnOffAlerts();
        setSubscribed(false);
        setMessage("Alerts are off. I've deleted your stored home area.");
      } else if (place) {
        await turnOnAlerts(place, sensitive);
        setSubscribed(true);
        setMessage("Alerts are on.");
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setMessage("");
    const res = await fetch("/api/push/test", await withDevice({ method: "POST" }));
    setMessage(res.ok ? "Test sent. It should appear in a few seconds." : "The test didn't go through. Try turning alerts off and on again.");
  }

  // Replays are practice, so the status line only looks at real alerts from the last day.
  const latest = alerts?.find((a) => !a.replay);
  const recent = latest?.createdAt && Date.now() - Date.parse(latest.createdAt) < 24 * 3600 * 1000 ? latest : undefined;

  // "No alerts" only means something if the sources behind it are working.
  const needed = alertFeeds(place?.regionCode);
  const known = Array.isArray(feeds) ? feeds : [];
  const missing = known.filter((f) => f.state === "down" && needed.includes(f.id));
  // Only say it's quiet once the alerts, the sources and today's readings have all come back.
  const checked = alerts !== undefined && feeds !== undefined && (!place || !!look.c);
  const sure = Array.isArray(feeds) && needed.every((id) => known.find((f) => f.id === id)?.state === "ok");

  const { mood } = look.outlook;
  const quiet = mood === "calm" && !recent;
  const head = recent
    ? { title: `${recent.title}.`, sub: `Level ${recent.level}${recent.official ? ", official" : ", unverified"}. See the alert below.` }
    : !checked
      ? { title: place ? `Checking near ${place.name}…` : "Checking…", sub: "" }
    : !quiet
      ? { title: look.outlook.title, sub: look.outlook.sub }
      : missing.length || !sure || historyFailed
        ? { title: historyFailed ? "I couldn't load your alerts." : "No alerts in the last day.", sub: missing.length ? "But some checks aren't running, so keep official alerts on." : "I couldn't confirm that every check is running, so keep official alerts on." }
        : { title: place ? `All quiet near ${place.name}.` : "All quiet.", sub: "No Sylvia alerts in the last day." };

  return (
    <HillPage look={look} night={mood !== "smoke"} lit={mood !== "order"} hi={checked && quiet ? "keeping watch" : undefined} title={head.title} sub={head.sub}>
      <section aria-labelledby="alerts-setup" className={styles.group}>
        <h2 id="alerts-setup" className="sectionTitle">Notifications</h2>
        {!place ? (
          <p className="card">
            First, set your home on the <Link href="/">Home</Link> tab.
          </p>
        ) : support === "needs-install" ? (
          <p className="card">On iPhone, add Sylvia to your Home Screen first: tap Share, then &quot;Add to Home Screen&quot;, and open Sylvia from there.</p>
        ) : support === "unsupported" ? (
          <p className="card">This browser can&apos;t receive notifications. Try Chrome, Edge, Firefox or Safari on a recent phone.</p>
        ) : (
          <>
            <ul className="list">
              <li>
                <div className="listRow">
                  <span className="listIcon"><Icon name="bell" size={20} /></span>
                  <span className="listText">
                    <span className="listTitle" id="push-label">Push alerts</span>
                    <span className="listSub">{busy ? "One moment…" : subscribed ? `On for ${place.name}` : "Fire, smoke and official orders"}</span>
                  </span>
                  <button type="button" role="switch" aria-checked={subscribed} aria-labelledby="push-label" className="switch" onClick={toggle} disabled={busy} />
                </div>
              </li>
              {subscribed && (
                <li>
                  <button type="button" className="listRow" onClick={test}>
                    <span className="listIcon"><Icon name="play" size={18} /></span>
                    <span className="listText"><span className="listTitle">Send a test</span></span>
                    <Icon name="chevronRight" size={20} className="chevron" />
                  </button>
                </li>
              )}
            </ul>
            <p className={styles.note}>
              To alert you I store your home area rounded to about 1 km{sensitive ? " and that you're sensitive to smoke" : ""}. Turning alerts off deletes it.
            </p>
          </>
        )}
        {message && <p role="status" className={styles.message}>{message}</p>}
      </section>

      {place && (
        <section aria-labelledby="checks" className={styles.group}>
          <h2 id="checks" className="sectionTitle">What I&apos;m checking</h2>
          <ul className={hill.rows}>
            {needed.map((id) => {
              const f = known.find((x) => x.id === id);
              return (
                <li key={id} className={hill.row}>
                  <span className={hill.rowLabel}>{FEEDS[id].label}</span>
                  <span className={hill.rowValue}>
                    {f?.state === "down" ? (
                      <span className={styles.off}>
                        {f.lastOkAt ? `Last worked ${new Date(f.lastOkAt).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "Not working right now"}
                      </span>
                    ) : f?.state === "ok" ? "Working" : feeds === undefined ? "Checking…" : "Couldn't confirm"}
                  </span>
                </li>
              );
            })}
          </ul>
          {missing.length > 0 && <p className={styles.note}>Alerts that rely on these won&apos;t arrive until they&apos;re back. Follow official alerts for your area.</p>}
        </section>
      )}

      <section aria-labelledby="levels" className={styles.group}>
        <h2 id="levels" className="sectionTitle">What the levels mean</h2>
        <ul className="list">
          {LEVELS.map((l) => (
            <li key={l.n} className="listRow">
              <span className={`${styles.badge} ${styles[`l${l.n}`]}`} aria-hidden="true">{l.n}</span>
              <span className="listText">
                <span className="listTitle">Level {l.n} · {l.name}</span>
                <span className="listSub">{l.text}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className={styles.note}>Sylvia adds to official alerts and never replaces them. Keep Alert Ready and local alerts on.</p>
      </section>

      <ReplayPanel onAlerts={refresh} />

      <section aria-labelledby="history" className={styles.group}>
        <h2 id="history" className="sectionTitle">Alert history</h2>
        {alerts === undefined && <p className="muted">Loading…</p>}
        {historyFailed && <p className="muted">I couldn&apos;t load your alert history. I&apos;ll keep trying.</p>}
        {alerts?.length === 0 && !historyFailed && <p className="card muted">No alerts yet. That&apos;s good news.</p>}
        {alerts?.map((a) => <AlertBanner key={a.id} alert={a} />)}
      </section>
    </HillPage>
  );
}
