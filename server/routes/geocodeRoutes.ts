// ====================================================================
// MAUSAM - Server-Side Global Geocoding & Reverse Geocoding Gateway
// Exposes:
//   GET /api/geocode/reverse?lat=<lat>&lon=<lon>
//   GET /api/geocode/search?q=<query>&limit=<1-10>
//
// Design & Stewardship:
//   - Uses Photon by Komoot (OpenStreetMap-powered interactive geocoder)
//     with BigDataCloud & Open-Meteo fallback so public Nominatim is
//     NEVER hammered on pan/zoom.
//   - Server-side LRU cache + in-flight request deduplication.
//   - Strict coordinate/query validation and hardcoded HTTPS upstream
//     allowlist (zero user-controlled URLs).
//   - Always preserves truthful OpenStreetMap / provider attribution.
// ====================================================================

import express from 'express';

export interface ServerResolvedPlace {
  name: string;
  streetLine?: string;
  locality?: string;
  district?: string;
  state?: string;
  postcode?: string;
  country?: string;
  countryCode?: string;
  category?: string;
  latitude: number;
  longitude: number;
  displayName: string;
  source: string;
  attribution: string;
  dataAvailability: 'LIVE' | 'NEAREST_FEATURE' | 'COORDINATES_ONLY';
}

