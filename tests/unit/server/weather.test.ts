// @vitest-environment node
// Wetterlage (ADR 0006): WMO mapping, Open-Meteo contract (fixture current-frankfurt.json: real response recorded 2026-12-11), WeatherService polling.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { FakeClock } from '../../../src/server/clock';
import { parseConfig } from '../../../src/server/config';
import { silentLogger } from '../../../src/server/logger';
import type { Fetch } from '../../../src/server/modules/airspace/adapters/http';
import { SourceError } from '../../../src/server/modules/airspace/model';
import { OpenMeteoWeatherSource, parseOpenMeteoCurrent, type WeatherSource } from '../../../src/server/modules/weather/open-meteo';
import { WeatherService } from '../../../src/server/modules/weather/weather-service';
import { DEFAULT_WETTERLAGE_THRESHOLDS, toWetterlage, type Conditions } from '../../../src/server/modules/weather/wetterlage';

const fixture = (n: string): string => fs.readFileSync(new URL(`../../fixtures/open-meteo/${n}`, import.meta.url), 'utf8');
const reply = (status: number, body: string): Fetch => async () => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => body, arrayBuffer: async () => new ArrayBuffer(0) });
const HOME = { lat: 50.05, lon: 8.57 };

describe('toWetterlage (WMO code -> Wetterlage)', () => {
  const codes: [number[], string][] = [
    [[95, 96, 99], 'storm'],
    [[71, 72, 73, 74, 75, 76, 77, 85, 86], 'snow'],
    [[51, 52, 53, 54, 55, 56, 57, 61, 62, 63, 64, 65, 66, 67, 80, 81, 82], 'rain'],
    [[45, 48], 'fog'],
    [[0, 1], 'clear'],
    [[2], 'light'],
    [[3], 'overcast'],
  ];
  for (const [list, want] of codes) {
    it.each(list)(`WMO %i without cloud cover -> ${want}`, (weatherCode) => {
      expect(toWetterlage({ weatherCode })).toBe(want);
    });
  }
  it('freezing precipitation is Regen, not Schnee', () => {
    for (const weatherCode of [56, 57, 66, 67]) expect(toWetterlage({ weatherCode, cloudCoverPct: 100 })).toBe('rain');
  });
  it('precipitation and thunder win over cloud cover and visibility', () => {
    expect(toWetterlage({ weatherCode: 95, cloudCoverPct: 5, visibilityM: 200 })).toBe('storm');
    expect(toWetterlage({ weatherCode: 73, cloudCoverPct: 5, visibilityM: 200 })).toBe('snow');
    expect(toWetterlage({ weatherCode: 61, cloudCoverPct: 5, visibilityM: 200 })).toBe('rain');
  });
  it('low visibility without precipitation is Nebel', () => {
    expect(toWetterlage({ weatherCode: 3, cloudCoverPct: 100, visibilityM: 800 })).toBe('fog');
    expect(toWetterlage({ weatherCode: 0, cloudCoverPct: 0, visibilityM: 999 })).toBe('fog');
    expect(toWetterlage({ weatherCode: 0, cloudCoverPct: 0, visibilityM: 1000 })).toBe('clear');
  });
  it('cloud cover refines the plain sky codes (thresholds 20 % / 70 %)', () => {
    expect(toWetterlage({ weatherCode: 1, cloudCoverPct: 28 })).toBe('light');
    expect(toWetterlage({ weatherCode: 3, cloudCoverPct: 19 })).toBe('clear');
    expect(toWetterlage({ weatherCode: 0, cloudCoverPct: 70 })).toBe('light');
    expect(toWetterlage({ weatherCode: 2, cloudCoverPct: 71 })).toBe('overcast');
  });
  it('unknown codes fall back to cloud cover, never an error; nothing at all is Klar', () => {
    expect(toWetterlage({ weatherCode: 42, cloudCoverPct: 90 })).toBe('overcast');
    expect(toWetterlage({ weatherCode: 42 })).toBe('clear');
    expect(toWetterlage({})).toBe('clear');
  });
  it('thresholds are configurable', () => {
    const t = { ...DEFAULT_WETTERLAGE_THRESHOLDS, clearBelowPct: 40, fogBelowM: 2000 };
    expect(toWetterlage({ weatherCode: 1, cloudCoverPct: 28 }, t)).toBe('clear');
    expect(toWetterlage({ weatherCode: 1, cloudCoverPct: 10, visibilityM: 1500 }, t)).toBe('fog');
  });
});

