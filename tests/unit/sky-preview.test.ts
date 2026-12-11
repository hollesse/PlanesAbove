import { describe, expect, it } from 'vitest';
import { RUNDGANG, skyPreview } from '../../src/client/app/sky-preview';
import { ALL_SKIES, skyId } from '../../src/client/ui/domain/catalog';

describe('Himmel-Vorschau (?himmel=…)', () => {
  it('no or unknown parameter: no preview, the live sky stays', () => {
    expect(skyPreview('')).toBeUndefined();
    expect(skyPreview('?himmel=bla')).toBeUndefined();
    expect(skyPreview('?himmel=day-hail')).toBeUndefined();
  });
  it('a fixed sky', () => {
    expect(skyPreview('?himmel=dusk-storm')!(0)).toEqual({ time: 'dusk', weather: 'storm' });
  });
  it('rundgang: next sky every 15 s, every Wetterlage and Tageszeit, all real skies, each step a change', () => {
    const p = skyPreview('?himmel=rundgang')!;
    expect(p(0)).toEqual(RUNDGANG[0]);
    expect(p(14_999)).toEqual(RUNDGANG[0]);
    expect(p(15_000)).toEqual(RUNDGANG[1]);
    expect(p(15_000 * RUNDGANG.length)).toEqual(RUNDGANG[0]);
    const ids = new Set(ALL_SKIES.map(skyId));
    RUNDGANG.forEach((k, i) => { expect(ids.has(skyId(k))).toBe(true); expect(skyId(k)).not.toBe(skyId(RUNDGANG[(i + 1) % RUNDGANG.length])); });
    expect(new Set(RUNDGANG.map((k) => k.weather)).size).toBe(7);
    expect(new Set(RUNDGANG.map((k) => k.time)).size).toBe(4);
  });
});
