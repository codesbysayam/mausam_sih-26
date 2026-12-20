import { useCallback, useEffect, useRef, useState } from 'react';

export interface ActualLiveLocation {
  lat: number;
  lon: number;
  accuracyMeters: number;
  label: string;
  subLabel: string;
  district?: string;
  state?: string;
  country?: string;
  postcode?: string;
  updatedAt: number;
}

export const MAX_LIVE_JUMP_KM = 2;
export const MAX_LIVE_GEOCODE_KM = 1.5;

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) *
      Math.cos((bLat * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export function formatLiveCoords(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}°${ns}, ${Math.abs(lon).toFixed(5)}°${ew}`;
}

/**
 * Guards against sudden erroneous GPS jumps (> 2 km) unless the new fix
 * genuinely improves reported accuracy at the user's real position.
 */
export function shouldAcceptLiveFix(
  prevAnchor: { lat: number; lon: number; accuracy: number } | null,
  nextLat: number,
  nextLon: number,
  nextAccuracy: number
): boolean {
  if (!Number.isFinite(nextLat) || !Number.isFinite(nextLon)) return false;
  if (!prevAnchor) return true;
  const jumpKm = distanceKm(prevAnchor.lat, prevAnchor.lon, nextLat, nextLon);
  if (jumpKm > MAX_LIVE_JUMP_KM && nextAccuracy >= prevAnchor.accuracy) {
    return false;
  }
  return true;
}

/**
 * Strict 1.5 km Haversine validation for reverse-geocode responses tied
 * to a live GPS fix so mismatched administrative polygons never overwrite
 * the user's real position.
 */
export function isWithinLiveGeocodeRadius(
  targetLat: number,
  targetLon: number,
  returnedLat: unknown,
  returnedLon: unknown,
  maxKm: number = MAX_LIVE_GEOCODE_KM
): boolean {
  const rLat = Number(returnedLat);
  const rLon = Number(returnedLon);
  if (
    !Number.isFinite(targetLat) ||
    !Number.isFinite(targetLon) ||
    !Number.isFinite(rLat) ||
    !Number.isFinite(rLon)
  ) {
    return false;
  }
  return distanceKm(targetLat, targetLon, rLat, rLon) <= maxKm;
}

export interface UseActualLiveLocationOnlyOptions {
  /** Whether to request live browser GPS immediately on mount (default: true). */
  autoStart?: boolean;
  /** Optional callback invoked whenever a verified actual live fix commits. */
  onFixCommitted?: (loc: ActualLiveLocation, isInitialFix: boolean) => void;
}

export function useActualLiveLocationOnly(options: UseActualLiveLocationOnlyOptions = {}) {
  const { autoStart = true, onFixCommitted } = options;
  const onFixCommittedRef = useRef(onFixCommitted);
  onFixCommittedRef.current = onFixCommitted;

  const [liveLocation, setLiveLocation] = useState<ActualLiveLocation | null>(null);
  const [status, setStatus] = useState<string>('Fetching actual live location...');
  const [loading, setLoading] = useState<boolean>(autoStart);
  const [liveOnlyMode, setLiveOnlyMode] = useState<boolean>(false);

  const watchIdRef = useRef<number | null>(null);
  const anchorCoordsRef = useRef<{ lat: number; lon: number; accuracy: number } | null>(null);
  const geocodeAbortRef = useRef<AbortController | null>(null);
  const hasCommittedInitialRef = useRef<boolean>(false);
  const sessionIdRef = useRef<number>(0);

  const stopLiveTracking = useCallback(() => {
    sessionIdRef.current += 1;
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    geocodeAbortRef.current?.abort();
    geocodeAbortRef.current = null;
    setLoading(false);
    setLiveOnlyMode(false);
  }, []);

  const commitActualPosition = useCallback(
    async (lat: number, lon: number, accuracyMeters: number, sessionId: number) => {
      if (sessionId !== sessionIdRef.current) return;
      const safeAccuracy = Number.isFinite(accuracyMeters) && accuracyMeters >= 0 ? accuracyMeters : 0;
      const prevAnchor = anchorCoordsRef.current;

      // Guard against sudden erroneous jumps (> 2 km) unless accuracy improves genuinely
      if (!shouldAcceptLiveFix(prevAnchor, lat, lon, safeAccuracy)) {
        return;
      }

      const isInitialFix = !hasCommittedInitialRef.current;
      hasCommittedInitialRef.current = true;
      anchorCoordsRef.current = { lat, lon, accuracy: safeAccuracy };

      geocodeAbortRef.current?.abort();
      const controller = new AbortController();
      geocodeAbortRef.current = controller;

      const coordText = formatLiveCoords(lat, lon);

      const provisional: ActualLiveLocation = {
        lat,
        lon,
        accuracyMeters: safeAccuracy,
        label:
          prevAnchor && distanceKm(prevAnchor.lat, prevAnchor.lon, lat, lon) < 0.25 && liveLocation?.label
            ? liveLocation.label
            : coordText,
        subLabel: `Live GPS · ±${Math.round(safeAccuracy)}m`,
        updatedAt: Date.now(),
      };

      setLiveOnlyMode(true);
      setLiveLocation((prev) => {
        const next: ActualLiveLocation = {
          lat,
          lon,
          accuracyMeters: safeAccuracy,
          label: prev && distanceKm(prev.lat, prev.lon, lat, lon) < 0.25 ? prev.label : coordText,
          subLabel: `Live GPS · ±${Math.round(safeAccuracy)}m`,
          district: prev && distanceKm(prev.lat, prev.lon, lat, lon) < 0.25 ? prev.district : undefined,
          state: prev && distanceKm(prev.lat, prev.lon, lat, lon) < 0.25 ? prev.state : undefined,
          country: prev && distanceKm(prev.lat, prev.lon, lat, lon) < 0.25 ? prev.country : undefined,
          postcode: prev && distanceKm(prev.lat, prev.lon, lat, lon) < 0.25 ? prev.postcode : undefined,
          updatedAt: Date.now(),
        };
        return next;
      });
      setStatus(`Live location locked (±${Math.round(safeAccuracy)}m)`);
      onFixCommittedRef.current?.(provisional, isInitialFix);

      try {
        const url =
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
          `&lat=${encodeURIComponent(lat.toFixed(6))}` +
          `&lon=${encodeURIComponent(lon.toFixed(6))}` +
          `&zoom=18&addressdetails=1`;

        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json', 'Accept-Language': 'en' },
        });
        if (!res.ok || controller.signal.aborted || sessionId !== sessionIdRef.current) return;

        const data = await res.json();
        if (controller.signal.aborted || sessionId !== sessionIdRef.current) return;

        // Strictly reject reverse-geocode results > 1.5 km from fetched GPS coordinates
        if (!isWithinLiveGeocodeRadius(lat, lon, data?.lat, data?.lon, MAX_LIVE_GEOCODE_KM)) {
          const fallbackOnly: ActualLiveLocation = {
            lat,
            lon,
            accuracyMeters: safeAccuracy,
            label: coordText,
            subLabel: `Live GPS · ±${Math.round(safeAccuracy)}m`,
            updatedAt: Date.now(),
          };
          setLiveLocation(fallbackOnly);
          setStatus(`Live location locked (±${Math.round(safeAccuracy)}m)`);
          onFixCommittedRef.current?.(fallbackOnly, false);
          return;
        }

        const a: Record<string, string | undefined> = data?.address || {};
        const label = (
          a.neighbourhood ||
          a.quarter ||
          a.suburb ||
          a.village ||
          a.hamlet ||
          a.town ||
          a.city_district ||
          a.city ||
          a.county ||
          coordText
        ).trim();

        const district = (a.state_district || a.county || a.city_district || a.city || '')
          .replace(/\b(district|division)\b/gi, '')
          .trim();
        const state = (a.state || a.region || '').trim();
        const country = (a.country || '').trim();
        const postcode = (a.postcode || '').trim();

        const subParts = [
          (a.road || '').trim(),
          district,
          state,
          country,
          postcode ? postcode : '',
        ].filter((v, i, arr) => v && v.toLowerCase() !== label.toLowerCase() && arr.indexOf(v) === i);

        const resolvedLoc: ActualLiveLocation = {
          lat,
          lon,
          accuracyMeters: safeAccuracy,
          label,
          subLabel: subParts.join(' · ') || `Live GPS · ±${Math.round(safeAccuracy)}m`,
          district: district || undefined,
          state: state || undefined,
          country: country || undefined,
          postcode: postcode || undefined,
          updatedAt: Date.now(),
        };

        setLiveLocation(resolvedLoc);
        setStatus(`Live location locked (±${Math.round(safeAccuracy)}m)`);
        onFixCommittedRef.current?.(resolvedLoc, false);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError' && sessionId === sessionIdRef.current) {
          setStatus(`Live GPS active (${coordText})`);
        }
      }
    },
    [liveLocation?.label]
  );

  const fetchActualLiveLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLoading(false);
      setLiveOnlyMode(false);
      setStatus('Geolocation is not supported on this device.');
      return;
    }

    const mySessionId = ++sessionIdRef.current;

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    geocodeAbortRef.current?.abort();
    geocodeAbortRef.current = null;

    anchorCoordsRef.current = null;
    hasCommittedInitialRef.current = false;
    setLoading(true);
    setLiveOnlyMode(true);
    setStatus('Fetching your actual live location...');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (mySessionId !== sessionIdRef.current) return;
        setLoading(false);
        void commitActualPosition(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          mySessionId
        );

        watchIdRef.current = navigator.geolocation.watchPosition(
          (next) => {
            if (mySessionId !== sessionIdRef.current) return;
            void commitActualPosition(
              next.coords.latitude,
              next.coords.longitude,
              next.coords.accuracy,
              mySessionId
            );
          },
          () => {
            // Keep current actual position if watch has a transient glitch
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        );
      },
      (err) => {
        if (mySessionId !== sessionIdRef.current) return;
        setLoading(false);
        setLiveOnlyMode(false);
        setStatus(
          err.message ||
            'Location permission denied. Enable location access to fetch live position.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [commitActualPosition]);

  useEffect(() => {
    if (autoStart) {
      fetchActualLiveLocation();
    }
    return () => {
      sessionIdRef.current += 1;
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      geocodeAbortRef.current?.abort();
    };
    // Only run once on mount according to initial autoStart value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    liveLocation,
    liveOnlyMode,
    status,
    loading,
    fetchActualLiveLocation,
    stopLiveTracking,
  };
}