describe('OpenMeteoWeatherSource contract', () => {
  it('requests current weather_code, cloud_cover and visibility for the location with a user agent', async () => {
    let seen: { url?: string; ua?: string } = {};
    const src = new OpenMeteoWeatherSource({ fetch: async (url, init) => { seen = { url, ua: init?.headers?.['user-agent'] }; return reply(200, fixture('current-frankfurt.json'))(url, init); }, userAgent: 'test', timeoutMs: 1000 });
    await src.current(HOME);
    expect(seen).toEqual({ url: 'https://api.open-meteo.com/v1/forecast?latitude=50.05&longitude=8.57&current=weather_code,cloud_cover,visibility&timezone=GMT', ua: 'test' });
  });
  it('parses the recorded response', async () => {
    const c = await new OpenMeteoWeatherSource({ fetch: reply(200, fixture('current-frankfurt.json')), userAgent: 'test', timeoutMs: 1000 }).current(HOME);
    expect(c).toEqual({ weatherCode: 1, cloudCoverPct: 28, visibilityM: 25180 });
    expect(toWetterlage(c)).toBe('light');
  });
  it('missing fields stay absent, a body without current is a parse error', () => {
    expect(parseOpenMeteoCurrent('{"current":{"weather_code":3,"cloud_cover":null}}')).toEqual({ weatherCode: 3, cloudCoverPct: undefined, visibilityM: undefined });
    expect(() => parseOpenMeteoCurrent('{}')).toThrow(SourceError);
    expect(() => parseOpenMeteoCurrent('<html>')).toThrow(SourceError);
  });
  it('HTTP 400 (recorded error body) is a SourceError http-4xx', async () => {
    const src = new OpenMeteoWeatherSource({ fetch: reply(400, fixture('error-400.json')), userAgent: 'test', timeoutMs: 1000 });
    await expect(src.current(HOME)).rejects.toMatchObject({ errorClass: 'http-4xx' });
  });
});

describe('WeatherService', () => {
  const scripted = (answers: (Conditions | SourceError)[]): WeatherSource => ({
    name: 'scripted',
    current: async () => { const a = answers.shift(); if (!a || a instanceof SourceError) throw a ?? new SourceError('unavailable'); return a; },
  });
  const svc = (answers: (Conditions | SourceError)[]) => new WeatherService({ source: scripted(answers), location: HOME, thresholds: DEFAULT_WETTERLAGE_THRESHOLDS, clock: new FakeClock(1000), log: silentLogger });

  it('is Klar before any success', async () => {
    const s = svc([new SourceError('timeout')]);
    expect(s.current()).toBe('clear');
    await s.refresh();
    expect(s.current()).toBe('clear');
    expect(s.status()).toMatchObject({ lastSuccessAt: null, consecutiveFailures: 1, lastErrorClass: 'timeout' });
  });
  it('follows the source and keeps the last good Wetterlage on failure', async () => {
    const s = svc([{ weatherCode: 61 }, new SourceError('http-5xx'), new SourceError('network'), { weatherCode: 3, cloudCoverPct: 95 }]);
    await s.refresh();
    expect(s.current()).toBe('rain');
    await s.refresh();
    await s.refresh();
    expect(s.current()).toBe('rain');
    expect(s.status()).toMatchObject({ consecutiveFailures: 2, lastErrorClass: 'network', lastSuccessAt: 1000 });
    await s.refresh();
    expect(s.current()).toBe('overcast');
    expect(s.status()).toMatchObject({ consecutiveFailures: 0, lastErrorClass: null, conditions: { weatherCode: 3, cloudCoverPct: 95 } });
  });
});

describe('config sky.weather', () => {
  const HOME_YAML = 'location: { lat: 50.05, lon: 8.57 }\n';
  it('defaults to auto with the ADR 0006 thresholds and a 15 min poll', () => {
    expect(parseConfig(HOME_YAML).sky).toMatchObject({ weather: 'auto', weatherSource: { pollMinutes: 15, timeoutMs: 5000, fogBelowM: 1000, clearBelowPct: 20, overcastAbovePct: 70 } });
  });
  it('a pinned Wetterlage stays possible, nested defaults survive a partial block', () => {
    expect(parseConfig(HOME_YAML + 'sky: { weather: snow }').sky).toMatchObject({ time: 'auto', weather: 'snow', weatherSource: { pollMinutes: 15 }, sun: { nightBelowDeg: -6 } });
    expect(parseConfig(HOME_YAML + 'sky: { weatherSource: { pollMinutes: 10 } }').sky.weatherSource).toMatchObject({ pollMinutes: 10, fogBelowM: 1000 });
  });
});
