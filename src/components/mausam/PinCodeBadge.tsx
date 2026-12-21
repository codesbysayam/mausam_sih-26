import React from 'react';
import type { AccurateLocationRecord } from '../../services/accurateLocationAndPin';

export interface PinCodeBadgeProps {
  location?: AccurateLocationRecord | null;
  pinCode?: string | null;
  pinVerified?: boolean;
  postOfficeMatch?: string | null;
  source?: 'GOOGLE_GEOCODE' | 'INDIA_POST' | null;
  isChecking?: boolean;
}

export const PinCodeBadge: React.FC<PinCodeBadgeProps> = ({
  location,
  pinCode,
  pinVerified,
  postOfficeMatch,
  source,
  isChecking = false,
}) => {
  const resolvedPin = location ? location.pinCode : pinCode ?? null;
  const resolvedVerified = location ? location.pinVerified : Boolean(pinVerified);
  const resolvedOffice = location ? location.postOfficeMatch : postOfficeMatch ?? null;

  if (!location && pinCode === undefined && !isChecking) return null;

  if (isChecking) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums text-[#94A3B8]">
        PIN: Verifying…
      </span>
    );
  }

  if (!resolvedPin) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums text-[#94A3B8]">
        PIN: Unavailable
      </span>
    );
  }

  const labelSuffix =
    source === 'GOOGLE_GEOCODE'
      ? '(Google)'
      : resolvedVerified
      ? '(Verified)'
      : '(Unverified)';

  return (
    <span
      className={`inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums ${
        source === 'GOOGLE_GEOCODE' || resolvedVerified ? 'text-[#93C5FD]' : 'text-[#FBBF24]'
      }`}
      title={
        source === 'GOOGLE_GEOCODE'
          ? 'Exact postal code from Google Geocoding API'
          : resolvedVerified && resolvedOffice
          ? `Verified via India Post (${resolvedOffice})`
          : resolvedVerified
          ? 'Verified postal code'
          : 'Postal code could not be verified'
      }
    >
      PIN {resolvedPin} {labelSuffix}
    </span>
  );
};
