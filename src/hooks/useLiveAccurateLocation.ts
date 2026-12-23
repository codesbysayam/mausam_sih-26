import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveMicroLocation } from '../services/microLocation';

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
        const micro = await resolveMicroLocation(lat, lon, controller.signal);
        if (controller.signal.aborted) return;

        const nextState: LiveLocationState = {
          lat,
          lon,
          accuracyMeters,
          headingDeg,
          speedMps,
          placeLabel: micro.microName || coordFallback,
          subLabel: micro.breadcrumb,
          streetLine: micro.road || undefined,
          locality: micro.microName || micro.locality || micro.town || undefined,
          district: micro.district || undefined,
          state: micro.state || undefined,
          postcode: micro.postcode || undefined,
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
            ? `Refining device location (±${Math.round(accuracy)}m)...`
            : `Device location (±${Math.round(accuracy)}m)`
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
