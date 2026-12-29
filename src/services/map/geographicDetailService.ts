// ====================================================================
// MAUSAM — Unified Hyperlocal Geographic Detail Service
// Single source of truth for viewport-bounded geographic context across
// both MapLibre GL and Leaflet maps:
//   - Validates coordinates & bounds strictly (never fabricates points)
//   - Prioritizes vector-tile features before issuing Overpass lookups
//   - Deduplicates in-flight requests & aborts stale ones cleanly
//   - Caches non-empty results (20m) and empty results briefly (3m);
//     never caches provider errors as valid empty responses
//   - Serves verified IMD weather stations & DWR radar sites from
//     official repository inventories (imdStations.json, radarStations.ts)
// ====================================================================

import {
  GEO_DETAIL_EMPTY_CACHE_TTL_MS,
  GEO_DETAIL_POSITIVE_CACHE_TTL_MS,
  INCOMPLETE_COVERAGE_NOTICE,
  MAUSAM_GEO_ATTRIBUTION_TEXT,
  getActiveCategoryIds,
  resolveDetailBand,
  type GeographicCategoryId,
  type GeographicCategoryVisibility,
  type GeographicDetailLevel,
  type GeographicDetailProfile,
} from '../../config/geographicDetailConfig';
import imdStationsRaw from '../../data/imdStations.json';
import { IMD_DOPPLER_RADAR_NETWORK } from '../../data/radarStations';
import { NATIONAL_INDIA_LOCATIONS } from '../../data/allIndiaLocations';
import { GLOBAL_MAJOR_ANCHORS } from '../../config/globalMapConfig';
import { fetchOverpassSafe } from '../rateSafeGeo';

export type GeographicFeatureConfidence =
  | 'source-verified'
  | 'reverse-geocoded'
  | 'user-provided';

export interface GeographicFeatureAddress {
  houseNumber?: string;
  road?: string;
  neighbourhood?: string;
  suburb?: string;
  city?: string;
  block?: string;
  district?: string;
  state?: string;
  postcode?: string;
  country?: string;
}

export interface GeographicFeature {
  id: string;
  name: string;
  nameLocal?: string;
  category: GeographicCategoryId;
  subcategory?: string;
  geometry: GeoJSON.Geometry;
  /** [lon, lat] WGS84 */
  center: [number, number];
  address?: GeographicFeatureAddress;
  source: string;
  sourceUrl?: string;
  updatedAt?: string;
  confidence: GeographicFeatureConfidence;
  stationMeta?: {
    stationId?: string;
    stationType: 'IMD_OBSERVATORY' | 'IMD_DWR' | 'CURATED_LOCATION';
    band?: string;
    rangeKm?: number;
    elevationM?: number;
    imdCode?: string;
  };
}

export interface GeoBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface GeographicDetailQueryOptions {
  bounds: GeoBounds;
  zoom: number;
  categories?: Partial<GeographicCategoryVisibility>;
  profile?: GeographicDetailProfile;
  language?: string;
  signal?: AbortSignal;
  /** Lowercased feature names already rendered by vector tiles (skips duplicates) */
  existingVectorNames?: ReadonlySet<string>;
  /** Include local/verified station points in viewport (default: true when enabled) */
  includeVerifiedStations?: boolean;
  /** Include curated reference settlements at z5–10.9 when basemap lacks labels (Leaflet) */
  includeCuratedReferences?: boolean;
}

export interface GeographicDetailResult {
  status: 'ok' | 'empty' | 'error' | 'skipped';
  level: GeographicDetailLevel;
  features: GeographicFeature[];
  fetchedAt: string;
  fromCache: boolean;
  source: string;
  attribution: string;
  warning?: string;
  cacheKey: string;
  errorMessage?: string;
}

export interface VerifiedStationDistance {
  id: string;
  name: string;
  kind: 'IMD_OBSERVATORY' | 'IMD_DWR';
  lat: number;
  lng: number;
  distanceKm: number;
  state?: string;
  band?: string;
  rangeKm?: number;
  elevationM?: number;
}

interface CacheBucket {
  result: GeographicDetailResult;
  expiresAt: number;
}

