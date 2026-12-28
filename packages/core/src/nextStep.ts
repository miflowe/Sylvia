/**
 * One useful thing to do now, chosen by rules from the season, the weather and the readings, not written by AI. It never
 * tells anyone to leave or stay: that is for officials.
 */
import type { Conditions } from "./conditions";
import { FIRESMART_SOURCE } from "./firesmart";

export interface NextStep {
  id: string;
  /** Why this is showing now: "Today" for conditions, otherwise the season. */
  when: "Today" | "This week";
  text: string;
  why: string;
  link?: { label: string; href: string };
  source: { name: string; url: string };
}

export type Season = "winter" | "spring" | "summer" | "fall";

const HEALTH_CANADA = {
  name: "Health Canada",
  url: "https://www.canada.ca/en/health-canada/services/publications/healthy-living/guidance-cleaner-air-spaces-during-wildfire-smoke-events.html",
};
const GET_PREPARED = { name: "Get Prepared, Government of Canada", url: "https://www.getprepared.gc.ca/" };
const BANS = {
  "CA-BC": { name: "BC Wildfire Service fire bans", url: "https://www2.gov.bc.ca/gov/content/safety/wildfire-status/prevention/fire-bans-and-restrictions" },
  "CA-ON": { name: "Ontario outdoor fire restrictions", url: "https://www.ontario.ca/page/outdoor-fire-restrictions" },
} as const;

type SeasonStep = Omit<NextStep, "when">;
const CHECKLIST_LINK = { label: "Open the checklist", href: "/profile" };

/** Winter steps are all indoors, so they still make sense under snow. */
export const SEASON_STEPS: Record<Season, SeasonStep[]> = {
  winter: [
    { id: "go-bag", text: "Pack a grab-and-go bag: medications, ID, chargers, water and warm clothes.", why: "It's much easier now than during fire season.", link: CHECKLIST_LINK, source: GET_PREPARED },
    { id: "furnace-filter", text: "Check your furnace filter, and ask if your system can take a MERV 13.", why: "A better filter keeps more smoke out of your home next summer.", source: HEALTH_CANADA },
    { id: "local-alerts", text: "Find out how your town sends emergency alerts, and sign up.", why: "Official alerts are how you'll hear if you need to leave.", link: CHECKLIST_LINK, source: GET_PREPARED },
    { id: "household-plan", text: "Agree on where your household would meet, and who checks on older relatives or neighbours.", why: "A plan everyone knows saves time when it counts.", source: GET_PREPARED },
    { id: "home-photos", text: "Take photos of each room and keep a copy online.", why: "They help with an insurance claim if anything is damaged.", source: GET_PREPARED },
  ],
  spring: [
    { id: "spring-gutters", text: "Clear needles and leaves from your roof and gutters.", why: "That's where embers most easily start a fire.", link: CHECKLIST_LINK, source: FIRESMART_SOURCE },
    { id: "spring-ring", text: "Swap bark mulch for gravel or pavers in the first 1.5 metres around the house.", why: "It's the most important zone for stopping embers.", link: CHECKLIST_LINK, source: FIRESMART_SOURCE },
    { id: "spring-prune", text: "Prune tree branches up to 2 metres from the ground.", why: "Low branches let a ground fire climb into the trees.", link: CHECKLIST_LINK, source: FIRESMART_SOURCE },
    { id: "spring-plants", text: "Check the plants near your house before you buy new ones.", why: "Some, like junipers and cedar hedges, burn very easily.", link: { label: "Scan a plant", href: "/sprout" }, source: FIRESMART_SOURCE },
  ],
  summer: [
    { id: "summer-lawn", text: "Keep grass under 10 cm, especially near the house.", why: "Short grass slows a fire moving toward your home.", link: CHECKLIST_LINK, source: FIRESMART_SOURCE },
    { id: "summer-deck", text: "Clear anything that burns from on and under your deck.", why: "Embers collect there.", link: CHECKLIST_LINK, source: FIRESMART_SOURCE },
    { id: "summer-room", text: "Pick one room you could keep clean of smoke, and have a spare purifier or furnace filter ready.", why: "Filters can be hard to find once smoke arrives.", source: HEALTH_CANADA },
    { id: "summer-alerts", text: "Check that alerts are on for your home.", why: "You'll hear about nearby heat and smoke sooner.", link: { label: "Open Alerts", href: "/alerts" }, source: FIRESMART_SOURCE },
  ],
  fall: [
    { id: "fall-leaves", text: "Clear dry leaves from within 1.5 metres of your house.", why: "It's the most important zone for stopping embers.", link: CHECKLIST_LINK, source: FIRESMART_SOURCE },
    { id: "fall-gutters", text: "Clean out your gutters once the leaves are down.", why: "Dry debris left there is fuel for next spring.", link: CHECKLIST_LINK, source: FIRESMART_SOURCE },
    { id: "fall-firewood", text: "Stack firewood at least 10 metres from the house.", why: "Woodpiles catch embers and burn hot for a long time.", link: CHECKLIST_LINK, source: FIRESMART_SOURCE },
  ],
};

/** By month, but snow on the ground or a hard freeze means winter whatever the calendar says. */
export function seasonFor(date: Date, weather?: { tempC: number; snowCm?: number }): Season {
  const m = date.getUTCMonth();
  if (m === 11 || m <= 1 || (weather?.snowCm ?? 0) >= 2 || (weather && weather.tempC <= -10)) return "winter";
  return m <= 4 ? "spring" : m <= 7 ? "summer" : "fall";
}

export function nextStep(c: Conditions, sensitive: boolean, now = new Date()): NextStep {
  const aqhi = c.aqhi?.value ?? 0;
  const pm = c.pm25?.median ?? 0;
  if (Math.round(aqhi) >= (sensitive ? 4 : 7) || pm > (sensitive ? 20 : 35.4)) {
    return {
      id: "poor-air",
      when: "Today",
      text: "Keep windows closed and run an air purifier if you have one.",
      why: "The air outside is poorer than usual. Check on anyone nearby who is older, pregnant or has a lung or heart condition.",
      source: HEALTH_CANADA,
    };
  }
  if (c.smoke && (c.smoke.level === "moderate" || c.smoke.level === "heavy")) {
    return {
      id: "smoke-coming",
      when: "Today",
      text: "Set up one room you can keep clean of smoke, and do outdoor jobs before it arrives.",
      why: "Wildfire smoke is in the forecast for your area.",
      source: HEALTH_CANADA,
    };
  }
  const danger = c.fireDanger.level;
  if (danger && !c.fireDanger.lastKnown && (danger === "Very high" || danger === "Extreme")) {
    const bans = c.regionCode === "CA-BC" || c.regionCode === "CA-ON" ? BANS[c.regionCode] : undefined;
    return {
      id: "fire-bans",
      when: "Today",
      text: "Check for fire bans before any campfire, burning or work that could make sparks.",
      why: `Fire danger is ${danger.toLowerCase()} here.`,
      source: bans ?? c.fireDanger.source,
    };
  }
  const steps = SEASON_STEPS[seasonFor(now, c.weather)];
  // A new step each week, and a different starting point for each place.
  const week = Math.floor(now.getTime() / (7 * 24 * 3600 * 1000));
  const place = Math.abs(Math.round(c.at.lat * 10) * 31 + Math.round(c.at.lon * 10));
  return { ...steps[(week + place) % steps.length]!, when: "This week" };
}
