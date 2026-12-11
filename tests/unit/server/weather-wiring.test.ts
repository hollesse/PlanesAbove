// @vitest-environment node
// Composition root: with sky.weather auto (live mode) the Wetterlage comes from Open-Meteo, shows up in /api/state and /healthz, and an outage keeps the last one (ADR 0006).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig } from '../../../src/server/config';
import { startService, type Service } from '../../../src/server/app';
import type { Fetch } from '../../../src/server/modules/airspace/adapters/http';

let svc: Service | undefined;
let dir: string;
afterEach(async () => { await svc?.stop(); svc = undefined; fs.rmSync(dir, { recursive: true, force: true }); });
const res = (status: number, body: string) => ({ ok: status < 300, status, headers: { get: () => null }, text: async () => body, arrayBuffer: async () => new ArrayBuffer(0) });
const meteo = fs.readFileSync(new URL('../../fixtures/open-meteo/current-frankfurt.json', import.meta.url), 'utf8');

async function boot(fetchImpl: Fetch, sky = '') {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-weather-'));
  const config = parseConfig(`port: 0\ndataDir: ${path.join(dir, 'data')}\nlocation: { lat: 50.05, lon: 8.57 }\nspeech: { adapter: fake }\n${sky}sources: { route: { enabled: false }, photo: { order: [], fallback: [] } }\n`);
  svc = await startService({ config, clientDir: path.join(dir, 'client'), write: () => {}, timeZone: 'UTC', fetch: fetchImpl });
  const base = `http://127.0.0.1:${svc.port}`;
  const get = async <T>(p: string): Promise<T> => (await (await fetch(base + p)).json()) as T;
  return { state: () => get<{ sky: { weather: string } }>('/api/state'), health: () => get<{ weather?: { source: string; wetterlage: string; lastErrorClass: string | null } }>('/healthz') };
}
const flightsEmpty = (url: string) => (url.includes('adsb') ? res(200, '{"ac":[]}') : undefined);

describe('weather in the composition root', () => {
  it('weather: auto asks Open-Meteo at start and shows its Wetterlage', async () => {
    const urls: string[] = [];
    const { state, health } = await boot(async (url) => { urls.push(url); return flightsEmpty(url) ?? res(200, meteo); });
    expect(urls.filter((u) => u.includes('api.open-meteo.com'))).toHaveLength(1);
    expect((await state()).sky.weather).toBe('light'); // WMO 1 with 28 % cloud cover
    expect((await health()).weather).toMatchObject({ source: 'open-meteo', wetterlage: 'light', lastErrorClass: null });
  });
  it('Open-Meteo down before any success: Klar, the error is visible in /healthz, the service still starts', async () => {
    const { state, health } = await boot(async (url) => flightsEmpty(url) ?? res(503, ''));
    expect((await state()).sky.weather).toBe('clear');
    expect((await health()).weather).toMatchObject({ wetterlage: 'clear', lastErrorClass: 'http-5xx' });
  });
  it('a pinned Wetterlage never asks Open-Meteo', async () => {
    const urls: string[] = [];
    const { state, health } = await boot(async (url) => { urls.push(url); return flightsEmpty(url) ?? res(200, meteo); }, 'sky: { weather: storm }\n');
    expect(urls.some((u) => u.includes('open-meteo'))).toBe(false);
    expect((await state()).sky.weather).toBe('storm');
    expect((await health()).weather).toBeUndefined();
  });
});
