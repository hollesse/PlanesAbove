// Composition root + HTTP surface of the home-server service (ADR 0004). Everything is passed in explicitly (ADR 0007).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { FakeClock, SystemClock, type Scheduler } from './clock';
import { flightMaxAgeMs, userAgentHasContact, type Config } from './config';
import { openDatabase } from './db';
import { evaluateHealth } from './health';
import { createLogger, type Logger } from './logger';
import { loadScenario, ScenarioDriver, ScenarioFlightSource, ScenarioPhotoSource, ScenarioRouteSource } from './mock/scenario';
import { AdsbLolFlightSource } from './modules/airspace/adapters/adsb-lol';
import { AdsbFiFlightSource } from './modules/airspace/adapters/adsb-fi';
import { DailyRequestBudget } from './modules/airspace/flight-source-budget';
import { buildFlightSourceChain, type FlightSourceChain } from './modules/airspace/flight-source-chain';
import type { Fetch } from './modules/airspace/adapters/http';
import { HexdbBackoff } from './modules/airspace/adapters/hexdb-backoff';
import { buildAircraftTypeSource } from './modules/airspace/adapters/hexdb-aircraft-type-source';
import { AircraftTypeResolver } from './modules/airspace/aircraft-type';
import { HexdbRouteSource } from './modules/airspace/adapters/hexdb-route-source';
import { AdsbdbRouteSource } from './modules/airspace/adapters/adsbdb-route-source';
import { FlightAwareRouteSource } from './modules/airspace/adapters/flightaware-route-source';
import { FlightAwareCallLog } from './modules/airspace/flightaware-call-log';
import { VrsRouteSource } from './modules/airspace/adapters/vrs-route-source';
import type { FlightSource, RouteSource } from './modules/airspace/model';
import { PlanespottersPhotoSource } from './modules/airspace/adapters/planespotters-photo-source';
import { CommonsPhotoSource } from './modules/airspace/adapters/commons-photo-source';
import type { PhotoSource } from './modules/airspace/photo-source';
import { PhotoSourceChain } from './modules/airspace/photo-source-chain';
import { PhotoService } from './modules/airspace/photo-service';
import { RouteService } from './modules/airspace/route-service';
import { defaultTables } from './modules/airspace/typeclass';
import { SightingRepository, knownAircraft } from './modules/sighting-log/repository';
import { handleStatsRequest } from './modules/sighting-log/stats-api';
import { AudioService } from './modules/sky-scene/audio-service';
import { FakeSpeechSynthesizer } from './modules/sky-scene/fake-speech';
import { buildSpeechSetup, type SpeechSetup } from './modules/sky-scene/speech-setup';
import { SkyService } from './modules/sky-scene/sky-service';
import { OpenMeteoWeatherSource } from './modules/weather/open-meteo';
import { WeatherService } from './modules/weather/weather-service';

export interface ServiceOptions {
  config: Config;
  /** Directory with index.html + app.js + app.css (default: ./dist/client). */
  clientDir?: string;
  /** Test seam: replaces global fetch for live adapters. */
  fetch?: Fetch;
  /** Logging sink (default stdout). */
  write?: (line: string) => void;
  timeZone?: string;
  /** Environment for secrets (default process.env); FLIGHTAWARE_API_KEY and GIT_SHA are read only from here, never from config (ADR 0007/0018). */
  env?: Record<string, string | undefined>;
}

export interface Service { port: number; stop(): Promise<void> }

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };

export async function startService(o: ServiceOptions): Promise<Service> {
  const { config } = o;
  const mock = config.mode === 'mock';
  const clientDir = path.resolve(o.clientDir ?? 'dist/client');
  const buildIdFile = path.join(clientDir, 'build-id.txt');
  const buildId = fs.existsSync(buildIdFile) ? fs.readFileSync(buildIdFile, 'utf8').trim() : 'dev';
  // Deployed commit (CI build-arg -> image ENV GIT_SHA); separate from buildId, which only tracks client assets and drives the iPad reload (ADR 0008).
  const commit = (o.env ?? process.env).GIT_SHA?.trim() || 'dev';

  // Clock: fake and manually advanced in mock mode (ADR 0004), system clock otherwise.
  let fake: FakeClock | undefined;
  let scheduler: Scheduler;
  let driver: ScenarioDriver | undefined;
  if (mock) {
    const scenario = loadScenario(path.resolve(config.scenario as string));
    fake = new FakeClock(Date.parse(scenario.startTime));
    scheduler = fake;
    driver = new ScenarioDriver(scenario, fake, fake.now());
  } else scheduler = new SystemClock();
  const clock = scheduler;
  const bootAt = clock.now();
  const log: Logger = createLogger(clock, config.logLevel, o.write);

  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = openDatabase(path.join(config.dataDir, 'planesabove.db'));
  const sightings = new SightingRepository(db, config.sightings.visitGapMinutes * 60_000, { lat: config.location.lat, lon: config.location.lon, radiusKm: config.radiusKm, place: config.place });

  const fetchFn: Fetch = o.fetch ?? ((url, init) => fetch(url, init));
  const ua = config.sources.userAgent;
  let flight: FlightSource;
  let flightChain: FlightSourceChain | undefined;
  let lolBudget: DailyRequestBudget | undefined;
  const hexdbBackoff = new HexdbBackoff(); // one 429 window for hexdb routes and hexdb type lookups (same host)
  let routeSources: RouteSource[];
  let stopSnapshot: (() => void) | undefined;
  let flightaware: FlightAwareRouteSource | undefined;
  let setup: SpeechSetup;
  if (driver) {
    flight = new ScenarioFlightSource(driver);
    routeSources = [new ScenarioRouteSource(driver)];
    setup = { synth: new FakeSpeechSynthesizer(() => (driver as ScenarioDriver).current().tts), voice: config.speech.voice };
  } else {
    const fo = { fetch: fetchFn, userAgent: ua, timeoutMs: config.sources.flight.timeoutMs };
    lolBudget = new DailyRequestBudget({ db, clock, source: 'adsb-lol', cap: config.sources.flight.adsbLol.dailyRequestCap });
    flightChain = buildFlightSourceChain(config.sources.flight.order, { 'adsb-fi': new AdsbFiFlightSource(fo), 'adsb-lol': new AdsbLolFlightSource({ ...fo, budget: lolBudget }) }, { clock, log });
    lolBudget.onExhausted = (ms) => flightChain?.blockFor('adsb-lol', ms, 'blocked');
    lolBudget.checkExhausted();
    flight = flightChain;
    routeSources = [];
    for (const name of config.sources.route.order) {
      if (name === 'flightaware') {
        const apiKey = (o.env ?? process.env).FLIGHTAWARE_API_KEY;
        if (!apiKey) { log.warn('flightaware is in sources.route.order but FLIGHTAWARE_API_KEY is not set: FlightAware disabled'); continue; }
        const f = config.sources.route.flightaware;
        flightaware = new FlightAwareRouteSource({ fetch: fetchFn, apiKey, clock: scheduler, log, calls: new FlightAwareCallLog(db), ...f });
        routeSources.push(flightaware);
      } else if (name === 'hexdb') {
        const r = config.sources.route.hexdb;
        routeSources.push(new HexdbRouteSource({ fetch: fetchFn, userAgent: ua, timeoutMs: r.timeoutMs, backoffMs: r.backoffMinutes * 60_000, clock, log, backoff: hexdbBackoff }));
      } else if (name === 'adsbdb') {
        const r = config.sources.route.adsbdb;
        routeSources.push(new AdsbdbRouteSource({ fetch: fetchFn, userAgent: ua, timeoutMs: r.timeoutMs, backoffMs: r.backoffMinutes * 60_000, clock, log }));
      } else {
        const vrs = new VrsRouteSource({ fetch: fetchFn, dataDir: config.dataDir, userAgent: ua, timeoutMs: config.sources.route.timeoutMs, clock: scheduler, log, refreshMs: config.sources.route.snapshotRefreshHours * 3_600_000 });
        routeSources.push(vrs);
        if (config.sources.route.enabled) stopSnapshot = vrs.start();
      }
    }
    setup = buildSpeechSetup({ config, env: o.env ?? process.env, fetch: fetchFn, db, clock: scheduler, log, timeZone: o.timeZone });
  }
  const noRoutes: RouteSource = { name: 'none', lookup: async () => null };
  const routes = new RouteService(config.sources.route.enabled ? routeSources : [noRoutes], clock, { ttlMs: config.sources.route.cacheTtlHours * 3_600_000, negativeTtlMs: config.sources.route.negativeTtlMinutes * 60_000, compareAll: config.sources.route.compareAll, airports: defaultTables().airports, plausibility: config.sources.route.plausibility, log });
  const audio = new AudioService(setup.synth, { voice: setup.voice, fallback: setup.fallback, budget: setup.budget, render: mock ? 'lazy' : config.speech.render, partGapMs: config.speech.partGapMs, cacheDir: path.join(config.dataDir, 'audio'), log });
  const tables = defaultTables();
  // hexdb type cross-check: off in mock mode (no network) and when disabled; the override table always applies.
  const hx = config.sources.aircraftType.hexdb;
  const typeSource = buildAircraftTypeSource({ mock, enabled: hx.enabled, fetch: fetchFn, userAgent: ua, timeoutMs: hx.timeoutMs, backoffMs: config.sources.route.hexdb.backoffMinutes * 60_000, clock, log, backoff: hexdbBackoff });
  const types = new AircraftTypeResolver({ overrides: tables.typeOverrides ?? {}, source: typeSource, clock, log, ttlMs: hx.cacheTtlHours * 3_600_000 });
  // Aircraft photos (ADR 0029): metadata only, memory cache. Mock mode has no network: the scenario's `photos` table is the only source there (unless a fetch seam is injected).
  const pc = config.sources.photo;
  const mkPhotoSource = (name: (typeof pc.order)[number]): PhotoSource => {
    const po = { fetch: fetchFn, userAgent: ua, timeoutMs: pc.timeoutMs };
    return name === 'planespotters' ? new PlanespottersPhotoSource(po) : new CommonsPhotoSource(po);
  };
  const photoSources: PhotoSource[] = mock && !o.fetch ? (driver ? [new ScenarioPhotoSource(driver)] : []) : pc.order.map(mkPhotoSource);
  const fallbackSources: PhotoSource[] = mock && !o.fetch ? [] : pc.fallback.map(mkPhotoSource);
  if ((photoSources.length || fallbackSources.length) && !userAgentHasContact(ua)) log.warn('sources.userAgent has no contact (e-mail or URL) but photo sources are active: Planespotters expects a descriptive User-Agent with contact, set it in config.yaml', { userAgent: ua });
  const photos = new PhotoService(new PhotoSourceChain(photoSources, { clock, log, maxPhotos: pc.maxPhotos, backoffMs: pc.backoffMinutes * 60_000, fallback: fallbackSources }), { clock, ttlMs: pc.cacheTtlHours * 3_600_000 });
  // Reference photo for the livery editor (ADR 0033 §2, amended): Wikimedia Commons only - Planespotters' 280 px is too small to redraw from, so neither `order` nor `fallback` applies.
  const refSources: PhotoSource[] = mock && !o.fetch ? (driver ? [new ScenarioPhotoSource(driver)] : []) : [mkPhotoSource('commons')];
  const refPhotos = new PhotoService(new PhotoSourceChain(refSources, { clock, log, maxPhotos: pc.maxPhotos, backoffMs: pc.backoffMinutes * 60_000 }), { clock, ttlMs: pc.cacheTtlHours * 3_600_000 });
  // Wetterlage (ADR 0006): Open-Meteo only in live mode with weather: auto; mock mode has no network, auto means Klar there.
  const ws = config.sky.weatherSource;
  const weather = !mock && config.sky.weather === 'auto'
    ? new WeatherService({ source: new OpenMeteoWeatherSource({ fetch: fetchFn, userAgent: ua, timeoutMs: ws.timeoutMs }), location: config.location, thresholds: ws, clock, log })
    : undefined;
  const sky = new SkyService({ config, clock, log, flight, routes, tables, types, sightings, audio, buildId, timeZone: o.timeZone, weather });

  const stopFlightAwareSync = config.sources.route.enabled ? await flightaware?.start() : undefined; // usage sync before the first paid lookup (ADR 0018)

  let lastClientPollAt: number | null = null;
  const pollMs = config.pollIntervalSeconds * 1000;
  const dbWritable = (): boolean => { try { db.prepare('CREATE TABLE IF NOT EXISTS _health (x INTEGER)').run(); db.prepare('DELETE FROM _health').run(); db.prepare('INSERT INTO _health VALUES (1)').run(); return true; } catch { return false; } };

  const json = (res: http.ServerResponse, status: number, body: unknown): void => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body)); };
  const readBody = (req: http.IncomingMessage): Promise<string> => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });

  const serveStatic = (urlPath: string, res: http.ServerResponse): void => {
    const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
    const file = path.resolve(clientDir, rel);
    if (!file.startsWith(clientDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    try {
      if (req.method === 'GET' && url.pathname === '/api/state') { lastClientPollAt = clock.now(); return json(res, 200, sky.state()); }
      if (req.method === 'GET' && url.pathname === '/api/photos/reference') {
        // Only for hexes in `sightings` (asked via sighting-log's knownAircraft, ADR 0007); the stored registration is the only one used, so a `registration` parameter cannot steer the Commons search.
        const hex = url.searchParams.get('icao24') ?? '';
        if (!/^[0-9a-fA-F]{6}$/.test(hex)) return json(res, 400, { error: 'icao24 must be 6 hex characters' });
        const known = knownAircraft(db, hex);
        if (!known) return json(res, 404, { error: 'hex never sighted' });
        if (!known.registration) return json(res, 200, { photos: [], status: 'none' });
        const r = await refPhotos.get({ icao24: hex.toLowerCase(), registration: known.registration });
        return json(res, 200, { photos: r.photos, status: r.status });
      }
      const photoMatch = /^\/api\/photos\/([0-9a-fA-F]{6})$/.exec(url.pathname);
      if (req.method === 'GET' && photoMatch) {
        // Only for a plane of the current Auswahl; the answer is JSON metadata, the iPad loads the images itself (ADR 0029).
        const plane = sky.state().planes.find((p) => p.icao24.toLowerCase() === photoMatch[1].toLowerCase());
        if (!plane) return json(res, 404, { error: 'not in the current selection' });
        const r = await photos.get({ icao24: plane.icao24, registration: plane.flight.registration || undefined });
        return json(res, 200, { photos: r.photos, status: r.status });
      }
      if (handleStatsRequest(db, clock.now(), req, res, url)) return;
      if (req.method === 'GET' && url.pathname === '/healthz') {
        const report = evaluateHealth({ now: clock.now(), bootAt, pollIntervalMs: pollMs, flight: sky.health, dbWritable: dbWritable(), lastClientPollAt, clientSilenceMs: config.health.clientSilenceMinutes * 60_000, flightMaxAgeMs: flightMaxAgeMs(config), flightChain: flightChain && { ...flightChain.status(), sources: flightChain.status().sources.map((s) => (s.name === 'adsb-lol' && lolBudget ? { ...s, budget: lolBudget.status() } : s)) } });
        return json(res, report.status === 'failing' ? 503 : 200, { ...report, photo: photos.status(), ...(weather ? { weather: weather.status() } : {}), buildId, commit, uptimeSeconds: Math.round((clock.now() - bootAt) / 1000) });
      }
      const audioMatch = /^\/audio\/([0-9a-f]+)\.wav$/.exec(url.pathname);
      if (req.method === 'GET' && audioMatch) {
        const bytes = await audio.get(audioMatch[1]);
        if (!bytes) { res.writeHead(503).end('audio unavailable'); return; }
        res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': bytes.length, 'cache-control': 'max-age=3600' }).end(bytes);
        return;
      }
      if (mock && url.pathname.startsWith('/mock/')) {
        if (req.method === 'POST' && url.pathname === '/mock/advance') {
          const { seconds = 30 } = JSON.parse((await readBody(req)) || '{}') as { seconds?: number };
          await (fake as FakeClock).advance(seconds * 1000);
          return json(res, 200, { now: clock.now() });
        }
        if (req.method === 'GET' && url.pathname === '/mock/sightings') return json(res, 200, sightings.list());
      }
      if (req.method === 'GET') return serveStatic(url.pathname, res);
      res.writeHead(405).end();
    } catch (e) {
      log.error('request failed', { path: url.pathname, errorClass: 'internal', detail: (e as Error).message });
      if (!res.headersSent) res.writeHead(500).end('internal error');
    }
  });

  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(config.port, '0.0.0.0', resolve); });
  const port = (server.address() as { port: number }).port;

  await weather?.refresh(); // first weather poll right away (bounded by its timeout), then every pollMinutes
  const cancelWeather = weather ? scheduler.every(ws.pollMinutes * 60_000, () => weather.refresh()) : undefined;
  await sky.tick(); // first Takt right away, then every pollIntervalSeconds
  const cancel = scheduler.every(pollMs, () => sky.tick());
  log.info('service started', { port, mode: config.mode, buildId, commit, radiusKm: config.radiusKm });

  return {
    port,
    async stop() {
      cancel();
      cancelWeather?.();
      stopSnapshot?.();
      stopFlightAwareSync?.();
      await new Promise<void>((r) => server.close(() => r()));
      try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* best effort */ }
      db.close();
    },
  };
}
