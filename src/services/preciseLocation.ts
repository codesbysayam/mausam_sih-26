// ====================================================================
// MAUSAM — Accurate Reverse Geocode & Strict Address Resolver
// Queries OpenStreetMap Nominatim at zoom=18 with addressdetails=1 and
// prioritizes the finest-grained address components so coordinates
// never drift to nearby boroughs or broad metro cities (e.g., never
// returning "Cossipore" or "Kolkata" for a pin in Konnagar).
// ====================================================================

import { isWithinReverseGeocodeRadius } from './indianAdminLocation';

export interface PrecisePlace {
  streetLine: string;
  locality: string;
  townOrCity: string;
  district: string;
  state: string;
  postcode: string;
  country: string;
  displayTitle: string;
  displaySubtitle: string;
  lat: number;
  lon: number;
  accuracyMeters?: number;
}

const placeCache = new Map<string, PrecisePlace>();
const MAX_CACHE_ENTRIES = 250;

function pickFirst(addr: Record<string, string | undefined>, keys: string[]): string {
  for (const key of keys) {
    const val = addr[key];
    if (val && val.trim().length > 0) return val.trim();
  }
  return '';
}

function cleanDistrictName(raw: string): string {
  return raw.replace(/\b(district|division)\b/gi, '').trim();
}

export function formatPreciseCoordinates(lat: number, lon: number, decimals = 4): string {
  return `${Math.abs(lat).toFixed(decimals)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(
    decimals
  )}°${lon >= 0 ? 'E' : 'W'}`;
}

/**
 * Parses a Nominatim reverse-geocode `address` object using strict fine-grained precedence:
 *   1) house_number + road
 *   2) neighbourhood / quarter / suburb / residential / hamlet / isolated_dwelling
 *   3) town / city_district / municipality / village / city
 *   4) state_district / county
 *   5) state
 */
export function buildPrecisePlaceFromAddress(
  addr: Record<string, string | undefined>,
  lat: number,
  lon: number,
  accuracyMeters?: number
): PrecisePlace {
  const houseNumber = pickFirst(addr, ['house_number']);
  const road = pickFirst(addr, ['road', 'pedestrian', 'footway', 'residential', 'path']);
  const streetLine = [houseNumber, road].filter(Boolean).join(' ');

  const locality = pickFirst(addr, [
    'neighbourhood',
    'quarter',
    'suburb',
    'residential',
    'hamlet',
    'isolated_dwelling',
  ]);

  const townOrCity = pickFirst(addr, [
    'town',
    'city_district',
    'municipality',
    'village',
    'city',
  ]);

  const district = cleanDistrictName(pickFirst(addr, ['state_district', 'county']));
  const state = pickFirst(addr, ['state']);
  const postcode = pickFirst(addr, ['postcode']);
  const country = pickFirst(addr, ['country']);

  const titleParts = [
    locality || road,
    townOrCity && townOrCity.toLowerCase() !== (locality || road).toLowerCase() ? townOrCity : '',
  ].filter(Boolean);

  const displayTitle =
    titleParts.length > 0
      ? titleParts.join(', ')
      : townOrCity || district || formatPreciseCoordinates(lat, lon, 4);

  const lowerTitle = displayTitle.toLowerCase();
  const subtitleParts: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const norm = trimmed.toLowerCase();
    if (seen.has(norm) || norm === lowerTitle) return;
    seen.add(norm);
    subtitleParts.push(trimmed);
  };

  if (streetLine && !lowerTitle.includes(streetLine.toLowerCase())) {
    pushUnique(streetLine);
  }
  if (district && !lowerTitle.includes(district.toLowerCase())) {
    pushUnique(district);
  }
  if (state && !lowerTitle.includes(state.toLowerCase())) {
    pushUnique(state);
  }
  if (postcode) {
    pushUnique(postcode);
  }

  return {
    streetLine,
    locality,
    townOrCity,
    district,
    state,
    postcode,
    country,
    displayTitle,
    displaySubtitle: subtitleParts.join(', ') || country || formatPreciseCoordinates(lat, lon, 4),
    lat,
    lon,
    accuracyMeters,
  };
}

export async function resolvePrecisePlace(
  lat: number,
  lon: number,
  options?: { accuracyMeters?: number; signal?: AbortSignal }
): Promise<PrecisePlace> {
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const cached = placeCache.get(key);
  if (cached) {
    return { ...cached, accuracyMeters: options?.accuracyMeters ?? cached.accuracyMeters };
  }

  const url =
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
    `&lat=${encodeURIComponent(lat)}` +
    `&lon=${encodeURIComponent(lon)}` +
    `&zoom=18&addressdetails=1`;

  const res = await fetch(url, {
    signal: options?.signal,
    headers: { Accept: 'application/json', 'Accept-Language': 'en' },
  });

  if (!res.ok) {
    throw new Error(`Reverse geocode error (${res.status})`);
  }

  const data = (await res.json()) as {
    lat?: string | number;
    lon?: string | number;
    address?: Record<string, string | undefined>;
  };
  if (!isWithinReverseGeocodeRadius(lat, lon, data?.lat, data?.lon)) {
    return buildPrecisePlaceFromAddress({}, lat, lon, options?.accuracyMeters);
  }
  const resolved = buildPrecisePlaceFromAddress(
    data.address || {},
    lat,
    lon,
    options?.accuracyMeters
  );

  if (placeCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = placeCache.keys().next().value;
    if (oldest !== undefined) placeCache.delete(oldest);
  }
  placeCache.set(key, resolved);
  return resolved;
}

export function clearPrecisePlaceCache(): void {
  placeCache.clear();
}
