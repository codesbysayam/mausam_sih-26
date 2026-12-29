import React from 'react';
import {
  isStorageAvailable,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
} from './safeStorage';

export const LAZY_RELOAD_GUARD_KEY = 'mausam_retry_lazy_reload_ts';
export const LAZY_RELOAD_COOLDOWN_MS = 60_000;

/**
 * Classifies genuine stale-chunk / dynamic module import errors only.
 * Explicitly avoids classifying generic runtime TypeErrors as chunk errors.
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const err = error as { name?: string; message?: string };
  const name = String(err?.name || '');
  const message = String(err?.message || '').toLowerCase();

  if (name === 'ChunkLoadError') return true;

  return (
    message.includes('failed to fetch dynamically imported module') ||
    message.includes('error loading dynamically imported module') ||
    message.includes('importing a module script failed') ||
    message.includes('loading chunk') ||
    message.includes('loading css chunk') ||
    message.includes('unable to preload css')
  );
}

/**
 * Extracts a chunk/module URL from a browser dynamic-import error message when present.
 */
export function extractChunkUrl(error: unknown): string | null {
  if (!error) return null;
  const message = String((error as { message?: string })?.message || '');
  const match = message.match(/https?:\/\/[^\s'"]+\.(?:js|mjs|css)(?:\?[^\s'"]*)?/i);
  return match ? match[0] : null;
}

/**
 * Extracts a friendly module identifier from a chunk URL or fallback export name.
 */
export function extractModuleName(error: unknown, fallback = 'module'): string {
  const err = error as { mausamModuleName?: string } | null;
  if (err?.mausamModuleName) return err.mausamModuleName;
  const url = extractChunkUrl(error);
  if (url) {
    const file = url.split('/').pop()?.split('?')[0] || '';
    const cleaned = file.replace(/-[A-Za-z0-9_-]{6,}\.(?:js|mjs|css)$/i, '').replace(/\.(?:js|mjs|css)$/i, '');
    if (cleaned) return cleaned;
  }
  return fallback;
}

function getBuildIdentifier(): string {
  try {
    const meta = (import.meta as unknown as { env?: { MODE?: string; VITE_BUILD_ID?: string } })?.env;
    return meta?.VITE_BUILD_ID || meta?.MODE || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Checks whether a single bounded reload was already attempted within the cooldown window.
 */
export function hasRecentChunkReload(now = Date.now()): boolean {
  const raw = safeStorageGet('session', LAZY_RELOAD_GUARD_KEY);
  if (!raw) return false;
  const ts = Number(raw);
  if (!Number.isFinite(ts)) return false;
  return now - ts < LAZY_RELOAD_COOLDOWN_MS;
}

export function clearChunkReloadGuard(): void {
  safeStorageRemove('session', LAZY_RELOAD_GUARD_KEY);
}

function markChunkReloadAttempt(now = Date.now()): void {
  safeStorageSet('session', LAZY_RELOAD_GUARD_KEY, String(now));
}

async function clearWorkboxPrecacheOnly(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.includes('workbox-precache'))
        .map((k) => window.caches.delete(k).catch(() => false))
    );
  } catch {
    // Cache Storage may be unavailable in restricted iframes
  }
}

/**
 * Performs at most ONE cache-busted reload per cooldown window when sessionStorage
 * is writable. Clears ONLY Workbox precache entries, preserving user preferences,
 * saved locations, and meteorology offline caches.
 */
export async function attemptSingleChunkReload(options: { force?: boolean } = {}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!options.force) {
    if (!isStorageAvailable('session') || hasRecentChunkReload()) {
      return false;
    }
  }
  if (isStorageAvailable('session')) {
    markChunkReloadAttempt();
  }
  await clearWorkboxPrecacheOnly();
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_cb', String(Date.now()));
    window.location.replace(url.toString());
    return true;
  } catch {
    try {
      window.location.reload();
      return true;
    } catch {
      return false;
    }
  }
}

function logChunkDiagnostic(exportName: string, error: unknown): void {
  const url = extractChunkUrl(error);
  const moduleName = extractModuleName(error, exportName);
  console.warn('[MAUSAM Chunk Recovery]', {
    module: moduleName,
    url: url || 'unavailable',
    build: getBuildIdentifier(),
    reason: error instanceof Error ? error.message : String(error),
  });
}

export interface LazyRetryOptions {
  exportName?: string;
  retries?: number;
  intervalMs?: number;
  allowReload?: boolean;
}

/**
 * Shared loader helper (exported for unit tests as well as React.lazy).
 */
export async function loadModuleWithRetry<T extends React.ComponentType<any>>(
  componentImport: () => Promise<Record<string, any>>,
  options: LazyRetryOptions = {}
): Promise<{ default: T }> {
  const {
    exportName = 'default',
    retries = 3,
    intervalMs = 500,
    allowReload = true,
  } = options;

  let lastError: unknown = null;

  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const mod = await componentImport();
      if (!mod || typeof mod !== 'object') {
        const emptyChunkErr = new Error(
          `Failed to fetch dynamically imported module for "${exportName}" (empty module).`
        );
        emptyChunkErr.name = 'ChunkLoadError';
        throw emptyChunkErr;
      }

      const resolved =
        (exportName && mod[exportName]) ||
        mod.default ||
        Object.values(mod)[0];

      if (!resolved) {
        throw new Error(`Lazy module did not export "${exportName}" or a default component.`);
      }

      clearChunkReloadGuard();
      return { default: resolved as T };
    } catch (error: unknown) {
      lastError = error;
      const chunkError = isChunkLoadError(error);

      // Non-chunk errors (e.g., module runtime bug) should surface directly to ErrorBoundary
      // rather than spinning through unnecessary chunk retries or reloading the page.
      if (!chunkError) {
        throw error;
      }

      if (attempt < retries - 1) {
        const delay = Math.round(intervalMs * Math.pow(1.5, attempt));
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
    }
  }

  if (isChunkLoadError(lastError)) {
    logChunkDiagnostic(exportName, lastError);
    if (lastError && typeof lastError === 'object') {
      (lastError as { mausamModuleName?: string }).mausamModuleName = extractModuleName(
        lastError,
        exportName
      );
    }

    if (
      allowReload &&
      typeof window !== 'undefined' &&
      isStorageAvailable('session') &&
      !hasRecentChunkReload()
    ) {
      await attemptSingleChunkReload();
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError || `Failed to load dynamic module "${exportName}"`));
}

/**
 * Robust React.lazy wrapper with bounded retries for Vite dynamically imported modules.
 * Supports both default exports and named exports (e.g. `lazyWithRetry(() => import('./Alerts'), 'AlertsPage')`).
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  componentImport: () => Promise<Record<string, any>>,
  exportNameOrRetries: string | number = 'default',
  intervalMs = 500
): React.LazyExoticComponent<T> {
  const options: LazyRetryOptions =
    typeof exportNameOrRetries === 'string'
      ? { exportName: exportNameOrRetries, retries: 3, intervalMs }
      : { exportName: 'default', retries: exportNameOrRetries, intervalMs };

  return React.lazy(() => loadModuleWithRetry<T>(componentImport, options));
}
