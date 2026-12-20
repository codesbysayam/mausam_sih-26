import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatCoordLabel,
  haversineKm,
  resolveGlobalLocation,
} from '../services/globalLocationResolver';
import { withTimeout } from '../utils/withTimeout';
import type { LiveLocationState } from './useLiveAccurateLocation';

export type ReliableLocationSource = 'gps' | 'ip-fallback' | 'manual';

export interface ReliableLocation {
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  label: string;
  subLabel: string;
  streetLine?: string;
  locality?: string;
  district?: string;
  state?: string;
  postcode?: string;
  country?: string;
  source: ReliableLocationSource;
  updatedAt: number;
}

export interface UseReliableLiveLocationOptions {
  autoStart?: boolean;
  onLocationUpdate?: (loc: ReliableLocation, meta: { shouldFlyCamera: boolean; isInitialFix: boolean }) => void;
}

const IP_GEO_ENDPOINTS = [
  {
    url: 'https://get.geojs.io/v1/ip/geo.json',
    parse: (data: Record<string, unknown>) => {
      const lat = Number(data?.latitude);
      const lon = Number(data?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      return {
        lat,
        lon,
        city: String(data?.city || '').trim(),
        region: String(data?.region || '').trim(),
        country: String(data?.country || '').trim(),
      };
    },
  },
  {
    url: 'https://ipapi.co/json/',
    parse: (data: Record<string, unknown>) => {
      const lat = Number(data?.latitude);
      const lon = Number(data?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      return {
        lat,
        lon,
        city: String(data?.city || '').trim(),
        region: String(data?.region || '').trim(),
        country: String(data?.country_name || data?.country || '').trim(),
      };
    },
  },
] as const;

export async function fetchIpFallbackLocation(
  signal?: AbortSignal
): Promise<ReliableLocation | null> {
  for (const endpoint of IP_GEO_ENDPOINTS) {
    if (signal?.aborted) return null;
    try {
      const res = await withTimeout(
        fetch(endpoint.url, { signal, headers: { Accept: 'application/json' } }),
        5000,
        null
      );
      if (!res || !res.ok) continue;
      const text = await res.text();
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        continue;
      }
      const parsed = endpoint.parse(data);
      if (!parsed) continue;

      const label = parsed.city || parsed.region || formatCoordLabel(parsed.lat, parsed.lon);
      const subLabel = [parsed.region, parsed.country]
        .filter((v, i, arr) => v && v !== label && arr.indexOf(v) === i)
        .join(', ');

      return {
        lat: parsed.lat,
        lon: parsed.lon,
        accuracyMeters: null,
        label,
        subLabel,
        locality: parsed.city || undefined,
        state: parsed.region || undefined,
        country: parsed.country || undefined,
        source: 'ip-fallback',
        updatedAt: Date.now(),
      };
    } catch {
      if (signal?.aborted) return null;
    }
  }
  return null;
}

function getPrecisionTier(accuracyMeters: number | null): LiveLocationState['precisionTier'] {
  if (accuracyMeters === null) return 'coarse';
  if (accuracyMeters <= 60) return 'high';
  if (accuracyMeters <= 300) return 'moderate';
  return 'coarse';
}

export function toLiveLocationState(
  loc: ReliableLocation | null,
  isWatching: boolean
): LiveLocationState | null {
  if (!loc) return null;
  return {
    lat: loc.lat,
    lon: loc.lon,
    accuracyMeters: loc.accuracyMeters ?? 5000,
    headingDeg: null,
    speedMps: null,
    placeLabel: loc.label,
    subLabel: loc.subLabel,
    streetLine: loc.streetLine,
    locality: loc.locality,
    district: loc.district,
    state: loc.state,
    postcode: loc.postcode,
    country: loc.country,
    timestamp: loc.updatedAt,
    isLiveWatching: isWatching,
    precisionTier: getPrecisionTier(loc.accuracyMeters),
  };
}

export function useReliableLiveLocation(options: UseReliableLiveLocationOptions = {}) {
  const autoStart = options.autoStart ?? true;
  const onLocationUpdateRef = useRef(options.onLocationUpdate);
  onLocationUpdateRef.current = options.onLocationUpdate;

  const [location, setLocation] = useState<ReliableLocation | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [isWatching, setIsWatching] = useState<boolean>(false);
  const [statusText, setStatusText] = useState<string>('Ready');

  const watchIdRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const geocodeAbortRef = useRef<AbortController | null>(null);
  const bestAccuracyRef = useRef<number>(Infinity);
  const lastEmittedCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  const hasFlownThisCycleRef = useRef<boolean>(false);

  const clearActiveWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsWatching(false);
  }, []);

  const stopTracking = useCallback(() => {
    abortRef.current?.abort();
    geocodeAbortRef.current?.abort();
    clearActiveWatch();
    setIsLocating(false);
    setStatusText('Live GPS paused');
  }, [clearActiveWatch]);

  const emitLocation = useCallback(
    (next: ReliableLocation, forceFly: boolean, isInitialFix: boolean) => {
      setLocation(next);

      const prev = lastEmittedCoordsRef.current;
      const movedKm = prev ? haversineKm(prev.lat, prev.lon, next.lat, next.lon) : Infinity;
      const shouldFlyCamera = forceFly || !hasFlownThisCycleRef.current || movedKm > 0.25;

      if (shouldFlyCamera) {
        hasFlownThisCycleRef.current = true;
      }
      lastEmittedCoordsRef.current = { lat: next.lat, lon: next.lon };

      onLocationUpdateRef.current?.(next, { shouldFlyCamera, isInitialFix });
    },
    []
  );

  const resolveAndSync = useCallback(
    async (
      lat: number,
      lon: number,
      accuracyMeters: number | null,
      source: ReliableLocationSource,
      parentSignal: AbortSignal,
      options?: {
        initialLabel?: string;
        initialSubLabel?: string;
        initialRegion?: string;
        initialCountry?: string;
        forceFly?: boolean;
      }
    ) => {
      const coordFallback = formatCoordLabel(lat, lon);
      const immediateLoc: ReliableLocation = {
        lat,
        lon,
        accuracyMeters,
        label: options?.initialLabel || coordFallback,
        subLabel:
          options?.initialSubLabel ||
          (accuracyMeters != null ? `Accuracy ±${Math.round(accuracyMeters)}m` : 'Network estimate'),
        locality: options?.initialLabel || undefined,
        state: options?.initialRegion || undefined,
        country: options?.initialCountry || undefined,
        source,
        updatedAt: Date.now(),
      };

      // 1. Immediately push coordinates so map camera, pin, and weather/AQI sync without waiting for geocoding
      emitLocation(immediateLoc, Boolean(options?.forceFly), true);

      // 2. Cancel any prior reverse geocode request and fetch distance-verified global address
      geocodeAbortRef.current?.abort();
      const geoController = new AbortController();
      geocodeAbortRef.current = geoController;

      const onParentAbort = () => geoController.abort();
      parentSignal.addEventListener('abort', onParentAbort, { once: true });

      try {
        const resolved = await withTimeout(
          resolveGlobalLocation(lat, lon, geoController.signal),
          5500,
          null
        );
        if (parentSignal.aborted || geoController.signal.aborted || !resolved) return;

        if (resolved.source === 'COORDINATES_ONLY') {
          return;
        }

        const enriched: ReliableLocation = {
          lat,
          lon,
          accuracyMeters,
          label: resolved.primaryArea || immediateLoc.label,
          subLabel: resolved.breadcrumb || immediateLoc.subLabel,
          locality: resolved.primaryArea || immediateLoc.locality,
          district: resolved.secondaryArea || undefined,
          state: resolved.region || immediateLoc.state,
          postcode: resolved.postalCode || undefined,
          country: resolved.country || immediateLoc.country,
          source,
          updatedAt: Date.now(),
        };

        emitLocation(enriched, false, false);
      } catch {
        // Keep immediate coordinates/IP label if reverse geocoder fails or is rate-limited
      } finally {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    },
    [emitLocation]
  );

  const fetchLiveLocation = useCallback(() => {
    abortRef.current?.abort();
    geocodeAbortRef.current?.abort();
    clearActiveWatch();

    const controller = new AbortController();
    abortRef.current = controller;
    bestAccuracyRef.current = Infinity;
    hasFlownThisCycleRef.current = false;
    lastEmittedCoordsRef.current = null;

    setIsLocating(true);
    setStatusText('Requesting live location...');

    const runIpFallback = async (reason: string) => {
      if (controller.signal.aborted) return;
      setStatusText(`${reason} — checking network location...`);
      const ipLoc = await fetchIpFallbackLocation(controller.signal);
      if (controller.signal.aborted) return;
      if (ipLoc) {
        setStatusText('Live network location synced');
        setIsLocating(false);
        await resolveAndSync(ipLoc.lat, ipLoc.lon, null, 'ip-fallback', controller.signal, {
          initialLabel: ipLoc.label,
          initialSubLabel: ipLoc.subLabel,
          initialRegion: ipLoc.state,
          initialCountry: ipLoc.country,
          forceFly: true,
        });
      } else {
        setStatusText('Unable to detect live location. Click map to pin.');
        setIsLocating(false);
      }
    };

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      void runIpFallback('GPS unavailable');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (controller.signal.aborted) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (Number.isFinite(accuracy)) {
          bestAccuracyRef.current = accuracy;
        }
        const roundedAcc = Number.isFinite(accuracy) ? Math.round(accuracy) : null;
        setStatusText(
          roundedAcc !== null ? `Live GPS synced (±${roundedAcc}m)` : 'Live GPS synced'
        );
        setIsLocating(false);
        setIsWatching(true);

        void resolveAndSync(latitude, longitude, accuracy, 'gps', controller.signal, {
          forceFly: true,
        });

        // Start continuous watch for tighter accuracy updates
        watchIdRef.current = navigator.geolocation.watchPosition(
          (nextPos) => {
            if (controller.signal.aborted) return;
            const nextLat = nextPos.coords.latitude;
            const nextLon = nextPos.coords.longitude;
            const nextAcc = nextPos.coords.accuracy;

            // Ignore wildly coarse jitter once a tighter lock has been established
            if (
              Number.isFinite(nextAcc) &&
              Number.isFinite(bestAccuracyRef.current) &&
              bestAccuracyRef.current <= 300 &&
              nextAcc > bestAccuracyRef.current * 3 &&
              nextAcc > 500
            ) {
              return;
            }

            const prevCoords = lastEmittedCoordsRef.current;
            const movedKm = prevCoords
              ? haversineKm(prevCoords.lat, prevCoords.lon, nextLat, nextLon)
              : Infinity;
            const improvedAccuracy =
              Number.isFinite(nextAcc) && nextAcc < bestAccuracyRef.current - 5;

            if (!improvedAccuracy && movedKm < 0.05) {
              return;
            }

            if (Number.isFinite(nextAcc) && nextAcc < bestAccuracyRef.current) {
              bestAccuracyRef.current = nextAcc;
            }

            const nextRoundedAcc = Number.isFinite(nextAcc) ? Math.round(nextAcc) : null;
            setStatusText(
              nextRoundedAcc !== null
                ? `Live GPS updated (±${nextRoundedAcc}m)`
                : 'Live GPS updated'
            );

            void resolveAndSync(nextLat, nextLon, nextAcc, 'gps', controller.signal);
          },
          () => {
            // Keep existing GPS fix on transient watch error
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        );
      },
      (err) => {
        if (controller.signal.aborted) return;
        void runIpFallback(err.message || 'GPS denied/timed out');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  }, [clearActiveWatch, resolveAndSync]);

  const setManualPinLocation = useCallback(
    (lat: number, lon: number) => {
      abortRef.current?.abort();
      geocodeAbortRef.current?.abort();
      clearActiveWatch();

      const controller = new AbortController();
      abortRef.current = controller;
      bestAccuracyRef.current = 5;
      hasFlownThisCycleRef.current = true;
      lastEmittedCoordsRef.current = { lat, lon };

      setIsLocating(false);
      setStatusText(`Exact pin set (${formatCoordLabel(lat, lon)})`);
      void resolveAndSync(lat, lon, 5, 'manual', controller.signal, { forceFly: false });
    },
    [clearActiveWatch, resolveAndSync]
  );

  useEffect(() => {
    if (autoStart) {
      fetchLiveLocation();
    }
    return () => {
      abortRef.current?.abort();
      geocodeAbortRef.current?.abort();
      if (
        watchIdRef.current !== null &&
        typeof navigator !== 'undefined' &&
        'geolocation' in navigator
      ) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [autoStart, fetchLiveLocation]);

  return {
    location,
    setLocation,
    isLocating,
    isWatching,
    statusText,
    fetchLiveLocation,
    stopTracking,
    setManualPinLocation,
  };
}
