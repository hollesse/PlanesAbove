// Himmel-Vorschau (nur zum Ansehen auf dem iPad): ein URL-Parameter ersetzt den Himmel, den der Dienst liefert. Nichts wird gespeichert.
//   ?himmel=dusk-storm   fester Himmel (Tageszeit-Wetterlage, wie in Storybook)
//   ?himmel=rundgang     wechselt alle `stepSeconds` zum naechsten Himmel der Runde, jeder Wechsel blendet ueber
import { SKY_TIMES, SKY_WEATHERS, type SkyKey, type SkyTime, type SkyWeather } from '../ui/domain/catalog';

/** The tour: every Wetterlage, the Tageszeiten in between, so both kinds of change are shown. */
export const RUNDGANG: readonly SkyKey[] = [
  { time: 'day', weather: 'clear' }, { time: 'day', weather: 'light' }, { time: 'day', weather: 'overcast' }, { time: 'day', weather: 'rain' },
  { time: 'day', weather: 'storm' }, { time: 'day', weather: 'snow' }, { time: 'day', weather: 'fog' }, { time: 'dusk', weather: 'fog' },
  { time: 'dusk', weather: 'light' }, { time: 'dusk', weather: 'rain' }, { time: 'night', weather: 'rain' }, { time: 'night', weather: 'clear' },
  { time: 'night', weather: 'snow' }, { time: 'night', weather: 'storm' }, { time: 'dawn', weather: 'overcast' }, { time: 'dawn', weather: 'light' },
];

const TIMES = SKY_TIMES.map((t) => t.id) as string[];
const WEATHERS = SKY_WEATHERS.map((w) => w.id) as string[];

/** Parses `?himmel=…`. Unknown values give no preview (the live sky stays). */
export function skyPreview(search: string, stepSeconds = 15): ((nowMs: number) => SkyKey) | undefined {
  const v = new URLSearchParams(search).get('himmel');
  if (!v) return undefined;
  if (v === 'rundgang') return (nowMs) => RUNDGANG[Math.floor(nowMs / (stepSeconds * 1000)) % RUNDGANG.length];
  const [time, weather] = v.split('-');
  if (!TIMES.includes(time) || !WEATHERS.includes(weather)) return undefined;
  const key = { time: time as SkyTime, weather: weather as SkyWeather };
  return () => key;
}
