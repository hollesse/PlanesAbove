import { describe, expect, it } from 'vitest';
import { renderSky } from '../../src/client/ui/atoms/sky';
import { animateSky, mergeSkyChange } from '../../src/client/ui/atoms/sky-motion';
import { ALL_SKIES, skyId, type SkyKey } from '../../src/client/ui/domain/catalog';

const moving = (time: SkyKey['time'], weather: SkyKey['weather'], now = 0) => { const s = renderSky({ time, weather }, { cover: true }); animateSky(s, now); return s; };
const changing = (from: SkyKey, to: SkyKey, now = 0) => { const s = renderSky(to, { cover: true }); expect(mergeSkyChange(s, from, now)).toBe(true); animateSky(s, now); return s; };
const anim = (el: Element) => (el as SVGElement).style.getPropertyValue('animation');
/** Parses "pa-drop 1.276s linear -0.300s infinite" into period, delay and count. */
const drop = (el: Element) => { const [, p, , d, c] = anim(el).split(' '); return { period: parseFloat(p), delay: parseFloat(d), count: c }; };

describe('Himmel in Bewegung (animateSky)', () => {
  it('every one of the 28 skies gets motion without throwing; clouds, stratus and fog drift', () => {
    for (const k of ALL_SKIES) {
      const s = moving(k.time, k.weather);
      expect(s.classList.contains('pa-sky-motion'), skyId(k)).toBe(true);
      for (const el of s.querySelectorAll('.cloud, .stratus, .fog')) expect(el.parentElement?.getAttribute('class'), skyId(k)).toBe('pa-drift');
    }
  });
  it('rain: every drop falls on its own endless loop, from above the sky along its slant', () => {
    const lines = [...moving('day', 'rain').querySelectorAll('.rain line')];
    expect(lines).toHaveLength(80);
    for (const l of lines) {
      expect(Number(l.getAttribute('y2'))).toBeLessThan(0); // rest position is above the sky, the loop carries it through
      expect(drop(l)).toMatchObject({ count: 'infinite' });
      expect(drop(l).delay).toBeLessThanOrEqual(0);
    }
  });
  it('snow falls as a seamless loop and sways', () => {
    const fall = moving('day', 'snow').querySelector<SVGGElement>('.snow .pa-fall')!;
    expect(fall.children).toHaveLength(2);
    expect(fall.children[1].getAttribute('transform')).toBe('translate(0 -1000)');
    expect(fall.parentElement?.getAttribute('class')).toBe('pa-sway');
  });
  it('only a thunderstorm flashes; stars twinkle at night', () => {
    expect(moving('night', 'storm').querySelector('.pa-sky-flash')).toBeTruthy();
    expect(moving('day', 'rain').querySelector('.pa-sky-flash')).toBeNull();
    expect(moving('night', 'clear').querySelector<SVGElement>('.star')!.style.getPropertyValue('animation-delay')).toMatch(/^-\d/);
  });
  it('the phase follows the clock, so a re-render later continues instead of restarting', () => {
    const d = (now: number) => moving('day', 'snow', now).querySelector<SVGGElement>('.pa-fall')!.style.getPropertyValue('animation-delay');
    expect(parseFloat(d(5000))).toBeCloseTo(-5, 3);
    expect(parseFloat(d(16_000 + 5000))).toBeCloseTo(-5, 3);
    const r = (now: number) => drop(moving('day', 'rain', now).querySelectorAll('.rain line')[3]).delay;
    const p = drop(moving('day', 'rain').querySelectorAll('.rain line')[3]).period;
    expect(Math.abs(((r(0) - r(p * 1000)) % p))).toBeCloseTo(0, 2); // one period later: same phase
  });
  it('clouds swing there and back: a re-render one period later is on the way back, not at the mirrored spot (no jump)', () => {
    const g = (now: number) => moving('day', 'light', now).querySelector<SVGGElement>('.pa-drift')!.style;
    const period = parseFloat(g(0).getPropertyValue('animation-duration'));
    const d = (now: number) => -parseFloat(g(now).getPropertyValue('animation-delay'));
    const cyc = (x: number) => ((x % (2 * period)) + 2 * period) % (2 * period);
    expect(cyc(d(10_000) - d(0))).toBeCloseTo(10, 3); // time runs on
    expect(cyc(d(period * 1000 + 10_000) - d(10_000))).toBeCloseTo(period, 3); // one period later: on the way back (not the same phase)
    expect(cyc(d(2 * period * 1000 + 10_000) - d(10_000))).toBeCloseTo(0, 3); // a full there-and-back later: same place
    for (const now of [0, 33_333, 777_777]) expect(d(now)).toBeLessThan(2 * period); // the delay spans the whole there-and-back cycle
  });
  it('the same cloud gets the same drift in every sky (rain and storm share their clouds)', () => {
    const drift = (k: SkyKey) => [...moving(k.time, k.weather).querySelectorAll<SVGGElement>('.pa-drift')].map((g) => g.style.cssText);
    expect(drift({ time: 'day', weather: 'rain' })).toEqual(drift({ time: 'day', weather: 'storm' }));
  });
  it('is idempotent', () => {
    const s = moving('day', 'rain');
    const n = s.querySelectorAll('line').length;
    animateSky(s, 0);
    expect(s.querySelectorAll('line')).toHaveLength(n);
  });
});

