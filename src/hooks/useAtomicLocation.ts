import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatCoordLabel,
  resolveGlobalLocation,
} from '../services/globalLocationResolver';
import { withTimeout } from '../utils/withTimeout';
import {
  MAX_LIVE_GEOCODE_KM,
  isWithinLiveGeocodeRadius,
  shouldAcceptLiveFix,
} from './useActualLiveLocationOnly';
import {
  formatGpsStatusMessage,
  isCoarseAccuracy,
} from '../services/accurateLocationAndPin';

export type AtomicLocationSource = 'gps' | 'ip-fallback' | 'search' | 'map-click';

export interface AtomicLocation {
  requestId: number;
  lat: number;
  lon: number;
  label: string;
  subLabel: string;
  district?: string;
  state?: string;
  country?: string;
  postcode?: string;
  pinVerified?: boolean;
  postOfficeMatch?: string | null;
  accuracyMeters: number | null;
  isCoarse?: boolean;
  source: AtomicLocationSource;
  updatedAt: number;
}

export interface UseAtomicLocationOptions {
  onCommit?: (loc: AtomicLocation, meta: { shouldFlyCamera: boolean }) => void;
}

/**
 * Single-source-of-truth location manager with strict live-only GPS lock.
 * - Uses monotonic requestId + AbortController so stale reverse-geocode
 *   responses or delayed callbacks can NEVER overwrite activeLocation.
 * - NEVER falls back to IP geolocation, presets, or unrelated cities.
 * - Uses getCurrentPosition + watchPosition with a > 2 km jump guard
 *   (rejects jumps unless reported accuracy genuinely improves).
 * - Rejects reverse-geocode results > 1.5 km away from the fetched coords.
 */
