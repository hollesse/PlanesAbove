import { describe, expect, it } from 'vitest';
import { renderSky } from '../../src/client/ui/atoms/sky';
import { animateSky } from '../../src/client/ui/atoms/sky-motion';
import { ALL_SKIES, skyId } from '../../src/client/ui/domain/catalog';

const moving = (time: Parameters<typeof renderSky>[0]['time'], weather: Parameters<typeof renderSky>[0]['weather'], now = 0) => { const s = renderSky({ time, weather }, { cover: true }); animateSky(s, now); return s; };

describe('Himmel in Bewegung (animateSky)', () => {
  it('every one of the 28 skies gets motion without throwing; clouds, stratus and fog drift', () => {
    for (const k of ALL_SKIES) {
      const s = moving(k.time, k.weather);
      expect(s.classList.contains('pa-sky-motion'), skyId(k)).toBe(true);
      for (const el of s.querySelectorAll('.cloud, .stratus, .fog')) expect(el.parentElement?.getAttribute('class'), skyId(k)).toBe('pa-drift');
    }
  });
  it('rain and snow fall as a seamless loop: the particles plus a copy one sky height above', () => {
    for (const w of ['rain', 'snow'] as const) {
      const fall = moving('day', w).querySelector<SVGGElement>(`.${w} .pa-fall`)!;
      expect(fall.children).toHaveLength(2);
      expect(fall.children[1].getAttribute('transform')).toMatch(/translate\(-?\d+ -1000\)/);
      expect(fall.style.getPropertyValue('--pa-fall-dy')).toBe('1000px');
    }
    expect(moving('day', 'rain').querySelector<SVGGElement>('.pa-fall')!.style.getPropertyValue('--pa-fall-dx')).toBe('-278px'); // along the slant of the lines
    expect(moving('day', 'snow').querySelector('.pa-sway > .pa-fall')).toBeTruthy();
  });
  it('only a thunderstorm flashes; stars twinkle at night', () => {
    expect(moving('night', 'storm').querySelector('.pa-sky-flash')).toBeTruthy();
    expect(moving('day', 'rain').querySelector('.pa-sky-flash')).toBeNull();
    expect(moving('night', 'clear').querySelector<SVGElement>('.star')!.style.getPropertyValue('animation-delay')).toMatch(/^-\d/);
  });
  it('the phase follows the clock, so a re-render later continues instead of restarting', () => {
    const d = (now: number) => moving('day', 'snow', now).querySelector<SVGGElement>('.pa-fall')!.style.getPropertyValue('animation-delay');
    expect(d(0)).toMatch(/^-?0(\.0+)?s$/);
    expect(d(5000)).toMatch(/^-5(\.0+)?s$/);
    expect(d(16_000 + 5000)).toMatch(/^-5(\.0+)?s$/); // one 16 s period later: same phase
  });
  it('is idempotent', () => {
    const s = moving('day', 'rain');
    const n = s.querySelectorAll('line').length;
    animateSky(s, 0);
    expect(s.querySelectorAll('line')).toHaveLength(n);
  });
});
