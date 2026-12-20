// ====================================================================
// MAUSAM — Race-Free Precise Location & Minute-Level Weather Hook
// Enforces AbortController cancellation, high-accuracy fresh GPS
// (enableHighAccuracy: true, maximumAge: 0), coarse-fix warning
// (>1500m), and exact pinned-coordinate Open-Meteo telemetry.
// ====================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { PrecisePlace, resolvePrecisePlace } from '../services/preciseLocation';

export const LOW_GPS_ACCURACY_THRESHOLD_METERS = 1500;

export interface MinuteWeatherData {
  temperatureC: number;
  feelsLikeC: number;
  humidityPct: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  windGustKmh: number;
  pressureHpa: number;
  precipitationMm: number;
  rainMm: number;
  cloudCoverPct: number;
  uvIndex: number;
  visibilityM: number;
  updatedAt: string;
}

function findMatchingHourIndex(times: unknown, currentTime: unknown): number {
  if (!Array.isArray(times) || times.length === 0) return 0;
  if (typeof currentTime !== 'string' || !currentTime) return 0;
  const hourPrefix = currentTime.slice(0, 13);
  const idx = times.findIndex((t) => typeof t === 'string' && t.slice(0, 13) === hourPrefix);
  return idx >= 0 ? idx : 0;
}

export function usePreciseLocationAndWeather() {
  const [place, setPlace] = useState<PrecisePlace | null>(null);
  const [weather, setWeather] = useState<MinuteWeatherData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const loadForCoordinates = useCallback(
    async (lat: number, lon: number, accuracyMeters?: number) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      setWarning(
        typeof accuracyMeters === 'number' && accuracyMeters > LOW_GPS_ACCURACY_THRESHOLD_METERS
          ? `GPS accuracy is low (±${Math.round(accuracyMeters)}m). Click your exact spot on the map for pinpoint accuracy.`
          : null
      );

      try {
        const [resolvedPlace, weatherRes] = await Promise.all([
          resolvePrecisePlace(lat, lon, {
            accuracyMeters,
            signal: controller.signal,
          }),
          fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
              lat
            )}&longitude=${encodeURIComponent(
              lon
            )}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,visibility&hourly=uv_index,visibility&forecast_days=1&timezone=auto`,
            { signal: controller.signal }
          ),
        ]);

        if (controller.signal.aborted) return;
        setPlace(resolvedPlace);

        if (weatherRes.ok) {
          const w = (await weatherRes.json()) as {
            current?: Record<string, unknown>;
            hourly?: Record<string, unknown>;
          };
          const c = w.current || {};
          const h = w.hourly || {};
          const hourIdx = findMatchingHourIndex(h.time, c.time);
          const hourlyUv = Array.isArray(h.uv_index) ? h.uv_index[hourIdx] : undefined;
          const hourlyVis = Array.isArray(h.visibility) ? h.visibility[hourIdx] : undefined;

          setWeather({
            temperatureC: Number(c.temperature_2m ?? 0),
            feelsLikeC: Number(c.apparent_temperature ?? 0),
            humidityPct: Number(c.relative_humidity_2m ?? 0),
            windSpeedKmh: Number(c.wind_speed_10m ?? 0),
            windDirectionDeg: Number(c.wind_direction_10m ?? 0),
            windGustKmh: Number(c.wind_gusts_10m ?? 0),
            pressureHpa: Number(c.surface_pressure ?? 0),
            precipitationMm: Number(c.precipitation ?? 0),
            rainMm: Number(c.rain ?? 0),
            cloudCoverPct: Number(c.cloud_cover ?? 0),
            uvIndex: Number(c.uv_index ?? hourlyUv ?? 0),
            visibilityM: Number(c.visibility ?? hourlyVis ?? 0),
            updatedAt: typeof c.time === 'string' && c.time ? c.time : new Date().toISOString(),
          });
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setWarning('Could not fetch minute-level details for this location.');
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    },
    []
  );

  const locateCurrentGPS = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setWarning('Geolocation is not supported in this browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void loadForCoordinates(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy
        );
      },
      (err) => {
        setWarning(err.message || 'Unable to access GPS location.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }, [loadForCoordinates]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  return {
    place,
    weather,
    isLoading,
    warning,
    loadForCoordinates,
    locateCurrentGPS,
  };
}
