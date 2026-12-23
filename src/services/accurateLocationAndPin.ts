import { isWithinGeocodeRadius } from './globalLocationResolver';

export interface VerifiedPinResult {
  pin: string | null;
  verified: boolean;
  postOfficeMatch: string | null;
  reason?: 'VERIFIED' | 'INVALID_FORMAT' | 'NOT_FOUND' | 'MISMATCH' | 'UNAVAILABLE';
}

export interface AccurateLocationRecord {
  id: number;
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  isCoarse: boolean;
  placeTitle: string;
  roadOrArea: string;
  cityOrTown: string;
  district: string;
  state: string;
  country: string;
  countryCode: string;
  pinCode: string | null;
  pinVerified: boolean;
  postOfficeMatch?: string | null;
  source: 'gps' | 'search' | 'map-pin';
  fetchedAt: number;
}

export const COARSE_ACCURACY_THRESHOLD_M = 1000;
const PIN_CACHE = new Map<string, VerifiedPinResult>();
const MAX_PIN_CACHE = 300;

const COUNTRY_POSTAL_PATTERNS: Record<string, RegExp> = {
  in: /^[1-9][0-9]{5}$/,
  us: /^[0-9]{5}(?:-[0-9]{4})?$/,
  ca: /^[A-Za-z][0-9][A-Za-z][ -]?[0-9][A-Za-z][0-9]$/,
  gb: /^[A-Za-z]{1,2}[0-9][A-Za-z0-9]?[ -]?[0-9][A-Za-z]{2}$/,
  uk: /^[A-Za-z]{1,2}[0-9][A-Za-z0-9]?[ -]?[0-9][A-Za-z]{2}$/,
  au: /^[0-9]{4}$/,
  de: /^[0-9]{5}$/,
  fr: /^[0-9]{5}$/,
  jp: /^[0-9]{3}-?[0-9]{4}$/,
  sg: /^[0-9]{6}$/,
  bd: /^[0-9]{4}$/,
  np: /^[0-9]{5}$/,
  lk: /^[0-9]{5}$/,
};

export function isValidIndianPin(pin?: string | null): pin is string {
  if (!pin) return false;
  const clean = pin.replace(/\s+/g, '');
  return /^[1-9][0-9]{5}$/.test(clean);
}

/**
 * Validates a non-Indian postal code against known country format patterns
 * (or a conservative alphanumeric rule for other regions) to avoid showing
 * malformed or placeholder postal codes.
 */
export function isValidGlobalPostalCode(
  rawPostal?: string | null,
  countryCode?: string
): string | null {
  if (!rawPostal) return null;
  const clean = rawPostal.trim();
  if (!clean) return null;
  const cc = (countryCode || '').trim().toLowerCase();
  const pattern = COUNTRY_POSTAL_PATTERNS[cc];
  if (pattern) {
    return pattern.test(clean) ? clean : null;
  }
  return /^[A-Za-z0-9][A-Za-z0-9 -]{1,11}$/.test(clean) ? clean : null;
}

export function isCoarseAccuracy(accuracyMeters?: number | null): boolean {
  return (
    typeof accuracyMeters === 'number' &&
    Number.isFinite(accuracyMeters) &&
    accuracyMeters > COARSE_ACCURACY_THRESHOLD_M
  );
}

export function formatAccuracyText(accuracyMeters?: number | null): string {
  if (typeof accuracyMeters !== 'number' || !Number.isFinite(accuracyMeters)) {
    return '';
  }
  if (accuracyMeters >= 1000) {
    const km = accuracyMeters / 1000;
    const label = Number.isInteger(km) ? `${km}km` : `${km.toFixed(1)}km`;
    return `±${label}`;
  }
  return `±${Math.round(accuracyMeters)}m`;
}

export function formatGpsStatusMessage(
  source: 'gps' | 'ip-fallback' | 'search' | 'map-click' | 'map-pin',
  accuracyMeters?: number | null,
  label?: string
): string {
  if (source === 'ip-fallback') {
    const acc = formatAccuracyText(accuracyMeters);
    return acc
      ? `Approximate (${acc}) — drop pin or search for exact spot`
      : 'Approximate network estimate — drop pin for exact spot';
  }
  if (source === 'gps') {
    if (isCoarseAccuracy(accuracyMeters)) {
      return `Approximate (${formatAccuracyText(accuracyMeters)}) — drop a pin or search to refine`;
    }
    if (typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters)) {
      return `Device location (±${Math.round(accuracyMeters)}m)`;
    }
    return 'Device location active';
  }
  return label ? `Location set: ${label}` : 'Selected location active';
}

function isIndiaContext(countryCode?: string, country?: string): boolean {
  const cc = (countryCode || '').trim().toLowerCase();
  const c = (country || '').trim().toLowerCase();
  return cc === 'in' || c === 'india' || c === 'bharat';
}

