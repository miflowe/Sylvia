"use client";
import { Sheet } from "@/components/Sheet";
import { HeatControl, SmokeControlBlock, FwiKey, type SmokeControl } from "./TimeBar";
import styles from "./map.module.css";

export interface LayerRow {
  id: string;
  label: string;
  swatch: string;
  on: boolean;
  count?: number;
  down?: boolean;
  onToggle: () => void;
}

/** Every layer, sorted into the map's four groups, with its count and its own switch. */
export function LayerSheet({ open, onClose, groups, heat, smoke, fwi }: {
  open: boolean;
  onClose: () => void;
  groups: { name: string; rows: LayerRow[] }[];
  heat: { hours: number; onHours: (h: number) => void };
  smoke?: SmokeControl;
  fwi: boolean;
}) {
  return (
    <Sheet title="What's on the map" open={open} onClose={onClose}>
      {groups.map((g) => (
        <section key={g.name} className={styles.layerGroup} aria-label={`${g.name} layers`}>
          <h3 className={styles.layerTitle}>{g.name}</h3>
          {g.rows.map((r) => (
            <button key={r.id} type="button" role="switch" aria-checked={r.on} className={styles.layerRow} onClick={r.onToggle}>
              <span className={styles.swatch} style={{ background: r.swatch }} aria-hidden="true" />
              <span className={styles.layerName}>{r.label}</span>
              {r.down ? (
                <span className={styles.unavailable}>{r.count ? `${r.count}, may be out of date` : "unavailable"}</span>
              ) : (
                r.count !== undefined && <span className={styles.count}>{r.count}</span>
              )}
              <span className={styles.miniSwitch} aria-hidden="true" />
            </button>
          ))}
          {g.name === "Fire" && <HeatControl hours={heat.hours} onHours={heat.onHours} />}
          {g.name === "Fire" && fwi && <FwiKey />}
          {g.name === "Smoke" && smoke && <SmokeControlBlock smoke={smoke} />}
        </section>
      ))}
    </Sheet>
  );
}
