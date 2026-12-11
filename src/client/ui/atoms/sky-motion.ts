// Atom-Erweiterung "Himmel in Bewegung": lets the named parts of an inline sky SVG move with CSS only (styles/sky-motion.css).
// Clouds, stratus and fog drift, rain and snow fall, stars twinkle, lightning flashes. Purely decorative, no state.
// Phase comes from the wall clock (negative animation-delay), so a full re-render of the screen (every poll) never makes anything jump.

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Height of the sky motif in SVG units (viewBox 0 0 1600 1000): one fall period moves the particles by exactly this. */
const SKY_H = 1000;
/** Rain lines slant 20 units left per 72 down; rain falls along that slant. */
const RAIN_DX = -Math.round((20 / 72) * SKY_H);

/** Cheap deterministic "random" in [0,1) per element index, so every render of the same sky looks the same. */
const rand = (i: number, salt: number): number => { const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453; return x - Math.floor(x); };

/** Negative delay that puts an animation of `periodS` seconds at the phase given by `nowMs` (plus a per-element offset). */
const phase = (nowMs: number, periodS: number, offset = 0): string => `-${(((nowMs / 1000) + offset * periodS) % periodS).toFixed(3)}s`;

function wrap(el: Element, cls: string): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', cls);
  el.parentNode!.insertBefore(g, el);
  g.appendChild(el);
  return g;
}

function setAnim(el: Element, vars: Record<string, string>): void {
  const s = (el as SVGElement).style;
  for (const [k, v] of Object.entries(vars)) s.setProperty(k, v);
}

/** A seamless falling loop: the particle group plus a copy one period above, moved together by one period. */
function makeFall(inner: Element, cls: string, dx: number): SVGGElement {
  const fall = wrap(inner, cls);
  const copy = inner.cloneNode(true) as Element;
  copy.setAttribute('transform', `translate(${-dx} ${-SKY_H})`);
  fall.appendChild(copy);
  setAnim(fall, { '--pa-fall-dx': `${dx}px`, '--pa-fall-dy': `${SKY_H}px` });
  return fall;
}

/**
 * Sets one sky SVG in motion. Idempotent (a second call does nothing). `nowMs` = wall clock for the phase.
 * Stormy skies get faster rain and a lightning flash over the whole sky.
 */
export function animateSky(sky: HTMLElement, nowMs: number = Date.now()): void {
  const svg = sky.querySelector('svg');
  if (!svg || sky.dataset.motion === 'on') return;
  sky.dataset.motion = 'on';
  sky.classList.add('pa-sky-motion');
  const storm = svg.querySelector('.lightning') !== null;

  // Clouds, stratus bands and fog: slow horizontal drift back and forth, each with its own amplitude and period.
  svg.querySelectorAll('.cloud, .stratus, .fog').forEach((el, i) => {
    const fog = el.classList.contains('fog');
    const periodS = (fog ? 40 : 70) + Math.round(rand(i, 1) * (fog ? 30 : 60));
    const amp = (fog ? 60 : 30) + Math.round(rand(i, 2) * (fog ? 80 : 50));
    const g = wrap(el, 'pa-drift');
    setAnim(g, { '--pa-drift-x': `${rand(i, 3) < 0.5 ? -amp : amp}px`, 'animation-duration': `${periodS}s`, 'animation-delay': phase(nowMs, periodS, rand(i, 4)) });
  });

  // Rain: falls along the slant of its lines; heavier in a thunderstorm.
  svg.querySelectorAll('.rain > g').forEach((inner, i) => {
    const periodS = storm ? 0.7 : 1.1;
    const fall = makeFall(inner, 'pa-fall', RAIN_DX);
    setAnim(fall, { 'animation-duration': `${periodS}s`, 'animation-delay': phase(nowMs, periodS, i * 0.37) });
  });

  // Snow: falls slowly and sways a little.
  svg.querySelectorAll('.snow > g').forEach((inner, i) => {
    const periodS = 16;
    const fall = makeFall(inner, 'pa-fall', 0);
    setAnim(fall, { 'animation-duration': `${periodS}s`, 'animation-delay': phase(nowMs, periodS, i * 0.37) });
    const sway = wrap(fall, 'pa-sway');
    setAnim(sway, { 'animation-delay': phase(nowMs, 6, i * 0.5) });
  });

  // Stars twinkle, each at its own pace.
  svg.querySelectorAll('.star').forEach((el, i) => {
    const periodS = 2.5 + rand(i, 5) * 3.5;
    setAnim(el, { 'animation-duration': `${periodS.toFixed(2)}s`, 'animation-delay': phase(nowMs, periodS, rand(i, 6)) });
  });

  // Thunderstorm: the drawn bolt and a flash over the whole sky light up together, now and then.
  if (storm) {
    const periodS = 11;
    svg.querySelectorAll('.lightning').forEach((el) => setAnim(el, { 'animation-delay': phase(nowMs, periodS) }));
    const flash = document.createElement('div');
    flash.className = 'pa-sky-flash';
    flash.style.setProperty('animation-delay', phase(nowMs, periodS));
    sky.appendChild(flash);
  }
}

/** Sets every sky inside a screen (stage) in motion. */
export function animateSkies(root: ParentNode, nowMs: number = Date.now()): void {
  root.querySelectorAll<HTMLElement>('.pa-sky').forEach((s) => animateSky(s, nowMs));
}