interface OverpassElement {
  type?: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  geometry?: Array<{ lat?: number; lon?: number }>;
  timestamp?: string;
  tags?: Record<string, string>;
}

interface RawImdStation {
  stationId?: string;
  stationName?: string;
  state?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  elevation?: number;
  active?: boolean;
  verified?: boolean;
}

const MAX_CACHE_ENTRIES = 160;
const resultCache = new Map<string, CacheBucket>();
const inFlightRequests = new Map<string, Promise<GeographicDetailResult>>();

export function isValidLonLat(lon: unknown, lat: unknown): lon is number {
  return (
    typeof lon === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

export function isValidGeoBounds(bounds: GeoBounds | null | undefined): bounds is GeoBounds {
  if (!bounds) return false;
  const { south, west, north, east } = bounds;
  if (
    !Number.isFinite(south) ||
    !Number.isFinite(west) ||
    !Number.isFinite(north) ||
    !Number.isFinite(east)
  ) {
    return false;
  }
  if (south < -90 || north > 90 || west < -180 || east > 180) return false;
  if (south >= north || west >= east) return false;
  return true;
}

export function isPointInBounds(lon: number, lat: number, bounds: GeoBounds): boolean {
  return lon >= bounds.west && lon <= bounds.east && lat >= bounds.south && lat <= bounds.north;
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function buildGeographicCacheKey(
  bounds: GeoBounds,
  zoom: number,
  categories: readonly GeographicCategoryId[],
  language: string = 'en'
): string {
  const band = resolveDetailBand(zoom);
  const p = band.cachePrecision;
  const sortedCats = [...new Set(categories)].sort().join(',');
  const lang = (language || 'en').trim().toLowerCase().slice(0, 8);
  return [
    `geo_v2`,
    band.level,
    bounds.south.toFixed(p),
    bounds.west.toFixed(p),
    bounds.north.toFixed(p),
    bounds.east.toFixed(p),
    sortedCats || 'none',
    lang,
  ].join('|');
}

function storeCache(key: string, result: GeographicDetailResult, ttlMs: number): void {
  if (resultCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = resultCache.keys().next().value;
    if (oldest !== undefined) resultCache.delete(oldest);
  }
  resultCache.set(key, { result, expiresAt: Date.now() + ttlMs });
}

export function clearGeographicDetailCache(): void {
  resultCache.clear();
  inFlightRequests.clear();
}

export function getGeographicDetailCacheSize(): number {
  return resultCache.size;
}

/**
 * Returns verified IMD observatory stations & DWR radar sites inside the given
 * bounding box. Never fabricates or extrapolates missing coordinates.
 */
export function getVerifiedStationsInBounds(bounds: GeoBounds): GeographicFeature[] {
  if (!isValidGeoBounds(bounds)) return [];
  const features: GeographicFeature[] = [];

  for (const st of imdStationsRaw as RawImdStation[]) {
    if (st.verified === false) continue;
    if (!st.stationName || !isValidLonLat(st.longitude, st.latitude)) continue;
    if (!isPointInBounds(st.longitude, st.latitude, bounds)) continue;

    features.push({
      id: `imd-obs-${st.stationId || st.stationName.toLowerCase().replace(/\s+/g, '-')}`,
      name: `IMD ${st.stationName}`,
      category: 'stations',
      subcategory: 'IMD Observatory',
      geometry: { type: 'Point', coordinates: [st.longitude, st.latitude] },
      center: [st.longitude, st.latitude],
      address: {
        city: st.city,
        state: st.state,
        country: 'India',
      },
      source: 'IMD Surface Observatory Registry (src/data/imdStations.json)',
      confidence: 'source-verified',
      stationMeta: {
        stationId: st.stationId,
        stationType: 'IMD_OBSERVATORY',
        elevationM: typeof st.elevation === 'number' && Number.isFinite(st.elevation) ? st.elevation : undefined,
      },
    });
  }

  for (const radar of IMD_DOPPLER_RADAR_NETWORK) {
    if (!isValidLonLat(radar.lng, radar.lat)) continue;
    if (!isPointInBounds(radar.lng, radar.lat, bounds)) continue;

    features.push({
      id: `imd-dwr-${radar.id}`,
      name: `DWR ${radar.city}`,
      category: 'stations',
      subcategory: 'Doppler Weather Radar',
      geometry: { type: 'Point', coordinates: [radar.lng, radar.lat] },
      center: [radar.lng, radar.lat],
      address: {
        city: radar.city,
        state: radar.state,
        country: 'India',
      },
      source: 'IMD Doppler Radar Registry (src/data/radarStations.ts)',
      confidence: 'source-verified',
      stationMeta: {
        stationId: radar.id,
        stationType: 'IMD_DWR',
        band: radar.band,
        rangeKm: Number.isFinite(radar.rangeKm) ? radar.rangeKm : undefined,
        imdCode: radar.imdCode,
      },
    });
  }

  return features;
}

/**
 * Returns nearest verified IMD observatory and DWR radar station to any WGS84 point.
 */
export function resolveNearestVerifiedStations(
  lat: number,
  lng: number
): {
  observatory: VerifiedStationDistance | null;
  radar: VerifiedStationDistance | null;
} {
  if (!isValidLonLat(lng, lat)) {
    return { observatory: null, radar: null };
  }

  let bestObs: VerifiedStationDistance | null = null;
  for (const st of imdStationsRaw as RawImdStation[]) {
    if (st.verified === false || !st.stationName) continue;
    if (!isValidLonLat(st.longitude, st.latitude)) continue;
    const distanceKm = haversineDistanceKm(lat, lng, st.latitude, st.longitude);
    if (!bestObs || distanceKm < bestObs.distanceKm) {
      bestObs = {
        id: String(st.stationId || st.stationName),
        name: `IMD ${st.stationName}`,
        kind: 'IMD_OBSERVATORY',
        lat: st.latitude,
        lng: st.longitude,
        distanceKm,
        state: st.state,
        elevationM: typeof st.elevation === 'number' && Number.isFinite(st.elevation) ? st.elevation : undefined,
      };
    }
  }

  let bestRadar: VerifiedStationDistance | null = null;
  for (const radar of IMD_DOPPLER_RADAR_NETWORK) {
    if (!isValidLonLat(radar.lng, radar.lat)) continue;
    const distanceKm = haversineDistanceKm(lat, lng, radar.lat, radar.lng);
    if (!bestRadar || distanceKm < bestRadar.distanceKm) {
      bestRadar = {
        id: radar.id,
        name: `DWR ${radar.city}`,
        kind: 'IMD_DWR',
        lat: radar.lat,
        lng: radar.lng,
        distanceKm,
        state: radar.state,
        band: radar.band,
        rangeKm: radar.rangeKm,
      };
    }
  }

  return { observatory: bestObs, radar: bestRadar };
}

/**
 * Returns curated reference settlements for maps without vector basemaps
 * (Leaflet fallbacks at regional zooms z5–10.9). Strictly finite coords only.
 */
export function getCuratedReferenceFeaturesInBounds(
  bounds: GeoBounds,
  zoom: number
): GeographicFeature[] {
  if (!isValidGeoBounds(bounds) || zoom < 3 || zoom >= 11) return [];
  const results: GeographicFeature[] = [];
  const seen = new Set<string>();

  for (const anchor of GLOBAL_MAJOR_ANCHORS) {
    if (!isValidLonLat(anchor.lng, anchor.lat)) continue;
    if (!isPointInBounds(anchor.lng, anchor.lat, bounds)) continue;
    const key = anchor.city.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      id: `ref-global-${anchor.id}`,
      name: anchor.city,
      category: 'places',
      subcategory: anchor.isCapital ? 'Capital' : 'Major City',
      geometry: { type: 'Point', coordinates: [anchor.lng, anchor.lat] },
      center: [anchor.lng, anchor.lat],
      address: {
        city: anchor.city,
        district: anchor.district,
        state: anchor.state,
        country: anchor.country,
      },
      source: 'MAUSAM Global Anchor Registry',
      confidence: 'source-verified',
    });
  }

  if (zoom >= 5) {
    for (const loc of NATIONAL_INDIA_LOCATIONS) {
      if (!isValidLonLat(loc.lng, loc.lat)) continue;
      if (!isPointInBounds(loc.lng, loc.lat, bounds)) continue;
      const label = loc.city || loc.displayName || '';
      if (!label) continue;
      const key = `${label.toLowerCase()}|${(loc.state || '').toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        id: `ref-in-${loc.id}`,
        name: label,
        category: 'places',
        subcategory: loc.district ? 'District / Town' : 'City / Town',
        geometry: { type: 'Point', coordinates: [loc.lng, loc.lat] },
        center: [loc.lng, loc.lat],
        address: {
          city: loc.city,
          district: loc.district,
          state: loc.state,
          postcode: loc.pincode,
          country: 'India',
        },
        source: 'MAUSAM India Reference Registry (src/data/allIndiaLocations.ts)',
        confidence: 'source-verified',
      });
      if (results.length >= 100) break;
    }
  }

  return results;
}

/**
 * Builds a bounded, zoom-aware OpenStreetMap Overpass QL query.
 * Avoids broad amenity/shop storms at neighbourhood zoom (z11–13.9).
 */
export function buildOverpassDetailQuery(
  bounds: GeoBounds,
  zoom: number,
  categories: readonly GeographicCategoryId[]
): string | null {
  const band = resolveDetailBand(zoom);
  if (!band.allowOverpass) return null;

  const latSpan = Math.abs(bounds.north - bounds.south);
  const lonSpan = Math.abs(bounds.east - bounds.west);
  if (latSpan > band.maxBboxSpanDeg || lonSpan > band.maxBboxSpanDeg) {
    return null;
  }

  const s = bounds.south.toFixed(5);
  const w = bounds.west.toFixed(5);
  const n = bounds.north.toFixed(5);
  const e = bounds.east.toFixed(5);
  const bbox = `(${s},${w},${n},${e})`;

  const catSet = new Set(categories);
  const clauses: string[] = [];

  // Place nodes (paras, neighbourhoods, quarters, villages, hamlets, localities, towns)
  if (catSet.has('places')) {
    clauses.push(
      `node["name"]["place"~"neighbourhood|suburb|quarter|village|hamlet|isolated_dwelling|locality|town|city"]${bbox};`
    );
  }

  // At z11–13.9 include major transit hubs & hospitals only when explicitly enabled
  if (catSet.has('transport')) {
    if (zoom >= 14) {
      clauses.push(
        `node["name"]["railway"~"station|halt|subway_entrance"]${bbox};`,
        `node["name"]["highway"="bus_stop"]${bbox};`,
        `node["name"]["amenity"~"bus_station|ferry_terminal"]${bbox};`,
        `node["name"]["harbour"="yes"]${bbox};`
      );
    } else if (zoom >= 11) {
      clauses.push(
        `node["name"]["railway"~"station|halt"]${bbox};`,
        `node["name"]["amenity"~"bus_station|ferry_terminal"]${bbox};`
      );
    }
  }

  if (catSet.has('healthcare') && zoom >= 12) {
    clauses.push(
      zoom >= 14
        ? `node["name"]["amenity"~"hospital|clinic|pharmacy|doctors"]${bbox};`
        : `node["name"]["amenity"="hospital"]${bbox};`
    );
  }

  if (catSet.has('education') && zoom >= 13) {
    clauses.push(`node["name"]["amenity"~"school|college|university|library"]${bbox};`);
  }

  if (catSet.has('civic') && zoom >= 13) {
    clauses.push(
      `node["name"]["amenity"~"townhall|police|fire_station|community_centre|marketplace|shelter"]${bbox};`,
      `node["name"]["tourism"~"attraction|museum|monument"]${bbox};`
    );
  }

  if (catSet.has('parks') && zoom >= 13) {
    clauses.push(`node["name"]["leisure"~"park|playground|stadium"]${bbox};`);
  }

  if (catSet.has('waterways') && zoom >= 12) {
    clauses.push(`way["name"]["waterway"~"river|canal|stream"]${bbox};`);
  }

  // Street-level named roads only at z14+
  if (zoom >= 14 && (catSet.has('places') || catSet.has('businesses'))) {
    clauses.push(
      `way["name"]["highway"~"primary|secondary|tertiary|residential|unclassified|service"]${bbox};`
    );
  }

  // Individual local businesses / shops / house addresses strictly at z16+
  if (catSet.has('businesses') && zoom >= 15.5) {
    clauses.push(
      `node["name"]["shop"]${bbox};`,
      `node["name"]["amenity"~"bank|atm|fuel|restaurant|cafe|post_office"]${bbox};`
    );
    if (zoom >= 16) {
      clauses.push(`node["addr:housenumber"]${bbox};`);
    }
  }

  if (clauses.length === 0) return null;

  const hasWays = clauses.some((c) => c.startsWith('way['));
  const outputStmt = hasWays
    ? `out center ${band.overpassLimit};`
    : `out ${band.overpassLimit};`;

  return `[out:json][timeout:10];(\n  ${clauses.join('\n  ')}\n);${outputStmt}`;
}

function classifyOverpassElement(
  tags: Record<string, string>
): { category: GeographicCategoryId; subcategory: string } {
  if (tags.place) {
    const label = tags.place.replace(/_/g, ' ');
    return {
      category: 'places',
      subcategory: label.charAt(0).toUpperCase() + label.slice(1),
    };
  }
  if (tags.highway === 'bus_stop' || tags.railway || tags.amenity === 'bus_station' || tags.amenity === 'ferry_terminal' || tags.harbour === 'yes') {
    const raw = tags.railway || tags.amenity || (tags.harbour === 'yes' ? 'harbour' : 'bus_stop');
    return { category: 'transport', subcategory: raw.replace(/_/g, ' ') };
  }
  if (tags.highway) {
    return { category: 'places', subcategory: `Road (${tags.highway.replace(/_/g, ' ')})` };
  }
  if (tags.amenity && /hospital|clinic|pharmacy|doctors/i.test(tags.amenity)) {
    return { category: 'healthcare', subcategory: tags.amenity.replace(/_/g, ' ') };
  }
  if (tags.amenity && /school|college|university|library/i.test(tags.amenity)) {
    return { category: 'education', subcategory: tags.amenity.replace(/_/g, ' ') };
  }
  if (tags.waterway) {
    return { category: 'waterways', subcategory: tags.waterway.replace(/_/g, ' ') };
  }
  if (tags.leisure) {
    return { category: 'parks', subcategory: tags.leisure.replace(/_/g, ' ') };
  }
  if (tags.shop || (tags.amenity && /bank|atm|fuel|restaurant|cafe|post_office/i.test(tags.amenity))) {
    const raw = tags.shop || tags.amenity || 'local_business';
    return { category: 'businesses', subcategory: raw.replace(/_/g, ' ') };
  }
  if (tags['addr:housenumber']) {
    return { category: 'businesses', subcategory: 'Address' };
  }
  const fallback = tags.amenity || tags.tourism || 'landmark';
  return { category: 'civic', subcategory: fallback.replace(/_/g, ' ') };
}

function buildAddressFromTags(tags: Record<string, string>): GeographicFeatureAddress | undefined {
  const addr: GeographicFeatureAddress = {
    houseNumber: tags['addr:housenumber']?.trim() || undefined,
    road: tags['addr:street']?.trim() || undefined,
    neighbourhood: tags['addr:neighbourhood']?.trim() || tags['addr:subdistrict']?.trim() || undefined,
    suburb: tags['addr:suburb']?.trim() || undefined,
    city: tags['addr:city']?.trim() || tags['addr:town']?.trim() || undefined,
    district: tags['addr:district']?.trim() || undefined,
    state: tags['addr:state']?.trim() || undefined,
    postcode: tags['addr:postcode']?.trim() || undefined,
    country: tags['addr:country']?.trim() || undefined,
  };
  return Object.values(addr).some(Boolean) ? addr : undefined;
}

/**
 * Normalizes raw OpenStreetMap Overpass elements into validated GeographicFeature
 * records, skipping invalid coordinates, unnamed entries (unless house number),
 * and duplicates already provided by vector tiles.
 */
export function normalizeOverpassElements(
  elements: readonly OverpassElement[],
  options?: {
    language?: string;
    existingVectorNames?: ReadonlySet<string>;
    limit?: number;
  }
): GeographicFeature[] {
  const lang = (options?.language || 'en').toLowerCase();
  const vectorNames = options?.existingVectorNames;
  const maxItems = options?.limit ?? 220;
  const seenKeys = new Set<string>();
  const normalized: GeographicFeature[] = [];

  for (const el of elements) {
    if (!el || typeof el.id !== 'number') continue;
    const tags = el.tags || {};
    const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const lon = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    if (!isValidLonLat(lon, lat)) continue;

    const localized =
      (lang !== 'en' ? tags[`name:${lang}`] : undefined) ||
      tags['name:en'] ||
      tags.name ||
      (tags['addr:housenumber']
        ? [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ')
        : '');
    const cleanName = (localized || '').trim();
    if (!cleanName) continue;

    const dedupeKey = `${cleanName.toLowerCase()}|${lat.toFixed(4)}|${lon.toFixed(4)}`;
    if (seenKeys.has(dedupeKey)) continue;
    if (vectorNames && vectorNames.has(cleanName.toLowerCase())) continue;
    seenKeys.add(dedupeKey);

    const { category, subcategory } = classifyOverpassElement(tags);
    const localNative =
      tags.name && tags.name.trim() !== cleanName ? tags.name.trim() : undefined;

    normalized.push({
      id: `osm-${el.type || 'node'}-${el.id}`,
      name: cleanName,
      nameLocal: localNative,
      category,
      subcategory,
      geometry: { type: 'Point', coordinates: [lon, lat] },
      center: [lon, lat],
      address: buildAddressFromTags(tags),
      source: 'OpenStreetMap (Overpass API)',
      sourceUrl: `https://www.openstreetmap.org/${el.type || 'node'}/${el.id}`,
      updatedAt: typeof el.timestamp === 'string' ? el.timestamp : undefined,
      confidence: 'source-verified',
    });

    if (normalized.length >= maxItems) break;
  }

  return normalized;
}

