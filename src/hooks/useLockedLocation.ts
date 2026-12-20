import { useCallback, useRef, useState } from 'react';
import { buildPrecisePlaceFromAddress } from '../services/preciseLocation';
import { isWithinReverseGeocodeRadius } from '../services/indianAdminLocation';

export type LockedLocationSource = 'search' | 'pin' | 'gps';

export interface LockedPlace {
  lat: number;
  lon: number;
  label: string;
  locality: string;
  district: string;
  state: string;
  postcode?: string;
  accuracyMeters: number | null;
  source: LockedLocationSource;
  lockedAt: number;
}

const MAX_ACCEPTABLE_GPS_ACCURACY_METERS = 500;

/**
 * Reverse-geocodes exact coordinates at Nominatim zoom=18 with addressdetails=1,
 * prioritizing finest-grained local fields so nearby boroughs never overwrite
 * the pinned locality.
 */
async function reverseGeocodeZoom18(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<{ label: string; locality: string; district: string; state: string; postcode?: string }> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
    lat
  )}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1&accept-language=en`;

  const response = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Reverse geocoding failed (${response.status})`);
  }

  const data = await response.json();
  if (!isWithinReverseGeocodeRadius(lat, lon, data?.lat, data?.lon)) {
    throw new Error('Reverse geocode mismatch rejected (>3 km away)');
  }
  const precise = buildPrecisePlaceFromAddress(data?.address || {}, lat, lon);
  const locality = precise.locality || precise.townOrCity || precise.displayTitle || 'Selected Location';
  const label = [precise.streetLine || locality, precise.state, precise.postcode]
    .filter(Boolean)
    .join(', ');

  return {
    label: label || precise.displayTitle,
    locality,
    district: precise.district || '',
    state: precise.state || '',
    postcode: precise.postcode || undefined,
  };
}

/**
 * Manages a user-locked location that cannot be silently overwritten by map zoom/pan
 * events or coarse IP/Wi-Fi geolocation fixes (> 500m accuracy).
 */
export function useLockedLocation(initialPlace: LockedPlace | null = null) {
  const [place, setPlace] = useState<LockedPlace | null>(initialPlace);
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const lockedRef = useRef<boolean>(initialPlace !== null);
  const abortRef = useRef<AbortController | null>(null);

  const lockCoordinates = useCallback(
    async (
      lat: number,
      lon: number,
      source: LockedLocationSource,
      accuracyMeters: number | null = null,
      explicitLabel?: string
    ): Promise<LockedPlace | null> => {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

      // Refuse to overwrite an existing locked location with a coarse GPS fix
      if (
        source === 'gps' &&
        accuracyMeters !== null &&
        accuracyMeters > MAX_ACCEPTABLE_GPS_ACCURACY_METERS &&
        lockedRef.current
      ) {
        setWarning(
          `Coarse GPS (±${Math.round(accuracyMeters)}m). Keeping your pinned location — click the map or search to update.`
        );
        return null;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setWarning(
        source === 'gps' && accuracyMeters !== null && accuracyMeters > MAX_ACCEPTABLE_GPS_ACCURACY_METERS
          ? `Low GPS accuracy (±${Math.round(accuracyMeters)}m). Click your exact spot on the map to drop a pinpoint.`
          : null
      );

      try {
        const resolved = await reverseGeocodeZoom18(lat, lon, controller.signal);
        if (controller.signal.aborted) return null;

        const next: LockedPlace = {
          lat,
          lon,
          label: explicitLabel?.trim() || resolved.label,
          locality: resolved.locality,
          district: resolved.district,
          state: resolved.state,
          postcode: resolved.postcode,
          accuracyMeters,
          source,
          lockedAt: Date.now(),
        };

        lockedRef.current = true;
        setPlace(next);
        return next;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null;

        const fallbackLabel =
          explicitLabel?.trim() ||
          `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
        const fallbackPlace: LockedPlace = {
          lat,
          lon,
          label: fallbackLabel,
          locality: fallbackLabel,
          district: '',
          state: '',
          accuracyMeters,
          source,
          lockedAt: Date.now(),
        };
        lockedRef.current = true;
        setPlace(fallbackPlace);
        return fallbackPlace;
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    []
  );

  const detectHighAccuracyGps = useCallback((): Promise<LockedPlace | null> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setWarning('Geolocation is not supported in this browser. Search or click the map instead.');
      return Promise.resolve(null);
    }

    setLoading(true);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const { latitude, longitude, accuracy } = position.coords;
          const result = await lockCoordinates(
            latitude,
            longitude,
            'gps',
            Number.isFinite(accuracy) ? Math.round(accuracy) : null
          );
          resolve(result);
        },
        (error) => {
          setLoading(false);
          setWarning(error.message || 'Unable to acquire high-accuracy GPS fix.');
          resolve(null);
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 12000,
        }
      );
    });
  }, [lockCoordinates]);

  /**
   * Returns true only when an automatic map viewport event is allowed to update
   * the displayed label (never when the user has already pinned/locked a place).
   */
  const guardAgainstZoomOverwrite = useCallback((): boolean => !lockedRef.current, []);

  const unlock = useCallback(() => {
    lockedRef.current = false;
    setWarning(null);
  }, []);

  return {
    place,
    loading,
    warning,
    isLocked: lockedRef.current,
    lockCoordinates,
    detectHighAccuracyGps,
    guardAgainstZoomOverwrite,
    unlock,
  };
}
