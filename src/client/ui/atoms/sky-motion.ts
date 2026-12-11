// Atom-Erweiterung "Himmel in Bewegung" (styles/sky-motion.css): the named parts of an inline sky SVG move with CSS only.
// Clouds, stratus and fog drift, rain and snow fall, stars twinkle, lightning flashes. Purely decorative, no state.
// Phase comes from the wall clock (negative animation-delay), so a full re-render of the screen (every poll) never makes anything jump.
//
// Himmelswechsel (mergeSkyChange): the previous sky is merged INTO the new sky's SVG part by part, instead of fading one picture over another:
//   - sky colour, sun, moon and stars cross-fade;
//   - a cloud that exists in both skies (same place, other colour) stays and only changes colour;
//   - clouds that go drift out with the wind to the right, new clouds drift in from the left;
//   - rain stops from the top: fewer and fewer drops start, the falling ones fall out; new rain starts drop by drop at the top;
//   - snow thins out flake by flake, new snow sets in flake by flake.
// Everything ends within SKY_CHANGE_MS, in phase with the steady state, so the settled re-render afterwards changes nothing visible.
import { skySvg } from './sky';
import { skyId, type SkyKey } from '../domain/catalog';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Height of the sky motif in SVG units (viewBox 0 0 1600 1000). */
const SKY_H = 1000;
/** Rain lines are 72 units long and slant 20 units left per 72 down; a drop falls along that slant. */
const DROP_LEN = 72;
const SLANT = -20 / 72;
/** A drop starts fully above the sky and ends fully below it. */
const DROP_TRAVEL = SKY_H + 2 * DROP_LEN + 16;
/** Length of a Himmelswechsel; matches the transition DURATION (5 s). */
export const SKY_CHANGE_MS = 5000;
const SNOW_PERIOD_S = 16;

/** Cheap deterministic "random" in [0,1). */
const rand = (seed: number, salt: number): number => { const x = Math.sin(seed * 12.9898 + salt * 78.233) * 43758.5453; return x - Math.floor(x); };
/** Stable number for a string (so the same cloud gets the same drift in every sky). */
const hash = (s: string): number => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) % 100_000; };
const mod = (a: number, m: number): number => ((a % m) + m) % m;

/** Seconds already run of a loop of `periodS` at `nowMs`, shifted by `offset` periods. */
const elapsed = (nowMs: number, periodS: number, offset = 0): number => mod(nowMs / 1000 + offset * periodS, periodS);
/**
 * The same for an `alternate` animation (there and back): its cycle is TWO periods long. Taking only one period would put a
 * cloud on its way back at the mirrored spot after a re-render - the jump back and forth.
 */
const elapsedAlternate = (nowMs: number, periodS: number, offset = 0): number => mod(nowMs / 1000 + offset * 2 * periodS, 2 * periodS);
const sec = (s: number): string => `${s.toFixed(3)}s`;

function wrap(el: Element, cls: string): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', cls);
  el.parentNode!.insertBefore(g, el);
  g.appendChild(el);
  return g;
}
const style = (el: Element, vars: Record<string, string>): void => { const s = (el as SVGElement).style; for (const [k, v] of Object.entries(vars)) s.setProperty(k, v); };

type Role = 'in' | 'out';
const roleOf = (el: Element): Role | undefined => (el.closest('[data-sky-role]')?.getAttribute('data-sky-role') as Role | null) ?? undefined;
/** Identity of a cloud / stratus / fog band: its placement. The same cloud in two skies has the same key (only the colour differs). */
const cloudKey = (el: Element): string => `${el.tagName}|${el.getAttribute('transform') ?? ''}|${['x', 'y', 'width', 'height'].map((a) => el.getAttribute(a) ?? '').join(',')}`;