/**
 * Converts validated GeographicFeatures into a GeoJSON FeatureCollection
 * suitable for both MapLibre GL and Leaflet GeoJSON layers.
 */
export function buildFeatureCollection(
  features: readonly GeographicFeature[]
): GeoJSON.FeatureCollection {
  const out: GeoJSON.Feature[] = [];
  for (const f of features) {
    if (!f || !isValidLonLat(f.center[0], f.center[1])) continue;
    out.push({
      type: 'Feature',
      id: f.id,
      geometry: f.geometry,
      properties: {
        id: f.id,
        name: f.name,
        nameLocal: f.nameLocal ?? '',
        category: f.category,
        subcategory: f.subcategory ?? '',
        source: f.source,
        sourceUrl: f.sourceUrl ?? '',
        updatedAt: f.updatedAt ?? '',
        confidence: f.confidence,
        isStation: f.category === 'stations',
        stationType: f.stationMeta?.stationType ?? '',
        stationId: f.stationMeta?.stationId ?? '',
        stationBand: f.stationMeta?.band ?? '',
        stationRangeKm: f.stationMeta?.rangeKm ?? null,
        elevationM: f.stationMeta?.elevationM ?? null,
        addrRoad: f.address?.road ?? '',
        addrHouseNumber: f.address?.houseNumber ?? '',
        addrNeighbourhood: f.address?.neighbourhood ?? '',
        addrSuburb: f.address?.suburb ?? '',
        addrCity: f.address?.city ?? '',
        addrDistrict: f.address?.district ?? '',
        addrState: f.address?.state ?? '',
        addrPostcode: f.address?.postcode ?? '',
        addrCountry: f.address?.country ?? '',
      },
    });
  }
  return { type: 'FeatureCollection', features: out };
}

