// ====================================================================
// MAUSAM — Rate-Safe Overpass & Nominatim Wrapper
// Routes public OSM lookups through rateLimitGuard with persistent
// 20-minute TTL caching, 2500ms serialized spacing, and safe text
// parsing so HTTP 429 / "Rate exceeded." never crashes the UI.
// ====================================================================

import {
  enqueueRateLimited,
  getCachedValue,
  isRateLimitResponse,
  setCachedValue,
  triggerRateLimitBackoff,
} from '../utils/rateLimitGuard';

const OVERPASS_DEFAULT_TTL_MS = 20 * 60 * 1000;
const OVERPASS_CORS_COOLDOWN_MS = 5 * 60 * 1000;
const NOMINATIM_DEFAULT_TTL_MS = 30 * 60 * 1000;

let overpassCooldownUntil = 0;

export function resetOverpassCooldownForTest(): void {
  overpassCooldownUntil = 0;
}

export async function fetchOverpassSafe(
  overpassQuery: string,
  cacheKey: string,
  signal?: AbortSignal,
  ttlMs: number = OVERPASS_DEFAULT_TTL_MS,
  options?: { throwOnError?: boolean }
): Promise<{ elements?: Array<any> }> {
  const cached = getCachedValue<{ elements?: Array<any> }>(cacheKey);
  if (cached) return cached;

  const throwOnError = Boolean(options?.throwOnError);

  if (Date.now() < overpassCooldownUntil) {
    if (throwOnError) {
      throw new Error('Overpass temporarily paused after network/CORS failure.');
    }
    return { elements: [] };
  }

  return enqueueRateLimited(
    async () => {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (Date.now() < overpassCooldownUntil) {
        if (throwOnError) {
          throw new Error('Overpass temporarily paused after network/CORS failure.');
        }
        return { elements: [] };
      }

      let res: Response;
      try {
        res = await fetch('https://overpass-api.de/api/interpreter', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(overpassQuery)}`,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          throw err;
        }
        // Browser CORS block or upstream network failure — back off to prevent repeated request storms
        overpassCooldownUntil = Date.now() + OVERPASS_CORS_COOLDOWN_MS;
        if (throwOnError) {
          throw err;
        }
        return { elements: [] };
      }

      const text = await res.text();
      if (isRateLimitResponse(res.status, text)) {
        triggerRateLimitBackoff(30_000);
        throw new Error('Rate exceeded.');
      }
      if (!res.ok) {
        if (throwOnError) {
          throw new Error(`Overpass HTTP ${res.status}`);
        }
        return { elements: [] };
      }

      const json = JSON.parse(text) as { elements?: Array<any> };
      setCachedValue(cacheKey, json, ttlMs);
      return json;
    },
    throwOnError
      ? { minGapMs: 2500 }
      : { minGapMs: 2500, fallback: { elements: [] } }
  );
}

export async function fetchNominatimSafe(
  url: string,
  cacheKey: string,
  signal?: AbortSignal,
  ttlMs: number = NOMINATIM_DEFAULT_TTL_MS
): Promise<Record<string, any> | null> {
  const cached = getCachedValue<Record<string, any>>(cacheKey);
  if (cached) return cached;

  return enqueueRateLimited(
    async () => {
      if (signal?.aborted) return null;
      const res = await fetch(url, {
        signal,
        headers: { Accept: 'application/json', 'Accept-Language': 'en' },
      });

      const text = await res.text();
      if (isRateLimitResponse(res.status, text)) {
        triggerRateLimitBackoff(30_000);
        throw new Error('Rate exceeded.');
      }
      if (!res.ok) {
        return null;
      }

      const json = JSON.parse(text) as Record<string, any>;
      setCachedValue(cacheKey, json, ttlMs);
      return json;
    },
    { minGapMs: 2200, fallback: null }
  );
}