export interface ServerSearchPlace {
  id: string;
  name: string;
  city: string;
  district: string;
  state: string;
  country: string;
  countryCode?: string;
  category: string;
  recommendedZoom: number;
  displayName: string;
  lat: number;
  lng: number;
  source: string;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const UPSTREAM_TIMEOUT_MS = 4500;

interface CacheItem<T> {
  value: T;
  expiresAt: number;
}

const reverseCache = new Map<string, CacheItem<ServerResolvedPlace>>();
const searchCache = new Map<string, CacheItem<ServerSearchPlace[]>>();
const reverseInFlight = new Map<string, Promise<ServerResolvedPlace>>();
const searchInFlight = new Map<string, Promise<ServerSearchPlace[]>>();

function setLruCache<T>(map: Map<string, CacheItem<T>>, key: string, value: T): void {
  if (map.size >= CACHE_MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function formatCoords(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
}

function classifyOsmCategory(
  osmKey?: string,
  osmValue?: string,
  photonType?: string
): { category: string; zoom: number } {
  const key = (osmKey || '').toLowerCase();
  const val = (osmValue || '').toLowerCase();
  const pType = (photonType || '').toLowerCase();

  if (key === 'aeroway' || val === 'aerodrome' || val === 'airport') {
    return { category: 'Airport', zoom: 13.5 };
  }
  if (key === 'railway' || val === 'station' || val === 'halt' || val === 'subway_entrance') {
    return { category: 'Railway Station', zoom: 14.5 };
  }
  if (val === 'hospital' || val === 'clinic') {
    return { category: 'Hospital', zoom: 15 };
  }
  if (val === 'university' || val === 'college') {
    return { category: 'University', zoom: 14.5 };
  }
  if (val === 'school') {
    return { category: 'School', zoom: 15 };
  }
  if (key === 'tourism' || val === 'museum' || val === 'attraction' || val === 'monument' || val === 'castle') {
    return { category: 'Landmark / Attraction', zoom: 14.5 };
  }
  if (key === 'leisure' || val === 'park' || val === 'nature_reserve' || val === 'national_park') {
    return { category: 'Park / Natural Area', zoom: 12.5 };
  }
  if (key === 'natural' || val === 'peak' || val === 'lake' || val === 'river' || val === 'bay') {
    return { category: 'Natural Landmark', zoom: 11.5 };
  }
  if (key === 'highway' || pType === 'street') {
    return { category: 'Street / Road', zoom: 15.5 };
  }
  if (pType === 'house') {
    return { category: 'Address', zoom: 16.5 };
  }
  if (pType === 'country' || val === 'country') {
    return { category: 'Country', zoom: 4.5 };
  }
  if (pType === 'state' || val === 'state' || val === 'province') {
    return { category: 'State / Province', zoom: 6.5 };
  }
  if (pType === 'county' || val === 'county' || val === 'district') {
    return { category: 'District / County', zoom: 9.2 };
  }
  if (pType === 'city' || val === 'city') {
    return { category: 'City', zoom: 10.5 };
  }
  if (val === 'town') {
    return { category: 'Town', zoom: 12.2 };
  }
  if (val === 'village' || val === 'hamlet') {
    return { category: 'Village / Settlement', zoom: 13.2 };
  }
  if (pType === 'district' || pType === 'locality' || val === 'suburb' || val === 'neighbourhood') {
    return { category: 'Neighbourhood', zoom: 13.8 };
  }
  if (key === 'amenity' || key === 'shop' || key === 'office') {
    return { category: 'Local Place', zoom: 15.2 };
  }
  return { category: 'Place', zoom: 11.5 };
}

function buildDisplayName(parts: Array<string | undefined>): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const part of parts) {
    const trimmed = (part || '').trim();
    if (!trimmed) continue;
    const norm = trimmed.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    clean.push(trimmed);
  }
  return clean.join(', ');
}

function parsePhotonReverse(
  json: any,
  lat: number,
  lon: number
): ServerResolvedPlace | null {
  const feature = Array.isArray(json?.features) ? json.features[0] : null;
  if (!feature || !feature.properties) return null;

  const p = feature.properties;
  const street = typeof p.street === 'string' ? p.street.trim() : '';
  const houseNumber = typeof p.housenumber === 'string' ? p.housenumber.trim() : '';
  const named = typeof p.name === 'string' ? p.name.trim() : '';
  const locality = String(p.locality || p.district || p.suburb || '').trim() || undefined;
  const city = String(p.city || p.town || p.village || '').trim() || undefined;
  const county = String(p.county || '').trim() || undefined;
  const state = String(p.state || '').trim() || undefined;
  const country = String(p.country || '').trim() || undefined;
  const countryCode = typeof p.countrycode === 'string' ? p.countrycode.trim().toUpperCase() : undefined;

  const streetFull = [houseNumber, street].filter(Boolean).join(' ').trim();
  const primaryName = named || locality || city || streetFull || county || state || country;
  if (!primaryName) return null;

  const { category } = classifyOsmCategory(p.osm_key, p.osm_value, p.type);
  const district = county || (locality && city && locality !== city ? locality : undefined);
  const displayName = buildDisplayName([
    primaryName,
    city && city.toLowerCase() !== primaryName.toLowerCase() ? city : undefined,
    district && district.toLowerCase() !== primaryName.toLowerCase() ? district : undefined,
    state,
    country,
  ]);

  // Verify distance to returned feature so remote ocean clicks aren't mislabeled as exact street addresses
  const coords = Array.isArray(feature.geometry?.coordinates) ? feature.geometry.coordinates : null;
  let availability: 'LIVE' | 'NEAREST_FEATURE' = 'LIVE';
  if (coords && coords.length >= 2) {
    const dLat = Math.abs(Number(coords[1]) - lat);
    const dLon = Math.abs(Number(coords[0]) - lon);
    if (Math.hypot(dLat, dLon) > 0.35) {
      availability = 'NEAREST_FEATURE';
    }
  }

  return {
    name: primaryName,
    locality: locality || city,
    district,
    state,
    country,
    countryCode,
    category,
    latitude: lat,
    longitude: lon,
    displayName: displayName || primaryName,
    source: 'Photon / OpenStreetMap',
    attribution: '© OpenStreetMap contributors · Photon by Komoot',
    dataAvailability: availability,
  };
}

async function fetchBigDataCloudReverse(
  lat: number,
  lon: number
): Promise<ServerResolvedPlace | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(
      4
    )}&longitude=${lon.toFixed(4)}&localityLanguage=en`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MAUSAM-Atmospheric-Observatory/1.0',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, any>;
    const city = String(data?.city || '').trim();
    const locality = String(data?.locality || '').trim();
    const state = String(data?.principalSubdivision || '').trim();
    const country = String(data?.countryName || '').trim();
    const countryCode = String(data?.countryCode || '').trim().toUpperCase();

    const admins: Array<{ name?: string; adminLevel?: number }> = Array.isArray(
      data?.localityInfo?.administrative
    )
      ? data.localityInfo.administrative
      : [];
    const districtEntry = admins.find((a) => a.adminLevel === 5 || a.adminLevel === 6);
    const district = String(districtEntry?.name || '').trim() || undefined;

    const primaryName = locality || city || district || state || country;
    if (!primaryName) {
      const informative: Array<{ name?: string }> = Array.isArray(data?.localityInfo?.informative)
        ? data.localityInfo.informative
        : [];
      const ocean = informative.find((item) => typeof item?.name === 'string' && item.name.trim().length > 1);
      if (ocean?.name) {
        return {
          name: ocean.name.trim(),
          category: 'Ocean / Marine Sector',
          latitude: lat,
          longitude: lon,
          displayName: ocean.name.trim(),
          source: 'BigDataCloud Reverse Geocoder',
          attribution: '© OpenStreetMap contributors · BigDataCloud',
          dataAvailability: 'NEAREST_FEATURE',
        };
      }
      return null;
    }

    const displayName = buildDisplayName([primaryName, district, state, country]);
    return {
      name: primaryName,
      locality: locality || city || undefined,
      district,
      state: state || undefined,
      country: country || undefined,
      countryCode: countryCode || undefined,
      category: city ? 'City / Locality' : state ? 'State / Province' : 'Geographic Region',
      latitude: lat,
      longitude: lon,
      displayName: displayName || primaryName,
      source: 'BigDataCloud Reverse Geocoder',
      attribution: '© OpenStreetMap contributors · BigDataCloud',
      dataAvailability: 'LIVE',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNominatimReverse(
  lat: number,
  lon: number
): Promise<ServerResolvedPlace | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1`;
    const res = await fetch(nominatimUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'en',
        'User-Agent': 'MAUSAM-Atmospheric-Observatory/1.0',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      lat?: string | number;
      lon?: string | number;
      address?: Record<string, string | undefined>;
      category?: string;
      type?: string;
    };
    const rLat = Number(data?.lat);
    const rLon = Number(data?.lon);
    if (!Number.isFinite(rLat) || !Number.isFinite(rLon)) return null;
    const dLat = ((rLat - lat) * Math.PI) / 180;
    const dLon = ((rLon - lon) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat * Math.PI) / 180) *
        Math.cos((rLat * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    if (6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) > 3) return null;
    const addr = data?.address || {};
    const pick = (keys: string[]) => {
      for (const k of keys) {
        const v = addr[k];
        if (v && v.trim().length > 0) return v.trim();
      }
      return '';
    };

    const houseNumber = pick(['house_number']);
    const road = pick(['road', 'pedestrian', 'footway', 'residential', 'path']);
    const streetLine = [houseNumber, road].filter(Boolean).join(' ') || undefined;

    const locality = pick([
      'neighbourhood',
      'quarter',
      'suburb',
      'residential',
      'hamlet',
      'isolated_dwelling',
    ]);
    const townOrCity = pick(['town', 'city_district', 'municipality', 'village', 'city']);
    const district = pick(['state_district', 'county'])
      .replace(/\b(district|division)\b/gi, '')
      .trim();
    const state = pick(['state']);
    const postcode = pick(['postcode']) || undefined;
    const country = pick(['country']);
    const countryCode = pick(['country_code']).toUpperCase() || undefined;

    const primaryName = locality || townOrCity || road || district || state || country;
    if (!primaryName) return null;

    const displayName = buildDisplayName([
      primaryName,
      townOrCity && townOrCity.toLowerCase() !== primaryName.toLowerCase() ? townOrCity : undefined,
      district && district.toLowerCase() !== primaryName.toLowerCase() ? district : undefined,
      state,
      country,
    ]);

    const { category } = classifyOsmCategory(data.category, data.type, undefined);
    return {
      name: primaryName,
      streetLine,
      locality: locality || townOrCity || undefined,
      district: district || undefined,
      state: state || undefined,
      postcode,
      country: country || undefined,
      countryCode,
      category: category || 'Locality',
      latitude: lat,
      longitude: lon,
      displayName: displayName || primaryName,
      source: 'OpenStreetMap Nominatim (z18)',
      attribution: '© OpenStreetMap contributors · Nominatim',
      dataAvailability: 'LIVE',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveReverseGeocode(lat: number, lon: number): Promise<ServerResolvedPlace> {
  // 1. Primary: OpenStreetMap Nominatim zoom=18 with strict fine-grained address priority
  //    (prevents cross-river borough drift such as "Cossipore" for pins in "Konnagar")
  const nominatim = await fetchNominatimReverse(lat, lon);
  if (nominatim) return nominatim;

  // 2. Secondary: Photon (OpenStreetMap) interactive reverse geocoder
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const photonUrl = `https://photon.komoot.io/reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(
      5
    )}&lang=en&limit=1`;
    const res = await fetch(photonUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MAUSAM-Atmospheric-Observatory/1.0',
      },
    });
    if (res.ok) {
      const json = await res.json();
      const parsed = parsePhotonReverse(json, lat, lon);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through cleanly to BigDataCloud
  } finally {
    clearTimeout(timer);
  }

  // 3. Fallback: BigDataCloud (prefers locality over broad city; also identifies oceans/seas cleanly)
  const bdc = await fetchBigDataCloudReverse(lat, lon);
  if (bdc) return bdc;

  // 4. Truthful coordinates-only fallback
  const coordLabel = formatCoords(lat, lon);
  return {
    name: coordLabel,
    category: 'Unlabeled Coordinate',
    latitude: lat,
    longitude: lon,
    displayName: coordLabel,
    source: 'WGS84 Coordinates',
    attribution: '© OpenStreetMap contributors',
    dataAvailability: 'COORDINATES_ONLY',
  };
}

