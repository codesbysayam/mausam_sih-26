// ====================================================================
// MAUSAM — Secure Google Maps Geocoding PIN / Postal Code Proxy
// Endpoint: GET /api/pincode/google?lat=...&lon=...
// Extracts the exact postal_code from the highest-precision Google
// address_components result so exact street/ward PINs always win.
// Keeps API keys strictly server-side (supports GOOGLE_MAPS_API_KEY
// or VITE_GOOGLE_MAPS_API_KEY environment secrets).
// ====================================================================

export type GeoComponent = {
  long_name: string;
  short_name: string;
  types: string[];
};

export type GeoResult = {
  formatted_address?: string;
  address_components?: GeoComponent[];
  types?: string[];
  geometry?: {
    location?: {
      lat?: number;
      lng?: number;
    };
  };
};

export const PRIORITY_TYPES = [
  'street_address',
  'premise',
  'subpremise',
  'route',
  'sublocality_level_3',
  'sublocality_level_2',
  'sublocality_level_1',
  'neighborhood',
  'postal_code',
  'locality',
];

const UPSTREAM_ORIGIN = 'https://maps.googleapis.com';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const REQUEST_TIMEOUT_MS = 5000;

interface CacheEntry {
  payload: Record<string, unknown>;
  expiresAt: number;
}

const serverPinCache = new Map<string, CacheEntry>();

function storeCache(key: string, payload: Record<string, unknown>): void {
  if (serverPinCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = serverPinCache.keys().next().value;
    if (oldest !== undefined) serverPinCache.delete(oldest);
  }
  serverPinCache.set(key, { payload, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function clearGooglePinServerCache(): void {
  serverPinCache.clear();
}

function pickComponent(components: GeoComponent[], type: string): string {
  return components.find((c) => c.types?.includes(type))?.long_name?.trim() || '';
}

export function extractBestPostalResult(results: GeoResult[]) {
  const scored = results
    .map((r) => {
      const comps = r.address_components || [];
      const postal = pickComponent(comps, 'postal_code');
      const bestTypeIdx = (r.types || []).reduce((min, t) => {
        const idx = PRIORITY_TYPES.indexOf(t);
        return idx !== -1 && idx < min ? idx : min;
      }, 99);
      return { r, comps, postal, score: postal ? bestTypeIdx : 100 };
    })
    .sort((a, b) => a.score - b.score);

  const best = scored[0];
  if (!best) return null;

  const comps = best.comps;
  const postalCode = best.postal || null;
  const sublocalityLevel3 = pickComponent(comps, 'sublocality_level_3');
  const sublocalityLevel2 = pickComponent(comps, 'sublocality_level_2');
  const sublocalityLevel1 = pickComponent(comps, 'sublocality_level_1');
  const neighborhood = pickComponent(comps, 'neighborhood');
  const locality = pickComponent(comps, 'locality');
  const district = pickComponent(comps, 'administrative_area_level_2');
  const state = pickComponent(comps, 'administrative_area_level_1');
  const country = pickComponent(comps, 'country');
  const countryCode =
    comps.find((c) => c.types?.includes('country'))?.short_name?.toLowerCase() || '';

  const primaryArea =
    sublocalityLevel3 ||
    sublocalityLevel2 ||
    sublocalityLevel1 ||
    neighborhood ||
    locality ||
    pickComponent(comps, 'administrative_area_level_3') ||
    '';

  return {
    postalCode,
    primaryArea,
    sublocality_level_2: sublocalityLevel2,
    sublocality_level_1: sublocalityLevel1,
    neighborhood,
    locality,
    district,
    state,
    country,
    countryCode,
    formattedAddress: best.r.formatted_address || '',
    source: 'GOOGLE_GEOCODE' as const,
  };
}

async function fetchGoogleGeocode(
  lat: number,
  lon: number,
  apiKey: string,
  includeResultType: boolean
): Promise<{ status: number; data: any }> {
  const targetUrl = new URL('/maps/api/geocode/json', UPSTREAM_ORIGIN);
  if (targetUrl.origin !== UPSTREAM_ORIGIN) {
    throw new Error('Invalid upstream origin');
  }
  targetUrl.searchParams.set('latlng', `${lat.toFixed(6)},${lon.toFixed(6)}`);
  if (includeResultType) {
    targetUrl.searchParams.set('result_type', 'street_address|sublocality|postal_code|locality');
  }
  targetUrl.searchParams.set('language', 'en');
  targetUrl.searchParams.set('key', apiKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const gRes = await fetch(targetUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const data = await gRes.json().catch(() => null);
    return { status: gRes.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req: any, res: any) {
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed. Use GET.' });
  }

  const lat = Number(req.query?.lat);
  const lon = Number(req.query?.lon);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return res
      .status(400)
      .json({ error: 'Valid lat (-90..90) and lon (-180..180) query parameters are required.' });
  }

  const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      error: 'GOOGLE_MAPS_API_KEY is not configured in environment variables.',
    });
  }

  const cacheKey = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const cached = serverPinCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json(cached.payload);
  }

  try {
    let { status, data } = await fetchGoogleGeocode(lat, lon, apiKey, true);

    if (status === 429 || data?.status === 'OVER_QUERY_LIMIT' || data?.error?.status === 'RESOURCE_EXHAUSTED') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Google Geocoding quota exceeded.',
        code: 'QUOTA_EXCEEDED',
      });
    }

    // Fallback without result_type filter for rural / edge / global points where strict filter yields zero results
    if (status === 200 && data?.status === 'ZERO_RESULTS') {
      const retry = await fetchGoogleGeocode(lat, lon, apiKey, false);
      status = retry.status;
      data = retry.data;
      if (status === 429 || data?.status === 'OVER_QUERY_LIMIT' || data?.error?.status === 'RESOURCE_EXHAUSTED') {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(429).json({
          error: 'Google Geocoding quota exceeded.',
          code: 'QUOTA_EXCEEDED',
        });
      }
    }

    if (status < 200 || status >= 300) {
      return res.status(status >= 400 ? status : 502).json({
        error: 'Google Geocoding request failed.',
      });
    }

    if (data?.status !== 'OK' || !Array.isArray(data?.results) || data.results.length === 0) {
      return res.status(404).json({
        error: 'No geocode match found for these coordinates.',
      });
    }

    const extracted = extractBestPostalResult(data.results);
    if (!extracted) {
      return res.status(404).json({ error: 'No postal code found for these coordinates.' });
    }

    const responsePayload = {
      lat,
      lon,
      ...extracted,
    };

    storeCache(cacheKey, responsePayload);
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json(responsePayload);
  } catch {
    return res.status(502).json({ error: 'Failed to reach Google Geocoding API.' });
  }
}
