import React from 'react';
import type { AccurateLocationRecord } from '../../services/accurateLocationAndPin';
import type { PostalResolutionSource, PostalResolutionStatus } from '../../hooks/useGooglePinCode';

export interface PinCodeBadgeProps {
  location?: AccurateLocationRecord | null;
  pinCode?: string | null;
  pinVerified?: boolean;
  postOfficeMatch?: string | null;
  source?: PostalResolutionSource;
  status?: PostalResolutionStatus;
  isChecking?: boolean;
}

export const PinCodeBadge: React.FC<PinCodeBadgeProps> = ({
  location,
  pinCode,
  pinVerified,
  postOfficeMatch,
  source,
  status,
  isChecking = false,
}) => {
  const resolvedPin = location ? location.pinCode : pinCode ?? null;
  const resolvedVerified = location ? location.pinVerified : Boolean(pinVerified);
  const resolvedOffice = location ? location.postOfficeMatch : postOfficeMatch ?? null;

  const effectiveStatus: PostalResolutionStatus = isChecking
    ? 'loading'
    : status || (resolvedPin ? 'resolved' : location || pinCode !== undefined ? 'unavailable' : 'idle');

  if (effectiveStatus === 'idle') return null;

  if (effectiveStatus === 'loading') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums text-[#94A3B8]">
        PIN: Checking…
      </span>
    );
  }

  if (effectiveStatus === 'approximate') {
    return (
      <span
        className="inline-flex items-center gap-1 font-mono text-[10px] text-[#FCD34D] leading-snug"
        title="Current coordinates are approximate (network/IP level). Drop a pin or search a place to resolve the exact postal code."
      >
        PIN: Drop pin for exact area
      </span>
    );
  }

  if (effectiveStatus === 'not-covered') {
    return (
      <span
        className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#94A3B8]"
        title="Reverse geocoding succeeded, but no postal code is mapped for these coordinates."
      >
        PIN: Not covered here
      </span>
    );
  }

  if (effectiveStatus === 'not-applicable') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#94A3B8]">
        PIN: Not applicable
      </span>
    );
  }

  if (!resolvedPin) {
    return (
      <span
        className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#94A3B8]"
        title="Postal code lookup is temporarily unavailable for these coordinates."
      >
        PIN: Lookup unavailable
      </span>
    );
  }

  const labelSuffix =
    source === 'GOOGLE_GEOCODE'
      ? '(Google)'
      : source === 'INDIA_POST' && resolvedVerified
      ? '(India Post)'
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
          : 'Postal code returned by reverse geocoding (unverified)'
      }
    >
      PIN {resolvedPin} {labelSuffix}
    </span>
  );
};
