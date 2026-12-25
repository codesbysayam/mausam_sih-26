// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Centralized Resilient API Client
// Handles fetch, timeout, AbortController, HTTP errors, JSON validation,
// 429 cooldowns, 50x handling, network offline status, multi-tab coordination,
// and in-flight request deduplication
// ====================================================================

import type { z } from 'zod';

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
  skipCache?: boolean;
  ttlMs?: number;
}

export interface ApiError {
  isApiError: true;
  status: number;
  statusText: string;
  message: string;
  code: string;
  isRateLimited: boolean;
  isOffline: boolean;
  isTimeout: boolean;
}

export interface ApiEnvelope<T> {
  data: T;
  fetchedAt: string;
  stale: boolean;
  status: 'FRESH' | 'STALE';
}

const MAX_CLIENT_CACHE_ENTRIES = 200;
const MIN_RETRY_AFTER_MS = 1000;
const MAX_RETRY_AFTER_MS = 120_000;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 30_000;

interface CacheRecord {
  data: unknown;
  expiresAt: number;
  savedAt: number;
}

// Bounded in-memory client cache (oldest entry evicted when cap reached)
const clientCache = new Map<string, CacheRecord>();
// In-flight request deduplication map
const inFlightRequests = new Map<string, Promise<unknown>>();
// 429 rate limit cooldown tracking
let rateLimitCooldownUntil = 0;

function setCacheEntry(key: string, data: unknown, ttlMs: number, savedAt = Date.now()): void {
  if (clientCache.has(key)) {
    clientCache.delete(key);
  } else if (clientCache.size >= MAX_CLIENT_CACHE_ENTRIES) {
    const oldestKey = clientCache.keys().next().value;
    if (oldestKey !== undefined) clientCache.delete(oldestKey);
  }
  clientCache.set(key, {
    data,
    expiresAt: savedAt + ttlMs,
    savedAt,
  });
}

export function clearApiClientCache(): void {
  clientCache.clear();
  inFlightRequests.clear();
  rateLimitCooldownUntil = 0;
}

export function getApiClientCacheSize(): number {
  return clientCache.size;
}

