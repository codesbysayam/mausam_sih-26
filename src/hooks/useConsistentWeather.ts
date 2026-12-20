import { useEffect, useState } from 'react';

export interface ConsistentWeatherSnapshot {
  validAtIso: string;
  timezone: string;
  isDay: boolean;
  temperatureC: number | null;
  feelsLikeC: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  windGustsKmh: number | null;
  pressureHpa: number | null;
  precipitationMm: number | null;
  precipitationProbabilityPct: number | null;
  cloudCoverPct: number | null;
  uvIndex: number | null;
  visibilityKm: number | null;
  weatherCode: number | null;
  usAqi: number | null;
  hourly: Array<{
    timeIso: string;
    temperatureC: number | null;
    precipitationProbabilityPct: number | null;
    windSpeedKmh: number | null;
    uvIndex: number | null;
    weatherCode: number | null;
  }>;
}

const numOrNull = (val: unknown): number | null =>
  typeof val === 'number' && Number.isFinite(val) ? val : null;

function resolveCurrentHourIndex(hourlyTimes: string[], currentIso: string): number {
  if (!Array.isArray(hourlyTimes) || hourlyTimes.length === 0) return 0;
  const targetPrefix = typeof currentIso === 'string' ? currentIso.slice(0, 13) : '';
  if (targetPrefix.length === 13) {
    const exactIdx = hourlyTimes.findIndex((t) => typeof t === 'string' && t.slice(0, 13) === targetPrefix);
    if (exactIdx >= 0) return exactIdx;
  }
  const currentMs = Date.parse(currentIso);
  if (Number.isFinite(currentMs)) {
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < hourlyTimes.length; i++) {
      const ms = Date.parse(hourlyTimes[i]);
      if (!Number.isFinite(ms)) continue;
      const diff = Math.abs(ms - currentMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  }
  return 0;
}

/**
 * Fetches a single synchronized Open-Meteo weather + air-quality snapshot
 * in timezone=auto so hero telemetry, nighttime UV, and the timeline "Now"
 * frame always derive from the same timestamp and hour index.
 */
export function useConsistentWeather(lat: number | null, lon: number | null) {
  const [snapshot, setSnapshot] = useState<ConsistentWeatherSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return;
    }

    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);

    const weatherUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
      `&longitude=${encodeURIComponent(lon)}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility` +
      `&hourly=temperature_2m,precipitation_probability,wind_speed_10m,uv_index,weather_code` +
      `&timezone=auto&forecast_days=2`;

    const airUrl =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${encodeURIComponent(lat)}` +
      `&longitude=${encodeURIComponent(lon)}` +
      `&current=us_aqi&timezone=auto`;

    Promise.all([
      fetch(weatherUrl, { signal: controller.signal, headers: { Accept: 'application/json' } }),
      fetch(airUrl, { signal: controller.signal, headers: { Accept: 'application/json' } }).catch(() => null),
    ])
      .then(async ([weatherRes, airRes]) => {
        if (!weatherRes.ok) {
          throw new Error(`Weather feed returned HTTP ${weatherRes.status}`);
        }
        const weatherJson = await weatherRes.json();
        const airJson = airRes && airRes.ok ? await airRes.json().catch(() => null) : null;
        if (!active || controller.signal.aborted) return;

        const cur = weatherJson?.current || {};
        const hourlyRaw = weatherJson?.hourly || {};
        const hourlyTimes: string[] = Array.isArray(hourlyRaw.time) ? hourlyRaw.time : [];
        const currentIso = typeof cur.time === 'string' ? cur.time : new Date().toISOString();
        const hourIdx = resolveCurrentHourIndex(hourlyTimes, currentIso);
        const isDay = cur.is_day === 1;

        const hourlyUvVal = numOrNull(hourlyRaw.uv_index?.[hourIdx]);
        const currentUv = hourlyUvVal !== null ? Math.round(hourlyUvVal * 10) / 10 : isDay ? null : 0;

        const rawVis = numOrNull(cur.visibility);
        const hourlySlice = hourlyTimes.slice(hourIdx, hourIdx + 24).map((timeIso, offset) => {
          const i = hourIdx + offset;
          return {
            timeIso,
            temperatureC: numOrNull(hourlyRaw.temperature_2m?.[i]),
            precipitationProbabilityPct: numOrNull(hourlyRaw.precipitation_probability?.[i]),
            windSpeedKmh: numOrNull(hourlyRaw.wind_speed_10m?.[i]),
            uvIndex: numOrNull(hourlyRaw.uv_index?.[i]),
            weatherCode: numOrNull(hourlyRaw.weather_code?.[i]),
          };
        });

        setSnapshot({
          validAtIso: currentIso,
          timezone: typeof weatherJson?.timezone === 'string' ? weatherJson.timezone : 'UTC',
          isDay,
          temperatureC: numOrNull(cur.temperature_2m),
          feelsLikeC: numOrNull(cur.apparent_temperature),
          humidityPct: numOrNull(cur.relative_humidity_2m),
          windSpeedKmh: numOrNull(cur.wind_speed_10m),
          windDirectionDeg: numOrNull(cur.wind_direction_10m),
          windGustsKmh: numOrNull(cur.wind_gusts_10m),
          pressureHpa: numOrNull(cur.pressure_msl),
          precipitationMm: numOrNull(cur.precipitation),
          precipitationProbabilityPct: numOrNull(hourlyRaw.precipitation_probability?.[hourIdx]),
          cloudCoverPct: numOrNull(cur.cloud_cover),
          uvIndex: currentUv,
          visibilityKm: rawVis !== null ? Math.round(rawVis / 100) / 10 : null,
          weatherCode: numOrNull(cur.weather_code),
          usAqi: numOrNull(airJson?.current?.us_aqi),
          hourly: hourlySlice,
        });
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to fetch synchronized weather data.');
      })
      .finally(() => {
        if (active && !controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [lat, lon]);

  return { snapshot, loading, error };
}
