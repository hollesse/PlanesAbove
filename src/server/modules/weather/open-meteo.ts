// WeatherSource adapter for Open-Meteo current conditions (ADR 0006). Keyless, non-commercial, CC BY 4.0: "Weather data by Open-Meteo.com".
import { SourceError } from '../airspace/model';
import { guardedFetch, type Fetch } from '../airspace/adapters/http';
import type { Conditions } from './wetterlage';

/** Port: current conditions at a location. Throws SourceError on any failure. */
export interface WeatherSource {
  readonly name: string;
  current(location: { lat: number; lon: number }): Promise<Conditions>;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Parses `/v1/forecast?current=weather_code,cloud_cover,visibility`. A body without `current` is a source error, missing fields are just absent. */
export function parseOpenMeteoCurrent(body: string): Conditions {
  let json: unknown;
  try { json = JSON.parse(body); } catch { throw new SourceError('parse', 'Open-Meteo: no JSON'); }
  const cur = (json as { current?: Record<string, unknown> } | null)?.current;
  if (!cur || typeof cur !== 'object') throw new SourceError('parse', 'Open-Meteo: no current block');
  return { weatherCode: num(cur.weather_code), cloudCoverPct: num(cur.cloud_cover), visibilityM: num(cur.visibility) };
}

export class OpenMeteoWeatherSource implements WeatherSource {
  readonly name = 'open-meteo';
  constructor(private readonly o: { fetch: Fetch; userAgent: string; timeoutMs: number; baseUrl?: string }) {}

  async current(location: { lat: number; lon: number }): Promise<Conditions> {
    const base = this.o.baseUrl ?? 'https://api.open-meteo.com';
    const url = `${base}/v1/forecast?latitude=${location.lat}&longitude=${location.lon}&current=weather_code,cloud_cover,visibility&timezone=GMT`;
    const res = await guardedFetch(this.o.fetch, url, { headers: { 'user-agent': this.o.userAgent, accept: 'application/json' } }, this.o.timeoutMs);
    return parseOpenMeteoCurrent(await res.text());
  }
}
