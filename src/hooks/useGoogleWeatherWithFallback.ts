// ====================================================================
// MAUSAM — Source-Respecting Google Weather Hook
// Queries the secure /api/weather/google server proxy ONLY when enabled.
// When `allowFallback` is false (explicitly selected Google Weather API),
// it reports an explicit unavailable error instead of silently returning
// Open-Meteo data mislabeled as Google.
// ====================================================================

import { useEffect, useRef, useState } from 'react';
import type { HourlyForecastItem } from '../types';

export interface UnifiedWeather {
  source: 'GOOGLE_WEATHER' | 'OPEN_METEO';
  sourceLabel: string;
  lat: number;
  lon: number;
  tempC: number;
  feelsLikeC: number | null;
  dewPointC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  windGustKmh: number | null;
  windDirCardinal: string;
  pressureHpa: number | null;
  visibilityKm: number | null;
  cloudCoverPct: number | null;
  uvIndex: number | null;
  rainProbPct: number | null;
  thunderstormProbPct: number | null;
  conditionText: string;
  updatedAt: string;
  fetchedAt: string;
  fallbackReason: string | null;
  hourlySeries: HourlyForecastItem[];
}

export interface UseGoogleWeatherOptions {
  enabled?: boolean;
  allowFallback?: boolean;
}

const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

function matchHourIndex(hourlyTimes: string[], currentIso: string): number {
  if (!Array.isArray(hourlyTimes) || hourlyTimes.length === 0) return 0;
  const prefix = typeof currentIso === 'string' && currentIso.length >= 13 ? currentIso.slice(0, 13) : '';
  if (prefix) {
    const idx = hourlyTimes.findIndex((t) => typeof t === 'string' && t.slice(0, 13) === prefix);
    if (idx >= 0) return idx;
  }
  const exact = hourlyTimes.indexOf(currentIso);
  return exact >= 0 ? exact : 0;
}

function degToCardinal(deg: unknown): string {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return '—';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

function parseGoogleHourly(rawHourly: any): HourlyForecastItem[] {
  const list = Array.isArray(rawHourly?.forecastHours) ? rawHourly.forecastHours : [];
  return list
    .map((item: any, idx: number): HourlyForecastItem | null => {
      const temp = numOrNull(item?.temperature?.degrees);
      const startTime = item?.interval?.startTime;
      if (temp === null || typeof startTime !== 'string') return null;
      const d = new Date(startTime);
      return {
        time: startTime,
        hourNumber: Number.isNaN(d.getTime()) ? idx : d.getHours(),
        temp,
        feelsLike: numOrNull(item?.feelsLikeTemperature?.degrees) ?? undefined,
        humidity: numOrNull(item?.relativeHumidity),
        precipitationProbability: numOrNull(item?.precipitation?.probability?.percent),
        rainProb: numOrNull(item?.precipitation?.probability?.percent),
        precipitation: numOrNull(item?.precipitation?.qpf?.quantity) ?? undefined,
        windSpeed: numOrNull(item?.wind?.speed?.value),
        windGusts: numOrNull(item?.wind?.gust?.value) ?? undefined,
        windDirection: item?.wind?.direction?.cardinal ?? '—',
        pressure: numOrNull(item?.airPressure?.meanSeaLevelMillibars) ?? undefined,
        cloudCover: numOrNull(item?.cloudCover),
        uv: numOrNull(item?.uvIndex),
        condition: item?.weatherCondition?.description?.text ?? 'Not reported',
        icon: 'cloudy',
        aqi: null,
        isNow: idx === 0,
      };
    })
    .filter((x): x is HourlyForecastItem => x !== null);
}

const GOOGLE_WEATHER_COOLDOWN_KEY = 'mausam:google_weather_unavailable_until';
let googleWeatherUnavailableUntil = 0;

function getGoogleWeatherCooldownUntil(): number {
  if (googleWeatherUnavailableUntil > Date.now()) return googleWeatherUnavailableUntil;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = Number(sessionStorage.getItem(GOOGLE_WEATHER_COOLDOWN_KEY) || 0);
      if (Number.isFinite(raw) && raw > Date.now()) {
        googleWeatherUnavailableUntil = raw;
        return raw;
      }
    }
  } catch {
    // Ignore storage access errors in sandboxed iframes
  }
  return 0;
}

function setGoogleWeatherCooldown(durationMs: number): void {
  const until = Date.now() + durationMs;
  googleWeatherUnavailableUntil = until;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(GOOGLE_WEATHER_COOLDOWN_KEY, String(until));
    }
  } catch {
    // Ignore storage access errors in sandboxed iframes
  }
}

