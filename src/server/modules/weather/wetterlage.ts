// Wetterlage from current conditions (ADR 0006): a pure, table-tested mapping of WMO code, cloud cover and visibility to exactly one of the 7 Wetterlagen.
import type { SkyWeather } from '../../../client/ui/domain/catalog';

/** Current conditions as the anticorruption layer hands them over; every field may be missing. */
export interface Conditions {
  /** WMO weather interpretation code (Open-Meteo `weather_code`). */
  weatherCode?: number;
  /** Total cloud cover in percent. */
  cloudCoverPct?: number;
  /** Horizontal visibility in metres. */
  visibilityM?: number;
}

export interface WetterlageThresholds {
  /** Visibility below this (no precipitation) counts as Nebel, default 1000 m. */
  fogBelowM: number;
  /** Cloud cover below this is Klar, default 20 %. */
  clearBelowPct: number;
  /** Cloud cover above this is Bedeckt, default 70 %; in between Leicht bewölkt. */
  overcastAbovePct: number;
}

export const DEFAULT_WETTERLAGE_THRESHOLDS: WetterlageThresholds = { fogBelowM: 1000, clearBelowPct: 20, overcastAbovePct: 70 };

const STORM = new Set([95, 96, 99]);
const SNOW = new Set([71, 72, 73, 74, 75, 76, 77, 85, 86]);
// Drizzle, freezing drizzle, rain, freezing rain, rain showers: freezing precipitation counts as Regen, not Schnee.
const RAIN = new Set([51, 52, 53, 54, 55, 56, 57, 61, 62, 63, 64, 65, 66, 67, 80, 81, 82]);
const FOG = new Set([45, 48]);
const SKY_BY_CODE: Record<number, SkyWeather> = { 0: 'clear', 1: 'clear', 2: 'light', 3: 'overcast' };

/**
 * Precedence: Gewitter > Schnee > Regen > Nebel > Wolken. For the plain sky codes 0-3 (and unknown codes) the cloud cover
 * refines the result when present; without it the code decides, and with neither it is Klar. Never throws.
 */
export function toWetterlage(c: Conditions, t: WetterlageThresholds = DEFAULT_WETTERLAGE_THRESHOLDS): SkyWeather {
  const code = c.weatherCode;
  if (code !== undefined) {
    if (STORM.has(code)) return 'storm';
    if (SNOW.has(code)) return 'snow';
    if (RAIN.has(code)) return 'rain';
    if (FOG.has(code)) return 'fog';
  }
  if (c.visibilityM !== undefined && c.visibilityM < t.fogBelowM) return 'fog';
  if (c.cloudCoverPct !== undefined) {
    if (c.cloudCoverPct < t.clearBelowPct) return 'clear';
    if (c.cloudCoverPct > t.overcastAbovePct) return 'overcast';
    return 'light';
  }
  return (code !== undefined && SKY_BY_CODE[code]) || 'clear';
}
