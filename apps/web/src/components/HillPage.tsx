"use client";
import Link from "next/link";
import type { Look } from "@/lib/look";
import { HillScene, PlaceBar, useHill } from "./HillScene";
import { Icon } from "./Icon";
import hill from "./hill.module.css";

/** A tab in the hillside look: a sentence on the sky, and everything else on the ground below. */
export function HillPage({ look, night, hi, title, sub, art, photo, lit, children }: {
  look: Look;
  /** Forces the night palette (Alerts keeps watch at night). */
  night?: boolean;
  hi?: string;
  title: string;
  sub?: string;
  art?: React.ReactNode;
  photo?: string;
  lit?: boolean;
  children: React.ReactNode;
}) {
  const { mood } = look.outlook;
  const dark = night || look.outlook.night;
  useHill({ mood, night: dark, snow: look.snow });
  return (
    <div className={hill.page}>
      <HillScene mood={mood} night={dark} lit={lit} wind={look.wind} art={art} photo={photo}>
        {look.place && <PlaceBar name={look.place.name} right={look.c?.weather && `${look.c.weather.tempC}°`} />}
        {hi && <p className={hill.hi}>{hi}</p>}
        <h1 className={hill.title}>{title}</h1>
        {sub && <p className={hill.sub}>{sub}</p>}
      </HillScene>
      <div className={hill.low}>
        {photo && <h1 className="sr-only">{title}</h1>}
        {mood === "order" && <OrderStrip />}
        {children}
      </div>
    </div>
  );
}

export function OrderStrip() {
  return (
    <Link href="/" className={hill.orderStrip}>
      Evacuation order for your area
      <Icon name="chevronRight" size={20} />
    </Link>
  );
}
