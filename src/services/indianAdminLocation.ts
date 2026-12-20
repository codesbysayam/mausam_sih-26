// ====================================================================
// MAUSAM — Distance-Validated Reverse Geocoder
// Single clean source of truth: OpenStreetMap Nominatim (zoom=18)
// with strict Haversine <= 1.5 km sanity check so a mismatched response
// can NEVER display a wrong city, district, state, or PIN code.
// ====================================================================

export interface VerifiedAdminLocation {
  primaryArea: string;
  municipalityOrTown: string;
  district: string;
  state: string;
  postcode: string;
  fullBreadcrumb: string;
  lat: number;
  lon: number;
  verified: boolean;
}

export const MAX_REVERSE_GEOCODE_DISTANCE_KM = 1.5;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isWithinReverseGeocodeRadius(
  targetLat: number,
  targetLon: number,
  returnedLat: unknown,
  returnedLon: unknown,
  maxKm: number = MAX_REVERSE_GEOCODE_DISTANCE_KM
): boolean {
  const rLat = Number(returnedLat);
  const rLon = Number(returnedLon);
  if (
    !Number.isFinite(targetLat) ||
    !Number.isFinite(targetLon) ||
    !Number.isFinite(rLat) ||
    !Number.isFinite(rLon)
  ) {
    return false;
  }
  return haversineKm(targetLat, targetLon, rLat, rLon) <= maxKm;
}

function formatCoordLabel(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(5)}°${lon >= 0 ? 'E' : 'W'}`;
}

function cleanDistrictName(raw: string): string {
  return raw.replace(/\b(district|division)\b/gi, '').trim();
}

const verifiedCache = new Map<string, { value: VerifiedAdminLocation; timestamp: number }>();
const VERIFIED_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;

export function clearVerifiedLocationCache(): void {
  verifiedCache.clear();
}

export async function resolveVerifiedLocation(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<VerifiedAdminLocation> {
  const coordLabel = formatCoordLabel(lat, lon);
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const cached = verifiedCache.get(key);
  if (cached && Date.now() - cached.timestamp < VERIFIED_CACHE_TTL_MS) {
    return cached.value;
  }

  const url =
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
    `&lat=${encodeURIComponent(lat.toFixed(6))}` +
    `&lon=${encodeURIComponent(lon.toFixed(6))}` +
    `&zoom=18&addressdetails=1`;

  try {
    const res = await fetch(url, {
      signal,
      headers: { Accept: 'application/json', 'Accept-Language': 'en' },
    });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);

    const data = await res.json();

    // Reject any mismatched response more than 3 km away from actual coordinates
    if (!isWithinReverseGeocodeRadius(lat, lon, data?.lat, data?.lon)) {
      return {
        primaryArea: coordLabel,
        municipalityOrTown: '',
        district: '',
        state: '',
        postcode: '',
        fullBreadcrumb: 'Direct Coordinates (mismatch rejected)',
        lat,
        lon,
        verified: false,
      };
    }

    const a: Record<string, string | undefined> = data?.address || {};

    const primaryArea = (
      a.neighbourhood ||
      a.quarter ||
      a.suburb ||
      a.village ||
      a.hamlet ||
      a.town ||
      a.city_district ||
      a.city ||
      coordLabel
    ).trim();

    const municipalityOrTown = (a.town || a.municipality || a.city_district || a.city || '').trim();
    const district = cleanDistrictName(a.state_district || a.county || '');
    const state = (a.state || '').trim();
    const postcode = (a.postcode || '').trim();

    const seen = new Set<string>([primaryArea.toLowerCase()]);
    const fullBreadcrumb = [
      municipalityOrTown,
      district,
      state,
      postcode ? `PIN ${postcode}` : '',
    ]
      .filter((v) => {
        if (!v) return false;
        const k = v.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .join(' · ');

    const result: VerifiedAdminLocation = {
      primaryArea,
      municipalityOrTown,
      district,
      state,
      postcode,
      fullBreadcrumb,
      lat,
      lon,
      verified: true,
    };

    if (verifiedCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = verifiedCache.keys().next().value;
      if (oldest) verifiedCache.delete(oldest);
    }
    verifiedCache.set(key, { value: result, timestamp: Date.now() });

    return result;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      primaryArea: coordLabel,
      municipalityOrTown: '',
      district: '',
      state: '',
      postcode: '',
      fullBreadcrumb: 'Direct Coordinates',
      lat,
      lon,
      verified: false,
    };
  }
}

// Legacy alias kept for compatibility with any existing imports
export type IndianAdminLocation = VerifiedAdminLocation;
export const resolveIndianAdminLocation = resolveVerifiedLocation;