/**
 * Parses an HTTP Retry-After header (seconds or HTTP date) into bounded milliseconds.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!headerValue || !headerValue.trim()) return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, Math.round(seconds * 1000)));
  }
  const targetMs = Date.parse(trimmed);
  if (Number.isFinite(targetMs)) {
    const delta = targetMs - nowMs;
    if (delta > 0) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, delta));
    }
  }
  return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
}

// Multi-tab coordination via BroadcastChannel when available in browser
let tabChannel: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try {
    tabChannel = new BroadcastChannel('mausam_tab_sync');
    tabChannel.onmessage = (event) => {
      if (event.data?.type === 'CACHE_SET' && event.data?.key && event.data?.value) {
        setCacheEntry(event.data.key, event.data.value, event.data.ttlMs || 30_000);
      } else if (event.data?.type === 'RATE_LIMITED') {
        rateLimitCooldownUntil = Math.max(
          rateLimitCooldownUntil,
          event.data.until || Date.now() + DEFAULT_RATE_LIMIT_COOLDOWN_MS
        );
      }
    };
  } catch {
    // Gracefully ignore if BroadcastChannel fails in restricted environments
  }
}

export function isApiError(err: unknown): err is ApiError {
  return Boolean(err && typeof err === 'object' && (err as ApiError).isApiError === true);
}

export function normalizeError(err: unknown, status = 0): ApiError {
  const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const errName = typeof errObj?.name === 'string' ? errObj.name : '';
  const errMsg = typeof errObj?.message === 'string' ? errObj.message : '';
  const errStatusText = typeof errObj?.statusText === 'string' ? errObj.statusText : '';
  const errCode = typeof errObj?.code === 'string' ? errObj.code : '';

  const isTimeout = errName === 'AbortError' || errMsg.includes('aborted');
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const isRateLimited = status === 429 || errMsg.includes('429');

  let code = 'NETWORK_ERROR';
  if (errCode === 'INVALID_RESPONSE') code = 'INVALID_RESPONSE';
  else if (isTimeout) code = 'TIMEOUT';
  else if (isRateLimited) code = 'RATE_LIMITED';
  else if (isOffline) code = 'OFFLINE';
  else if (status === 503 || status === 502 || status === 504) code = 'PROVIDER_UNAVAILABLE';
  else if (status >= 500) code = `SERVER_${status}`;
  else if (status >= 400) code = `CLIENT_${status}`;

  return {
    isApiError: true,
    status,
    statusText: errStatusText || (isTimeout ? 'Request Timeout' : 'Network Error'),
    message: errMsg || 'An unexpected error occurred during meteorological data retrieval.',
    code,
    isRateLimited,
    isOffline,
    isTimeout,
  };
}

function createInvalidResponseError(message: string): ApiError {
  return {
    isApiError: true,
    status: 200,
    statusText: 'Invalid Response Schema',
    message,
    code: 'INVALID_RESPONSE',
    isRateLimited: false,
    isOffline: false,
    isTimeout: false,
  };
}

async function apiFetchWithEnvelope<T>(
  input: RequestInfo | string,
  options: ApiFetchOptions = {},
  schema?: z.ZodType<T>
): Promise<ApiEnvelope<T>> {
  const {
    timeoutMs = 8000,
    skipCache = false,
    ttlMs = 30_000,
    signal: externalSignal,
    ...fetchOptions
  } = options;

  const urlKey = typeof input === 'string' ? input : (input as Request).url;
  const method = (fetchOptions.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const now = Date.now();

  const validateValue = (raw: unknown): T => {
    if (!schema) return raw as T;
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const issueSummary = parsed.error.issues
        .slice(0, 2)
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ');
      throw createInvalidResponseError(`Response validation failed (${issueSummary}).`);
    }
    return parsed.data;
  };

  // Honor 429 cooldown with explicitly marked stale fallback
  if (now < rateLimitCooldownUntil && isGet) {
    const cached = clientCache.get(urlKey);
    if (cached) {
      return {
        data: validateValue(cached.data),
        fetchedAt: new Date(cached.savedAt).toISOString(),
        stale: true,
        status: 'STALE',
      };
    }
  }

  // Fresh memory cache hit for GET requests
  if (isGet && !skipCache) {
    const cached = clientCache.get(urlKey);
    if (cached && now < cached.expiresAt) {
      return {
        data: validateValue(cached.data),
        fetchedAt: new Date(cached.savedAt).toISOString(),
        stale: false,
        status: 'FRESH',
      };
    }
  }

  // In-flight deduplication only when caller did not supply a custom AbortSignal or schema override
  if (isGet && !externalSignal && !schema && inFlightRequests.has(urlKey)) {
    const shared = await (inFlightRequests.get(urlKey) as Promise<ApiEnvelope<T>>);
    return shared;
  }

  const execute = async (): Promise<ApiEnvelope<T>> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort(externalSignal?.reason);

    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        throw normalizeError(new DOMException('Request aborted by caller', 'AbortError'), 0);
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetch(input, {
        ...fetchOptions,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(fetchOptions.headers || {}),
        },
      });

      if (!response.ok) {
        if (response.status === 429) {
          const retryMs = parseRetryAfterMs(response.headers?.get?.('Retry-After'));
          rateLimitCooldownUntil = Date.now() + retryMs;
          tabChannel?.postMessage({ type: 'RATE_LIMITED', until: rateLimitCooldownUntil });
        }

        // Serve stale cached payload honestly if server error or rate limited
        if (isGet) {
          const stale = clientCache.get(urlKey);
          if (stale) {
            return {
              data: validateValue(stale.data),
              fetchedAt: new Date(stale.savedAt).toISOString(),
              stale: true,
              status: 'STALE',
            };
          }
        }

        let errorBody: Record<string, unknown> | null = null;
        try {
          errorBody = (await response.json()) as Record<string, unknown>;
        } catch {
          // ignore non-json error responses
        }

        const msg =
          (typeof errorBody?.error === 'string' && errorBody.error) ||
          (typeof errorBody?.message === 'string' && errorBody.message) ||
          `API_HTTP_${response.status}`;
        throw normalizeError(new Error(msg), response.status);
      }

      const rawData: unknown = await response.json();
      const validated = validateValue(rawData);
      const savedAt = Date.now();

      if (isGet) {
        setCacheEntry(urlKey, validated, ttlMs, savedAt);
        tabChannel?.postMessage({
          type: 'CACHE_SET',
          key: urlKey,
          value: validated,
          ttlMs,
        });
      }

      return {
        data: validated,
        fetchedAt: new Date(savedAt).toISOString(),
        stale: false,
        status: 'FRESH',
      };
    } catch (err: unknown) {
      // Do not return stale cache on explicit schema validation error or caller abort
      if (isApiError(err) && err.code === 'INVALID_RESPONSE') {
        throw err;
      }
      if (externalSignal?.aborted) {
        throw normalizeError(new DOMException('Request aborted by caller', 'AbortError'), 0);
      }

      if (isGet) {
        const stale = clientCache.get(urlKey);
        if (stale) {
          return {
            data: validateValue(stale.data),
            fetchedAt: new Date(stale.savedAt).toISOString(),
            stale: true,
            status: 'STALE',
          };
        }
      }

      if (isApiError(err)) {
        throw err;
      }
      throw normalizeError(err, 0);
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
      if (isGet && !externalSignal && !schema) {
        inFlightRequests.delete(urlKey);
      }
    }
  };

  if (isGet && !externalSignal && !schema) {
    const promise = execute();
    inFlightRequests.set(urlKey, promise);
    return promise;
  }

  return execute();
}

export async function apiFetch<T = any>(
  input: RequestInfo | string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const envelope = await apiFetchWithEnvelope<T>(input, options);
  return envelope.data;
}

/**
 * Fetches JSON with timeout, Retry-After handling, bounded cache, AbortSignal
 * propagation, and strict Zod validation. Returns explicit freshness metadata.
 */
export async function apiFetchValidated<T>(
  input: RequestInfo | string,
  schema: z.ZodType<T>,
  options: ApiFetchOptions = {}
): Promise<ApiEnvelope<T>> {
  return apiFetchWithEnvelope<T>(input, options, schema);
}
