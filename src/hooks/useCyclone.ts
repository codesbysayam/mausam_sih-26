import { useState, useEffect, useCallback, useRef } from 'react';
import { cycloneLiveDataService } from '../services/CycloneLiveDataService';
import type { CyclonePayload } from '../types/cyclone';

/**
 * Shared React hook delegating exclusively to the canonical CycloneLiveDataService.
 * Uses shared subscriptions and deduplicated in-flight requests with zero independent polling loops.
 */
export function useCyclone() {
  const cached = cycloneLiveDataService.getCachedPayload();
  const [data, setData] = useState<CyclonePayload | null>(cached);
  const [loading, setLoading] = useState<boolean>(!cached);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState<boolean>(
    cached?.dataStatus === 'CACHED' || cached?.dataState === 'CACHED'
  );
  const [fetchedAt, setFetchedAt] = useState<string | null>(cached?.lastSync || null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const mountedRef = useRef(true);

  const applyPayload = useCallback((payload: CyclonePayload) => {
    const status = payload.dataStatus || payload.dataState;
    setData(payload);
    setFetchedAt(payload.lastSync || null);
    setStale(status === 'CACHED');

    if (status === 'UNAVAILABLE' || status === 'ERROR') {
      setError(
        payload.providerHealth?.imdCyclone?.error ||
          'Cyclone live feed unavailable. Verified synoptic status could not be confirmed.'
      );
    } else {
      setError(null);
    }
  }, []);

  const fetchData = useCallback(
    async (manual = false) => {
      if (manual) setIsRefreshing(true);
      try {
        const payload = await cycloneLiveDataService.fetchCycloneData(manual);
        if (!mountedRef.current) return;
        applyPayload(payload);
      } catch (err: any) {
        if (!mountedRef.current) return;
        setError(err?.message || 'Error connecting to IMD RSMC Cyclone center');
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [applyPayload]
  );

  useEffect(() => {
    mountedRef.current = true;
    const unsubscribe = cycloneLiveDataService.subscribe((payload) => {
      if (!mountedRef.current) return;
      applyPayload(payload);
      setLoading(false);
    });

    void fetchData(false);

    return () => {
      mountedRef.current = false;
      unsubscribe();
    };
  }, [applyPayload, fetchData]);

  return {
    data,
    loading,
    error,
    stale,
    fetchedAt,
    isRefreshing,
    refresh: () => fetchData(true),
  };
}
