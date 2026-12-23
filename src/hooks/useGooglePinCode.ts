import { useEffect, useRef, useState } from 'react';
import {
  fetchGooglePinLocation,
  type GooglePinLocation,
} from '../services/googlePincodeResolver';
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

export type PostalResolutionSource =
  | 'GOOGLE_GEOCODE'
  | 'INDIA_POST'
  | 'OSM_NOMINATIM'
  | null;

export interface PostalResolution {
  status: PostalResolutionStatus;
  pinCode: string | null;
  verified: boolean;
  source: PostalResolutionSource;
  postOfficeMatch: string | null;
}

export interface UseGooglePinCodeOptions {
  /** True when the coordinate is a coarse IP/network fix (e.g. >1000m) */
  isApproximate?: boolean;
  /** Optional fallback postcode from already-resolved reverse geocoder (Nominatim / station record) */
  fallbackPostalCode?: string | null;
  /** Optional context for India Post forward verification */
  locality?: string;
  district?: string;
  state?: string;
  country?: string;
  countryCode?: string;
}

function isIndia(countryCode?: string, country?: string): boolean {
  const cc = (countryCode || '').trim().toLowerCase();
  const c = (country || '').trim().toLowerCase();
  return cc === 'in' || c === 'india' || c === 'bharat';
}

export function useGooglePinCode(
  lat: number | null,
  lon: number | null,
  options: UseGooglePinCodeOptions = {}
) {
  const {
    isApproximate = false,
    fallbackPostalCode = null,
    locality = '',
    district = '',
    state = '',
    country = '',
    countryCode = '',
  } = options;

  const [googleLoc, setGoogleLoc] = useState<GooglePinLocation | null>(null);
  const [resolution, setResolution] = useState<PostalResolution>({
    status: 'idle',
    pinCode: null,
    verified: false,
    source: null,
    postOfficeMatch: null,
  });
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      setGoogleLoc(null);
      setResolution({
        status: 'idle',
        pinCode: null,
        verified: false,
        source: null,
        postOfficeMatch: null,
      });
      return;
    }

    // Never assert a street-level PIN code for coarse IP/network estimates (e.g. ±200km)
    if (isApproximate) {
      abortRef.current?.abort();
      reqIdRef.current += 1;
      setGoogleLoc(null);
      setResolution({
        status: 'approximate',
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

    setGoogleLoc(null);
    setResolution({
      status: 'loading',
      pinCode: null,
      verified: false,
      source: null,
      postOfficeMatch: null,
    });

    const run = async () => {
      try {
        // 1. Preferred server-side Google Geocoding proxy (/api/pincode/google)
        const googleResult = await fetchGooglePinLocation(lat, lon, controller.signal);
        if (controller.signal.aborted || myReqId !== reqIdRef.current) return;

        if (googleResult) {
          setGoogleLoc(googleResult);
        }

        if (googleResult?.postalCode) {
          setResolution({
            status: 'resolved',
            pinCode: googleResult.postalCode,
            verified: true,
            source: 'GOOGLE_GEOCODE',
            postOfficeMatch: null,
          });
          return;
        }

        // 2. Fallback to already-resolved reverse-geocode candidate (never hardcoded!).
        // Runs even when Google returned locality details without a postalCode.
        const candidatePostal = (fallbackPostalCode || '').trim();
        const effCountry = googleResult?.country || country;
        const effCountryCode = googleResult?.countryCode || countryCode;
        const effState = googleResult?.state || state;
        const effDistrict = googleResult?.district || district;
        const effLocality = googleResult?.primaryArea || googleResult?.locality || locality;

        if (candidatePostal) {
          if (isIndia(effCountryCode, effCountry) || isValidIndianPin(candidatePostal)) {
            if (isValidIndianPin(candidatePostal)) {
              const verified = await verifyIndianPinCode(
                candidatePostal,
                { locality: effLocality, district: effDistrict, state: effState },
                controller.signal
              );
              if (controller.signal.aborted || myReqId !== reqIdRef.current) return;

              if (verified.pin) {
                setResolution({
                  status: 'resolved',
                  pinCode: verified.pin,
                  verified: verified.verified,
                  source: verified.verified ? 'INDIA_POST' : 'OSM_NOMINATIM',
                  postOfficeMatch: verified.postOfficeMatch,
                });
                return;
              }
            }
          } else {
            const validGlobal = isValidGlobalPostalCode(candidatePostal, effCountryCode);
            if (validGlobal) {
              setResolution({
                status: 'resolved',
                pinCode: validGlobal,
                verified: false,
                source: 'OSM_NOMINATIM',
                postOfficeMatch: null,
              });
              return;
            }
          }
        }

        // 3. Honest terminal status: distinguish upstream returned without postal vs unavailable
        setResolution({
          status: googleResult ? 'not-covered' : 'unavailable',
          pinCode: null,
          verified: false,
          source: null,
          postOfficeMatch: null,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError' || myReqId !== reqIdRef.current) return;
        setResolution({
          status: 'unavailable',
          pinCode: null,
          verified: false,
          source: null,
          postOfficeMatch: null,
        });
      }
    };

    void run();

    return () => {
      controller.abort();
    };
  }, [lat, lon, isApproximate, fallbackPostalCode, locality, district, state, country, countryCode]);

  return {
    googleLoc,
    pinCode: resolution.pinCode,
    loading: resolution.status === 'loading',
    resolution,
  };
}
