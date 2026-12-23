// ====================================================================
// MAUSAM Shared CurrentLocationButton
// Single canonical paper-plane/navigation-arrow location control used
// identically across every MAUSAM map (World Explorer, Radar, Home
// Radar Preview, Cyclone, Agromet, and Coastal/Marine).
// Strictly delegates to LocationContext -> useUserLocation ->
// geolocationService (never calls navigator.geolocation directly).
// ====================================================================

import React, { useState } from 'react';
import { Navigation, Loader2, Check, AlertTriangle, RefreshCw } from 'lucide-react';
import { useLocationSafe } from '../../context/LocationContext';
import type { LocationRecord } from '../../types';

export interface CurrentLocationButtonProps {
  /** Optional callback to smoothly center the active map after a valid fix arrives. */
  onLocated?: (location: LocationRecord) => void;
  /** Compact icon-only chrome for map control stacks (default) or inline search bar button. */
  variant?: 'map-control' | 'inline';
  /** Optional override positioning / spacing classes. */
  className?: string;
}

export function formatLocationAccuracy(accuracyMeters: number | null | undefined): string | null {
  if (typeof accuracyMeters !== 'number' || !Number.isFinite(accuracyMeters) || accuracyMeters <= 0) {
    return null;
  }
  if (accuracyMeters >= 1000) {
    return `±${(accuracyMeters / 1000).toFixed(1)} km`;
  }
  return `±${Math.round(accuracyMeters)} m`;
}

export const CurrentLocationButton: React.FC<CurrentLocationButtonProps> = ({
  onLocated,
  variant = 'map-control',
  className = '',
}) => {
  const locationCtx = useLocationSafe();
  const [popoverOpen, setPopoverOpen] = useState(false);

  const isLocating = Boolean(locationCtx?.isLocating);
  const locatePhase = locationCtx?.locatePhase ?? 'idle';
  const locateError = locationCtx?.locateError ?? null;
  const accuracyMeters = locationCtx?.accuracyMeters ?? null;
  const isRefining = locatePhase === 'refining';
  const isSuccess = locatePhase === 'success';
  const isActiveDevice = locationCtx?.locationSource === 'DEVICE_GPS';

  const accuracyLabel = formatLocationAccuracy(accuracyMeters);

  const statusTooltip = isLocating
    ? isRefining && accuracyLabel
      ? `Refining device location (${accuracyLabel})…`
      : 'Requesting device location…'
    : locateError
      ? locateError.message
      : isActiveDevice && accuracyLabel
        ? `Device location (${accuracyLabel}) — click to refresh`
        : 'Use my current location';

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!locationCtx || isLocating) return;

    setPopoverOpen(false);
    const updated = await locationCtx.refreshLocation(true);
    if (updated) {
      onLocated?.(updated);
    } else {
      setPopoverOpen(true);
    }
  };

  const handleDismiss = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setPopoverOpen(false);
    locationCtx?.resetError();
  };

  const baseChrome =
    variant === 'inline'
      ? 'min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-full bg-transparent hover:bg-[#1E293B]/75 text-[#F8FAFC]'
      : 'min-w-[44px] min-h-[44px] rounded-xl mausam-map-chrome text-[#F8FAFC] hover:bg-[#1E293B]/85';

  const stateBorder = locateError
    ? 'border-[#EF4444]/60 text-[#F8FAFC]'
    : isActiveDevice && locatePhase === 'idle'
      ? 'text-[#60A5FA]'
      : '';

  return (
    <div className={`relative inline-flex flex-col items-end ${className}`.trim()}>
      <button
        type="button"
        onClick={handleClick}
        disabled={isLocating || !locationCtx}
        aria-label="Use my current location"
        aria-busy={isLocating}
        aria-pressed={isActiveDevice}
        title={statusTooltip}
        data-location-phase={locatePhase}
        className={`pointer-events-auto inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-75 disabled:cursor-wait focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-1 focus-visible:ring-offset-[#050811] ${baseChrome} ${stateBorder}`}
      >
        {isLocating ? (
          <Loader2
            className="w-[18px] h-[18px] text-[#60A5FA] animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : isSuccess ? (
          <Check className="w-[18px] h-[18px] text-[#60A5FA]" aria-hidden="true" />
        ) : locateError ? (
          <AlertTriangle className="w-[18px] h-[18px] text-[#F87171]" aria-hidden="true" />
        ) : (
          <Navigation
            className="w-[18px] h-[18px] stroke-[1.9]"
            aria-hidden="true"
          />
        )}
      </button>

      {isRefining && accuracyLabel && (
        <span
          role="status"
          aria-live="polite"
          className="pointer-events-none mt-1 px-2 py-0.5 rounded-full bg-[#090D1A]/92 border border-[#3B82F6]/35 text-[10px] font-mono text-[#93C5FD] whitespace-nowrap shadow-lg"
        >
          Refining {accuracyLabel}
        </span>
      )}

      {popoverOpen && locateError && (
        <div
          role="alert"
          aria-live="assertive"
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute top-full mt-2 right-0 z-50 w-[min(272px,calc(100vw-24px))] rounded-xl p-3 bg-[#090D1A]/96 border border-[#EF4444]/45 shadow-2xl text-left text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold text-[#F8FAFC] leading-snug">{locateError.message}</div>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss location error"
              className="text-[#94A3B8] hover:text-[#F8FAFC] px-1 leading-none cursor-pointer"
            >
              ×
            </button>
          </div>
          {locateError.instruction && (
            <p className="mt-1 text-[11px] text-[#94A3B8] leading-relaxed">
              {locateError.instruction}
            </p>
          )}
          <div className="mt-2.5 pt-2 border-t border-[#94A3B8]/16 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleClick}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg bg-[#2563EB]/25 hover:bg-[#2563EB]/40 border border-[#3B82F6]/45 text-[#93C5FD] font-semibold text-[11px] cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Try Again</span>
            </button>
            <span className="text-[10px] font-mono text-[#64748B]">{locateError.code}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default CurrentLocationButton;
