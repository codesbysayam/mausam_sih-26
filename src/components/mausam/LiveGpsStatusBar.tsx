import React from 'react';
import { Crosshair, LocateFixed, Square } from 'lucide-react';
import type { LiveLocationState } from '../../hooks/useLiveAccurateLocation';

interface LiveGpsStatusBarProps {
  liveLocation: LiveLocationState | null;
  fallbackLabel?: string;
  fallbackAccuracyMeters?: number | null;
  fallbackLat?: number;
  fallbackLng?: number;
  isWatching: boolean;
  isDropPinMode?: boolean;
  statusMessage: string;
  onRelock: () => void;
  onStop: () => void;
  onToggleDropPin?: () => void;
}

export const LiveGpsStatusBar: React.FC<LiveGpsStatusBarProps> = ({
  liveLocation,
  fallbackLabel,
  fallbackAccuracyMeters,
  fallbackLat,
  fallbackLng,
  isWatching,
  isDropPinMode = false,
  statusMessage,
  onRelock,
  onStop,
  onToggleDropPin,
}) => {
  const effectiveAccuracy =
    liveLocation?.accuracyMeters ??
    (typeof fallbackAccuracyMeters === 'number' && Number.isFinite(fallbackAccuracyMeters)
      ? fallbackAccuracyMeters
      : null);

  const tier =
    effectiveAccuracy === null
      ? 'idle'
      : effectiveAccuracy <= 60
      ? 'high'
      : effectiveAccuracy <= 300
      ? 'moderate'
      : 'coarse';

  const dotClass =
    tier === 'high'
      ? 'bg-[#3B82F6]'
      : tier === 'moderate'
      ? 'bg-[#F59E0B]'
      : tier === 'coarse'
      ? 'bg-[#EF4444]'
      : 'bg-[#64748B]';

  const lat = liveLocation?.lat ?? fallbackLat;
  const lon = liveLocation?.lon ?? fallbackLng;
  const hasCoords =
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    typeof lon === 'number' &&
    Number.isFinite(lon);

  const coordText = hasCoords
    ? `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(5)}°${lon >= 0 ? 'E' : 'W'}`
    : '';

  const headline = liveLocation?.placeLabel || fallbackLabel || 'Locating...';
  const subText = isDropPinMode
    ? 'Click your exact spot on the map to pin it.'
    : statusMessage !== 'Idle'
    ? statusMessage
    : effectiveAccuracy !== null && effectiveAccuracy > 1500
    ? `Coarse fix (±${Math.round(effectiveAccuracy)}m) — drop pin or re-lock.`
    : effectiveAccuracy !== null
    ? `Accuracy ±${Math.round(effectiveAccuracy)}m`
    : 'Manual pin active';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-lg px-2.5 py-2 border text-[10px] flex flex-col gap-1.5 ${
        isDropPinMode
          ? 'bg-[#2563EB]/15 border-[#3B82F6]/50 text-[#F8FAFC]'
          : tier === 'coarse'
          ? 'bg-[#F59E0B]/10 border-[#F59E0B]/40 text-[#FCD34D]'
          : 'bg-[#070B14]/85 border-[var(--m-border)] text-[#F8FAFC]'
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 font-semibold">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${dotClass} ${isWatching ? 'animate-pulse' : ''}`}
            aria-hidden="true"
          />
          <span className="truncate">{headline}</span>
        </div>
        {effectiveAccuracy !== null && (
          <span className="font-mono text-[9.5px] text-[#94A3B8] tabular-nums shrink-0">
            ±{Math.round(effectiveAccuracy)}m
          </span>
        )}
      </div>

      <div className="text-[9.5px] font-mono text-[#94A3B8] leading-snug break-words">
        {subText}
        {coordText && !isDropPinMode ? ` · ${coordText}` : ''}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
        <button
          type="button"
          onClick={onRelock}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#2563EB] hover:bg-[#3B82F6] text-[#F8FAFC] text-[10px] font-semibold cursor-pointer transition-colors m-focus-ring whitespace-nowrap"
        >
          <LocateFixed className="w-3 h-3 shrink-0" />
          <span>Re-lock GPS</span>
        </button>

        {isWatching && (
          <button
            type="button"
            onClick={onStop}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#1E293B] hover:bg-[#334155] border border-[var(--m-border-strong)] text-[#F8FAFC] text-[10px] font-medium cursor-pointer transition-colors m-focus-ring whitespace-nowrap"
          >
            <Square className="w-2.5 h-2.5 shrink-0" />
            <span>Stop</span>
          </button>
        )}

        {onToggleDropPin && (
          <button
            type="button"
            onClick={onToggleDropPin}
            aria-pressed={isDropPinMode}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] font-medium cursor-pointer transition-colors m-focus-ring whitespace-nowrap ${
              isDropPinMode
                ? 'bg-[#F59E0B] border-[#F59E0B] text-[#05080F] font-semibold'
                : 'bg-[#070B14] border-[var(--m-border-strong)] text-[#CBD5E1] hover:text-[#F8FAFC]'
            }`}
          >
            <Crosshair className="w-3 h-3 shrink-0" />
            <span>{isDropPinMode ? 'Cancel Pin' : 'Drop Pin'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
