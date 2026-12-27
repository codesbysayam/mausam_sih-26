// ====================================================================
// MAUSAM — Synchronized Source-Specific Weather, 15-Min Strip & AQI
// Maps the selected ForecastModelId strictly to its upstream Open-Meteo
// model parameter (`best_match`, `ecmwf_ifs025`, `gfs_seamless`) so
// switching sources in the timeline ACTUALLY switches WeatherHUD and
// timeline hourly data. Never silently substitutes another model or
// fabricates missing numeric values as 0.
// ====================================================================

import { useEffect, useRef, useState } from 'react';
import type { ForecastModelId, ForecastSourceKey } from '../context/ExperienceContext';
import type { HourlyForecastItem } from '../types';

export interface MinutelyStep {
  time: string;
  tempC: number | null;
  precipMm: number | null;
  windKmh: number | null;
}

export interface FullMinuteWeather {
  requestedSource: ForecastModelId;
  actualSource: ForecastSourceKey;
  modelId: string;
  sourceLabel: string;
  isProxyTransport: boolean;
  aqiSourceLabel: string;
  lat: number;
  lon: number;
  tempC: number | null;
  feelsLikeC: number | null;
  dewPointC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  windDeg: number | null;
  windGustKmh: number | null;
  precipMm: number | null;
  rainMm: number | null;
  showersMm: number | null;
  rainProbPct: number | null;
  surfacePressureHpa: number | null;
  mslPressureHpa: number | null;
  cloudTotalPct: number | null;
  cloudLowPct: number | null;
  cloudMidPct: number | null;
  cloudHighPct: number | null;
  uvIndex: number | null;
  visibilityKm: number | null;
  solarRadiationWm2: number | null;
  weatherCode: number | null;
  usAqi: number | null;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  so2: number | null;
  co: number | null;
  next15MinSteps: MinutelyStep[];
  hourlySeries: HourlyForecastItem[];
  validAt: string;
  fetchedAt: string;
  isDay: boolean;
}

const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const CARDINALS = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
] as const;

