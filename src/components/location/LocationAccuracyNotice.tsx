import React from 'react';

export type LocationNoticeSource = 'DEVICE_GPS' | 'MANUAL_SEARCH' | 'IP_APPROXIMATE';

export interface LocationAccuracyNoticeProps {
  accuracyMeters: number | null;
  source: LocationNoticeSource;
  updatedAt?: Date | null;
  addressLookupUnavailable?: boolean;
  className?: string;
}

export function formatLocationAccuracyLabel(accuracyMeters: number | null): string {
  if (accuracyMeters == null || !Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    return 'Accuracy not provided';
  }
  if (accuracyMeters < 1000) {
    return `Approx. ±${Math.round(accuracyMeters)} m`;
  }
  return `Approx. ±${(accuracyMeters / 1000).toFixed(1)} km`;
}

export function formatLocationSourceLabel(source: LocationNoticeSource): string {
  if (source === 'DEVICE_GPS') return 'Device location';
  if (source === 'IP_APPROXIMATE') return 'Approximate network location';
  return 'Manually selected';
}

export function LocationAccuracyNotice({
  accuracyMeters,
  source,
  updatedAt,
  addressLookupUnavailable = false,
  className = '',
}: LocationAccuracyNoticeProps) {
  const accuracyLabel = formatLocationAccuracyLabel(accuracyMeters);
  const sourceLabel = formatLocationSourceLabel(source);
  const isApproximate =
    source === 'IP_APPROXIMATE' ||
    (typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) && accuracyMeters > 1000);

  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-snug text-[var(--m-text-secondary)] ${className}`}
      role="status"
    >
      <span
        className={`font-semibold ${
          source === 'DEVICE_GPS' && !isApproximate
            ? 'text-[#93C5FD]'
            : isApproximate
            ? 'text-[#FCD34D]'
            : 'text-[var(--m-text-primary)]'
        }`}
      >
        {sourceLabel}
      </span>
      <span className="font-mono tabular-nums">{accuracyLabel}</span>
      {addressLookupUnavailable && (
        <span className="text-[#FCD34D]">Address lookup unavailable</span>
      )}
      {updatedAt && (
        <time className="font-mono tabular-nums text-[var(--m-text-muted)]" dateTime={updatedAt.toISOString()}>
          {updatedAt.toLocaleTimeString()}
        </time>
      )}
    </div>
  );
}

export default LocationAccuracyNotice;