function norm(value?: string): string {
  return (value || '').trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
}

function storePinCache(key: string, result: VerifiedPinResult): void {
  if (PIN_CACHE.size >= MAX_PIN_CACHE) {
    const oldest = PIN_CACHE.keys().next().value;
    if (oldest !== undefined) PIN_CACHE.delete(oldest);
  }
  PIN_CACHE.set(key, result);
}

/**
 * Verifies a 6-digit Indian PIN code against India Post directory data
 * (via `/api/pincode/verify` first, with direct fallback to
 * `https://api.postalpincode.in/pincode/{PIN}`) and checks state, district,
 * and locality alignment to reject wrong/mismatched PIN codes.
 */
export async function verifyIndianPinCode(
  rawPin: string | undefined | null,
  context: { locality?: string; district?: string; state?: string },
  signal?: AbortSignal
): Promise<VerifiedPinResult> {
  if (!isValidIndianPin(rawPin)) {
    return { pin: null, verified: false, postOfficeMatch: null, reason: 'INVALID_FORMAT' };
  }

  const pin = rawPin.replace(/\s+/g, '');
  const cacheKey = `${pin}|${norm(context.locality)}|${norm(context.district)}|${norm(context.state)}`;
  const cached = PIN_CACHE.get(cacheKey);
  if (cached) return cached;

  // 1) Preferred server-side proxy (/api/pincode/verify)
  if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
    try {
      const qs = new URLSearchParams({
        pincode: pin,
        locality: context.locality || '',
        district: context.district || '',
        state: context.state || '',
      });
      const proxyRes = await fetch(`/api/pincode/verify?${qs.toString()}`, {
        signal,
        headers: { Accept: 'application/json' },
      });
      if (proxyRes.ok) {
        const contentType = proxyRes.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await proxyRes.json()) as {
            ok?: boolean;
            pin?: string | null;
            verified?: boolean;
            postOfficeMatch?: string | null;
            reason?: VerifiedPinResult['reason'];
          };
          if (data?.ok) {
            const result: VerifiedPinResult = {
              pin: data.pin ?? null,
              verified: Boolean(data.verified),
              postOfficeMatch: data.postOfficeMatch ?? null,
              reason: data.reason,
            };
            if (data.reason !== 'UNAVAILABLE' && (data.reason as string) !== 'UPSTREAM_UNAVAILABLE') {
              storePinCache(cacheKey, result);
            }
            return result;
          }
        }
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return { pin, verified: false, postOfficeMatch: null, reason: 'UNAVAILABLE' };
      }
      // Fall through to direct India Post lookup below
    }
  }

  // 2) Direct India Post directory fallback (also used in Node unit tests)
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(pin)}`, {
      signal,
    });
    if (!res.ok) {
      return { pin, verified: false, postOfficeMatch: null, reason: 'UNAVAILABLE' };
    }

    const payload = await res.json();
    const entry = Array.isArray(payload) ? payload[0] : null;
    const offices: Array<{
      Name?: string;
      District?: string;
      Division?: string;
      State?: string;
      Block?: string;
    }> = Array.isArray(entry?.PostOffice) ? entry.PostOffice : [];

    if (entry?.Status !== 'Success' || offices.length === 0) {
      const notFound: VerifiedPinResult = {
        pin: null,
        verified: false,
        postOfficeMatch: null,
        reason: 'NOT_FOUND',
      };
      storePinCache(cacheKey, notFound);
      return notFound;
    }

    const targetDistrict = norm(context.district);
    const targetState = norm(context.state);
    const targetLocality = norm(context.locality);

    const statePool = targetState
      ? offices.filter((po) => {
          const poState = norm(po.State);
          return poState.length > 0 && (poState.includes(targetState) || targetState.includes(poState));
        })
      : offices;

    if (statePool.length === 0) {
      const rejected: VerifiedPinResult = {
        pin: null,
        verified: false,
        postOfficeMatch: null,
        reason: 'MISMATCH',
      };
      storePinCache(cacheKey, rejected);
      return rejected;
    }

    const districtPool = targetDistrict
      ? statePool.filter((po) => {
          const poDist = norm(po.District);
          const poDiv = norm(po.Division);
          return (
            (poDist.length > 0 && (poDist.includes(targetDistrict) || targetDistrict.includes(poDist))) ||
            (poDiv.length > 0 && (poDiv.includes(targetDistrict) || targetDistrict.includes(poDiv)))
          );
        })
      : statePool;

    if (targetDistrict && districtPool.length === 0) {
      const rejected: VerifiedPinResult = {
        pin: null,
        verified: false,
        postOfficeMatch: null,
        reason: 'MISMATCH',
      };
      storePinCache(cacheKey, rejected);
      return rejected;
    }

    const candidatePool = districtPool.length > 0 ? districtPool : statePool;
    const localityOffice =
      (targetLocality
        ? candidatePool.find((po) => {
            const name = norm(po.Name);
            const block = norm(po.Block);
            return (
              (name.length > 0 && (name.includes(targetLocality) || targetLocality.includes(name))) ||
              (block.length > 0 && (block.includes(targetLocality) || targetLocality.includes(block)))
            );
          })
        : undefined) || candidatePool[0];

    const verifiedResult: VerifiedPinResult = {
      pin,
      verified: true,
      postOfficeMatch: localityOffice?.Name || null,
      reason: 'VERIFIED',
    };
    storePinCache(cacheKey, verifiedResult);
    return verifiedResult;
  } catch {
    // On network failure, keep syntactically valid PIN marked honestly as unverified
    return { pin, verified: false, postOfficeMatch: null, reason: 'UNAVAILABLE' };
  }
}

export async function resolveAccurateLocation(
  id: number,
  lat: number,
  lon: number,
  accuracyMeters: number | null,
  source: AccurateLocationRecord['source'],
  signal?: AbortSignal
): Promise<AccurateLocationRecord> {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  const coordFallback = `${Math.abs(lat).toFixed(5)}°${ns}, ${Math.abs(lon).toFixed(5)}°${ew}`;
  const isCoarse = isCoarseAccuracy(accuracyMeters);

  const url =
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
    `&lat=${encodeURIComponent(lat.toFixed(6))}` +
    `&lon=${encodeURIComponent(lon.toFixed(6))}` +
    `&zoom=18&addressdetails=1`;

  try {
    const res = await fetch(url, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Geocode status ${res.status}`);
    }

    const data = await res.json();
    // Strictly reject reverse-geocode polygons further than 1.5 km from requested coordinates
    if (!isWithinGeocodeRadius(lat, lon, data?.lat, data?.lon, 1.5)) {
      return {
        id,
        lat,
        lon,
        accuracyMeters,
        isCoarse,
        placeTitle: coordFallback,
        roadOrArea: '',
        cityOrTown: '',
        district: '',
        state: '',
        country: '',
        countryCode: '',
        pinCode: null,
        pinVerified: false,
        postOfficeMatch: null,
        source,
        fetchedAt: Date.now(),
      };
    }

    const addr: Record<string, string | undefined> = data?.address || {};

    const roadOrArea =
      [addr.house_number, addr.road || addr.residential || addr.pedestrian]
        .filter(Boolean)
        .join(' ') ||
      addr.neighbourhood ||
      addr.quarter ||
      '';

    const localityOrTown =
      addr.suburb ||
      addr.village ||
      addr.hamlet ||
      addr.town ||
      addr.city_district ||
      addr.city ||
      addr.county ||
      '';

    const placeTitle =
      addr.neighbourhood ||
      addr.suburb ||
      addr.village ||
      addr.town ||
      addr.city_district ||
      addr.city ||
      roadOrArea ||
      coordFallback;

    const district = addr.state_district || addr.county || '';
    const state = addr.state || '';
    const country = addr.country || '';
    const countryCode = (addr.country_code || '').toLowerCase();
    const rawPostcode = (addr.postcode || '').trim() || null;

    let pinCode: string | null = null;
    let pinVerified = false;
    let postOfficeMatch: string | null = null;

    if (isIndiaContext(countryCode, country)) {
      const pinCheck = await verifyIndianPinCode(
        rawPostcode,
        { locality: localityOrTown || placeTitle, district, state },
        signal
      );
      pinCode = pinCheck.pin;
      pinVerified = pinCheck.verified;
      postOfficeMatch = pinCheck.postOfficeMatch;
    } else {
      pinCode = isValidGlobalPostalCode(rawPostcode, countryCode);
      pinVerified = false;
    }

    return {
      id,
      lat,
      lon,
      accuracyMeters,
      isCoarse,
      placeTitle,
      roadOrArea,
      cityOrTown: localityOrTown,
      district,
      state,
      country,
      countryCode,
      pinCode,
      pinVerified,
      postOfficeMatch,
      source,
      fetchedAt: Date.now(),
    };
  } catch {
    return {
      id,
      lat,
      lon,
      accuracyMeters,
      isCoarse,
      placeTitle: coordFallback,
      roadOrArea: '',
      cityOrTown: '',
      district: '',
      state: '',
      country: '',
      countryCode: '',
      pinCode: null,
      pinVerified: false,
      postOfficeMatch: null,
      source,
      fetchedAt: Date.now(),
    };
  }
}

export function clearPinVerificationCache(): void {
  PIN_CACHE.clear();
}
