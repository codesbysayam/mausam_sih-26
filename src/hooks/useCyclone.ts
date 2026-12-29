import { useState, useEffect, useCallback, useRef } from 'react';
import { cycloneLiveDataService } from '../services/CycloneLiveDataService';
import type { CycloneGatewayHealthResponse, CyclonePayload } from '../types/cyclone';

function summarizeProviderError(payload: CyclonePayload): string {
  const ph = payload.providerHealth;
  const messages = [ph?.imdCyclone?.error, ph?.imdWarnings?.error, ph?.sachet?.error].filter(
    (m): m is string => typeof m === 'string' && m.trim().length > 0
  );
  if (messages.length > 0) {
    return Array.from(new Set(messages)).join(' · ');
  }
  return 'Cyclone live feed unavailable. Verified synoptic status could not be confirmed.';
}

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
  const [gatewayHealth, setGatewayHealth] = useState<CycloneGatewayHealthResponse | null>(null);
  const [cooldown, setCooldown] = useState(() => cycloneLiveDataService.getCooldownInfo());

  const mountedRef = useRef(true);

  const syncCooldown = useCallback(() => {
    if (!mountedRef.current) return;
    setCooldown(cycloneLiveDataService.getCooldownInfo());
  }, []);

  const applyPayload = useCallback(
    (payload: CyclonePayload) => {
      const status = payload.dataStatus || payload.dataState;
      setData(payload);
      setFetchedAt(payload.lastSync || null);
      setStale(status === 'CACHED' || Boolean(payload.stale));
      syncCooldown();

      if (status === 'UNAVAILABLE' || status === 'ERROR') {
        setError(summarizeProviderError(payload));
      } else {
        setError(null);
      }
    },
    [syncCooldown]
  );

  const fetchData = useCallback(
    async (manual = false) => {
      const currentCooldown = cycloneLiveDataService.getCooldownInfo();
      if (manual && currentCooldown.isRateLimited) {
        setCooldown(currentCooldown);
        return;
      }
      if (manual) setIsRefreshing(true);
      try {
        const payload = await cycloneLiveDataService.fetchCycloneData(manual);
        if (!mountedRef.current) return;
        applyPayload(payload);
      } catch (err: unknown) {
        if (!mountedRef.current) return;
        const message =
          err instanceof Error ? err.message : 'Error connecting to MAUSAM cyclone API gateway';
        setError(message);
        syncCooldown();
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [applyPayload, syncCooldown]
  );

  const checkGatewayHealth = useCallback(async () => {
    const health = await cycloneLiveDataService.fetchGatewayHealth();
    if (mountedRef.current) {
      setGatewayHealth(health);
    }
    return health;
  }, []);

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

  // Run a 1s countdown tick strictly while a rate-limit or failure cooldown is active.
  useEffect(() => {
    if (!cooldown.active || cooldown.cooldownUntilMs <= Date.now()) {
      return;
    }
    const timer = window.setInterval(() => {
      if (!mountedRef.current) return;
      const next = cycloneLiveDataService.getCooldownInfo();
      setCooldown(next);
      if (!next.active) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [cooldown.active, cooldown.cooldownUntilMs]);

  const staleReason =
    data?.staleReason ?? (cooldown.isRateLimited ? 'rate_limited' : null);
  const retryAfterSeconds = cooldown.active
    ? cooldown.retryAfterSeconds
    : data?.retryAfterSeconds ?? null;
  const cooldownUntil = cooldown.active && cooldown.cooldownUntilMs > 0
    ? new Date(cooldown.cooldownUntilMs).toISOString()
    : data?.cooldownUntil ?? null;

  return {
    data,
    loading,
    error,
    stale,
    staleReason,
    retryAfterSeconds,
    cooldownUntil,
    cooldown,
    fetchedAt,
    isRefreshing,
    gatewayHealth,
    checkGatewayHealth,
    refresh: () => fetchData(true),
  };
}
