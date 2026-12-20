// ====================================================================
// MAUSAM — Exact Dynamic Location & Street-Level Overpass POI Service
// Uses OpenStreetMap Nominatim (zoom=18) for truthful suburb/town/road
// resolution (never forcing broad metro names like "Kolkata") and
// debounced, bbox-cached Overpass queries for real roads, shops,
// landmarks, and amenities at street zoom levels.
// ====================================================================

import { buildPrecisePlaceFromAddress } from './preciseLocation';

export interface ResolvedLocation {
  name: string;
  streetLine?: string;
  suburbOrLocality: string;
  townOrCity?: string;
  district: string;
  state: string;
  postcode?: string;
  country: string;
  lat: number;
  lon: number;
  displayLabel: string;
}

export interface MapPoiItem {
  id: string;
  name: string;
  category: 'shop' | 'landmark' | 'road' | 'amenity';
  kind: string;
  lat: number;
  lon: number;
}

const nominatimCache = new Map<string, ResolvedLocation>();
const overpassCache = new Map<string, MapPoiItem[]>();
const OVERPASS_COOLDOWN_MS = 30_000;
let overpassRateLimitedUntil = 0;

function formatCoordinatesLabel(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
}

export async function reverseGeocodeExact(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<ResolvedLocation> {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = nominatimCache.get(key);
  if (cached) return cached;

  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
    lat
  )}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1`;

  const res = await fetch(url, {
    signal,
    headers: {
      Accept: 'application/json',
      'Accept-Language': 'en',
    },
  });
  if (!res.ok) {
    throw new Error(`Reverse geocode failed: ${res.status}`);
  }

  const data = (await res.json()) as {
    display_name?: string;
    address?: Record<string, string | undefined>;
  };
  const precise = buildPrecisePlaceFromAddress(data.address || {}, lat, lon);
  const locality = precise.locality || precise.townOrCity || precise.streetLine || precise.district || formatCoordinatesLabel(lat, lon);

  const resolved: ResolvedLocation = {
    name: locality,
    streetLine: precise.streetLine || undefined,
    suburbOrLocality: locality,
    townOrCity: precise.townOrCity || undefined,
    district: precise.district,
    state: precise.state,
    postcode: precise.postcode || undefined,
    country: precise.country,
    lat,
    lon,
    displayLabel: precise.displayTitle || data.display_name || formatCoordinatesLabel(lat, lon),
  };

  if (nominatimCache.size >= 200) {
    const oldest = nominatimCache.keys().next().value;
    if (oldest !== undefined) nominatimCache.delete(oldest);
  }
  nominatimCache.set(key, resolved);
  return resolved;
}

export async function searchPlaceByQuery(
  queryText: string,
  signal?: AbortSignal
): Promise<ResolvedLocation | null> {
  const cleaned = queryText.split('·')[0].trim();
  if (!cleaned) return null;

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
    cleaned
  )}&limit=1&addressdetails=1`;

  const res = await fetch(url, {
    signal,
    headers: {
      Accept: 'application/json',
      'Accept-Language': 'en',
    },
  });
  if (!res.ok) return null;

  const list = await res.json();
  if (!Array.isArray(list) || list.length === 0) return null;

  const item = list[0];
  const lat = Number(item.lat);
  const lon = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  return reverseGeocodeExact(lat, lon, signal);
}

export async function fetchZoomDetailsInBbox(
  south: number,
  west: number,
  north: number,
  east: number,
  zoom: number,
  signal?: AbortSignal
): Promise<MapPoiItem[]> {
  if (zoom < 14) return [];
  if (Date.now() < overpassRateLimitedUntil) return [];

  // Clamp query bbox to prevent excessively large Overpass payloads at edge aspect ratios
  const latSpan = Math.abs(north - south);
  const lonSpan = Math.abs(east - west);
  if (latSpan > 0.25 || lonSpan > 0.25) return [];

  const bboxKey = `${south.toFixed(3)},${west.toFixed(3)},${north.toFixed(3)},${east.toFixed(
    3
  )}@${zoom >= 15.5 ? 'full' : 'roads'}`;
  const cached = overpassCache.get(bboxKey);
  if (cached) return cached;

  const includeShopsAndLandmarks = zoom >= 15.5;
  const overpassQuery = `
    [out:json][timeout:10];
    (
      way["name"]["highway"~"primary|secondary|tertiary|residential|unclassified|service"](${south},${west},${north},${east});
      ${
        includeShopsAndLandmarks
          ? `
      node["name"]["shop"](${south},${west},${north},${east});
      way["name"]["shop"](${south},${west},${north},${east});
      node["name"]["tourism"](${south},${west},${north},${east});
      way["name"]["tourism"](${south},${west},${north},${east});
      node["name"]["historic"](${south},${west},${north},${east});
      node["name"]["amenity"~"restaurant|cafe|pharmacy|hospital|bank|atm|fuel|school|college|marketplace|bus_station"](${south},${west},${north},${east});
      node["name"]["railway"~"station|halt|subway_entrance"](${south},${west},${north},${east});
      node["name"]["highway"="bus_stop"](${south},${west},${north},${east});
      `
          : ''
      }
    );
    out center 120;
  `;

  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(overpassQuery)}`,
    });

    if (res.status === 429 || res.status === 504) {
      overpassRateLimitedUntil = Date.now() + OVERPASS_COOLDOWN_MS;
      return [];
    }
    if (!res.ok) return [];

    const data = await res.json();
    const elements = Array.isArray(data?.elements) ? data.elements : [];

    const items: MapPoiItem[] = [];
    const seenNames = new Set<string>();
    for (const el of elements) {
      const tags = el?.tags || {};
      const name = String(tags['name:en'] || tags.name || '').trim();
      if (!name) continue;

      const pLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
      const pLon = typeof el.lon === 'number' ? el.lon : el.center?.lon;
      if (typeof pLat !== 'number' || typeof pLon !== 'number') continue;

      let category: MapPoiItem['category'] = 'landmark';
      let kind = 'landmark';

      if (tags.highway === 'bus_stop' || tags.railway) {
        category = 'landmark';
        kind = tags.railway || 'bus_stop';
      } else if (tags.highway) {
        category = 'road';
        kind = tags.highway;
      } else if (tags.shop) {
        category = 'shop';
        kind = tags.shop;
      } else if (tags.tourism || tags.historic) {
        category = 'landmark';
        kind = tags.tourism || tags.historic;
      } else if (tags.amenity) {
        category = 'amenity';
        kind = tags.amenity;
      }

      const dedupeKey = `${category}:${name.toLowerCase()}`;
      if (seenNames.has(dedupeKey)) continue;
      seenNames.add(dedupeKey);

      items.push({
        id: `${el.type}-${el.id}`,
        name,
        category,
        kind,
        lat: pLat,
        lon: pLon,
      });
    }

    if (overpassCache.size >= 80) {
      const oldest = overpassCache.keys().next().value;
      if (oldest !== undefined) overpassCache.delete(oldest);
    }
    overpassCache.set(bboxKey, items);
    return items;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return [];
  }
}

export function clearLocationAndPoiCaches(): void {
  nominatimCache.clear();
  overpassCache.clear();
  overpassRateLimitedUntil = 0;
}
