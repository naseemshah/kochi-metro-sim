// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Non-blocking Open-Meteo.com live weather client for Kochi (10.0159 N, 76.3419 E).
 * Free, no API key, CORS-enabled, graceful fallback to local preset weather if offline.
 */
import { weatherOf } from '../sim/weather';
import type { WeatherMode } from '../types';

export interface LiveWeatherInfo {
  temperatureC: number;
  cloudCoverPct: number; // 0..100
  precipitationMm: number;
  windSpeedKmh: number;
  windDirDeg: number;
  weatherCode: number;
  isDay: boolean;
  label: string;
  suggestedMode: WeatherMode;
  fetchedAtIso: string;
}

const KOCHI_METEO_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=10.0159&longitude=76.3419&current=temperature_2m,precipitation,rain,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,is_day';

function wmoCodeToLabel(code: number, isDay: boolean): string {
  if (code === 0) return isDay ? 'Clear sky' : 'Clear night';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Misty fog';
  if (code >= 51 && code <= 57) return 'Light drizzle';
  if (code >= 61 && code <= 65) return 'Rain';
  if (code >= 66 && code <= 67) return 'Heavy rain';
  if (code >= 80 && code <= 82) return 'Passing showers';
  if (code >= 95) return 'Thunderstorm';
  return isDay ? 'Warm tropical' : 'Warm night';
}

export async function fetchKochiLiveWeather(timeoutMs = 4500): Promise<LiveWeatherInfo | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(KOCHI_METEO_URL, { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        precipitation?: number;
        rain?: number;
        weather_code?: number;
        cloud_cover?: number;
        wind_speed_10m?: number;
        wind_direction_10m?: number;
        is_day?: number;
      };
    };
    const c = json.current;
    if (!c) return null;
    const temp = Number(c.temperature_2m ?? 29);
    const cloud = Math.max(0, Math.min(100, Number(c.cloud_cover ?? 35)));
    const precip = Math.max(0, Number(c.precipitation ?? c.rain ?? 0));
    const code = Number(c.weather_code ?? 2);
    const isDay = Number(c.is_day ?? 1) === 1;
    const isWet = precip >= 0.25 || (code >= 51 && code <= 99);
    const suggestedMode: WeatherMode = weatherOf(!isDay, isWet);

    return {
      temperatureC: Math.round(temp),
      cloudCoverPct: cloud,
      precipitationMm: precip,
      windSpeedKmh: Number(c.wind_speed_10m ?? 10),
      windDirDeg: Number(c.wind_direction_10m ?? 240),
      weatherCode: code,
      isDay,
      label: wmoCodeToLabel(code, isDay),
      suggestedMode,
      fetchedAtIso: new Date().toISOString(),
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
