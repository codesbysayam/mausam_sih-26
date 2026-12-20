import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatCoordLabel,
  resolveGlobalLocation,
} from '../services/globalLocationResolver';
import { withTimeout } from '../utils/withTimeout';
import { fetchIpFallbackLocation } from './useReliableLiveLocation';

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
  accuracyMeters: number | null;
  source: AtomicLocationSource;
  updatedAt: number;
}

export interface UseAtomicLocationOptions {
  onCommit?: (loc: AtomicLocation, meta: { shouldFlyCamera: boolean }) => void;
}

/**
 * Single-source-of-truth location manager.
 * Uses a monotonic requestId + AbortController so stale reverse-geocode
 * responses, delayed callbacks, or fallbacks can NEVER overwrite the
 * active location with a different place's coordinates or label.
 */
export function useAtomicLocation(options: UseAtomicLocationOptions = {}) {
  const onCommitRef = useRef(options.onCommit);
  onCommitRef.current = options.onCommit;

  const [activeLocation, setActiveLocation] = useState<AtomicLocation | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('Ready');
  const [isLocating, setIsLocating] = useState<boolean>(false);

  const reqCounterRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  const cancelInFlight = useCallback(() => {
    reqCounterRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLocating(false);
  }, []);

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
      const immediateSubLabel =
        initialHint?.subLabel?.trim() ||
        (accuracyMeters != null
          ? `GPS ±${Math.round(accuracyMeters)}m`
          : source === 'ip-fallback'
          ? 'Network estimate'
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

        if (!resolved || resolved.source === 'COORDINATES_ONLY') {
          setStatusMessage(
            source === 'gps' && accuracyMeters != null
              ? `GPS synced (±${Math.round(accuracyMeters)}m)`
              : source === 'ip-fallback'
              ? `Network location synced`
              : `Using coordinates ${coordFallback}`
          );
          return;
        }

        const finalLabel = resolved.primaryArea || immediateLabel;
        const finalSub = resolved.breadcrumb || immediateSubLabel;

        commit(
          {
            requestId: myReqId,
            lat,
            lon,
            label: finalLabel,
            subLabel: finalSub,
            district: resolved.secondaryArea || undefined,
            state: resolved.region || initialHint?.state,
            country: resolved.country || initialHint?.country,
            postcode: resolved.postalCode || undefined,
            accuracyMeters,
            source,
            updatedAt: Date.now(),
          },
          false
        );

        setStatusMessage(
          source === 'gps' && accuracyMeters != null
            ? `GPS synced (±${Math.round(accuracyMeters)}m)`
            : source === 'ip-fallback'
            ? `Network location: ${finalLabel}`
            : `Location set: ${finalLabel}`
        );
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError' && myReqId === reqCounterRef.current) {
          setStatusMessage(`Using coordinates ${coordFallback}`);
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
    const myReqId = ++reqCounterRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLocating(true);
    setStatusMessage('Fetching live GPS location...');

    const runIpFallback = async (reason: string) => {
      if (controller.signal.aborted || myReqId !== reqCounterRef.current) return;
      setStatusMessage(`${reason} — checking network location...`);
      const ipLoc = await fetchIpFallbackLocation(controller.signal);
      if (controller.signal.aborted || myReqId !== reqCounterRef.current) return;
      if (ipLoc) {
        await resolveAndCommit(ipLoc.lat, ipLoc.lon, null, 'ip-fallback', true, {
          label: ipLoc.label,
          subLabel: ipLoc.subLabel,
          state: ipLoc.state,
          country: ipLoc.country,
        });
      } else {
        setIsLocating(false);
        setStatusMessage('Could not detect live location. Click map to pin.');
      }
    };

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      void runIpFallback('Geolocation unavailable');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (controller.signal.aborted || myReqId !== reqCounterRef.current) return;
        const { latitude, longitude, accuracy } = pos.coords;
        void resolveAndCommit(
          latitude,
          longitude,
          Number.isFinite(accuracy) ? accuracy : null,
          'gps',
          true
        );
      },
      (err) => {
        if (controller.signal.aborted || myReqId !== reqCounterRef.current) return;
        void runIpFallback(err.message || 'GPS unavailable');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [resolveAndCommit]);

  const setFromMapClick = useCallback(
    (lat: number, lon: number) => {
      void resolveAndCommit(lat, lon, null, 'map-click', false);
    },
    [resolveAndCommit]
  );

  /**
   * Aligns atomic state to an externally selected location (e.g. search bar,
   * directory modal, or map anchor click) and cancels any in-flight GPS lookup
   * so it can never overwrite the user's chosen place.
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
      const nextReqId = ++reqCounterRef.current;
      abortRef.current?.abort();
      abortRef.current = null;
      setIsLocating(false);
      const nextSource = params.source ?? 'search';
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
        source: nextSource,
        updatedAt: Date.now(),
      });
      setStatusMessage(
        nextSource === 'gps' && params.accuracyMeters != null
          ? `GPS synced (±${Math.round(params.accuracyMeters)}m)`
          : nextSource === 'ip-fallback'
          ? `Network location: ${params.label}`
          : `Location set: ${params.label}`
      );
    },
    []
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return {
    activeLocation,
    isLocating,
    statusMessage,
    relockGps,
    setFromMapClick,
    syncExternalSelection,
    cancelInFlight,
  };
}
