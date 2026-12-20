// ====================================================================
// MAUSAM — Unified Weather Hook (Google Weather Primary + Open-Meteo Fallback)
// Queries the secure /api/weather/google server proxy first and automatically
// falls back to Open-Meteo timezone=auto when the server key is unconfigured.
// ====================================================================

import { useEffect, useRef, useState } from 'react';

export interface UnifiedWeather {
  source: 'GOOGLE_WEATHER' | 'OPEN_METEO';
  lat: number;
  lon: number;
  tempC: number;
  feelsLikeC: number;
  dewPointC: number | null;
  humidityPct: number;
  windKmh: number;
  windGustKmh: number;
  windDirCardinal: string;
  pressureHpa: number | null;
  visibilityKm: number | null;
  cloudCoverPct: number;
  uvIndex: number | null;
  rainProbPct: number | null;
  thunderstormProbPct: number | null;
  conditionText: string;
  updatedAt: string;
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
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return 'N';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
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

export function useGoogleWeatherWithFallback(lat: number | null, lon: number | null) {
  const [weather, setWeather] = useState<UnifiedWeather | null>(null);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      setWeather(null);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setWeather(null);

    const load = async () => {
      // 1) Try Google Weather via secure server proxy first
      if (Date.now() >= getGoogleWeatherCooldownUntil()) {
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
              setWeather({
                source: 'GOOGLE_WEATHER',
                lat,
                lon,
                tempC: c.temperature.degrees,
                feelsLikeC: c.feelsLikeTemperature?.degrees ?? c.temperature.degrees,
                dewPointC: numOrNull(c.dewPoint?.degrees),
                humidityPct: Number(c.relativeHumidity ?? 0),
                windKmh: Number(c.wind?.speed?.value ?? 0),
                windGustKmh: Number(c.wind?.gust?.value ?? 0),
                windDirCardinal: c.wind?.direction?.cardinal ?? 'N',
                pressureHpa: numOrNull(c.airPressure?.meanSeaLevelMillibars),
                visibilityKm: numOrNull(c.visibility?.distance),
                cloudCoverPct: Number(c.cloudCover ?? 0),
                uvIndex: numOrNull(c.uvIndex),
                rainProbPct: numOrNull(c.precipitation?.probability?.percent),
                thunderstormProbPct: numOrNull(c.thunderstormProbability),
                conditionText: c.weatherCondition?.description?.text ?? 'Current Conditions',
                updatedAt: c.currentTime || g.fetchedAt || new Date().toISOString(),
              });
              return;
            }
          }
        } else if (gRes.status === 503) {
          setGoogleWeatherCooldown(10 * 60 * 1000);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setGoogleWeatherCooldown(60 * 1000);
      }
      }

      // 2) Automatic fallback to Open-Meteo if Google Weather proxy key isn't configured
      const oUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat.toFixed(6))}` +
        `&longitude=${encodeURIComponent(lon.toFixed(6))}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,cloud_cover,surface_pressure,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
        `&hourly=dew_point_2m,precipitation_probability,uv_index,visibility&forecast_days=2&timezone=auto`;

      const oRes = await fetch(oUrl, { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!oRes.ok || controller.signal.aborted) return;
      const o = await oRes.json();
      const c = o.current || {};
      const h = o.hourly || {};
      const nowIso = typeof c.time === 'string' ? c.time : new Date().toISOString();
      const idx = matchHourIndex(Array.isArray(h.time) ? h.time : [], nowIso);
      const isDay = c.is_day === 1;
      const rawUv = numOrNull(h.uv_index?.[idx]);
      const rawVis = numOrNull(h.visibility?.[idx]);

      setWeather({
        source: 'OPEN_METEO',
        lat,
        lon,
        tempC: Number(c.temperature_2m ?? 0),
        feelsLikeC: Number(c.apparent_temperature ?? c.temperature_2m ?? 0),
        dewPointC: numOrNull(h.dew_point_2m?.[idx]),
        humidityPct: Number(c.relative_humidity_2m ?? 0),
        windKmh: Number(c.wind_speed_10m ?? 0),
        windGustKmh: Number(c.wind_gusts_10m ?? 0),
        windDirCardinal: degToCardinal(c.wind_direction_10m),
        pressureHpa: numOrNull(c.pressure_msl) ?? numOrNull(c.surface_pressure),
        visibilityKm: rawVis !== null ? Math.round(rawVis / 100) / 10 : null,
        cloudCoverPct: Number(c.cloud_cover ?? 0),
        uvIndex: rawUv !== null ? Math.round(rawUv * 10) / 10 : isDay ? null : 0,
        rainProbPct: numOrNull(h.precipitation_probability?.[idx]),
        thunderstormProbPct: null,
        conditionText: 'Model Grid Conditions',
        updatedAt: nowIso,
      });
    };

    void load()
      .catch(() => {
        // Keep last valid weather state on transient network failure
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [lat, lon]);

  return { weather, loading };
}
