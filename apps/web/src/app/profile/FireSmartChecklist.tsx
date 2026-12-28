"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { YARD_STEPS } from "@/components/HillArt";
import { CHECKLIST, checklistProgress, FIRESMART_SOURCE, ZONES, type ChecklistItem, type Place } from "@sylvia/core";
import { Icon } from "@/components/Icon";
import { withDevice } from "@/lib/device";
import styles from "./profile.module.css";

const zones = Object.keys(ZONES) as ChecklistItem["zone"][];

/** The ticks, loaded once and saved a moment after the last change. */
export function useChecklist() {
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    withDevice()
      .then((init) => fetch("/api/checklist", init))
      .then((r) => (r.ok ? r.json() : { done: {} }))
      .then((b: { done: Record<string, boolean> }) => {
        setDone(b.done);
        setLoaded(true);
      });
  }, []);

  function toggle(id: string) {
    const next = { ...done, [id]: !done[id] };
    setDone(next);
    setSaved("");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      let home: Place | undefined;
      try {
        home = JSON.parse(localStorage.getItem("sylvia.place") ?? "null") ?? undefined;
      } catch {}
      const res = await fetch("/api/checklist", await withDevice({
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ done: next, home: home && { lat: home.lat, lon: home.lon } }),
      }));
      setSaved(res.ok ? "Saved" : "Couldn't save. Check your connection.");
    }, 600);
  }

  return { done, loaded, saved, toggle };
}

/** The five steps the yard drawing shows, then the full list behind one button. */
export function FireSmartChecklist({ done, loaded, saved, toggle }: ReturnType<typeof useChecklist>) {
  const [open, setOpen] = useState(false);
  const p = checklistProgress(done);
  return (
    <section className={styles.section} aria-label="FireSmart checklist">
      <div>
        {YARD_STEPS.map((s) => (
          <button key={s.id} type="button" className={styles.yardStep} aria-pressed={!!done[s.id]} disabled={!loaded} onClick={() => toggle(s.id)}>
            <span className={styles.yardTick}><Icon name="check" size={16} /></span>
            {s.text}
          </button>
        ))}
      </div>
      <p className={styles.progressText} aria-live="polite">{p.done} of {p.total} done{saved && ` · ${saved}`}</p>
      <button type="button" className={styles.stepsToggle} aria-expanded={open} aria-controls="firesmart-steps" onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the steps" : `Show the ${p.total} steps`}
        <Icon name="chevronDown" size={20} className={styles.stepsChevron} />
      </button>
      <div id="firesmart-steps" className={styles.steps} hidden={!open}>
      {!loaded && <p className="muted">Loading…</p>}
      {/* One collapsed row per zone with its progress; open a zone to see and tick its steps. */}
      {loaded &&
        zones.map((zone) => {
          const items = CHECKLIST.filter((i) => i.zone === zone);
          const zoneDone = items.filter((i) => done[i.id]).length;
          return (
            <details key={zone} className={styles.zone}>
              <summary className={styles.zoneSummary}>
                <span className={styles.zoneName}>{ZONES[zone]}</span>
                <span className={styles.zoneCount} data-complete={zoneDone === items.length}>
                  {zoneDone === items.length ? "All done" : `${zoneDone} of ${items.length} done`}
                </span>
                <Icon name="chevronDown" size={20} className={styles.zoneChevron} />
              </summary>
              <div role="group" aria-label={ZONES[zone]}>
                {items.map((item) => (
                  <div key={item.id} className={styles.check}>
                    <input type="checkbox" id={`chk-${item.id}`} checked={!!done[item.id]} onChange={() => toggle(item.id)} />
                    <label htmlFor={`chk-${item.id}`}>
                      <span className={styles.checkText}>{item.text}</span>
                      <span className={styles.why}>{item.why}</span>
                    </label>
                    {item.link && <Link className={styles.checkLink} href={item.link.href}>{item.link.label}</Link>}
                  </div>
                ))}
              </div>
            </details>
          );
        })}
        <p className={styles.progressNote}>
          Based on <a href={FIRESMART_SOURCE.url} target="_blank" rel="noreferrer">{FIRESMART_SOURCE.name}</a> guidance. Small steps make it much harder for embers to start a fire.
        </p>
      </div>
    </section>
  );
}