function degToCardinalOrDash(deg: number | null): string {
  if (deg === null) return '—';
  return CARDINALS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

function wmoToCondition(code: number | null): { condition: string; icon: string } {
  if (code === null) return { condition: 'Not reported', icon: 'cloudy' };
  if (code >= 95) return { condition: 'Thunderstorm', icon: 'thunderstorm' };
  if (code >= 80) return { condition: 'Rain Showers', icon: 'rain' };
  if (code >= 61) return { condition: 'Rain', icon: 'rain' };
  if (code >= 51) return { condition: 'Drizzle', icon: 'rain' };
  if (code >= 45) return { condition: 'Fog / Mist', icon: 'fog' };
  if (code === 3) return { condition: 'Overcast', icon: 'cloudy' };
  if (code >= 1) return { condition: 'Partly Cloudy', icon: 'cloudy' };
  if (code === 0) return { condition: 'Clear Sky', icon: 'sunny' };
  return { condition: 'Not reported', icon: 'cloudy' };
}

function matchHourIndex(hourlyTimes: string[], currentIso: string): number {
  if (!Array.isArray(hourlyTimes) || hourlyTimes.length === 0) return 0;
  const hourPrefix = typeof currentIso === 'string' && currentIso.length >= 13 ? currentIso.slice(0, 13) : '';
  if (hourPrefix) {
    const idx = hourlyTimes.findIndex((t) => typeof t === 'string' && t.slice(0, 13) === hourPrefix);
    if (idx >= 0) return idx;
  }
  const exactIdx = hourlyTimes.indexOf(currentIso);
  return exactIdx >= 0 ? exactIdx : 0;
}

export function resolveOpenMeteoSourceSpec(sourceId: ForecastModelId): {
  modelId: 'best_match' | 'ecmwf_ifs025' | 'gfs_seamless';
  sourceKey: ForecastSourceKey;
  sourceLabel: string;
  isProxyTransport: boolean;
} {
  switch (sourceId) {
    case 'ecmwf':
      return {
        modelId: 'ecmwf_ifs025',
        sourceKey: 'open_meteo_ecmwf_ifs',
        sourceLabel: 'ECMWF IFS (Open-Meteo)',
        isProxyTransport: true,
      };
    case 'gfs':
      return {
        modelId: 'gfs_seamless',
        sourceKey: 'open_meteo_gfs',
        sourceLabel: 'NOAA GFS (Open-Meteo)',
        isProxyTransport: true,
      };
    case 'open-meteo':
    default:
      return {
        modelId: 'best_match',
        sourceKey: 'open_meteo_best_match',
        sourceLabel: 'Open-Meteo Best Match',
        isProxyTransport: false,
      };
  }
}

export function useMinuteWeather(
  lat: number | null,
  lon: number | null,
  sourceId: ForecastModelId = 'open-meteo'
) {
  const [data, setData] = useState<FullMinuteWeather | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      setData(null);
      setError(null);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // When Google Weather API is explicitly selected, do NOT fetch Open-Meteo
    // weather values that could silently overwrite Google data.
    if (sourceId === 'google') {
      setData(null);
      setError(null);
      setLoading(false);
      return () => controller.abort();
    }

    const spec = resolveOpenMeteoSourceSpec(sourceId);
    setLoading(true);
    setError(null);
    // Clear stale previous-source snapshot immediately so UI never displays
    // ECMWF/GFS/Open-Meteo values under a mismatched source label.
    setData(null);

    const wUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat.toFixed(6))}` +
      `&longitude=${encodeURIComponent(lon.toFixed(6))}` +
      `&models=${encodeURIComponent(spec.modelId)}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,weather_code,cloud_cover,surface_pressure,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&minutely_15=temperature_2m,precipitation,wind_speed_10m` +
      `&hourly=temperature_2m,relative_humidity_2m,apparent_temperature,dew_point_2m,precipitation_probability,precipitation,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,uv_index,visibility,shortwave_radiation` +
      `&forecast_days=2&timezone=auto`;

    const aUrl =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${encodeURIComponent(
        lat.toFixed(6)
      )}&longitude=${encodeURIComponent(lon.toFixed(6))}` +
      `&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide&timezone=auto`;

    Promise.all([
      fetch(wUrl, { signal: controller.signal, headers: { Accept: 'application/json' } }),
      fetch(aUrl, { signal: controller.signal, headers: { Accept: 'application/json' } }).catch(() => null),
    ])
      .then(async ([wRes, aRes]) => {
        if (controller.signal.aborted) return;
        if (!wRes.ok) {
          setError(`${spec.sourceLabel} returned HTTP ${wRes.status}`);
          return;
        }
        const contentType = (wRes.headers.get('content-type') || '').toLowerCase();
        if (contentType && !contentType.includes('json')) {
          setError(`${spec.sourceLabel} returned non-JSON response.`);
          return;
        }
        const w = await wRes.json();
        const c = w.current || {};
        const h = w.hourly || {};
        const m = w.minutely_15 || {};

        const fetchedAt = new Date().toISOString();
        const nowIso: string = typeof c.time === 'string' && c.time ? c.time : fetchedAt;
        const hTimes: string[] = Array.isArray(h.time) ? h.time : [];
        const hIdx = matchHourIndex(hTimes, nowIso);
        const isDay = c.is_day === 1;

        const mTimes: string[] = Array.isArray(m.time) ? m.time : [];
        const foundMIdx = mTimes.findIndex((t) => typeof t === 'string' && t >= nowIso);
        const startMIdx = foundMIdx >= 0 ? foundMIdx : 0;
        const next15MinSteps: MinutelyStep[] = mTimes
          .slice(startMIdx, startMIdx + 4)
          .map((t, i) => ({
            time: typeof t === 'string' && t.length >= 16 ? t.slice(11, 16) : `${i * 15}m`,
            tempC: numOrNull(m.temperature_2m?.[startMIdx + i]),
            precipMm: numOrNull(m.precipitation?.[startMIdx + i]),
            windKmh: numOrNull(m.wind_speed_10m?.[startMIdx + i]),
          }));

        const hourlySeries: HourlyForecastItem[] = hTimes
          .slice(hIdx, hIdx + 24)
          .map((t, offset) => {
            const idx = hIdx + offset;
            const code = numOrNull(h.weather_code?.[idx]);
            const cond = wmoToCondition(code);
            const wDeg = numOrNull(h.wind_direction_10m?.[idx]);
            const visM = numOrNull(h.visibility?.[idx]);
            const parsedHour = typeof t === 'string' && t.length >= 13 ? Number.parseInt(t.slice(11, 13), 10) : offset;
            return {
              time: t,
              hourNumber: Number.isFinite(parsedHour) ? parsedHour : 0,
              temp: numOrNull(h.temperature_2m?.[idx]) ?? NaN,
              feelsLike: numOrNull(h.apparent_temperature?.[idx]) ?? undefined,
              humidity: numOrNull(h.relative_humidity_2m?.[idx]),
              precipitationProbability: numOrNull(h.precipitation_probability?.[idx]),
              rainProb: numOrNull(h.precipitation_probability?.[idx]),
              precipitation: numOrNull(h.precipitation?.[idx]) ?? undefined,
              windSpeed: numOrNull(h.wind_speed_10m?.[idx]),
              windGusts: numOrNull(h.wind_gusts_10m?.[idx]) ?? undefined,
              windDirection: wDeg !== null ? `${degToCardinalOrDash(wDeg)} (${Math.round(wDeg)}°)` : '—',
              pressure: numOrNull(h.pressure_msl?.[idx]) ?? undefined,
              cloudCover: numOrNull(h.cloud_cover?.[idx]),
              uv: numOrNull(h.uv_index?.[idx]),
              visibilityKm: visM !== null ? Math.round((visM / 1000) * 10) / 10 : undefined,
              condition: cond.condition,
              icon: cond.icon,
              aqi: null,
              isNow: offset === 0,
            };
          })
          .filter((item) => Number.isFinite(item.temp));

        let usAqi: number | null = null;
        let pm25: number | null = null;
        let pm10: number | null = null;
        let no2: number | null = null;
        let o3: number | null = null;
        let so2: number | null = null;
        let co: number | null = null;

        if (aRes && aRes.ok) {
          const a = await aRes.json().catch(() => null);
          const ac = a?.current || {};
          usAqi = numOrNull(ac.us_aqi);
          pm25 = numOrNull(ac.pm2_5);
          pm10 = numOrNull(ac.pm10);
          no2 = numOrNull(ac.nitrogen_dioxide);
          o3 = numOrNull(ac.ozone);
          so2 = numOrNull(ac.sulphur_dioxide);
          co = numOrNull(ac.carbon_monoxide);
        }

        if (controller.signal.aborted) return;

        const rawUv = numOrNull(h.uv_index?.[hIdx]);
        const rawVis = numOrNull(h.visibility?.[hIdx]);

        setData({
          requestedSource: sourceId,
          actualSource: spec.sourceKey,
          modelId: spec.modelId,
          sourceLabel: spec.sourceLabel,
          isProxyTransport: spec.isProxyTransport,
          aqiSourceLabel: 'Open-Meteo CAMS Air Quality Model',
          lat,
          lon,
          tempC: numOrNull(c.temperature_2m),
          feelsLikeC: numOrNull(c.apparent_temperature),
          dewPointC: numOrNull(h.dew_point_2m?.[hIdx]),
          humidityPct: numOrNull(c.relative_humidity_2m),
          windKmh: numOrNull(c.wind_speed_10m),
          windDeg: numOrNull(c.wind_direction_10m),
          windGustKmh: numOrNull(c.wind_gusts_10m),
          precipMm: numOrNull(c.precipitation),
          rainMm: numOrNull(c.rain),
          showersMm: numOrNull(c.showers),
          rainProbPct: numOrNull(h.precipitation_probability?.[hIdx]),
          surfacePressureHpa: numOrNull(c.surface_pressure),
          mslPressureHpa: numOrNull(c.pressure_msl),
          cloudTotalPct: numOrNull(c.cloud_cover),
          cloudLowPct: numOrNull(h.cloud_cover_low?.[hIdx]),
          cloudMidPct: numOrNull(h.cloud_cover_mid?.[hIdx]),
          cloudHighPct: numOrNull(h.cloud_cover_high?.[hIdx]),
          uvIndex: rawUv !== null ? Math.round(rawUv * 10) / 10 : isDay ? null : 0,
          visibilityKm: rawVis !== null ? Math.round(rawVis / 100) / 10 : null,
          solarRadiationWm2: numOrNull(h.shortwave_radiation?.[hIdx]),
          weatherCode: numOrNull(c.weather_code),
          usAqi,
          pm25,
          pm10,
          no2,
          o3,
          so2,
          co,
          next15MinSteps,
          hourlySeries,
          validAt: nowIso,
          fetchedAt,
          isDay,
        });
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError') return;
        setError(`${spec.sourceLabel} request failed.`);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [lat, lon, sourceId]);

  return { data, loading, error };
}