export function useGoogleWeatherWithFallback(
  lat: number | null,
  lon: number | null,
  options: UseGoogleWeatherOptions = {}
) {
  const { enabled = true, allowFallback = true } = options;
  const [weather, setWeather] = useState<UnifiedWeather | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled || lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      abortRef.current?.abort();
      setWeather(null);
      setError(null);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setWeather(null);
    setError(null);

    const load = async () => {
      let failureReason: string | null = null;

      // 1) Try Google Weather via secure server proxy first
      if (Date.now() < getGoogleWeatherCooldownUntil()) {
        failureReason = 'Google Weather API key is not configured on the server (cooldown active).';
      } else {
        try {
          const gRes = await fetch(
            `/api/weather/google?lat=${encodeURIComponent(lat.toFixed(6))}&lon=${encodeURIComponent(
              lon.toFixed(6)
            )}`,
            { signal: controller.signal, headers: { Accept: 'application/json' } }
          );
          if (gRes.ok) {
            const contentType = gRes.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
              const g = await gRes.json();
              const c = g?.current || {};
              if (typeof c?.temperature?.degrees === 'number') {
                const fetchedAt = typeof g.fetchedAt === 'string' ? g.fetchedAt : new Date().toISOString();
                setWeather({
                  source: 'GOOGLE_WEATHER',
                  sourceLabel: 'Google Weather API',
                  lat,
                  lon,
                  tempC: c.temperature.degrees,
                  feelsLikeC: numOrNull(c.feelsLikeTemperature?.degrees),
                  dewPointC: numOrNull(c.dewPoint?.degrees),
                  humidityPct: numOrNull(c.relativeHumidity),
                  windKmh: numOrNull(c.wind?.speed?.value),
                  windGustKmh: numOrNull(c.wind?.gust?.value),
                  windDirCardinal: c.wind?.direction?.cardinal ?? '—',
                  pressureHpa: numOrNull(c.airPressure?.meanSeaLevelMillibars),
                  visibilityKm: numOrNull(c.visibility?.distance),
                  cloudCoverPct: numOrNull(c.cloudCover),
                  uvIndex: numOrNull(c.uvIndex),
                  rainProbPct: numOrNull(c.precipitation?.probability?.percent),
                  thunderstormProbPct: numOrNull(c.thunderstormProbability),
                  conditionText: c.weatherCondition?.description?.text ?? 'Not reported',
                  updatedAt: c.currentTime || fetchedAt,
                  fetchedAt,
                  fallbackReason: null,
                  hourlySeries: parseGoogleHourly(g.hourly),
                });
                return;
              }
              failureReason = 'Google Weather API payload missing temperature.';
            } else {
              failureReason = 'Google Weather proxy returned non-JSON response.';
            }
          } else if (gRes.status === 503) {
            setGoogleWeatherCooldown(10 * 60 * 1000);
            failureReason = 'GOOGLE_WEATHER_API_KEY is not configured on the server.';
          } else {
            failureReason = `Google Weather API proxy returned HTTP ${gRes.status}.`;
          }
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
          setGoogleWeatherCooldown(60 * 1000);
          failureReason = 'Failed to reach Google Weather API proxy.';
        }
      }

      if (!allowFallback) {
        if (!controller.signal.aborted) {
          setError(failureReason || 'Google Weather API is unavailable.');
        }
        return;
      }

      // 2) Explicit fallback to Open-Meteo Best Match when caller permits fallback
      const oUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat.toFixed(6))}` +
        `&longitude=${encodeURIComponent(lon.toFixed(6))}` +
        `&models=best_match` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,cloud_cover,surface_pressure,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
        `&hourly=dew_point_2m,precipitation_probability,uv_index,visibility&forecast_days=2&timezone=auto`;

      const oRes = await fetch(oUrl, { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!oRes.ok || controller.signal.aborted) return;
      const o = await oRes.json();
      const c = o.current || {};
      const h = o.hourly || {};
      const fetchedAt = new Date().toISOString();
      const nowIso = typeof c.time === 'string' ? c.time : fetchedAt;
      const idx = matchHourIndex(Array.isArray(h.time) ? h.time : [], nowIso);
      const isDay = c.is_day === 1;
      const rawUv = numOrNull(h.uv_index?.[idx]);
      const rawVis = numOrNull(h.visibility?.[idx]);
      const tempVal = numOrNull(c.temperature_2m);
      if (tempVal === null) return;

      setWeather({
        source: 'OPEN_METEO',
        sourceLabel: 'Open-Meteo Best Match (fallback)',
        lat,
        lon,
        tempC: tempVal,
        feelsLikeC: numOrNull(c.apparent_temperature),
        dewPointC: numOrNull(h.dew_point_2m?.[idx]),
        humidityPct: numOrNull(c.relative_humidity_2m),
        windKmh: numOrNull(c.wind_speed_10m),
        windGustKmh: numOrNull(c.wind_gusts_10m),
        windDirCardinal: degToCardinal(c.wind_direction_10m),
        pressureHpa: numOrNull(c.pressure_msl) ?? numOrNull(c.surface_pressure),
        visibilityKm: rawVis !== null ? Math.round(rawVis / 100) / 10 : null,
        cloudCoverPct: numOrNull(c.cloud_cover),
        uvIndex: rawUv !== null ? Math.round(rawUv * 10) / 10 : isDay ? null : 0,
        rainProbPct: numOrNull(h.precipitation_probability?.[idx]),
        thunderstormProbPct: null,
        conditionText: 'Model Grid Conditions',
        updatedAt: nowIso,
        fetchedAt,
        fallbackReason: failureReason,
        hourlySeries: [],
      });
    };

    void load()
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError') return;
        setError('Weather source request failed.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [lat, lon, enabled, allowFallback]);

  return { weather, loading, error };
}
