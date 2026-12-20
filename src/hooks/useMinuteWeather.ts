// ====================================================================
// MAUSAM — Synchronized Minute-Level Weather, 15-Min Strip & Full AQI
// Single AbortController-guarded Open-Meteo fetch in timezone=auto so
// WeatherHUD, ForecastTimeline ("Now"), and Micro-Forecast Strip all
// read from the exact same timestamp and coordinates.
// ====================================================================

import { useEffect, useRef, useState } from 'react';

export interface MinutelyStep {
  time: string;
  tempC: number;
  precipMm: number;
  windKmh: number;
}

export interface FullMinuteWeather {
  tempC: number;
  feelsLikeC: number;
  dewPointC: number | null;
  humidityPct: number;
  windKmh: number;
  windDeg: number;
  windGustKmh: number;
  precipMm: number;
  rainMm: number;
  showersMm: number;
  rainProbPct: number | null;
  surfacePressureHpa: number | null;
  mslPressureHpa: number | null;
  cloudTotalPct: number;
  cloudLowPct: number | null;
  cloudMidPct: number | null;
  cloudHighPct: number | null;
  uvIndex: number | null;
  visibilityKm: number | null;
  solarRadiationWm2: number | null;
  usAqi: number | null;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  so2: number | null;
  co: number | null;
  next15MinSteps: MinutelyStep[];
  validAt: string;
  isDay: boolean;
}

const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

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

export function useMinuteWeather(lat: number | null, lon: number | null) {
  const [data, setData] = useState<FullMinuteWeather | null>(null);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    const wUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat.toFixed(6))}` +
      `&longitude=${encodeURIComponent(lon.toFixed(6))}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,weather_code,cloud_cover,surface_pressure,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&minutely_15=temperature_2m,precipitation,wind_speed_10m` +
      `&hourly=dew_point_2m,precipitation_probability,cloud_cover_low,cloud_cover_mid,cloud_cover_high,uv_index,visibility,shortwave_radiation` +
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
        if (controller.signal.aborted || !wRes.ok) return;
        const w = await wRes.json();
        const c = w.current || {};
        const h = w.hourly || {};
        const m = w.minutely_15 || {};

        const nowIso: string = typeof c.time === 'string' ? c.time : new Date().toISOString();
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
            tempC: Number(m.temperature_2m?.[startMIdx + i] ?? c.temperature_2m ?? 0),
            precipMm: Number(m.precipitation?.[startMIdx + i] ?? 0),
            windKmh: Number(m.wind_speed_10m?.[startMIdx + i] ?? c.wind_speed_10m ?? 0),
          }));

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
          tempC: Number(c.temperature_2m ?? 0),
          feelsLikeC: Number(c.apparent_temperature ?? c.temperature_2m ?? 0),
          dewPointC: numOrNull(h.dew_point_2m?.[hIdx]),
          humidityPct: Number(c.relative_humidity_2m ?? 0),
          windKmh: Number(c.wind_speed_10m ?? 0),
          windDeg: Number(c.wind_direction_10m ?? 0),
          windGustKmh: Number(c.wind_gusts_10m ?? 0),
          precipMm: Number(c.precipitation ?? 0),
          rainMm: Number(c.rain ?? 0),
          showersMm: Number(c.showers ?? 0),
          rainProbPct: numOrNull(h.precipitation_probability?.[hIdx]),
          surfacePressureHpa: numOrNull(c.surface_pressure),
          mslPressureHpa: numOrNull(c.pressure_msl),
          cloudTotalPct: Number(c.cloud_cover ?? 0),
          cloudLowPct: numOrNull(h.cloud_cover_low?.[hIdx]),
          cloudMidPct: numOrNull(h.cloud_cover_mid?.[hIdx]),
          cloudHighPct: numOrNull(h.cloud_cover_high?.[hIdx]),
          uvIndex: rawUv !== null ? Math.round(rawUv * 10) / 10 : isDay ? null : 0,
          visibilityKm: rawVis !== null ? Math.round(rawVis / 100) / 10 : null,
          solarRadiationWm2: numOrNull(h.shortwave_radiation?.[hIdx]),
          usAqi,
          pm25,
          pm10,
          no2,
          o3,
          so2,
          co,
          next15MinSteps,
          validAt: nowIso,
          isDay,
        });
      })
      .catch(() => {
        // Ignore abort and transient network errors; keep previous valid snapshot
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [lat, lon]);

  return { data, loading };
}