export function useAtomicLocation(options: UseAtomicLocationOptions = {}) {
  const onCommitRef = useRef(options.onCommit);
  onCommitRef.current = options.onCommit;

  const [activeLocation, setActiveLocation] = useState<AtomicLocation | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('Ready');
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [liveOnlyMode, setLiveOnlyMode] = useState<boolean>(false);

  const reqCounterRef = useRef<number>(0);
  const watchSessionRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const anchorRef = useRef<{ lat: number; lon: number; accuracy: number } | null>(null);

  const clearWatch = useCallback(() => {
    watchSessionRef.current += 1;
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const cancelInFlight = useCallback(() => {
    reqCounterRef.current += 1;
    clearWatch();
    abortRef.current?.abort();
    abortRef.current = null;
    anchorRef.current = null;
    setIsLocating(false);
    setLiveOnlyMode(false);
  }, [clearWatch]);

  const commit = useCallback(
    (next: AtomicLocation, shouldFlyCamera: boolean) => {
      setActiveLocation(next);
      onCommitRef.current?.(next, { shouldFlyCamera });
    },
    []
  );

  const resolveAndCommit = useCallback(
    async (
      lat: number,
      lon: number,
      accuracyMeters: number | null,
      source: AtomicLocationSource,
      shouldFlyCamera: boolean,
      initialHint?: { label?: string; subLabel?: string; state?: string; country?: string }
    ) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

      const myReqId = ++reqCounterRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLocating(true);
      const coordFallback = formatCoordLabel(lat, lon);
      const immediateLabel = initialHint?.label?.trim() || coordFallback;
      const coarse = isCoarseAccuracy(accuracyMeters);
      const immediateSubLabel =
        initialHint?.subLabel?.trim() ||
        (accuracyMeters != null
          ? formatGpsStatusMessage(source, accuracyMeters, immediateLabel)
          : 'Selected point');

      // Immediately commit atomic coordinates so header, pin, card, and weather share identical lat/lon
      commit(
        {
          requestId: myReqId,
          lat,
          lon,
          label: immediateLabel,
          subLabel: immediateSubLabel,
          state: initialHint?.state,
          country: initialHint?.country,
          accuracyMeters,
          isCoarse: coarse,
          source,
          updatedAt: Date.now(),
        },
        shouldFlyCamera
      );

      try {
        const resolved = await withTimeout(
          resolveGlobalLocation(lat, lon, controller.signal),
          5500,
          null
        );

        if (controller.signal.aborted || myReqId !== reqCounterRef.current) return;

        // Strictly reject any geocoder result outside 1.5 km from fetched coordinates
        if (
          !resolved ||
          resolved.source === 'COORDINATES_ONLY' ||
          !isWithinLiveGeocodeRadius(lat, lon, resolved.lat, resolved.lon, MAX_LIVE_GEOCODE_KM)
        ) {
          setStatusMessage(
            source === 'gps' && accuracyMeters != null
              ? formatGpsStatusMessage(source, accuracyMeters)
              : `Using coordinates ${coordFallback}`
          );
          return;
        }

        const finalLabel = resolved.primaryArea || immediateLabel;
        const finalSub = resolved.breadcrumb || immediateSubLabel;
        const resolvedCountry = (resolved.country || initialHint?.country || '').trim();
        let verifiedPostcode: string | undefined;
        let pinVerified = false;

        if (resolved.source === 'GOOGLE_GEOCODE' && resolved.postalCode) {
          verifiedPostcode = resolved.postalCode;
          pinVerified = true;
        }

        commit(
          {
            requestId: myReqId,
            lat,
            lon,
            label: finalLabel,
            subLabel: finalSub,
            district: resolved.secondaryArea || undefined,
            state: resolved.region || initialHint?.state,
            country: resolvedCountry || undefined,
            postcode: verifiedPostcode,
            pinVerified,
            postOfficeMatch: null,
            accuracyMeters,
            isCoarse: coarse,
            source,
            updatedAt: Date.now(),
          },
          false
        );

        setStatusMessage(formatGpsStatusMessage(source, accuracyMeters, finalLabel));
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError' && myReqId === reqCounterRef.current) {
          setStatusMessage(
            source === 'gps' && accuracyMeters != null
              ? formatGpsStatusMessage(source, accuracyMeters)
              : `Using coordinates ${coordFallback}`
          );
        }
      } finally {
        if (myReqId === reqCounterRef.current) {
          setIsLocating(false);
        }
      }
    },
    [commit]
  );

  const relockGps = useCallback(() => {
    clearWatch();
    const myWatchSession = watchSessionRef.current;
    const myReqId = ++reqCounterRef.current;
    abortRef.current?.abort();
    abortRef.current = null;
    anchorRef.current = null;

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setIsLocating(false);
      setLiveOnlyMode(false);
      setStatusMessage('Geolocation is not supported on this device.');
      return;
    }

    setIsLocating(true);
    setLiveOnlyMode(true);
    setStatusMessage('Fetching your actual live location...');

    const handlePos = (pos: GeolocationPosition, isInitial: boolean) => {
      if (myWatchSession !== watchSessionRef.current) {
        return;
      }
      const { latitude, longitude, accuracy } = pos.coords;
      const safeAcc = Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : 0;

      if (!shouldAcceptLiveFix(anchorRef.current, latitude, longitude, safeAcc)) {
        return;
      }

      anchorRef.current = { lat: latitude, lon: longitude, accuracy: safeAcc };
      void resolveAndCommit(
        latitude,
        longitude,
        Number.isFinite(accuracy) ? accuracy : null,
        'gps',
        isInitial
      );
    };

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (myWatchSession !== watchSessionRef.current || myReqId !== reqCounterRef.current) return;
        handlePos(pos, true);

        watchIdRef.current = navigator.geolocation.watchPosition(
          (nextPos) => {
            if (myWatchSession !== watchSessionRef.current) return;
            handlePos(nextPos, false);
          },
          () => {
            // Keep the current verified actual position on transient watch errors
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        );
      },
      (err) => {
        if (myWatchSession !== watchSessionRef.current || myReqId !== reqCounterRef.current) return;
        setIsLocating(false);
        setLiveOnlyMode(false);
        setStatusMessage(
          err.message ||
            'Location permission denied. Enable location access to fetch live position.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [clearWatch, resolveAndCommit]);

  const setFromMapClick = useCallback(
    (lat: number, lon: number) => {
      clearWatch();
      anchorRef.current = null;
      setLiveOnlyMode(false);
      void resolveAndCommit(lat, lon, null, 'map-click', false);
    },
    [clearWatch, resolveAndCommit]
  );

  /**
   * Aligns atomic state to an externally selected location (e.g. search bar,
   * directory modal, or map anchor click) and cancels any in-flight GPS lookup
   * or watchPosition stream so it can never overwrite the user's chosen place.
   */
  const syncExternalSelection = useCallback(
    (params: {
      lat: number;
      lon: number;
      label: string;
      subLabel?: string;
      district?: string;
      state?: string;
      country?: string;
      postcode?: string;
      accuracyMeters?: number | null;
      source?: AtomicLocationSource;
    }) => {
      clearWatch();
      anchorRef.current = null;
      const nextReqId = ++reqCounterRef.current;
      abortRef.current?.abort();
      abortRef.current = null;
      setIsLocating(false);
      const nextSource = params.source ?? 'search';
      setLiveOnlyMode(nextSource === 'gps');
      setActiveLocation({
        requestId: nextReqId,
        lat: params.lat,
        lon: params.lon,
        label: params.label,
        subLabel: params.subLabel || formatCoordLabel(params.lat, params.lon),
        district: params.district,
        state: params.state,
        country: params.country,
        postcode: params.postcode,
        accuracyMeters:
          typeof params.accuracyMeters === 'number' && Number.isFinite(params.accuracyMeters)
            ? params.accuracyMeters
            : null,
        isCoarse: isCoarseAccuracy(params.accuracyMeters),
        source: nextSource,
        updatedAt: Date.now(),
      });
      setStatusMessage(formatGpsStatusMessage(nextSource, params.accuracyMeters, params.label));
    },
    [clearWatch]
  );

  useEffect(() => {
    return () => {
      clearWatch();
      abortRef.current?.abort();
    };
  }, [clearWatch]);

  return {
    activeLocation,
    isLocating,
    liveOnlyMode,
    statusMessage,
    relockGps,
    setFromMapClick,
    syncExternalSelection,
    cancelInFlight,
  };
}
