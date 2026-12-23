import React from 'react';
import { Crosshair, Loader2, LocateFixed, Square } from 'lucide-react';
import type { LiveLocationState } from '../../hooks/useLiveAccurateLocation';
import { formatAccuracyText, isCoarseAccuracy } from '../../services/accurateLocationAndPin';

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

  const isCoarse = isCoarseAccuracy(effectiveAccuracy);
  const activeBusy = isLocating || isWatching;

  const statusText = isDropPinMode
    ? 'Click your exact spot on the map to pin it.'
    : statusMessage && statusMessage !== 'Idle' && statusMessage !== 'Ready'
    ? statusMessage
    : isIpFallback
    ? 'Approximate network estimate — drop a pin or search to refine'
    : effectiveAccuracy !== null
    ? isCoarse
      ? `Approximate (${formatAccuracyText(effectiveAccuracy)}) — drop a pin or search to refine`
      : `Device location (±${Math.round(effectiveAccuracy)}m)`
    : 'Selected location active';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-lg px-2 py-1.5 border text-[10px] flex flex-col gap-1.5 ${
        isDropPinMode
          ? 'bg-[#2563EB]/15 border-[#3B82F6]/50 text-[#F8FAFC]'
          : isCoarse
          ? 'bg-[#F59E0B]/10 border-[#F59E0B]/40 text-[#FCD34D]'
          : 'bg-[#070B14]/80 border-[var(--m-border)] text-[#F8FAFC]'
      }`}
    >
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div
          className={`flex items-start gap-1.5 min-w-0 text-[10px] font-mono leading-snug ${
            isCoarse ? 'text-[#FCD34D]' : 'text-[#93C5FD]'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 mt-1 rounded-full shrink-0 ${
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
          <span className="break-words" title={statusText}>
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
          className="mo-btn mo-btn--primary !px-2.5 !py-1 !text-[10px] !min-h-[28px] disabled:opacity-70 disabled:cursor-wait m-focus-ring whitespace-nowrap"
        >
          {isLocating ? (
            <Loader2 className="w-3 h-3 shrink-0 animate-spin" />
          ) : (
            <LocateFixed className="w-3 h-3 shrink-0" />
          )}
          <span>{isLocating ? 'Locating…' : 'Refresh Location'}</span>
        </button>

        {activeBusy && (
          <button
            type="button"
            onClick={onStop}
            className="mo-btn !px-2 !py-1 !text-[10px] !min-h-[28px] m-focus-ring whitespace-nowrap"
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
            className={`mo-btn !px-2.5 !py-1 !text-[10px] !min-h-[28px] m-focus-ring whitespace-nowrap ${
              isDropPinMode ? 'mo-btn--amber' : ''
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
