import { useCallback, useEffect, useRef, useState } from 'react';
import { buildPrecisePlaceFromAddress } from '../services/preciseLocation';

export interface LiveLocationState {
  lat: number;
  lon: number;
  accuracyMeters: number;
  headingDeg: number | null;
  speedMps: number | null;
  placeLabel: string;
  subLabel: string;
  streetLine?: string;
  locality?: string;
  district?: string;
  state?: string;
  postcode?: string;
  country?: string;
  timestamp: number;
  isLiveWatching: boolean;
  precisionTier: 'high' | 'moderate' | 'coarse';
}

export interface UseLiveAccurateLocationOptions {
  maxAcceptedAccuracyMeters?: number;
  autoStart?: boolean;
  onLocationUpdate?: (loc: LiveLocationState) => void;
}

function getPrecisionTier(accuracyMeters: number): LiveLocationState['precisionTier'] {
  if (accuracyMeters <= 60) return 'high';
  if (accuracyMeters <= 300) return 'moderate';
  return 'coarse';
}

function formatCoordFallback(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(5)}°${lon >= 0 ? 'E' : 'W'}`;
}

export function useLiveAccurateLocation(
  options: number | UseLiveAccurateLocationOptions = 500
) {
  const normalizedOptions: UseLiveAccurateLocationOptions =
    typeof options === 'number'
      ? { maxAcceptedAccuracyMeters: options, autoStart: true }
      : options;

  const maxAcceptedAccuracyMeters = normalizedOptions.maxAcceptedAccuracyMeters ?? 500;
  const autoStart = normalizedOptions.autoStart ?? false;
  const onLocationUpdateRef = useRef(normalizedOptions.onLocationUpdate);
  onLocationUpdateRef.current = normalizedOptions.onLocationUpdate;

  const [liveLocation, setLiveLocation] = useState<LiveLocationState | null>(null);
  const [isWatching, setIsWatching] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('Idle');

  const watchIdRef = useRef<number | null>(null);
  const bestAccuracyRef = useRef<number>(Infinity);
  const geocodeAbortRef = useRef<AbortController | null>(null);

  const reverseGeocodeLive = useCallback(
    async (
      lat: number,
      lon: number,
      accuracyMeters: number,
      headingDeg: number | null,
      speedMps: number | null,
      timestamp: number,
      watching: boolean
    ) => {
      geocodeAbortRef.current?.abort();
      const controller = new AbortController();
      geocodeAbortRef.current = controller;

      const precisionTier = getPrecisionTier(accuracyMeters);
      const coordFallback = formatCoordFallback(lat, lon);

      // Immediately update exact coordinates & accuracy before reverse geocode completes
      setLiveLocation((prev) => ({
        lat,
        lon,
        accuracyMeters,
        headingDeg,
        speedMps,
        placeLabel: prev?.placeLabel ?? coordFallback,
        subLabel: prev?.subLabel ?? `Accuracy ±${Math.round(accuracyMeters)}m`,
        timestamp,
        isLiveWatching: watching,
        precisionTier,
      }));

      try {
        const url =
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
          `&lat=${encodeURIComponent(lat.toFixed(6))}` +
          `&lon=${encodeURIComponent(lon.toFixed(6))}` +
          `&zoom=18&addressdetails=1&accept-language=en`;

        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return;

        const data = await res.json();
        if (controller.signal.aborted) return;

        const addr: Record<string, string | undefined> = data.address || {};
        const precise = buildPrecisePlaceFromAddress(addr, lat, lon, accuracyMeters);

        const primary =
          precise.locality ||
          precise.townOrCity ||
          precise.displayTitle ||
          coordFallback;

        const details = [
          precise.streetLine || '',
          precise.district || '',
          precise.state || '',
          precise.postcode || '',
        ].filter((item, idx, arr) => item && item !== primary && arr.indexOf(item) === idx);

        const nextState: LiveLocationState = {
          lat,
          lon,
          accuracyMeters,
          headingDeg,
          speedMps,
          placeLabel: primary,
          subLabel: details.join(', '),
          streetLine: precise.streetLine || undefined,
          locality: precise.locality || precise.townOrCity || primary,
          district: precise.district || undefined,
          state: precise.state || undefined,
          postcode: precise.postcode || undefined,
          country: precise.country || undefined,
          timestamp,
          isLiveWatching: watching,
          precisionTier,
        };

        setLiveLocation(nextState);
        onLocationUpdateRef.current?.(nextState);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          // Keep exact coordinates even if reverse geocode is temporarily rate-limited
        }
      }
    },
    []
  );

  const stopLiveTracking = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    geocodeAbortRef.current?.abort();
    setIsWatching(false);
    setStatusMessage('Live GPS paused');
  }, []);

  const startLiveTracking = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setStatusMessage('Geolocation is not supported on this device.');
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    bestAccuracyRef.current = Infinity;
    setIsWatching(true);
    setStatusMessage('Acquiring high-accuracy GPS fix...');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, heading, speed } = pos.coords;

        // Ignore wildly coarse jumps once we already have a tighter high-accuracy lock
        if (
          accuracy > maxAcceptedAccuracyMeters &&
          bestAccuracyRef.current <= maxAcceptedAccuracyMeters
        ) {
          setStatusMessage(
            `Ignored coarse fix (±${Math.round(accuracy)}m); keeping ±${Math.round(
              bestAccuracyRef.current
            )}m lock.`
          );
          return;
        }

        if (accuracy < bestAccuracyRef.current) {
          bestAccuracyRef.current = accuracy;
        }

        setStatusMessage(
          accuracy > 250
            ? `Refining GPS (±${Math.round(accuracy)}m)...`
            : `Live GPS locked (±${Math.round(accuracy)}m)`
        );

        void reverseGeocodeLive(
          latitude,
          longitude,
          accuracy,
          heading,
          speed,
          pos.timestamp,
          true
        );
      },
      (err) => {
        setStatusMessage(err.message || 'Location permission denied or unavailable.');
        setIsWatching(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  }, [maxAcceptedAccuracyMeters, reverseGeocodeLive]);

  const setManualPinLocation = useCallback(
    (lat: number, lon: number) => {
      stopLiveTracking();
      bestAccuracyRef.current = 5;
      setStatusMessage(`Exact pin set (${formatCoordFallback(lat, lon)})`);
      void reverseGeocodeLive(lat, lon, 5, null, null, Date.now(), false);
    },
    [reverseGeocodeLive, stopLiveTracking]
  );

  useEffect(() => {
    if (autoStart) {
      startLiveTracking();
    }
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      geocodeAbortRef.current?.abort();
    };
  }, [autoStart, startLiveTracking]);

  return {
    liveLocation,
    isWatching,
    statusMessage,
    startLiveTracking,
    stopLiveTracking,
    setManualPinLocation,
  };
}
