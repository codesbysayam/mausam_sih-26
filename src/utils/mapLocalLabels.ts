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
import {
  buildFeatureCollection,
  clearGeographicDetailCache,
  fetchGeographicDetailForViewport,
} from '../services/map/geographicDetailService';

const SOURCE_ID = 'mausam-local-places-src';
const LAYER_ID = 'mausam-local-places-labels';

export function clearLocalPlacesCache(): void {
  clearGeographicDetailCache();
}

export async function fetchLocalPlaceGeoJSON(
  south: number,
  west: number,
  north: number,
  east: number,
  signal?: AbortSignal
): Promise<GeoJSON.FeatureCollection> {
  const result = await fetchGeographicDetailForViewport({
    bounds: { south, west, north, east },
    zoom: 12,
    categories: {
      places: true,
      transport: false,
      healthcare: false,
      education: false,
      civic: false,
      parks: false,
      waterways: false,
      businesses: false,
      stations: false,
    },
    includeVerifiedStations: false,
    includeCuratedReferences: false,
    signal,
  });
  return buildFeatureCollection(result.features);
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
