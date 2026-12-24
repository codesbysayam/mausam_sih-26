import { useEffect, useRef, useState } from 'react';
import {
  isValidGlobalPostalCode,
  isValidIndianPin,
  verifyIndianPinCode,
} from '../services/accurateLocationAndPin';

export type PostalResolutionStatus =
  | 'idle'
  | 'loading'
  | 'resolved'
  | 'approximate'
  | 'not-covered'
  | 'unavailable'
  | 'not-applicable';

export type PostalResolutionSource = 'INDIA_POST' | 'OSM_NOMINATIM' | null;

export interface PostalResolution {
  status: PostalResolutionStatus;
  pinCode: string | null;
  verified: boolean;
  source: PostalResolutionSource;
  postOfficeMatch: string | null;
}

export interface FreePinLookupInput {
  candidatePostalCode?: string | null;
  hasGeocoderResponse?: boolean;
  isApproximate?: boolean;
  locality?: string;
  district?: string;
  state?: string;
  country?: string;
  countryCode?: string;
}

export function isIndiaContext(countryCode?: string, country?: string): boolean {
  const cc = (countryCode || '').trim().toLowerCase();
  const c = (country || '').trim().toLowerCase();
  return cc === 'in' || c === 'india' || c === 'bharat';
}

export const IDLE_POSTAL_RESOLUTION: PostalResolution = {
  status: 'idle',
  pinCode: null,
  verified: false,
  source: null,
  postOfficeMatch: null,
};

/**
 * Resolves and (for Indian 6-digit PINs) verifies a postal code obtained from
 * free OpenStreetMap reverse-geocoding without any paid API keys.
 * Never fabricates a PIN and suppresses street-level PINs for coarse fixes.
 */
export async function resolveFreePinCode(
  input: FreePinLookupInput,
  signal?: AbortSignal
): Promise<PostalResolution> {
  if (input.isApproximate) {
    return {
      status: 'approximate',
      pinCode: null,
      verified: false,
      source: null,
      postOfficeMatch: null,
    };
  }

  const candidate = (input.candidatePostalCode || '').trim();
  if (!candidate) {
    return {
      status: input.hasGeocoderResponse ? 'not-covered' : 'unavailable',
      pinCode: null,
      verified: false,
      source: null,
      postOfficeMatch: null,
    };
  }

  const india = isIndiaContext(input.countryCode, input.country);
  if (india || isValidIndianPin(candidate)) {
    if (!isValidIndianPin(candidate)) {
      return {
        status: 'not-covered',
        pinCode: null,
        verified: false,
        source: null,
        postOfficeMatch: null,
      };
    }

    const verified = await verifyIndianPinCode(
      candidate,
      {
        locality: input.locality || '',
        district: input.district || '',
        state: input.state || '',
      },
      signal
    );

    if (signal?.aborted) {
      throw Object.assign(new Error('PIN verification aborted'), { name: 'AbortError' });
    }

    if (verified.verified && verified.pin) {
      return {
        status: 'resolved',
        pinCode: verified.pin,
        verified: true,
        source: 'INDIA_POST',
        postOfficeMatch: verified.postOfficeMatch,
      };
    }

    if (verified.reason === 'MISMATCH' || verified.reason === 'NOT_FOUND') {
      return {
        status: 'not-covered',
        pinCode: null,
        verified: false,
        source: null,
        postOfficeMatch: null,
      };
    }

    // Upstream India Post unreachable/timed out: keep syntactically valid candidate
    // honestly labelled as unverified — never claim verified without confirmation.
    if (verified.pin) {
      return {
        status: 'resolved',
        pinCode: verified.pin,
        verified: false,
        source: 'OSM_NOMINATIM',
        postOfficeMatch: null,
      };
    }

    return {
      status: 'unavailable',
      pinCode: null,
      verified: false,
      source: null,
      postOfficeMatch: null,
    };
  }

  const validGlobal = isValidGlobalPostalCode(candidate, input.countryCode);
  if (validGlobal) {
    return {
      status: 'resolved',
      pinCode: validGlobal,
      verified: false,
      source: 'OSM_NOMINATIM',
      postOfficeMatch: null,
    };
  }

  return {
    status: 'not-covered',
    pinCode: null,
    verified: false,
    source: null,
    postOfficeMatch: null,
  };
}

export function useFreePinCode(
  lat: number | null,
  lon: number | null,
  options: FreePinLookupInput = {}
) {
  const {
    candidatePostalCode = null,
    hasGeocoderResponse = false,
    isApproximate = false,
    locality = '',
    district = '',
    state = '',
    country = '',
    countryCode = '',
  } = options;

  const [resolution, setResolution] = useState<PostalResolution>(IDLE_POSTAL_RESOLUTION);
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      abortRef.current?.abort();
      reqIdRef.current += 1;
      setResolution(IDLE_POSTAL_RESOLUTION);
      return;
    }

    if (isApproximate) {
      abortRef.current?.abort();
      reqIdRef.current += 1;
      setResolution({
        status: 'approximate',
        pinCode: null,
        verified: false,
        source: null,
        postOfficeMatch: null,
      });
      return;
    }

    const candidate = (candidatePostalCode || '').trim();
    if (!candidate) {
      abortRef.current?.abort();
      reqIdRef.current += 1;
      setResolution({
        status: hasGeocoderResponse ? 'not-covered' : 'unavailable',
        pinCode: null,
        verified: false,
        source: null,
        postOfficeMatch: null,
      });
      return;
    }

    const myReqId = ++reqIdRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Fast path for non-Indian global postal codes (no network call required)
    if (!isIndiaContext(countryCode, country) && !isValidIndianPin(candidate)) {
      const validGlobal = isValidGlobalPostalCode(candidate, countryCode);
      setResolution(
        validGlobal
          ? {
              status: 'resolved',
              pinCode: validGlobal,
              verified: false,
              source: 'OSM_NOMINATIM',
              postOfficeMatch: null,
            }
          : {
              status: 'not-covered',
              pinCode: null,
              verified: false,
              source: null,
              postOfficeMatch: null,
            }
      );
      return () => {
        controller.abort();
      };
    }

    setResolution({
      status: 'loading',
      pinCode: null,
      verified: false,
      source: null,
      postOfficeMatch: null,
    });

    resolveFreePinCode(
      {
        candidatePostalCode: candidate,
        hasGeocoderResponse,
        isApproximate: false,
        locality,
        district,
        state,
        country,
        countryCode,
      },
      controller.signal
    )
      .then((next) => {
        if (controller.signal.aborted || myReqId !== reqIdRef.current) return;
        setResolution(next);
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError' || controller.signal.aborted || myReqId !== reqIdRef.current) {
          return;
        }
        setResolution({
          status: 'unavailable',
          pinCode: null,
          verified: false,
          source: null,
          postOfficeMatch: null,
        });
      });

    return () => {
      controller.abort();
    };
  }, [
    lat,
    lon,
    candidatePostalCode,
    hasGeocoderResponse,
    isApproximate,
    locality,
    district,
    state,
    country,
    countryCode,
  ]);

  return {
    pinCode: resolution.pinCode,
    loading: resolution.status === 'loading',
    resolution,
  };
}
