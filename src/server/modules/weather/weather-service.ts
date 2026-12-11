// Holds the current Wetterlage (ADR 0006): polls the WeatherSource, keeps the last good value on failure, Klar before any success.
import type { Clock } from '../../clock';
import type { Logger } from '../../logger';
import type { SkyWeather } from '../../../client/ui/domain/catalog';
import { SourceError } from '../airspace/model';
import type { WeatherSource } from './open-meteo';
import { toWetterlage, type Conditions, type WetterlageThresholds } from './wetterlage';

export interface WeatherStatus {
  source: string;
  wetterlage: SkyWeather;
  lastSuccessAt: number | null;
  consecutiveFailures: number;
  lastErrorClass: string | null;
  conditions: Conditions | null;
}

export class WeatherService {
  private wetterlage: SkyWeather = 'clear';
  private conditions: Conditions | null = null;
  private lastSuccessAt: number | null = null;
  private consecutiveFailures = 0;
  private lastErrorClass: string | null = null;

  constructor(private readonly d: { source: WeatherSource; location: { lat: number; lon: number }; thresholds: WetterlageThresholds; clock: Clock; log: Logger }) {}

  current(): SkyWeather { return this.wetterlage; }

  /** One poll. Never throws: a failure only freezes the last known Wetterlage. */
  async refresh(): Promise<void> {
    const { source, location, thresholds, clock, log } = this.d;
    try {
      const c = await source.current(location);
      const next = toWetterlage(c, thresholds);
      if (this.consecutiveFailures > 0) log.info('weather source recovered', { source: source.name, failures: this.consecutiveFailures });
      if (next !== this.wetterlage || this.lastSuccessAt === null) log.info('wetterlage', { source: source.name, wetterlage: next, weatherCode: c.weatherCode, cloudCoverPct: c.cloudCoverPct, visibilityM: c.visibilityM });
      this.wetterlage = next;
      this.conditions = c;
      this.lastSuccessAt = clock.now();
      this.consecutiveFailures = 0;
      this.lastErrorClass = null;
    } catch (e) {
      const cls = e instanceof SourceError ? e.errorClass : 'network';
      if (this.consecutiveFailures === 0) log.warn('weather source failed, keeping last wetterlage', { source: source.name, errorClass: cls, wetterlage: this.wetterlage });
      this.consecutiveFailures++;
      this.lastErrorClass = cls;
    }
  }

  status(): WeatherStatus {
    return { source: this.d.source.name, wetterlage: this.wetterlage, lastSuccessAt: this.lastSuccessAt, consecutiveFailures: this.consecutiveFailures, lastErrorClass: this.lastErrorClass, conditions: this.conditions };
  }
}
