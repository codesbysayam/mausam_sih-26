// ====================================================================
// MAUSAM — Safe Boot & Cache Recovery Helper
// Unregisters stale Service Workers, purges CacheStorage & localStorage,
// and performs a single guarded cache-busted reload without looping.
// ====================================================================

const RELOAD_GUARD_KEY = 'mausam_recovery_reload_ts';
const RELOAD_GUARD_WINDOW_MS = 3000;

export async function clearAppCachesAndReload(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    const lastReload = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
    if (Number.isFinite(lastReload) && lastReload > 0 && Date.now() - lastReload < RELOAD_GUARD_WINDOW_MS) {
      window.location.reload();
      return;
    }
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // Ignore storage restrictions in sandboxed/iframe contexts
  }

  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
    }
  } catch {
    // Ignore Service Worker cleanup errors
  }

  try {
    if ('caches' in window && window.caches.keys) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key).catch(() => false)));
    }
  } catch {
    // Ignore Cache Storage errors
  }

  try {
    localStorage.clear();
  } catch {
    // Ignore localStorage restrictions
  }

  try {
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}
