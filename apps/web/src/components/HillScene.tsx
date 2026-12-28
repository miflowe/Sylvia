"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { Mood } from "@sylvia/core";
import { getTheme, setTheme } from "@/lib/theme";
import { Icon } from "./Icon";
import hill from "./hill.module.css";
import styles from "./HillScene.module.css";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Sets the mood on <html>, so the scene, the page under it and the tab bar share one palette (app/hill.css). */
export function useHill({ mood, night, snow }: { mood: Mood; night: boolean; snow: boolean }) {
  useBeforePaint(() => {
    const d = document.documentElement.dataset;
    d.mood = mood;
    // Smoke keeps its own night; an official order looks the same at any hour and in any season.
    if (night && mood !== "order") d.night = "";
    else delete d.night;
    if (snow && mood !== "order" && mood !== "smoke") d.snow = "";
    else delete d.snow;
    // The phone's status bar takes the colour of the sky.
    const sky = getComputedStyle(document.documentElement).getPropertyValue("--sky1").trim();
    if (sky) document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => (m.content = sky));
    return () => {
      delete d.mood;
      delete d.night;
      delete d.snow;
      setTheme(getTheme());
    };
  }, [mood, night, snow]);
}

/** A fir with curved tiers, standing on (x, y). */
export function fir([x, y, h]: readonly [number, number, number]): string {
  const w = h * 0.27;
  const n = (v: number) => v.toFixed(1);
  const right = `C${n(x + w * 0.3)} ${n(y - h * 0.78)} ${n(x + w * 0.5)} ${n(y - h * 0.7)} ${n(x + w * 0.7)} ${n(y - h * 0.6)}H${n(x + w * 0.36)}C${n(x + w * 0.6)} ${n(y - h * 0.42)} ${n(x + w * 0.75)} ${n(y - h * 0.36)} ${n(x + w * 0.95)} ${n(y - h * 0.28)}H${n(x + w * 0.45)}C${n(x + w * 0.8)} ${n(y - h * 0.12)} ${n(x + w)} ${n(y - h * 0.08)} ${n(x + w * 1.15)} ${n(y)}`;
  const left = `H${n(x - w * 1.15)}C${n(x - w)} ${n(y - h * 0.08)} ${n(x - w * 0.8)} ${n(y - h * 0.12)} ${n(x - w * 0.45)} ${n(y - h * 0.28)}H${n(x - w * 0.95)}C${n(x - w * 0.75)} ${n(y - h * 0.36)} ${n(x - w * 0.6)} ${n(y - h * 0.42)} ${n(x - w * 0.36)} ${n(y - h * 0.6)}H${n(x - w * 0.7)}C${n(x - w * 0.5)} ${n(y - h * 0.7)} ${n(x - w * 0.3)} ${n(y - h * 0.78)} ${n(x)} ${n(y - h)}Z`;
  return `M${n(x)} ${n(y - h)}${right}${left}`;
}
const FAR = ([[14, 310, 26], [30, 308, 32], [47, 304, 24], [64, 302, 30], [262, 292, 24], [280, 289, 34], [297, 286, 27], [343, 284, 32], [360, 285, 24], [378, 287, 30]] as const).map(fir).join("");
const MID = ([[8, 346, 52], [34, 342, 64], [62, 342, 44], [90, 344, 56], [290, 330, 46], [312, 328, 62], [338, 330, 48], [364, 334, 68], [388, 336, 50]] as const).map(fir).join("");
const NEAR = ([[6, 420, 112], [48, 416, 84], [86, 414, 60], [330, 416, 78], [366, 412, 118], [396, 412, 92]] as const).map(fir).join("");
const STARS = [[40, 190], [92, 226], [150, 196], [215, 212], [262, 186], [360, 200], [118, 250], [334, 150], [180, 60], [300, 90], [60, 110]] as const;

/** Where you are, and the way to change it. */
export function PlaceBar({ name, onChange, right }: { name: string; onChange?: () => void; right?: string }) {
  return (
    <div className={hill.placeBar}>
      {onChange ? (
        <button type="button" className={hill.place} onClick={onChange} aria-label={`${name}. Change place`}>
          <span>{name}</span>
          <Icon name="chevronDown" size={18} />
        </button>
      ) : (
        <span className={hill.place}>{name}</span>
      )}
      {right && <span>{right}</span>}
    </div>
  );
}