/**
 * Converts a GeoJSON feature property bag back into a typed GeographicFeature
 * for GeographicFeatureInspector display.
 */
export function featurePropsToDetail(
  props: Record<string, unknown>,
  lon: number,
  lat: number
): GeographicFeature | null {
  if (!isValidLonLat(lon, lat)) return null;
  const name = String(props.name ?? props['name:en'] ?? props['name:latin'] ?? '').trim();
  if (!name) return null;

  const rawCat = String(props.category ?? 'places');
  const validCategories: GeographicCategoryId[] = [
    'places',
    'transport',
    'healthcare',
    'education',
    'civic',
    'parks',
    'waterways',
    'businesses',
    'stations',
  ];
  const category: GeographicCategoryId = validCategories.includes(rawCat as GeographicCategoryId)
    ? (rawCat as GeographicCategoryId)
    : 'places';

  const address: GeographicFeatureAddress = {
    houseNumber: typeof props.addrHouseNumber === 'string' && props.addrHouseNumber ? props.addrHouseNumber : undefined,
    road: typeof props.addrRoad === 'string' && props.addrRoad ? props.addrRoad : undefined,
    neighbourhood: typeof props.addrNeighbourhood === 'string' && props.addrNeighbourhood ? props.addrNeighbourhood : undefined,
    suburb: typeof props.addrSuburb === 'string' && props.addrSuburb ? props.addrSuburb : undefined,
    city: typeof props.addrCity === 'string' && props.addrCity ? props.addrCity : undefined,
    district: typeof props.addrDistrict === 'string' && props.addrDistrict ? props.addrDistrict : undefined,
    state: typeof props.addrState === 'string' && props.addrState ? props.addrState : undefined,
    postcode: typeof props.addrPostcode === 'string' && props.addrPostcode ? props.addrPostcode : undefined,
    country: typeof props.addrCountry === 'string' && props.addrCountry ? props.addrCountry : undefined,
  };

  const hasStation = Boolean(props.stationType);
  return {
    id: String(props.id || `${name}-${lon.toFixed(4)}-${lat.toFixed(4)}`),
    name,
    nameLocal: typeof props.nameLocal === 'string' && props.nameLocal ? props.nameLocal : undefined,
    category,
    subcategory: typeof props.subcategory === 'string' && props.subcategory ? props.subcategory : undefined,
    geometry: { type: 'Point', coordinates: [lon, lat] },
    center: [lon, lat],
    address: Object.values(address).some(Boolean) ? address : undefined,
    source: typeof props.source === 'string' && props.source ? props.source : 'OpenFreeMap / OpenStreetMap',
    sourceUrl: typeof props.sourceUrl === 'string' && props.sourceUrl ? props.sourceUrl : undefined,
    updatedAt: typeof props.updatedAt === 'string' && props.updatedAt ? props.updatedAt : undefined,
    confidence:
      props.confidence === 'reverse-geocoded' || props.confidence === 'user-provided'
        ? props.confidence
        : 'source-verified',
    stationMeta: hasStation
      ? {
          stationId: typeof props.stationId === 'string' && props.stationId ? props.stationId : undefined,
          stationType: props.stationType as 'IMD_OBSERVATORY' | 'IMD_DWR' | 'CURATED_LOCATION',
          band: typeof props.stationBand === 'string' && props.stationBand ? props.stationBand : undefined,
          rangeKm: typeof props.stationRangeKm === 'number' ? props.stationRangeKm : undefined,
          elevationM: typeof props.elevationM === 'number' ? props.elevationM : undefined,
        }
      : undefined,
  };
}

