// ====================================================================
// MAUSAM - Offline Service Worker Registration & Cache Inspector
// Registers the vite-plugin-pwa Workbox Service Worker so meteorological
// GET responses remain readable during network outages while keeping
// /api/system diagnostics strictly NetworkOnly.
// ====================================================================

export interface OfflineCacheState {
  supported: boolean;
  registered: boolean;
  offlineReady: boolean;
  updateAvailable: boolean;
  cachedMeteorologyEntries: number;
}

type Listener = (state: OfflineCacheState) => void;

const listeners = new Set<Listener>();
let initialized = false;
let triggerSwUpdate: ((reloadPage?: boolean) => Promise<void>) | null = null;

let currentState: OfflineCacheState = {
  supported: typeof window !== 'undefined' && 'serviceWorker' in navigator,
  registered: false,
  offlineReady: false,
  updateAvailable: false,
  cachedMeteorologyEntries: 0,
};

function emit(patch: Partial<OfflineCacheState>) {
  currentState = { ...currentState, ...patch };
  for (const listener of listeners) {
    try {
      listener(currentState);
    } catch {
      // isolate listener errors
    }
  }
}

export function getOfflineCacheState(): OfflineCacheState {
  return currentState;
}

export function subscribeOfflineCacheState(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

export const OFFLINE_CACHE_NAMES = [
  'mausam-warnings-api-v2',
  'mausam-meteorology-api-v2',
  'mausam-radar-frames-v2',
  'mausam-radar-tiles-v1',
  'mausam-mosdac-satellite-v1',
  'mausam-open-meteo-v2',
] as const;

export interface CacheFreshnessMetadata {
  fromOfflineCache: boolean;
  cachedAt: string | null;
  cacheTier: string | null;
  ageSeconds: number | null;
  isStale: boolean;
}

export function readResponseFreshnessMetadata(
  response: Pick<Response, 'headers'>,
  nowMs: number = Date.now()
): CacheFreshnessMetadata {
  const cachedAt = response.headers.get('X-Mausam-Cached-At');
  const cacheTier = response.headers.get('X-Mausam-Cache-Tier');
  const maxAgeRaw = response.headers.get('X-Mausam-Max-Age-Seconds');

  if (!cachedAt) {
    return {
      fromOfflineCache: false,
      cachedAt: null,
      cacheTier: null,
      ageSeconds: null,
      isStale: false,
    };
  }

  const parsedMs = Date.parse(cachedAt);
  const ageSeconds = Number.isFinite(parsedMs) ? Math.max(0, Math.round((nowMs - parsedMs) / 1000)) : null;
  const maxAgeSeconds = maxAgeRaw ? Number(maxAgeRaw) : Number.NaN;
  const isStale =
    ageSeconds !== null && Number.isFinite(maxAgeSeconds) && maxAgeSeconds > 0
      ? ageSeconds > maxAgeSeconds
      : false;

  return {
    fromOfflineCache: true,
    cachedAt,
    cacheTier,
    ageSeconds,
    isStale,
  };
}

export async function refreshCachedMeteorologyCount(): Promise<number> {
  if (typeof window === 'undefined' || !('caches' in window)) return 0;
  try {
    let total = 0;
    for (const name of OFFLINE_CACHE_NAMES) {
      const cache = await window.caches.open(name);
      const keys = await cache.keys();
      total += keys.length;
    }
    emit({ cachedMeteorologyEntries: total });
    return total;
  } catch {
    return 0;
  }
}

export async function applyPendingServiceWorkerUpdate(): Promise<void> {
  if (triggerSwUpdate) {
    await triggerSwUpdate(true);
  }
}

export function isTemporaryPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();

  // Local development and hosted ephemeral preview environments must not
  // register a persistent PWA worker. In particular, the reported
  // ais-dev-*.asia-southeast1.run.app host is a temporary preview origin.
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.run.app')
  );
}

async function removePreviewServiceWorkerArtifacts(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      registrations.map((registration) =>
        registration.unregister().catch(() => false)
      )
    );
  } catch {
    // Preview iframes may restrict service-worker registration access.
  }

  // Delete only Workbox precache entries. Do not clear all caches because
  // other MAUSAM features may own their own cache namespaces.
  if ('caches' in window) {
    try {
      const cacheNames = await window.caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.includes('workbox-precache'))
          .map((name) => window.caches.delete(name).catch(() => false))
      );
    } catch {
      // Cache Storage may be restricted in embedded preview contexts.
    }
  }
}

export async function registerOfflineServiceWorker(): Promise<void> {
  if (
    initialized ||
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return;
  }

  // Prevent repeated attempts if the preview is re-rendered or this function
  // is called by more than one component.
  initialized = true;

  const isDevRuntime = Boolean(
    (import.meta as unknown as { env?: { DEV?: boolean } })?.env?.DEV
  );
  const isPreviewRuntime = isTemporaryPreviewHost(window.location.hostname);

  if (isDevRuntime || isPreviewRuntime) {
    await removePreviewServiceWorkerArtifacts();
    triggerSwUpdate = null;
    emit({
      registered: false,
      offlineReady: false,
      updateAvailable: false,
    });
    return;
  }

  try {
    const { registerSW } = await import('virtual:pwa-register');

    triggerSwUpdate = registerSW({
      immediate: true,

      onRegisteredSW(_swUrl, registration) {
        emit({ registered: Boolean(registration) });
        refreshCachedMeteorologyCount().catch(() => {});
      },

      onOfflineReady() {
        emit({ offlineReady: true, registered: true });
        refreshCachedMeteorologyCount().catch(() => {});
      },

      onNeedRefresh() {
        emit({ updateAvailable: true });
      },

      onRegisterError(error) {
        // Do not create a retry loop for 429/5xx responses. A later page
        // visit can attempt registration again after the host recovers.
        emit({ registered: false, offlineReady: false });
        const message =
          error instanceof Error ? error.message : String(error);

        if (/429|too many requests/i.test(message)) {
          console.info(
            '[MAUSAM PWA] Registration temporarily rate-limited; offline mode remains unavailable until a later visit.'
          );
          return;
        }

        console.warn('[MAUSAM PWA] Service worker registration failed:', error);
      },
    });
  } catch (error) {
    // This is expected in unit-test environments without the Vite virtual
    // module. Do not crash the weather application if PWA registration fails.
    emit({ registered: false, offlineReady: false });
    console.info('[MAUSAM PWA] Offline registration is unavailable in this runtime.');
  }
}
