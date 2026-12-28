import { fir } from "./HillScene";

/** The five yard steps the drawing can show, by FireSmart checklist id. */
export const YARD_STEPS = [
  { id: "gutters-clear", text: "Clear leaves off the roof and gutters" },
  { id: "noncombustible-ring", text: "Swap bark mulch for gravel by the walls" },
  { id: "no-plants-touching", text: "Move shrubs away from the siding" },
  { id: "firewood-far", text: "Stack firewood 10 m from the house" },
  { id: "branches-pruned", text: "Prune low branches to 2 m" },
] as const;

const SIDE_TREES = ([[340, 350, 64], [362, 356, 84], [386, 352, 62]] as const).map(fir).join("");
const LEAF = ["#e07a2c", "#c2410c", "#e8b931"];

function Woodpile({ x, y }: { x: number; y: number }) {
  return [4, 3, 2].flatMap((n, j) => Array.from({ length: n }, (_, i) => <circle key={`${j}${i}`} cx={x + i * 13 + j * 6.5} cy={y - j * 11} r="6.4" fill="#c58a4f" stroke="#6b4426" strokeWidth="2.4" />));
}

/** The home yard. Each finished step changes the drawing, so progress is something you can see. */
export function YardArt({ done }: { done: Record<string, boolean> }) {
  const ring = done["noncombustible-ring"];
  return (
    <>
      <path d="M-10 322C70 296 250 312 400 298V446H-10Z" fill="var(--h2)" />
      <path d={SIDE_TREES} fill="var(--t2)" />
      <path d="M-10 372C90 350 280 362 400 350V446H-10Z" fill="var(--h3)" />
      {done["branches-pruned"] ? (
        <>
          <path d="M45 408V360H51V408Z" fill="#6b4426" />
          <path d={fir([48, 372, 114])} fill="var(--g)" />
        </>
      ) : (
        <path d={fir([48, 408, 150])} fill="var(--g)" />
      )}
      <path d="M88 398C100 384 292 384 306 398C292 418 100 418 88 398Z" fill={ring ? "#cfd4d0" : "#7d4f2c"} />
      {ring && Array.from({ length: 26 }, (_, i) => <circle key={i} cx={102 + i * 7.6} cy={404 + (i % 3) * 3} r="2" fill="#98a19b" />)}
      <path d="M108 296H286V396H108Z" fill="#f4f7ef" />
      <path d="M240 296H286V396H240Z" fill="#c3d1c5" />
      <path d="M92 300L146 240H250L302 300Z" fill="#24463a" />
      <path d="M250 240L302 300H286L240 246Z" fill="#17322a" />
      <path d="M226 222H246V262H226Z" fill="#8a5a3c" />
      <path d="M90 298H304V305H90Z" fill="#dfe6de" />
      <path d="M196 336H226V396H196Z" fill="#c2410c" />
      <circle cx="220" cy="368" r="2.5" fill="#ffd36b" />
      {[124, 158].map((x) => (
        <g key={x}>
          <path d={`M${x} 326H${x + 24}V354H${x}Z`} fill="#ffd36b" />
          <path d={`M${x + 12} 326V354M${x} 340H${x + 24}`} stroke="#f4f7ef" strokeWidth="3" />
        </g>
      ))}
      {!done["gutters-clear"] &&
        Array.from({ length: 20 }, (_, i) => (
          <ellipse key={i} cx={98 + i * 10.4} cy={294 - ((i * 7) % 9)} rx="7" ry="4" transform={`rotate(${((i * 47) % 90) - 45} ${98 + i * 10.4} 294)`} fill={LEAF[i % 3]} />
        ))}
      <g transform={done["no-plants-touching"] ? "translate(-84 26)" : undefined}>
        <circle cx="112" cy="376" r="17" fill="#4d8a45" />
        <circle cx="130" cy="382" r="15" fill="#3f7a3a" />
        <circle cx="98" cy="386" r="13" fill="#3f7a3a" />
      </g>
      {done["firewood-far"] ? <Woodpile x={338} y={414} /> : <Woodpile x={252} y={394} />}
      <path d="M-10 432C90 420 270 436 400 424V447H-10Z" fill="var(--g)" />
    </>
  );
}

// A fixed "random" plant, so the server and the browser draw the same one.
const PLANT = (() => {
  let seed = 11;
  const r = (a: number, b: number) => {
    seed = (seed * 16807) % 2147483647;
    return a + (seed / 2147483647) * (b - a);
  };
  const f = (v: number) => Number(v.toFixed(1));
  const stems: { d: string; thick: boolean }[] = [];
  const flowers: { x: number; y: number; a: number; light: boolean }[] = [];
  for (let i = 0; i < 46; i++) {
    const a = r(-1.12, 1.12);
    const len = r(90, 176) * (1 - Math.abs(a) * 0.18);
    const [x, y, mx, my] = [195 + Math.sin(a) * len, 424 - Math.cos(a) * len, 195 + Math.sin(a * 0.45) * len * 0.6, 424 - Math.cos(a * 0.45) * len * 0.62];
    stems.push({ d: `M195 424Q${f(mx)} ${f(my)} ${f(x)} ${f(y)}`, thick: i % 3 === 0 });
    for (let k = 0; k < 4; k++) {
      const u = r(0.55, 1);
      const v = 1 - u;
      flowers.push({ x: f(v * v * 195 + 2 * v * u * mx + u * u * x + r(-4, 4)), y: f(v * v * 424 + 2 * v * u * my + u * u * y), a: f(r(-50, 50)), light: k % 2 === 0 });
    }
  }
  return { stems, flowers };
})();
const PLANT_TREES = ([[20, 330, 60], [48, 326, 44], [344, 322, 52], [372, 326, 70]] as const).map(fir).join("");

/** A yellow-flowered shrub in a camera frame. */
export function PlantArt() {
  return (
    <>
      <path d={PLANT_TREES} fill="var(--t1)" />
      <path d="M-10 356C70 330 250 344 400 330V446H-10Z" fill="var(--h2)" />
      <path d="M-10 398C80 380 280 388 400 376V446H-10Z" fill="var(--h3)" />
      <ellipse cx="195" cy="426" rx="92" ry="10" fill="var(--g)" opacity=".5" />
      <g fill="none" strokeLinecap="round">
        {PLANT.stems.map((s, i) => <path key={i} d={s.d} stroke={s.thick ? "#2b5c2f" : "#3f7a3a"} strokeWidth={s.thick ? 3.6 : 2.6} />)}
      </g>
      {PLANT.flowers.map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx="5.4" ry="4" transform={`rotate(${p.a} ${p.x} ${p.y})`} fill={p.light ? "#ffdc5e" : "#f4c430"} />)}
      <path d="M76 268V240H104M286 240H314V268M314 404V432H286M104 432H76V404" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <path d="M-10 436C90 424 270 440 400 428V447H-10Z" fill="var(--g)" />
    </>
  );
}