/**
 * Primary shared entrypoint used by both MapLibre and Leaflet adapters.
 * Handles validation, station registry enrichment, cache lookup, in-flight
 * deduplication, Overpass fetch, and honest error/empty status reporting.
 */
export async function fetchGeographicDetailForViewport(
  options: GeographicDetailQueryOptions
): Promise<GeographicDetailResult> {
  const {
    bounds,
    zoom,
    categories,
    profile = 'standard',
    language = 'en',
    signal,
    existingVectorNames,
    includeVerifiedStations = true,
    includeCuratedReferences = false,
  } = options;

  const band = resolveDetailBand(zoom);
  const nowIso = new Date().toISOString();

  if (!isValidGeoBounds(bounds)) {
    return {
      status: 'skipped',
      level: band.level,
      features: [],
      fetchedAt: nowIso,
      fromCache: false,
      source: 'MAUSAM Geographic Detail Service',
      attribution: MAUSAM_GEO_ATTRIBUTION_TEXT,
      cacheKey: 'invalid-bounds',
    };
  }

  const activeCategories = getActiveCategoryIds(categories, zoom, profile);
  const stationFeatures =
    includeVerifiedStations && activeCategories.includes('stations')
      ? getVerifiedStationsInBounds(bounds)
      : [];
  const curatedFeatures = includeCuratedReferences
    ? getCuratedReferenceFeaturesInBounds(bounds, zoom)
    : [];

  const cacheKey = buildGeographicCacheKey(bounds, zoom, activeCategories, language);
  const cached = resultCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return {
      ...cached.result,
      fromCache: true,
      features: mergeFeatures(cached.result.features, stationFeatures, curatedFeatures),
    };
  }

  const query = buildOverpassDetailQuery(bounds, zoom, activeCategories);
  if (!query) {
    const merged = mergeFeatures([], stationFeatures, curatedFeatures);
    return {
      status: merged.length > 0 ? 'ok' : 'skipped',
      level: band.level,
      features: merged,
      fetchedAt: nowIso,
      fromCache: false,
      source:
        stationFeatures.length > 0 || curatedFeatures.length > 0
          ? 'Verified IMD & Reference Registry'
          : 'OpenFreeMap / OpenMapTiles Vector Tiles',
      attribution: MAUSAM_GEO_ATTRIBUTION_TEXT,
      cacheKey,
    };
  }

  const existingInFlight = inFlightRequests.get(cacheKey);
  if (existingInFlight) {
    const shared = await existingInFlight;
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    return {
      ...shared,
      fromCache: true,
      features: mergeFeatures(shared.features, stationFeatures, curatedFeatures),
    };
  }

  const work = (async (): Promise<GeographicDetailResult> => {
    try {
      const data = await fetchOverpassSafe(
        query,
        `${cacheKey}_raw`,
        signal,
        GEO_DETAIL_POSITIVE_CACHE_TTL_MS,
        { throwOnError: true }
      );
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const elements = Array.isArray(data?.elements) ? (data.elements as OverpassElement[]) : [];
      const osmFeatures = normalizeOverpassElements(elements, {
        language,
        existingVectorNames,
        limit: band.overpassLimit,
      });

      const isEmpty = osmFeatures.length === 0;
      const result: GeographicDetailResult = {
        status: isEmpty ? 'empty' : 'ok',
        level: band.level,
        features: osmFeatures,
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        source: 'OpenStreetMap (Overpass API)',
        attribution: MAUSAM_GEO_ATTRIBUTION_TEXT,
        warning: INCOMPLETE_COVERAGE_NOTICE,
        cacheKey,
      };

      storeCache(
        cacheKey,
        result,
        isEmpty ? GEO_DETAIL_EMPTY_CACHE_TTL_MS : GEO_DETAIL_POSITIVE_CACHE_TTL_MS
      );
      return result;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Do NOT cache provider errors as empty responses
      return {
        status: 'error',
        level: band.level,
        features: [],
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        source: 'OpenStreetMap (Overpass API)',
        attribution: MAUSAM_GEO_ATTRIBUTION_TEXT,
        warning: INCOMPLETE_COVERAGE_NOTICE,
        errorMessage: err instanceof Error ? err.message : 'Geographic detail lookup failed.',
        cacheKey,
      };
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, work);
  const osmResult = await work;
  return {
    ...osmResult,
    features: mergeFeatures(osmResult.features, stationFeatures, curatedFeatures),
  };
}

function mergeFeatures(
  primary: readonly GeographicFeature[],
  stations: readonly GeographicFeature[],
  curated: readonly GeographicFeature[]
): GeographicFeature[] {
  const seen = new Set<string>();
  const out: GeographicFeature[] = [];
  for (const list of [stations, primary, curated]) {
    for (const f of list) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      out.push(f);
    }
  }
  return out;
}
