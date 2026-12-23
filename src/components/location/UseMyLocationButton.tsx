import React from 'react';
import {
  Navigation,
  Compass,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Search,
} from 'lucide-react';
import { LocatingPhase } from '../../hooks/useUserLocation';
import { GeolocationServiceError } from '../../services/geolocationService';

interface UseMyLocationButtonProps {
  onDetectLocation?: (forceRefresh?: boolean) => Promise<any>;
  onDetect?: (forceRefresh?: boolean) => Promise<any>;
  isLocating?: boolean;
  locatePhase?: LocatingPhase;
  phase?: LocatingPhase;
  locateError?: GeolocationServiceError | null;
  locationSource?: 'DEVICE_GPS' | 'MANUAL_SEARCH';
  compact?: boolean;
  variant?: 'primary' | 'secondary' | 'toolbar' | 'ghost' | 'dropdown' | 'compact';
  className?: string;
  onOpenManualSearch?: () => void;
  onOpenPrivacyModal?: () => void;
}

export const UseMyLocationButton: React.FC<UseMyLocationButtonProps> = ({
  onDetectLocation,
  onDetect,
  isLocating = false,
  locatePhase = 'idle',
  phase,
  locateError = null,
  locationSource = 'MANUAL_SEARCH',
  compact = false,
  variant = 'primary',
  className = '',
  onOpenManualSearch,
}) => {
  const activeDetect = onDetectLocation || onDetect || (() => Promise.resolve(null));
  const activePhase = phase || locatePhase;
  const isCompact = compact || variant === 'compact';
  const effectiveVariant = variant === 'compact' ? 'dropdown' : variant;

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const isAlreadyGps = locationSource === 'DEVICE_GPS';
    try {
      await activeDetect(isAlreadyGps);
    } catch (err) {
      console.debug('[UseMyLocationButton] Location detection handled error:', err);
    }
  };

  const isGpsActive = locationSource === 'DEVICE_GPS';

  let iconNode = <Navigation className="w-4 h-4 text-[var(--m-accent)] stroke-[1.9]" aria-hidden="true" />;
  let labelText = isCompact ? 'Locate Me' : 'Use My Current Location';

  if (isLocating || activePhase === 'locating') {
    iconNode = <Loader2 className="w-4 h-4 text-[var(--m-accent)] animate-spin motion-reduce:animate-none" aria-hidden="true" />;
    labelText = isCompact ? 'Locating…' : 'Requesting location…';
  } else if (activePhase === 'refining') {
    iconNode = <Loader2 className="w-4 h-4 text-[var(--m-accent)] animate-spin motion-reduce:animate-none" aria-hidden="true" />;
    labelText = isCompact ? 'Refining…' : 'Refining accuracy…';
  } else if (activePhase === 'geocoding') {
    iconNode = <Compass className="w-4 h-4 text-[var(--m-accent)] animate-spin motion-reduce:animate-none" aria-hidden="true" />;
    labelText = isCompact ? 'Resolving…' : 'Resolving place name…';
  } else if (activePhase === 'success') {
    iconNode = <CheckCircle2 className="w-4 h-4 text-[var(--m-accent)]" aria-hidden="true" />;
    labelText = isCompact ? 'Located' : 'Location Acquired';
  } else if (activePhase === 'error' || locateError) {
    iconNode = <AlertTriangle className="w-4 h-4 text-[var(--m-danger)]" aria-hidden="true" />;
    labelText = isCompact ? 'Failed' : 'Location Unavailable';
  } else if (isGpsActive) {
    iconNode = <Navigation className="w-4 h-4 text-[var(--m-accent)] stroke-[1.9]" aria-hidden="true" />;
    labelText = isCompact ? 'Refresh Location' : 'Refresh Device Location';
  }

  let baseStyle = '';
  if (effectiveVariant === 'primary') {
    baseStyle =
      'bg-[var(--m-accent)] hover:bg-[var(--m-accent-soft)] text-[var(--m-text-primary)] border border-[var(--m-accent)]/40 focus:ring-2 focus:ring-[var(--m-focus)]';
  } else if (effectiveVariant === 'secondary') {
    baseStyle =
      'bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] text-[var(--m-text-primary)] border border-[var(--m-accent)]/40 hover:border-[var(--m-accent)] focus:ring-2 focus:ring-[var(--m-focus)]';
  } else if (effectiveVariant === 'toolbar') {
    baseStyle =
      'bg-[var(--m-surface-inset)] hover:bg-[var(--m-surface-2)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] border border-[var(--m-border)] hover:border-[var(--m-accent)]/50 focus:ring-2 focus:ring-[var(--m-focus)]';
  } else if (effectiveVariant === 'dropdown') {
    baseStyle =
      'w-full bg-[var(--m-accent-soft)] hover:bg-[var(--m-accent-soft)] text-[var(--m-accent)] border border-[var(--m-accent)]/35 hover:border-[var(--m-accent)]/60 focus:ring-2 focus:ring-[var(--m-focus)] justify-center';
  } else {
    baseStyle =
      'bg-transparent hover:bg-[var(--m-accent-soft)] text-[var(--m-accent)] hover:text-[var(--m-text-primary)] border border-transparent hover:border-[var(--m-accent)]/35';
  }

  return (
    <div className="relative inline-flex flex-col">
      <button
        type="button"
        id="btn-use-my-location"
        onClick={handleClick}
        disabled={isLocating}
        aria-label={labelText}
        aria-busy={isLocating}
        title={
          isGpsActive
            ? 'Click to refresh your device location weather observation'
            : 'Use your current device location'
        }
        className={`inline-flex items-center gap-2 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-xl text-xs font-semibold tracking-tight transition-colors cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed select-none ${baseStyle} ${className}`}
      >
        {iconNode}
        <span className="truncate">{labelText}</span>
        {isGpsActive && locatePhase === 'idle' && (
          <span className="w-1.5 h-1.5 rounded-full bg-[#3B82F6] ml-0.5 shrink-0" />
        )}
      </button>

      {locateError && (
        <div className="absolute top-full mt-2 left-0 z-50 w-[min(280px,calc(100vw-24px))] max-w-[calc(100vw-24px)] p-3 rounded-xl bg-[var(--m-surface-2)] border border-[var(--m-danger)]/40 text-xs shadow-2xl space-y-2 animate-fadeIn">
          <div className="flex items-start gap-2 text-[var(--m-danger)]">
            <AlertTriangle className="w-4 h-4 text-[var(--m-danger)] shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-[var(--m-text-primary)]">{locateError.message}</div>
              {locateError.instruction && (
                <div className="text-[11px] text-[var(--m-text-secondary)] mt-0.5 leading-snug">
                  {locateError.instruction}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--m-border)]">
            <button
              type="button"
              onClick={handleClick}
              className="px-2.5 min-h-[36px] rounded-lg bg-[var(--m-danger-soft)] hover:bg-[#EF4444]/30 text-[var(--m-danger)] font-bold text-[11px] transition-colors cursor-pointer"
            >
              Try Again
            </button>
            {onOpenManualSearch && (
              <button
                type="button"
                onClick={onOpenManualSearch}
                className="px-2.5 min-h-[36px] rounded-lg bg-[var(--m-surface-inset)] hover:bg-[var(--m-surface-1)] border border-[var(--m-border)] text-[var(--m-text-primary)] text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Search className="w-3 h-3 text-[var(--m-accent)]" />
                <span>Search Manually</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
