// ====================================================================
// MAUSAM - Map Centre & Click Reverse Geocoding Service
// Resolves settled map coordinates into truthful geographic hierarchy
// (place name, locality, district, state/province, country, category,
// attribution, and availability) via MAUSAM's server-side gateway
// (/api/geocode/reverse) with coordinate quantization cache, HTML-fallback
// guard, AbortSignal support, and graceful direct fallback.
// ====================================================================

export interface ResolvedMapPlace {
  name: string;
  locality?: string;
  district?: string;
  state?: string;
  country?: string;
  countryCode?: string;
  category?: string;
  latitude: number;
  longitude: number;
  displayName: string;
  source?: string;
  attribution?: string;
  dataAvailability?: 'LIVE' | 'NEAREST_FEATURE' | 'COORDINATES_ONLY';
}

const REVERSE_CACHE_TTL_MS = 15 * 60 * 1000;
const REVERSE_CACHE_MAX = 250;
const PROXY_COOLDOWN_MS = 3 * 60 * 1000;

interface CacheEntry {
  place: ResolvedMapPlace;
  expiresAt: number;
}

const reverseCache = new Map<string, CacheEntry>();
let proxyUnavailableUntil = 0;

function quantizeCoordKey(latitude: number, longitude: number): string {
  // ~110m grid quantization (0.001 deg) prevents redundant lookups on tiny camera drift
  return `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
}

function setCachedPlace(key: string, place: ResolvedMapPlace): void {
  if (reverseCache.size >= REVERSE_CACHE_MAX) {
    const oldest = reverseCache.keys().next().value;
    if (oldest !== undefined) reverseCache.delete(oldest);
  }
  reverseCache.set(key, {
    place,
    expiresAt: Date.now() + REVERSE_CACHE_TTL_MS,
  });
}

function formatCoordinateFallback(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
}

function buildDirectBigDataCloudPlace(
  data: Record<string, unknown>,
  latitude: number,
  longitude: number
): ResolvedMapPlace | null {
  const locality = String(data.locality || '').trim();
  const city = String(data.city || '').trim();
  const state = String(data.principalSubdivision || '').trim();
  const country = String(data.countryName || '').trim();
  const countryCode = String(data.countryCode || '').trim().toUpperCase();

  const adminList = Array.isArray((data.localityInfo as { administrative?: unknown[] } | undefined)?.administrative)
    ? ((data.localityInfo as { administrative: Array<{ name?: string; adminLevel?: number }> }).administrative)
    : [];
  const districtEntry = adminList.find((a) => a.adminLevel === 5 || a.adminLevel === 6);
  const district = String(districtEntry?.name || '').trim() || undefined;

  const primaryName = city || locality || district || state || country;
  if (!primaryName) {
    const informative = Array.isArray((data.localityInfo as { informative?: unknown[] } | undefined)?.informative)
      ? ((data.localityInfo as { informative: Array<{ name?: string; description?: string }> }).informative)
      : [];
    const oceanFeature = informative.find((item) => typeof item?.name === 'string' && item.name.trim().length > 1);
    if (oceanFeature?.name) {
      return {
        name: oceanFeature.name.trim(),
        category: 'Marine / Oceanic Region',
        latitude,
        longitude,
        displayName: oceanFeature.name.trim(),
        source: 'BigDataCloud Reverse Geocoder',
        attribution: 'OpenStreetMap contributors · BigDataCloud',
        dataAvailability: 'NEAREST_FEATURE',
      };
    }
    return null;
  }

  const parts = [
    primaryName,
    district && district.toLowerCase() !== primaryName.toLowerCase() ? district : '',
    state && state.toLowerCase() !== primaryName.toLowerCase() && state.toLowerCase() !== (district || '').toLowerCase()
      ? state
      : '',
    country && country.toLowerCase() !== primaryName.toLowerCase() && country.toLowerCase() !== state.toLowerCase()
      ? country
      : '',
  ].filter(Boolean);

  return {
    name: primaryName,
    locality: locality || undefined,
    district,
    state: state || undefined,
    country: country || undefined,
    countryCode: countryCode || undefined,
    category: city ? 'City / Locality' : state ? 'Administrative Region' : 'Geographic Region',
    latitude,
    longitude,
    displayName: parts.join(', '),
    source: 'BigDataCloud Reverse Geocoder',
    attribution: 'OpenStreetMap contributors · BigDataCloud',
    dataAvailability: 'LIVE',
  };
}

/**
 * Resolves a geographic coordinate pair into a structured place hierarchy.
 * Uses MAUSAM's server-side `/api/geocode/reverse` endpoint first, with
 * HTML-fallback protection and automatic direct keyless fallback if the
 * server route is unavailable in a static preview environment.
 */
export async function reverseGeocodeMapLocation(
  latitude: number,
  longitude: number,
  signal?: AbortSignal
): Promise<ResolvedMapPlace | null> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const normalizedLon = ((((longitude + 180) % 360) + 360) % 360) - 180;
  const cacheKey = quantizeCoordKey(latitude, normalizedLon);
  const now = Date.now();
  const cached = reverseCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return {
      ...cached.place,
      latitude,
      longitude: normalizedLon,
    };
  }

  // 1. Try MAUSAM server-side /api/geocode/reverse gateway unless in cooldown
  if (now >= proxyUnavailableUntil) {
    const params = new URLSearchParams({
      lat: latitude.toFixed(5),
      lon: normalizedLon.toFixed(5),
    });

    try {
      const response = await fetch(`/api/geocode/reverse?${params.toString()}`, {
        headers: { Accept: 'application/json' },
        signal,
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (response.ok && contentType.includes('application/json')) {
        const data = (await response.json()) as Partial<ResolvedMapPlace> | null;
        if (data && typeof data.displayName === 'string' && data.displayName.trim()) {
          const resolved: ResolvedMapPlace = {
            name: String(data.name || data.displayName).trim(),
            locality: typeof data.locality === 'string' ? data.locality : undefined,
            district: typeof data.district === 'string' ? data.district : undefined,
            state: typeof data.state === 'string' ? data.state : undefined,
            country: typeof data.country === 'string' ? data.country : undefined,
            countryCode: typeof data.countryCode === 'string' ? data.countryCode : undefined,
            category: typeof data.category === 'string' ? data.category : undefined,
            latitude,
            longitude: normalizedLon,
            displayName: data.displayName.trim(),
            source: typeof data.source === 'string' ? data.source : 'MAUSAM Geocoding Gateway',
            attribution:
              typeof data.attribution === 'string'
                ? data.attribution
                : '© OpenStreetMap contributors',
            dataAvailability: data.dataAvailability || 'LIVE',
          };
          setCachedPlace(cacheKey, resolved);
          return resolved;
        }
      } else if (response.status === 404 || contentType.includes('text/html')) {
        proxyUnavailableUntil = Date.now() + PROXY_COOLDOWN_MS;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      proxyUnavailableUntil = Date.now() + PROXY_COOLDOWN_MS;
    }
  }

  // 2. Direct keyless reverse-geocoder fallback (works in static preview environments)
  try {
    const fallbackUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude.toFixed(
      4
    )}&longitude=${normalizedLon.toFixed(4)}&localityLanguage=en`;
    const res = await fetch(fallbackUrl, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      const directPlace = buildDirectBigDataCloudPlace(json, latitude, normalizedLon);
      if (directPlace) {
        setCachedPlace(cacheKey, directPlace);
        return directPlace;
      }
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
  }

  // 3. Truthful coordinates-only fallback (never fabricates a place name)
  const coordLabel = formatCoordinateFallback(latitude, normalizedLon);
  return {
    name: coordLabel,
    category: 'Unlabeled Coordinate',
    latitude,
    longitude: normalizedLon,
    displayName: coordLabel,
    source: 'WGS84 Coordinates',
    attribution: '© OpenStreetMap contributors',
    dataAvailability: 'COORDINATES_ONLY',
  };
}

export function clearReverseGeocodeCache(): void {
  reverseCache.clear();
  proxyUnavailableUntil = 0;
}
