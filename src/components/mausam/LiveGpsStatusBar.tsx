import React from 'react';
import { Crosshair, Loader2, LocateFixed, Square } from 'lucide-react';
import type { LiveLocationState } from '../../hooks/useLiveAccurateLocation';

interface LiveGpsStatusBarProps {
  liveLocation?: LiveLocationState | null;
  fallbackLabel?: string;
  fallbackAccuracyMeters?: number | null;
  fallbackLat?: number;
  fallbackLng?: number;
  isWatching: boolean;
  isLocating?: boolean;
  isDropPinMode?: boolean;
  isIpFallback?: boolean;
  statusMessage: string;
  onRelock: () => void;
  onStop: () => void;
  onToggleDropPin?: () => void;
}

/**
 * Compact single-source-of-truth location control bar inside the Weather HUD.
 * Intentionally omits a duplicate secondary place title or coordinate readout
 * so the station card header above it is the sole canonical display of
 * activeLocation's name, coordinates, and accuracy.
 */
export const LiveGpsStatusBar: React.FC<LiveGpsStatusBarProps> = ({
  fallbackAccuracyMeters,
  isWatching,
  isLocating = false,
  isDropPinMode = false,
  isIpFallback = false,
  statusMessage,
  onRelock,
  onStop,
  onToggleDropPin,
}) => {
  const effectiveAccuracy = isIpFallback
    ? null
    : typeof fallbackAccuracyMeters === 'number' && Number.isFinite(fallbackAccuracyMeters)
    ? fallbackAccuracyMeters
    : null;

  const isCoarse = effectiveAccuracy !== null && effectiveAccuracy > 1500;
  const activeBusy = isLocating || isWatching;

  const statusText = isDropPinMode
    ? 'Click your exact spot on the map to pin it.'
    : statusMessage && statusMessage !== 'Idle' && statusMessage !== 'Ready'
    ? statusMessage
    : isIpFallback
    ? 'Network estimate active'
    : effectiveAccuracy !== null
    ? isCoarse
      ? `Coarse GPS fix (±${Math.round(effectiveAccuracy)}m) — drop pin or re-lock`
      : `Live GPS locked (±${Math.round(effectiveAccuracy)}m)`
    : 'Selected location active';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-lg px-2.5 py-2 border text-[10px] flex flex-col gap-2 ${
        isDropPinMode
          ? 'bg-[#2563EB]/15 border-[#3B82F6]/50 text-[#F8FAFC]'
          : isCoarse
          ? 'bg-[#F59E0B]/10 border-[#F59E0B]/40 text-[#FCD34D]'
          : 'bg-[#070B14]/80 border-[var(--m-border)] text-[#F8FAFC]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 text-[10px] font-mono text-[#93C5FD]">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isDropPinMode
                ? 'bg-[#F59E0B]'
                : activeBusy
                ? 'bg-[#60A5FA] motion-safe:animate-pulse'
                : isCoarse
                ? 'bg-[#F59E0B]'
                : 'bg-[#3B82F6]'
            }`}
            aria-hidden="true"
          />
          <span className="truncate" title={statusText}>
            {statusText}
          </span>
        </div>
        {isIpFallback && (
          <span className="font-mono text-[9px] text-[#60A5FA] uppercase tracking-wider shrink-0">
            Network
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={onRelock}
          disabled={isLocating}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-70 disabled:cursor-wait text-[#F8FAFC] text-[10px] font-semibold cursor-pointer transition-colors m-focus-ring whitespace-nowrap"
        >
          {isLocating ? (
            <Loader2 className="w-3 h-3 shrink-0 animate-spin" />
          ) : (
            <LocateFixed className="w-3 h-3 shrink-0" />
          )}
          <span>{isLocating ? 'Locating…' : 'Re-lock GPS'}</span>
        </button>

        {activeBusy && (
          <button
            type="button"
            onClick={onStop}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#1E293B] hover:bg-[#334155] border border-[var(--m-border-strong)] text-[#F8FAFC] text-[10px] font-medium cursor-pointer transition-colors m-focus-ring whitespace-nowrap"
          >
            <Square className="w-2.5 h-2.5 shrink-0" />
            <span>Cancel</span>
          </button>
        )}

        {onToggleDropPin && (
          <button
            type="button"
            onClick={onToggleDropPin}
            aria-pressed={isDropPinMode}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-medium cursor-pointer transition-colors m-focus-ring whitespace-nowrap ${
              isDropPinMode
                ? 'bg-[#F59E0B] border-[#F59E0B] text-[#05080F] font-semibold'
                : 'bg-[#070B14] border-[var(--m-border-strong)] text-[#CBD5E1] hover:text-[#F8FAFC]'
            }`}
          >
            <Crosshair className="w-3 h-3 shrink-0" />
            <span>{isDropPinMode ? 'Click Map to Pin' : 'Drop Pin'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