/** Rain: every drop falls on its own loop, so rain can stop and start drop by drop. */
function animateRain(group: Element, nowMs: number, storm: boolean, changeAt: number): void {
  const periodS = (storm ? 0.7 : 1.1) * (DROP_TRAVEL / SKY_H);
  const role = roleOf(group);
  const overlap = group.closest<HTMLElement>('.pa-sky')?.dataset.skyPrecipOverlap === 'true';
  const lines = [...group.querySelectorAll('line')];
  lines.forEach((line, i) => {
    const y1 = Number(line.getAttribute('y1')); const y2 = Number(line.getAttribute('y2'));
    const x1 = Number(line.getAttribute('x1')); const x2 = Number(line.getAttribute('x2'));
    // Move the drop along its slant to just above the sky: its rest position is invisible, the loop carries it through.
    const dy = -(DROP_LEN + 8) - y1;
    const dx = dy * SLANT;
    line.setAttribute('x1', String(x1 + dx)); line.setAttribute('y1', String(y1 + dy));
    line.setAttribute('x2', String(x2 + dx)); line.setAttribute('y2', String(y2 + dy));
    // Phase: where the drop was drawn = how far into its fall it is.
    const e = elapsed(nowMs, periodS, (y1 + DROP_LEN + 8) / DROP_TRAVEL);
    let delay = -e; let count = 'infinite';
    const t0 = (nowMs - changeAt) / 1000; // seconds since the Himmelswechsel began (0 on the change render)
    if (role === 'out') {
      // Stops at a random moment within ~2.8 s: finishes the fall it is in, then never starts again at the top.
      const stopAt = rand(i, 7) * 2.8 - t0;
      count = String(Math.max(0, Math.floor((e + stopAt) / periodS) + 1));
    } else if (role === 'in') {
      // Starts at the top at a random moment, exactly in phase with the steady rain: between 0.8 and 3.5 s after a dry sky
      // (the clouds come first), or over the same 2.8 s in which the old rain thins out, so rain -> storm has no dry pause.
      const startAt = (overlap ? rand(i, 8) * 2.8 : 0.8 + rand(i, 8) * 2.7) - t0;
      delay = Math.ceil((startAt + e) / periodS) * periodS - e;
    }
    style(line, { animation: `pa-drop ${sec(periodS)} linear ${sec(delay)} ${count}`, '--pa-drop-dx': `${DROP_TRAVEL * SLANT}px`, '--pa-drop-dy': `${DROP_TRAVEL}px` });
  });
}

/** Snow: the whole field falls slowly as a seamless loop and sways; a change thins out / sets in flake by flake. */
function animateSnow(inner: Element, nowMs: number, changeAt: number, idx: number): void {
  const role = roleOf(inner);
  const fall = wrap(inner, 'pa-fall');
  const copy = inner.cloneNode(true) as Element;
  copy.setAttribute('transform', `translate(0 ${-SKY_H})`);
  fall.appendChild(copy);
  style(fall, { '--pa-fall-dx': '0px', '--pa-fall-dy': `${SKY_H}px`, 'animation-duration': `${SNOW_PERIOD_S}s`, 'animation-delay': sec(-elapsed(nowMs, SNOW_PERIOD_S, idx * 0.37)) });
  style(wrap(fall, 'pa-sway'), { 'animation-delay': sec(-elapsedAlternate(nowMs, 6, idx * 0.5)) });
  if (!role) return;
  const t0 = (nowMs - changeAt) / 1000;
  for (const flakes of [inner, copy]) {
    [...flakes.querySelectorAll('circle')].forEach((c, i) => {
      const at = (role === 'out' ? rand(i, 9) * 3.6 : 0.6 + rand(i, 10) * 3.4) - t0;
      style(c, { animation: `${role === 'out' ? 'pa-flake-out' : 'pa-flake-in'} 0.9s ease-in-out ${sec(at)} 1 both` });
    });
  }
}

/**
 * Sets one sky SVG in motion. Idempotent (a second call does nothing). `nowMs` = wall clock for the phase.
 * A sky prepared by mergeSkyChange plays its change as well.
 */
export function animateSky(sky: HTMLElement, nowMs: number = Date.now()): void {
  const svg = sky.querySelector('svg');
  if (!svg || sky.dataset.motion === 'on') return;
  sky.dataset.motion = 'on';
  sky.classList.add('pa-sky-motion');
  const changeAt = Number(sky.dataset.skyChangeAt ?? nowMs);
  const storm = [...svg.querySelectorAll('.lightning')].some((l) => roleOf(l) !== 'out');

  // Clouds, stratus bands and fog: slow horizontal drift back and forth; amplitude and period follow the cloud's placement.
  svg.querySelectorAll('.cloud, .stratus, .fog').forEach((el) => {
    const fog = el.classList.contains('fog');
    const seed = hash(cloudKey(el));
    const periodS = (fog ? 40 : 70) + Math.round(rand(seed, 1) * (fog ? 30 : 60));
    const amp = (fog ? 60 : 30) + Math.round(rand(seed, 2) * (fog ? 80 : 50));
    style(wrap(el, 'pa-drift'), { '--pa-drift-x': `${rand(seed, 3) < 0.5 ? -amp : amp}px`, 'animation-duration': `${periodS}s`, 'animation-delay': sec(-elapsedAlternate(nowMs, periodS, rand(seed, 4))) });
  });

  svg.querySelectorAll('.rain').forEach((g) => animateRain(g, nowMs, storm, changeAt));
  svg.querySelectorAll('.snow > g').forEach((inner, i) => animateSnow(inner, nowMs, changeAt, i));

  // Stars twinkle, each at its own pace.
  svg.querySelectorAll('.star').forEach((el, i) => {
    const periodS = 2.5 + rand(i, 5) * 3.5;
    style(el, { 'animation-duration': sec(periodS), 'animation-delay': sec(-elapsedAlternate(nowMs, periodS, rand(i, 6))) });
  });

  // Thunderstorm: the drawn bolt and a flash over the whole sky light up together, now and then.
  if (storm) {
    const periodS = 11;
    svg.querySelectorAll('.lightning').forEach((el) => style(el, { 'animation-delay': sec(-elapsed(nowMs, periodS)) }));
    const flash = document.createElement('div');
    flash.className = 'pa-sky-flash';
    flash.style.setProperty('animation-delay', sec(-elapsed(nowMs, periodS)));
    sky.appendChild(flash);
  }
}

