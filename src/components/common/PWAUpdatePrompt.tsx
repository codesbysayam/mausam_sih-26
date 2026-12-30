// ====================================================================
// MAUSAM - Production PWA Service Worker Update Prompt
// Subscribes to offlineCacheService and presents a calm, non-intrusive
// observatory notice whenever a new production build is waiting to
// activate, preventing mid-session stale-chunk HTML fallback errors.
// ====================================================================

import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import {
  applyPendingServiceWorkerUpdate,
  subscribeOfflineCacheState,
  type OfflineCacheState,
} from '../../services/offlineCacheService';

export const PWAUpdatePrompt: React.FC = () => {
  const [cacheState, setCacheState] = useState<OfflineCacheState | null>(null);
  const [dismissedForSession, setDismissedForSession] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    return subscribeOfflineCacheState((next) => {
      setCacheState(next);
    });
  }, []);

  if (!cacheState?.updateAvailable || dismissedForSession) {
    return null;
  }

  const handleReloadToUpdate = async () => {
    if (isApplying) return;
    setIsApplying(true);
    try {
      await applyPendingServiceWorkerUpdate();
    } catch {
      // Fallback hard reload if SW update bridge encounters a browser restriction
      window.location.reload();
    }
  };

  return (
    <aside
      id="pwa-update-available-prompt"
      role="status"
      aria-live="polite"
      aria-label="Application update available"
      className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 sm:w-[360px] max-w-[calc(100vw-32px)] bg-[var(--m-surface-1)] border border-[var(--m-accent)]/45 text-[var(--m-text-primary)] rounded-xl p-4 shadow-2xl transition-all duration-200"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--m-text-primary)] leading-snug">
            New MAUSAM build ready
          </p>
          <p className="mt-1 text-xs text-[var(--m-text-secondary)] leading-relaxed">
            Reload to activate the latest observatory modules and weather layers cleanly.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissedForSession(true)}
          disabled={isApplying}
          aria-label="Dismiss update prompt"
          className="min-w-[40px] min-h-[40px] -mt-1.5 -mr-1.5 flex items-center justify-center rounded-lg text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] m-focus-ring transition-colors cursor-pointer disabled:opacity-40"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3.5 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setDismissedForSession(true)}
          disabled={isApplying}
          className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] rounded-lg m-focus-ring transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
        >
          Later
        </button>
        <button
          type="button"
          id="pwa-reload-update-btn"
          onClick={handleReloadToUpdate}
          disabled={isApplying}
          className="min-h-[40px] px-4 py-2 flex items-center gap-2 bg-[var(--m-accent-strong)] hover:bg-[var(--m-accent-hover)] text-[var(--m-on-accent)] text-xs font-semibold rounded-lg m-focus-ring transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isApplying ? 'animate-spin' : ''}`} />
          <span>{isApplying ? 'Updating…' : 'Reload to Update'}</span>
        </button>
      </div>
    </aside>
  );
};