/** Sky, sun or moon, mountains and the first hill: the same place behind every tab. */
export function Backdrop({ stars }: { stars: boolean }) {
  return (
    <>
      <defs>
        <linearGradient id="hill-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--sky1)" />
          <stop offset=".75" stopColor="var(--sky2)" />
        </linearGradient>
      </defs>
      <rect y="-400" width="390" height="850" fill="var(--sky1)" />
      <rect width="390" height="446" fill="url(#hill-sky)" />
      {stars && STARS.map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.3" fill="#fff" opacity=".8" />)}
      <circle cx="330" cy="244" r="25" fill="var(--sun)" />
      <path d="M-10 314C30 284 60 246 96 230C112 223 124 238 138 246C160 258 176 222 206 206C224 197 238 222 256 232C290 250 330 264 400 284V446H-10Z" fill="var(--mtn)" />
      <path d="M96 230C112 223 124 238 138 246C128 248 122 242 113 248C104 253 96 244 84 246C80 247 74 246 70 248C79 240 88 234 96 230ZM206 206C224 197 238 222 256 232C246 236 240 228 230 234C220 240 212 227 200 233C192 236 186 230 176 234C186 224 194 212 206 206Z" fill="var(--cap)" />
      <path d="M-10 306C60 274 120 302 184 296C262 288 310 260 400 284V446H-10Z" fill="var(--h1)" />
    </>
  );
}

function HouseOnTheHill({ lit }: { lit?: boolean }) {
  return (
    <>
      <path d={FAR} fill="var(--t1)" />
      <path d="M-10 336C70 310 150 344 230 328C300 314 340 310 400 326V446H-10Z" fill="var(--h2)" />
      <path d={MID} fill="var(--t2)" />
      <path d="M-10 382C60 356 130 350 206 366C280 382 340 378 400 356V446H-10Z" fill="var(--h3)" />
      <path d="M150 368C172 360 236 364 262 377C236 386 172 382 150 368Z" fill="var(--h2)" />
      <path d="M176 336H236V374H176Z" fill="#f0f5ec" />
      <path d="M218 336H236V374H218Z" fill="#b9cabd" />
      <path d="M168 338L198 310H224L244 338ZM222 306H230V324H222ZM222 350H231V374H222Z" fill="var(--g)" />
      <path d="M184 347H196V360H184ZM202 347H212V360H202Z" fill={lit ? "#ffd36b" : "var(--win)"} />
      <path d={NEAR} fill="var(--g)" />
      <path d="M-10 416C60 390 150 402 220 408C290 414 340 404 400 392V447H-10Z" fill="var(--g)" />
    </>
  );
}

/**
 * The illustrated hill behind a screen. `children` sit on the sky. `art` swaps the foreground (the yard, a plant) and
 * `photo` replaces the picture with the person's own. The drawing is decoration: the words say it all.
 */
export function HillScene({ mood, night, lit, wind, art, photo, children }: { mood: Mood; night: boolean; lit?: boolean; wind?: { kmh: number; from: string }; art?: React.ReactNode; photo?: string; children?: React.ReactNode }) {
  if (photo) {
    return (
      <div className={styles.scene}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo} alt="Your photo" className={styles.photo} />
      </div>
    );
  }
  return (
    <div className={styles.scene}>
      <svg className={styles.art} viewBox="0 0 390 446" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <Backdrop stars={night && mood !== "order"} />
        {art ?? <HouseOnTheHill lit={lit} />}
      </svg>
      {mood !== "order" && <DriftingLeaves mood={mood} wind={wind} />}
      <div className={styles.top}>{children}</div>
    </div>
  );
}

const LEAF_COLOURS = ["#1f4a33", "#66904f", "#8fb36f", "#e07a2c", "#e8b931", "#c2410c"];

/** A few leaves carried by the real wind: its speed and side. Still for people who ask for less motion, paused off screen. */
function DriftingLeaves({ mood, wind }: { mood: Mood; wind?: { kmh: number; from: string } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const kmh = wind?.kmh ?? 8;
  const from = wind?.from ?? "W";
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let w = 0;
    let h = 0;
    let ratio = 1;
    const size = () => {
      ratio = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
    };
    size();
    const resized = new ResizeObserver(size);
    resized.observe(canvas);
    const speed = (6 + Math.min(60, kmh) * 1.5) * (from.includes("E") ? -1 : from.includes("W") ? 1 : 0.3);
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const leaves = Array.from({ length: 14 }, () => ({
      x: rnd(0, w), y: rnd(h * 0.36, h * 0.94), s: rnd(6, 11), colour: mood === "smoke" ? "#5a4234" : LEAF_COLOURS[Math.floor(Math.random() * 6)]!, a: rnd(0, 6), v: rnd(0.6, 1.5), f: rnd(1, 3),
    }));
    let raf = 0;
    let last = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (const l of leaves) {
        l.x += speed * l.v * dt;
        l.y += (9 + Math.sin((now / 1000) * l.f + l.s) * 11) * dt;
        l.a += 0.7 * l.v * dt;
        if (l.y > h * 0.96) l.y = h * 0.36;
        if (l.x < -15) l.x = w + 12;
        if (l.x > w + 15) l.x = -12;
        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(l.a);
        ctx.scale(0.35 + 0.65 * Math.abs(Math.cos(l.a * l.f)), 1);
        ctx.fillStyle = l.colour;
        ctx.beginPath();
        ctx.moveTo(0, -l.s);
        ctx.bezierCurveTo(l.s * 0.85, -l.s * 0.5, l.s * 0.7, l.s * 0.55, 0, l.s);
        ctx.bezierCurveTo(-l.s * 0.7, l.s * 0.55, -l.s * 0.85, -l.s * 0.5, 0, -l.s);
        ctx.fill();
        ctx.restore();
      }
    };
    const seen = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf);
      if (e?.isIntersecting) raf = requestAnimationFrame(frame);
    });
    seen.observe(canvas);
    return () => {
      cancelAnimationFrame(raf);
      resized.disconnect();
      seen.disconnect();
    };
  }, [mood, kmh, from]);
  return <canvas ref={ref} className={styles.leaves} aria-hidden="true" />;
}
