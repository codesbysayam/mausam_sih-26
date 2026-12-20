// ====================================================================
// MAUSAM - Planet-Wide Location Search & Reverse Geocoding Service
// Combines instant local matching (42 global anchors + Indian network),
// coordinate parsing, and live keyless Open-Meteo Global Geocoding API.
// Never forces international queries into India.
// ====================================================================

import type { LocationRecord } from '../types';
import { GLOBAL_MAJOR_ANCHORS } from '../config/globalMapConfig';
import { parseCoordinateSearchQuery } from '../utils/globalMapCamera';
import { locationService } from './locationService';

const searchCache = new Map<string, LocationRecord[]>();

function mapOpenMeteoGeoResult(item: any): LocationRecord | null {
  const lat = Number(item?.latitude);
  const lng = Number(item?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const city = String(item?.name || '').trim();
  const admin1 = String(item?.admin1 || '').trim();
  const admin2 = String(item?.admin2 || '').trim();
  const country = String(item?.country || '').trim();
  const countryCode = String(item?.country_code || '').trim().toUpperCase();
  if (!city && !country) return null;

  const stateLabel = admin1 || country || 'Global';
  const districtLabel = admin2 || admin1 || city || country;
  const featureCode = String(item?.feature_code || '').toUpperCase();
  const category =
    featureCode === 'PCLI'
      ? 'Country'
      : featureCode === 'ADM1'
      ? 'State / Province'
      : featureCode === 'ADM2'
      ? 'District'
      : featureCode === 'AIRP'
      ? 'Airport'
      : featureCode.startsWith('PPL')
      ? 'City / Settlement'
      : 'Geographic Place';
  const recommendedZoom =
    featureCode === 'PCLI'
      ? 4.5
      : featureCode === 'ADM1'
      ? 6.5
      : featureCode === 'ADM2'
      ? 9.2
      : featureCode === 'AIRP'
      ? 13.5
      : 10.5;

  const parts = [
    city,
    admin2 && admin2 !== city ? admin2 : '',
    admin1 && admin1 !== city && admin1 !== admin2 ? admin1 : '',
    country && country !== city ? country : '',
  ].filter(Boolean);
  const displayName = parts.join(', ');

  return {
    id: `geo-${countryCode.toLowerCase() || 'wd'}-${item?.id || `${lat.toFixed(2)}-${lng.toFixed(2)}`}`,
    city: city || country,
    district: districtLabel,
    state: stateLabel,
    country: country || stateLabel,
    name: displayName,
    displayName,
    lat,
    lng,
    timezone: String(item?.timezone || 'UTC'),
    elevation:
      typeof item?.elevation === 'number' && Number.isFinite(item.elevation)
        ? `${Math.round(item.elevation)}m ASL`
        : undefined,
    weatherStation: `${city || country} Global Grid`,
    category,
    recommendedZoom,
  };
}

let serverSearchUnavailableUntil = 0;

/**
 * Synchronous instant search across global anchors, Indian stations, and direct coordinates.
 */
export function searchGlobalLocationsSync(query: string): LocationRecord[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return GLOBAL_MAJOR_ANCHORS.slice(0, 10).map((a) => ({
      ...a,
      category: a.isCapital ? 'Capital City' : 'Observatory Hub',
      recommendedZoom: 10.2,
    }));
  }

  // 1. Direct coordinate search (e.g. "35.68, 139.77" or "51.5N 0.12W")
  const coords = parseCoordinateSearchQuery(trimmed);
  if (coords) {
    const label = `${Math.abs(coords.lat).toFixed(2)}°${coords.lat >= 0 ? 'N' : 'S'}, ${Math.abs(coords.lng).toFixed(2)}°${coords.lng >= 0 ? 'E' : 'W'}`;
    return [
      {
        id: `coords-${coords.lat.toFixed(3)}-${coords.lng.toFixed(3)}`,
        city: label,
        district: 'Coordinates',
        state: 'Global Coordinates',
        country: 'Global',
        name: label,
        displayName: `Coordinates (${label})`,
        lat: coords.lat,
        lng: coords.lng,
        timezone: 'UTC',
        weatherStation: 'Open-Meteo Coordinate Grid',
        category: 'Coordinates',
        recommendedZoom: 11.5,
      },
    ];
  }

  const q = trimmed.toLowerCase();

  // 2. Match curated global hubs first (cities, countries, continents, IATA aliases)
  const globalMatches = GLOBAL_MAJOR_ANCHORS.filter(
    (a) =>
      a.city.toLowerCase().includes(q) ||
      (a.country || '').toLowerCase().includes(q) ||
      a.state.toLowerCase().includes(q) ||
      a.continent.toLowerCase().includes(q) ||
      a.iso2.toLowerCase() === q ||
      a.displayName.toLowerCase().includes(q) ||
      (a.aliases || []).some((al) => al.toLowerCase().includes(q))
  ).map((a) => ({
    ...a,
    category: a.isCapital ? 'Capital City' : 'Observatory Hub',
    recommendedZoom: 10.2,
  }));

  // 3. Also include local catalog matches (preserving full India search too)
  const localMatches = locationService.searchLocations(trimmed).map((loc) => ({
    ...loc,
    category: loc.category || 'City / District',
    recommendedZoom: loc.recommendedZoom ?? 10.5,
  }));

  // Merge deduplicated by normalized city + approx coordinates
  const seen = new Set<string>();
  const combined: LocationRecord[] = [];
  for (const loc of [...globalMatches, ...localMatches]) {
    const key = `${loc.city.toLowerCase()}:${loc.lat.toFixed(1)}:${loc.lng.toFixed(1)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(loc);
    if (combined.length >= 12) break;
  }

  return combined;
}

/**
 * Live worldwide geocoding covering countries, states, districts, cities,
 * towns, villages, neighbourhoods, airports, railway stations, hospitals,
 * universities, and landmarks via MAUSAM's /api/geocode/search gateway
 * (Photon / OpenStreetMap) with direct Open-Meteo fallback.
 */
export async function searchGlobalLocationsAsync(
  query: string,
  signal?: AbortSignal
): Promise<LocationRecord[]> {
  const trimmed = query.trim();
  const syncResults = searchGlobalLocationsSync(trimmed);
  if (trimmed.length < 2 || parseCoordinateSearchQuery(trimmed)) {
    return syncResults;
  }

  const cacheKey = trimmed.toLowerCase();
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  const remoteItems: LocationRecord[] = [];

  // 1. Try MAUSAM server-side OSM/Photon search gateway (/api/geocode/search)
  if (Date.now() >= serverSearchUnavailableUntil) {
    try {
      const serverRes = await fetch(
        `/api/geocode/search?q=${encodeURIComponent(trimmed)}&limit=8`,
        {
          headers: { Accept: 'application/json' },
          signal: signal ?? AbortSignal.timeout(5000),
        }
      );
      const ct = (serverRes.headers.get('content-type') || '').toLowerCase();
      if (serverRes.ok && ct.includes('application/json')) {
        const data = (await serverRes.json()) as { results?: Array<Record<string, any>> };
        for (const item of Array.isArray(data?.results) ? data.results : []) {
          const lat = Number(item?.lat);
          const lng = Number(item?.lng);
          const name = String(item?.name || item?.city || '').trim();
          if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

          remoteItems.push({
            id: String(item.id || `osm-${lat.toFixed(3)}-${lng.toFixed(3)}`),
            city: name,
            district: String(item.district || item.state || name),
            state: String(item.state || item.country || 'Global'),
            country: String(item.country || item.state || 'Global'),
            name: String(item.displayName || name),
            displayName: String(item.displayName || name),
            lat,
            lng,
            timezone: 'UTC',
            weatherStation: `${name} Global Grid`,
            category: typeof item.category === 'string' ? item.category : 'Place',
            recommendedZoom:
              typeof item.recommendedZoom === 'number' ? item.recommendedZoom : 11.5,
          });
        }
      } else if (serverRes.status === 404 || ct.includes('text/html')) {
        serverSearchUnavailableUntil = Date.now() + 3 * 60 * 1000;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      serverSearchUnavailableUntil = Date.now() + 3 * 60 * 1000;
    }
  }

  // 2. Fallback to direct Open-Meteo Geocoding API if server search returned nothing
  if (remoteItems.length === 0) {
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        trimmed
      )}&count=8&language=en&format=json`;
      const res = await fetch(url, { signal: signal ?? AbortSignal.timeout(5000) });
      if (res.ok) {
        const data = await res.json();
        const omItems: LocationRecord[] = Array.isArray(data?.results)
          ? data.results
              .map(mapOpenMeteoGeoResult)
              .filter((r: LocationRecord | null): r is LocationRecord => Boolean(r))
          : [];
        remoteItems.push(...omItems);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  const seen = new Set<string>();
  const merged: LocationRecord[] = [];
  for (const loc of [...syncResults, ...remoteItems]) {
    const key = `${loc.city.toLowerCase()}:${loc.lat.toFixed(2)}:${loc.lng.toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(loc);
    if (merged.length >= 10) break;
  }

  if (merged.length > 0) {
    searchCache.set(cacheKey, merged);
  }
  return merged;
}

/**
 * Resolves any clicked lat/lng on Earth to a readable Country / Region / City LocationRecord.
 * Uses keyless BigDataCloud reverse geocode with clean coordinate fallback if offline.
 */
export async function reverseGeocodeGlobalPoint(
  lat: number,
  lng: number,
  hintName?: string
): Promise<LocationRecord> {
  const safeLat = Math.max(-85, Math.min(85, lat));
  const safeLng = ((lng + 180) % 360 + 360) % 360 - 180;
  const coordLabel = `${Math.abs(safeLat).toFixed(2)}°${safeLat >= 0 ? 'N' : 'S'}, ${Math.abs(safeLng).toFixed(2)}°${safeLng >= 0 ? 'E' : 'W'}`;

  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${safeLat.toFixed(
      5
    )}&longitude=${safeLng.toFixed(5)}&localityLanguage=en`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const data = await res.json();
      const locality = String(data?.locality || '').trim();
      const city = String(locality || data?.city || hintName || '').trim();
      const region = String(data?.principalSubdivision || '').trim();
      const country = String(data?.countryName || '').trim();

      if (city || country) {
        const displayName = [city, region && region !== city ? region : '', country && country !== city ? country : '']
          .filter(Boolean)
          .join(', ');
        return {
          id: `map-${safeLat.toFixed(2)}-${safeLng.toFixed(2)}`,
          city: city || country,
          district: region || city || country,
          state: region || country || 'Oceanic Sector',
          country: country || 'International Waters',
          name: displayName || coordLabel,
          displayName: displayName || coordLabel,
          lat: safeLat,
          lng: safeLng,
          timezone: 'UTC',
          weatherStation: country ? `${city || country} Global Grid` : 'Open-Meteo Marine Grid',
        };
      }
    }
  } catch {
    // Graceful fallback below
  }

  const label = hintName?.trim() || coordLabel;
  return {
    id: `map-${safeLat.toFixed(2)}-${safeLng.toFixed(2)}`,
    city: label,
    district: 'Global Point',
    state: hintName ? 'Selected Region' : 'Global Sector',
    country: hintName || 'Global',
    name: label,
    displayName: hintName ? `${hintName} (${coordLabel})` : coordLabel,
    lat: safeLat,
    lng: safeLng,
    timezone: 'UTC',
    weatherStation: 'Open-Meteo Global Grid',
  };
}
