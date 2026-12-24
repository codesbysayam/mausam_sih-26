// ====================================================================
// MAUSAM — Sub-Locality Map Label Layer Helper
// Renders named neighbourhoods, suburbs, quarters, villages, hamlets,
// localities, and towns from OpenStreetMap Overpass directly on the
// MapLibre canvas at zoom >= 11 with serialized rate-limit pacing,
// 20-min localStorage + memory caching, and abort cancellation.
// ====================================================================

import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { isMapStyleReady } from '../components/map/mapStyleLifecycle';
import { MAUSAM_MAP_FONT } from './map/fixGlyphFonts';
import { fetchOverpassSafe } from '../services/rateSafeGeo';
import { getCachedValue, setCachedValue } from './rateLimitGuard';

const SOURCE_ID = 'mausam-local-places-src';
const LAYER_ID = 'mausam-local-places-labels';
const LOCAL_PLACES_TTL_MS = 20 * 60 * 1000;

export function clearLocalPlacesCache(): void {
  // No-op beyond module cache; rateLimitGuard handles TTL expiration.
}

export async function fetchLocalPlaceGeoJSON(
  south: number,
  west: number,
  north: number,
  east: number,
  signal?: AbortSignal
): Promise<GeoJSON.FeatureCollection> {
  const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

  if (
    !Number.isFinite(south) ||
    !Number.isFinite(west) ||
    !Number.isFinite(north) ||
    !Number.isFinite(east) ||
    south >= north ||
    west >= east
  ) {
    return empty;
  }

  // Guard against overly huge bounding boxes at edge zooms
  if (Math.abs(north - south) > 1.5 || Math.abs(east - west) > 1.5) {
    return empty;
  }

  const bboxKey = `local_places_${south.toFixed(2)}_${west.toFixed(2)}_${north.toFixed(2)}_${east.toFixed(2)}`;
  const cachedFc = getCachedValue<GeoJSON.FeatureCollection>(bboxKey);
  if (cachedFc) return cachedFc;

  const query = `
    [out:json][timeout:8];
    (
      node["name"]["place"~"neighbourhood|suburb|quarter|village|hamlet|locality|town"](${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)});
    );
    out 180;
  `;

  try {
    const data = await fetchOverpassSafe(query, `${bboxKey}_raw`, signal, LOCAL_PLACES_TTL_MS);
    const elements: Array<{
      id: number;
      lat?: number;
      lon?: number;
      tags?: Record<string, string>;
    }> = Array.isArray(data?.elements) ? data.elements : [];

    const features: GeoJSON.Feature[] = [];
    for (const el of elements) {
      const name = (el.tags?.['name:en'] || el.tags?.name || '').trim();
      if (!name || typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;

      features.push({
        type: 'Feature',
        id: el.id,
        geometry: {
          type: 'Point',
          coordinates: [el.lon, el.lat],
        },
        properties: {
          name,
          placeType: el.tags?.place || 'locality',
        },
      });
    }

    const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };
    if (features.length > 0) {
      setCachedValue(bboxKey, fc, LOCAL_PLACES_TTL_MS);
    }
    return fc;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return empty;
  }
}

export function ensureLocalPlacesLayer(map: MapLibreMap): boolean {
  if (!isMapStyleReady(map)) return false;

  if (!map.getSource(SOURCE_ID)) {
    map.addSource(SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  if (!map.getLayer(LAYER_ID)) {
    map.addLayer(
      {
        id: LAYER_ID,
        type: 'symbol',
        source: SOURCE_ID,
        minzoom: 11,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': [...MAUSAM_MAP_FONT],
          'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 14, 12, 16, 13.5],
          'text-letter-spacing': 0.02,
          'text-anchor': 'center',
          'text-optional': true,
          'text-allow-overlap': false,
          'text-padding': 4,
          'text-max-width': 9,
        },
        paint: {
          'text-color': '#cbd5e1',
          'text-halo-color': '#05080f',
          'text-halo-width': 1.6,
        },
      },
      map.getLayer('mausam-anchor-halo') ? 'mausam-anchor-halo' : undefined
    );
  }
  return true;
}

export function updateLocalPlacesSource(
  map: MapLibreMap,
  geojson: GeoJSON.FeatureCollection
): void {
  if (!isMapStyleReady(map)) return;
  const src = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
  if (src) {
    src.setData(geojson);
  }
}