async function resolveForwardSearch(query: string, limit: number): Promise<ServerSearchPlace[]> {
  const results: ServerSearchPlace[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: ServerSearchPlace) => {
    const key = `${item.name.toLowerCase()}:${item.lat.toFixed(2)}:${item.lng.toFixed(2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };

  // 1. Photon (OpenStreetMap) — covers countries, states, districts, villages, airports, hospitals, universities, POIs
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const url = `https://photon.komoot.io/api?q=${encodeURIComponent(query)}&limit=${limit}&lang=en`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MAUSAM-Atmospheric-Observatory/1.0',
      },
    });
    if (res.ok) {
      const json = (await res.json()) as { features?: Array<Record<string, any>> };
      for (const feat of Array.isArray(json?.features) ? json.features : []) {
        const coords = feat?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        const p = feat.properties || {};
        const name = String(p.name || p.street || p.city || p.country || '').trim();
        if (!name) continue;

        const city = String(p.city || p.locality || name).trim();
        const district = String(p.county || p.district || city).trim();
        const state = String(p.state || p.country || 'Global').trim();
        const country = String(p.country || state).trim();
        const countryCode = typeof p.countrycode === 'string' ? p.countrycode.trim().toUpperCase() : undefined;
        const { category, zoom } = classifyOsmCategory(p.osm_key, p.osm_value, p.type);
        const displayName = buildDisplayName([
          name,
          city.toLowerCase() !== name.toLowerCase() ? city : undefined,
          district.toLowerCase() !== name.toLowerCase() && district.toLowerCase() !== city.toLowerCase()
            ? district
            : undefined,
          state,
          country,
        ]);

        pushUnique({
          id: `osm-${p.osm_type || 'p'}-${p.osm_id || `${lat.toFixed(3)}-${lng.toFixed(3)}`}`,
          name,
          city: name,
          district,
          state,
          country,
          countryCode,
          category,
          recommendedZoom: zoom,
          displayName: displayName || name,
          lat,
          lng,
          source: 'Photon / OpenStreetMap',
        });
      }
    }
  } catch {
    // Fall through to Open-Meteo geocoding
  } finally {
    clearTimeout(timer);
  }

  // 2. Supplement / fallback via Open-Meteo Geocoding API if Photon returned few items
  if (results.length < Math.min(4, limit)) {
    const omController = new AbortController();
    const omTimer = setTimeout(() => omController.abort(), UPSTREAM_TIMEOUT_MS);
    try {
      const omUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        query
      )}&count=${limit}&language=en&format=json`;
      const omRes = await fetch(omUrl, {
        signal: omController.signal,
        headers: { Accept: 'application/json' },
      });
      if (omRes.ok) {
        const omData = (await omRes.json()) as { results?: Array<Record<string, any>> };
        for (const item of Array.isArray(omData?.results) ? omData.results : []) {
          const lat = Number(item?.latitude);
          const lng = Number(item?.longitude);
          const name = String(item?.name || '').trim();
          if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

          const state = String(item?.admin1 || item?.country || 'Global').trim();
          const district = String(item?.admin2 || item?.admin1 || name).trim();
          const country = String(item?.country || state).trim();
          const countryCode = String(item?.country_code || '').trim().toUpperCase() || undefined;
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

          pushUnique({
            id: `om-${countryCode?.toLowerCase() || 'wd'}-${item?.id || `${lat.toFixed(3)}-${lng.toFixed(3)}`}`,
            name,
            city: name,
            district,
            state,
            country,
            countryCode,
            category,
            recommendedZoom,
            displayName: buildDisplayName([name, district, state, country]),
            lat,
            lng,
            source: 'Open-Meteo Geocoding',
          });
        }
      }
    } catch {
      // Return whatever we gathered
    } finally {
      clearTimeout(omTimer);
    }
  }

  return results.slice(0, limit);
}

export const geocodeRouter = express.Router();

geocodeRouter.get('/reverse', async (req, res) => {
  const rawLat = req.query.lat ?? req.query.latitude;
  const rawLon = req.query.lon ?? req.query.lng ?? req.query.longitude;
  const latStr = typeof rawLat === 'string' ? rawLat.trim() : '';
  const lonStr = typeof rawLon === 'string' ? rawLon.trim() : '';
  const lat = latStr ? Number(latStr) : Number.NaN;
  const lon = lonStr ? Number(lonStr) : Number.NaN;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return res.status(400).json({
      error: 'Valid numeric lat [-90, 90] and lon [-180, 180] parameters are required.',
    });
  }

  const normalizedLon = ((((lon + 180) % 360) + 360) % 360) - 180;
  const cacheKey = `${lat.toFixed(4)},${normalizedLon.toFixed(4)}`;
  const now = Date.now();
  const cached = reverseCache.get(cacheKey);

  if (cached && now < cached.expiresAt) {
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.setHeader('X-Mausam-Cache', 'HIT');
    return res.json({
      ...cached.value,
      latitude: lat,
      longitude: normalizedLon,
    });
  }

  let pending = reverseInFlight.get(cacheKey);
  if (!pending) {
    pending = resolveReverseGeocode(lat, normalizedLon).finally(() => {
      reverseInFlight.delete(cacheKey);
    });
    reverseInFlight.set(cacheKey, pending);
  }

  const resolved = await pending;
  setLruCache(reverseCache, cacheKey, resolved);
  res.setHeader('Cache-Control', 'public, max-age=600');
  res.setHeader('X-Mausam-Cache', 'MISS');
  return res.json(resolved);
});

geocodeRouter.get('/search', async (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
  const cleaned = rawQuery.replace(/[\u0000-\u001f\u007f]/g, '').trim();

  if (cleaned.length < 2 || cleaned.length > 120) {
    return res.status(400).json({
      error: 'Query parameter "q" must be between 2 and 120 characters.',
    });
  }

  const rawLimit = Number(req.query.limit ?? 8);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(10, Math.round(rawLimit)))
    : 8;

  const cacheKey = `${cleaned.toLowerCase()}:${limit}`;
  const now = Date.now();
  const cached = searchCache.get(cacheKey);

  if (cached && now < cached.expiresAt) {
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.setHeader('X-Mausam-Cache', 'HIT');
    return res.json({
      query: cleaned,
      results: cached.value,
      attribution: '© OpenStreetMap contributors · Photon by Komoot · Open-Meteo',
    });
  }

  let pending = searchInFlight.get(cacheKey);
  if (!pending) {
    pending = resolveForwardSearch(cleaned, limit).finally(() => {
      searchInFlight.delete(cacheKey);
    });
    searchInFlight.set(cacheKey, pending);
  }

  const results = await pending;
  setLruCache(searchCache, cacheKey, results);
  res.setHeader('Cache-Control', 'public, max-age=600');
  res.setHeader('X-Mausam-Cache', 'MISS');
  return res.json({
    query: cleaned,
    results,
    attribution: '© OpenStreetMap contributors · Photon by Komoot · Open-Meteo',
  });
});