/** Sets every sky inside a screen (stage) in motion. */
export function animateSkies(root: ParentNode, nowMs: number = Date.now()): void {
  root.querySelectorAll<HTMLElement>('.pa-sky').forEach((s) => animateSky(s, nowMs));
}

type Part = 'bg' | 'cloud' | 'precip' | 'lightning';
const partOf = (el: Element): Part => {
  const c = el.getAttribute('class') ?? '';
  if (/\b(cloud|stratus|fog)\b/.test(c)) return 'cloud';
  if (/\b(rain|snow)\b/.test(c)) return 'precip';
  if (/\blightning\b/.test(c)) return 'lightning';
  return 'bg';
};

/**
 * Merges the previous sky `from` into a rendered (not yet animated) sky element showing the new sky, part by part (see top of file).
 * Call animateSky afterwards. Returns false when the skies are the same or the element holds no SVG.
 */
export function mergeSkyChange(sky: HTMLElement, from: SkyKey, nowMs: number = Date.now()): boolean {
  const svg = sky.querySelector('svg');
  if (!svg || sky.dataset.sky === skyId(from) || sky.dataset.motion === 'on') return false;
  const tpl = document.createElement('div');
  tpl.innerHTML = skySvg(from);
  const old = tpl.querySelector('svg');
  if (!old) return false;
  const kids = (s: Element) => [...s.children].filter((c) => c.tagName.toLowerCase() !== 'metadata');
  const oldKids = kids(old); const newKids = kids(svg);
  const pick = (list: Element[], p: Part) => list.filter((e) => partOf(e) === p);
  const g = (cls: string, role?: Role): SVGGElement => { const e = document.createElementNS(SVG_NS, 'g'); e.setAttribute('class', cls); if (role) e.setAttribute('data-sky-role', role); return e; };

  // Bottom: the old sky colour (static), the new colour with sun / moon / stars / bolt fading in over it.
  const bgOld = g('pa-sky-bg-old', 'out'); bgOld.append(...pick(oldKids, 'bg'));
  const bgNew = g('pa-sky-bg-in', 'in'); bgNew.append(...pick(newKids, 'bg'), ...pick(newKids, 'lightning'));
  // Clouds: the same cloud in both skies only changes colour; the others drift out / in.
  const oldKeys = new Set(pick(oldKids, 'cloud').map(cloudKey));
  const newKeys = new Set(pick(newKids, 'cloud').map(cloudKey));
  const cloudsNew = pick(newKids, 'cloud').map((c) => { const w = g(oldKeys.has(cloudKey(c)) ? 'pa-cloud-stay' : 'pa-cloud-in', 'in'); w.append(c); return w; });
  const cloudsOld = pick(oldKids, 'cloud').map((c) => { const w = g(newKeys.has(cloudKey(c)) ? 'pa-cloud-recolour' : 'pa-cloud-out', 'out'); w.append(c); return w; });
  // Top: precipitation, the old one stopping, the new one starting.
  const precipOld = pick(oldKids, 'precip').map((p) => { const w = g('pa-precip-out', 'out'); w.append(p); return w; });
  const precipNew = pick(newKids, 'precip').map((p) => { const w = g('pa-precip-in', 'in'); w.append(p); return w; });

  svg.replaceChildren(...[...svg.children].filter((c) => c.tagName.toLowerCase() === 'metadata'), bgOld, bgNew, ...cloudsNew, ...cloudsOld, ...precipOld, ...precipNew);
  sky.dataset.skyFrom = skyId(from);
  sky.dataset.skyChangeAt = String(nowMs);
  sky.dataset.skyPrecipOverlap = String(precipOld.length > 0 && precipNew.length > 0);
  return true;
}
