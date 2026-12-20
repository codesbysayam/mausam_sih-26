// ====================================================================
// MAUSAM — Rate-Limit-Safe Queue, Exponential Backoff & TTL Cache
// Protects public Overpass/Nominatim/weather endpoints from HTTP 429,
// 504, and "Rate exceeded." bursts with serialized request pacing,
// backoff cooldowns, and in-memory + localStorage TTL caching.
// ====================================================================

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

type RateLimitListener = (active: boolean) => void;

const STORAGE_PREFIX = 'mausam_rl_';
const MAX_MEMORY_ENTRIES = 200;

const memoryCache = new Map<string, CacheEntry<unknown>>();
const listeners = new Set<RateLimitListener>();

let queueTail: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;
let backoffUntil = 0;
let consecutiveRateLimits = 0;
let clearTimer: ReturnType<typeof setTimeout> | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function notifyListeners(): void {
  const active = Date.now() < backoffUntil;
  for (const listener of listeners) {
    try {
      listener(active);
    } catch {
      // Ignore listener errors
    }
  }
}

export function isRateLimitBackoffActive(): boolean {
  return Date.now() < backoffUntil;
}

export function subscribeRateLimitStatus(listener: RateLimitListener): () => void {
  listeners.add(listener);
  listener(isRateLimitBackoffActive());
  return () => {
    listeners.delete(listener);
  };
}

export function triggerRateLimitBackoff(baseMs: number = 30_000): void {
  consecutiveRateLimits = Math.min(consecutiveRateLimits + 1, 4);
  const duration = Math.min(baseMs * Math.pow(1.5, consecutiveRateLimits - 1), 120_000);
  backoffUntil = Math.max(backoffUntil, Date.now() + duration);
  notifyListeners();

  if (clearTimer) {
    clearTimeout(clearTimer);
  }
  clearTimer = setTimeout(() => {
    if (Date.now() >= backoffUntil) {
      consecutiveRateLimits = 0;
      notifyListeners();
    }
  }, duration + 50);
}

export function resetRateLimitState(): void {
  memoryCache.clear();
  queueTail = Promise.resolve();
  lastRequestAt = 0;
  backoffUntil = 0;
  consecutiveRateLimits = 0;
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  notifyListeners();
}

export function getCachedValue<T>(key: string): T | null {
  const now = Date.now();
  const mem = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (mem) {
    if (now < mem.expiresAt) {
      return mem.value;
    }
    memoryCache.delete(key);
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as CacheEntry<T>;
      if (parsed && now < parsed.expiresAt) {
        if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
          const oldest = memoryCache.keys().next().value;
          if (oldest !== undefined) memoryCache.delete(oldest);
        }
        memoryCache.set(key, parsed);
        return parsed.value;
      }
      localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    }
  } catch {
    // Ignore storage quota or private mode errors
  }
  return null;
}

export function setCachedValue<T>(key: string, value: T, ttlMs = 15 * 60 * 1000): void {
  const entry: CacheEntry<T> = {
    value,
    expiresAt: Date.now() + ttlMs,
  };
  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
  }
  memoryCache.set(key, entry);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function isRateLimitResponse(status: number, bodyText: string): boolean {
  return status === 429 || status === 504 || /rate exceeded|too many requests/i.test(bodyText);
}

export function enqueueRateLimited<T>(
  task: () => Promise<T>,
  options?: { minGapMs?: number; fallback?: T }
): Promise<T> {
  const minGapMs = options?.minGapMs ?? 2500;
  const hasFallback = options !== undefined && 'fallback' in options;

  const run = async (): Promise<T> => {
    const now = Date.now();
    if (now < backoffUntil) {
      if (hasFallback) {
        return options.fallback as T;
      }
      await sleep(backoffUntil - now);
    }

    const elapsed = Date.now() - lastRequestAt;
    if (lastRequestAt > 0 && elapsed < minGapMs) {
      await sleep(minGapMs - elapsed);
    }

    lastRequestAt = Date.now();

    try {
      const result = await task();
      consecutiveRateLimits = 0;
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      if (/rate exceeded|429|504|too many requests/i.test(msg)) {
        triggerRateLimitBackoff(30_000);
        if (hasFallback) {
          return options.fallback as T;
        }
      }
      throw err;
    }
  };

  const next = queueTail.then(run, run);
  queueTail = next.catch(() => undefined);
  return next;
}