describe('Himmelswechsel (mergeSkyChange)', () => {
  it('same sky or an already moving sky: nothing to merge', () => {
    expect(mergeSkyChange(renderSky({ time: 'day', weather: 'rain' }), { time: 'day', weather: 'rain' })).toBe(false);
    expect(mergeSkyChange(moving('day', 'rain'), { time: 'day', weather: 'clear' })).toBe(false);
  });
  it('colour cross-fades: old colour below, new colour (with sun, moon, stars) fades in over it', () => {
    const s = changing({ time: 'day', weather: 'clear' }, { time: 'night', weather: 'clear' });
    expect(s.dataset.skyFrom).toBe('day-clear');
    expect(s.querySelector('.pa-sky-bg-old .sun')).toBeTruthy();
    expect(s.querySelector('.pa-sky-bg-in .moon')).toBeTruthy();
    expect(s.querySelectorAll('.pa-sky-bg-in .star').length).toBeGreaterThan(0);
  });
  it('rain -> storm: the clouds stay where they are and only change colour, no cloud blows away', () => {
    const s = changing({ time: 'day', weather: 'rain' }, { time: 'day', weather: 'storm' });
    expect(s.querySelectorAll('.pa-cloud-recolour')).toHaveLength(18);
    expect(s.querySelectorAll('.pa-cloud-stay')).toHaveLength(18);
    expect(s.querySelectorAll('.pa-cloud-out, .pa-cloud-in')).toHaveLength(0);
    expect(s.querySelector('.pa-sky-flash')).toBeTruthy(); // the new storm flashes
  });
  it('light -> overcast: the light clouds blow out, the overcast clouds blow in', () => {
    const s = changing({ time: 'day', weather: 'light' }, { time: 'day', weather: 'overcast' });
    expect(s.querySelectorAll('.pa-cloud-out')).toHaveLength(6);
    expect(s.querySelectorAll('.pa-cloud-in')).toHaveLength(32);
  });
  it('rain stops from the top: every drop finishes the fall it is in and does not start again, all within 4.5 s', () => {
    const s = changing({ time: 'day', weather: 'rain' }, { time: 'day', weather: 'clear' }, 123_456);
    const drops = [...s.querySelectorAll('.pa-precip-out line')].map(drop);
    expect(drops).toHaveLength(80);
    for (const d of drops) {
      expect(d.count).not.toBe('infinite');
      const endsAt = d.delay + Number(d.count) * d.period; // seconds from now until the drop has left the sky
      expect(endsAt).toBeLessThanOrEqual(2.8 + d.period + 1e-6);
      expect(endsAt).toBeGreaterThanOrEqual(-1e-6);
    }
    expect(new Set(drops.map((d) => d.count)).size).toBeGreaterThan(1); // not all at once: it thins out
  });
  it('rain starts at the top drop by drop, in phase with the steady rain (so the settled re-render does not jump)', () => {
    const now = 777_777;
    const s = changing({ time: 'day', weather: 'clear' }, { time: 'day', weather: 'rain' }, now);
    const starts = [...s.querySelectorAll('.pa-precip-in line')].map(drop);
    const steady = [...moving('day', 'rain', now).querySelectorAll('.rain line')].map(drop);
    starts.forEach((d, i) => {
      expect(d.count).toBe('infinite');
      expect(d.delay).toBeGreaterThanOrEqual(0.8 - 1e-6); // starts later, from the top
      expect(d.delay).toBeLessThanOrEqual(3.5 + d.period + 1e-6); // and is running before the change ends
      // in phase: start delay and steady negative delay differ by whole periods
      const k = (d.delay - steady[i].delay) / d.period;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-3);
    });
  });
  it('rain -> storm has no dry pause: the storm rain sets in while the old rain thins out', () => {
    const s = changing({ time: 'day', weather: 'rain' }, { time: 'day', weather: 'storm' }, 4242);
    const starts = [...s.querySelectorAll('.pa-precip-in line')].map(drop);
    expect(Math.min(...starts.map((d) => d.delay))).toBeLessThan(0.8);
    for (const d of starts) expect(d.delay).toBeLessThanOrEqual(2.8 + d.period + 1e-6);
  });
  it('snow thins out and sets in flake by flake', () => {
    const out = changing({ time: 'day', weather: 'snow' }, { time: 'day', weather: 'light' });
    expect(anim(out.querySelector('.pa-precip-out circle')!)).toMatch(/^pa-flake-out/);
    const inn = changing({ time: 'day', weather: 'light' }, { time: 'day', weather: 'snow' });
    expect(anim(inn.querySelector('.pa-precip-in circle')!)).toMatch(/^pa-flake-in/);
  });
  it('every pair of the 28 skies merges without throwing', { timeout: 60_000 }, () => {
    for (const a of ALL_SKIES) for (const b of ALL_SKIES) if (skyId(a) !== skyId(b)) changing(a, b);
  });
});
