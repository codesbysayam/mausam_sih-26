// ====================================================================
// MAUSAM - Global World Map Camera, Coordinate Parser & Cartographic Theme
// Pure camera navigation utilities + MAUSAM dark charcoal & muted-gold
// OpenFreeMap vector style customization + 15° planetary graticule.
// ====================================================================

import type { Map as MapLibreMap, RasterTileSource } from 'maplibre-gl';
import {
  computeInitialGlobeZoom,
  computeStageGlobeZoom,
  WORLD_LOCATIONS,
  type GlobalMapProjection,
  type WorldRegionKey,
} from '../config/globalMapConfig';
import { fixMapGlyphFonts, MAUSAM_MAP_FONT } from './map/fixGlyphFonts';
import { safeEaseTo } from './mapGlobeCameraGuard';
import { RAINVIEWER_MAX_NATIVE_ZOOM } from '../services/radarService';

export const MAUSAM_RADAR_SOURCE_ID = 'mausam-global-radar-src';
export const MAUSAM_RADAR_LAYER_ID = 'mausam-global-radar-layer';

export function switchMapProjection(
  map: MapLibreMap,
  projection: GlobalMapProjection
): void {
  const currentCenter = map.getCenter();
  const currentZoom = map.getZoom();

  map.stop();

  if (typeof map.setProjection === 'function') {
    map.setProjection({ type: projection });
  }

  safeEaseTo(map, {
    center: [currentCenter.lng, currentCenter.lat],
    zoom: Math.max(1.5, currentZoom),
    pitch: projection === 'mercator' ? 0 : 12,
    bearing: projection === 'mercator' ? 0 : -6,
    duration: 450,
    essential: true,
  });
}

export interface SyncGlobalRadarOptions {
  visible: boolean;
  tileUrl: string | null;
  opacity: number;
  lastAppliedTileUrl: string | null;
  beforeLayerId?: string;
}

/**
 * Idempotent MapLibre raster radar lifecycle:
 * - Creates the raster source & layer at most once per style load.
 * - Updates tile URL via setTiles() ONLY when the tile URL actually changes.
 * - Updates visibility via setLayoutProperty() and opacity via setPaintProperty().
 * - Never destroys and recreates the source/layer during timeline playback or layer toggles.
 */
export function syncGlobalRadarLayer(
  map: MapLibreMap,
  options: SyncGlobalRadarOptions
): string | null {
  const { visible, tileUrl, opacity, lastAppliedTileUrl, beforeLayerId } = options;

  if (!visible || !tileUrl) {
    if (map.getLayer(MAUSAM_RADAR_LAYER_ID)) {
      map.setLayoutProperty(MAUSAM_RADAR_LAYER_ID, 'visibility', 'none');
    }
    return lastAppliedTileUrl;
  }

  let appliedUrl = lastAppliedTileUrl;
  const existingSource = map.getSource(MAUSAM_RADAR_SOURCE_ID) as RasterTileSource | undefined;

  if (!existingSource) {
    map.addSource(MAUSAM_RADAR_SOURCE_ID, {
      type: 'raster',
      tiles: [tileUrl],
      tileSize: 256,
      maxzoom: RAINVIEWER_MAX_NATIVE_ZOOM,
    });
    appliedUrl = tileUrl;
  } else if (appliedUrl !== tileUrl) {
    if (typeof existingSource.setTiles === 'function') {
      existingSource.setTiles([tileUrl]);
    } else {
      // Fallback only for mocks/engines lacking RasterTileSource.setTiles
      if (map.getLayer(MAUSAM_RADAR_LAYER_ID)) map.removeLayer(MAUSAM_RADAR_LAYER_ID);
      map.removeSource(MAUSAM_RADAR_SOURCE_ID);
      map.addSource(MAUSAM_RADAR_SOURCE_ID, {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: 256,
        maxzoom: RAINVIEWER_MAX_NATIVE_ZOOM,
      });
    }
    appliedUrl = tileUrl;
  }

  if (!map.getLayer(MAUSAM_RADAR_LAYER_ID)) {
    const targetBeforeId =
      beforeLayerId && map.getLayer(beforeLayerId) ? beforeLayerId : undefined;
    map.addLayer(
      {
        id: MAUSAM_RADAR_LAYER_ID,
        type: 'raster',
        source: MAUSAM_RADAR_SOURCE_ID,
        layout: { visibility: 'visible' },
        paint: {
          'raster-opacity': opacity,
          'raster-fade-duration': 180,
        },
      },
      targetBeforeId
    );
  } else {
    map.setLayoutProperty(MAUSAM_RADAR_LAYER_ID, 'visibility', 'visible');
    map.setPaintProperty(MAUSAM_RADAR_LAYER_ID, 'raster-opacity', opacity);
  }

  return appliedUrl;
}

function resolveStageDimensions(container: HTMLElement): { width: number; height: number } {
  const dsW = Number(container?.dataset?.stageWidth);
  const dsH = Number(container?.dataset?.stageHeight);
  return {
    width: Number.isFinite(dsW) && dsW > 0 ? dsW : container.clientWidth,
    height: Number.isFinite(dsH) && dsH > 0 ? dsH : container.clientHeight,
  };
}

export function resetGlobalView(
  map: MapLibreMap,
  projection: GlobalMapProjection = 'globe'
): void {
  const target = WORLD_LOCATIONS.global;
  const container = map.getContainer();
  const isStageBounded = container?.dataset?.stageBounded === 'true';
  const dims = container ? resolveStageDimensions(container) : null;
  const responsiveGlobeZoom = dims
    ? isStageBounded
      ? computeStageGlobeZoom(dims.width, dims.height)
      : computeInitialGlobeZoom(dims.width, dims.height)
    : target.zoom;

  map.flyTo({
    center: [...target.center],
    zoom: projection === 'globe' ? responsiveGlobeZoom : 1.5,
    pitch: projection === 'globe' ? target.pitch : 0,
    bearing: projection === 'globe' ? target.bearing : 0,
    duration: 1100,
    essential: true,
  });
}

export function flyToRegion(
  map: MapLibreMap,
  region: WorldRegionKey,
  projection: GlobalMapProjection = 'globe'
): void {
  const target = WORLD_LOCATIONS[region];
  const container = map.getContainer();
  const isStageBounded = container?.dataset?.stageBounded === 'true';
  const dims = container ? resolveStageDimensions(container) : null;
  const zoom =
    region === 'global' && projection === 'globe' && dims && isStageBounded
      ? computeStageGlobeZoom(dims.width, dims.height)
      : target.zoom;

  map.flyTo({
    center: [...target.center],
    zoom,
    pitch: projection === 'mercator' ? 0 : target.pitch,
    bearing: projection === 'mercator' ? 0 : target.bearing,
    duration: 1200,
    essential: true,
  });
}

export function flyToCoordinates(
  map: MapLibreMap,
  longitude: number,
  latitude: number,
  zoom = 6.2,
  projection: GlobalMapProjection = 'globe'
): void {
  if (
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    longitude < -180 ||
    longitude > 180 ||
    latitude < -85.05 ||
    latitude > 85.05
  ) {
    throw new Error('Invalid geographic coordinates');
  }

  map.flyTo({
    center: [longitude, latitude],
    zoom: Math.min(17.5, Math.max(1.2, zoom)),
    pitch: projection === 'mercator' ? 0 : 24,
    bearing: projection === 'mercator' ? 0 : undefined,
    duration: 1150,
    essential: true,
  });
}

/**
 * Pure parser for direct geographic coordinate search queries.
 * Supports: "35.68, 139.77", "-33.86 151.20", "51.5N, 0.12W", "20.30°N 85.82°E".
 */
export function parseCoordinateSearchQuery(
  raw: string
): { lat: number; lng: number } | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  // Match decimal or hemisphere-tagged coordinate pairs
  const match = cleaned.match(
    /^(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?[\s,;]+(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i
  );
  if (!match) return null;

  let lat = Number.parseFloat(match[1]);
  const latHem = match[2]?.toUpperCase();
  let lng = Number.parseFloat(match[3]);
  const lngHem = match[4]?.toUpperCase();

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (latHem === 'S' && lat > 0) lat = -lat;
  if (lngHem === 'W' && lng > 0) lng = -lng;

  if (lat < -85 || lat > 85 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/**
 * Generates a subtle 15° latitude/longitude graticule GeoJSON FeatureCollection
 * matching the signature subtle coordinate grid in the MAUSAM screenshot.
 */
export function buildGlobalGraticuleGeoJSON(stepDeg = 15): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];

  for (let lon = -180; lon <= 180; lon += stepDeg) {
    const coords: [number, number][] = [];
    for (let lat = -80; lat <= 80; lat += 5) {
      coords.push([lon, lat]);
    }
    features.push({
      type: 'Feature',
      properties: { kind: lon === 0 ? 'prime' : 'meridian', value: lon },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  for (let lat = -75; lat <= 75; lat += stepDeg) {
    const coords: [number, number][] = [];
    for (let lon = -180; lon <= 180; lon += 5) {
      coords.push([lon, lat]);
    }
    features.push({
      type: 'Feature',
      properties: { kind: lat === 0 ? 'equator' : 'parallel', value: lat },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Restyles any OpenFreeMap vector style (Dark or Fiord) into the exact
 * MAUSAM Deep Space Navy Observatory palette with progressive geographic label hierarchy:
 * - Muted dark navy continents (#101726) with abyssal ocean depth (#070B14) & backdrop (#05080F)
 * - Faint slate coastlines (#26344F) and royal-blue country boundaries (#2563EB / #3B82F6)
 * - Clean single-language labels with generous padding (zero Europe/Africa crowding)
 * - Progressive zoom reveal (continents & spaced major countries at low zoom -> cities at medium -> regional detail at high)
 * - Normalized `Noto Sans Regular` glyph stack across all text-bearing layers
 */
export function applyMausamCartographicTheme(map: MapLibreMap): void {
  const style = map.getStyle();
  if (!style || !Array.isArray(style.layers)) return;

  for (const layer of style.layers) {
    const id = layer.id.toLowerCase();

    try {
      if (layer.type === 'background') {
        map.setPaintProperty(layer.id, 'background-color', '#05080F');
      } else if (
        layer.type === 'fill' &&
        (id.includes('water') || id.includes('ocean') || id.includes('sea'))
      ) {
        map.setPaintProperty(layer.id, 'fill-color', '#070B14');
        map.setPaintProperty(layer.id, 'fill-opacity', 1);
      } else if (
        layer.type === 'fill' &&
        (id.includes('land') ||
          id.includes('earth') ||
          id.includes('park') ||
          id.includes('wood') ||
          id.includes('forest') ||
          id.includes('grass') ||
          id.includes('residential') ||
          id.includes('glacier') ||
          id.includes('ice'))
      ) {
        const fillHex =
          id.includes('glacier') || id.includes('ice')
            ? '#172238'
            : id.includes('park') || id.includes('wood') || id.includes('forest')
            ? '#0D1422'
            : '#101726';
        map.setPaintProperty(layer.id, 'fill-color', fillHex);
      } else if (
        layer.type === 'line' &&
        (id.includes('boundary') || id.includes('border') || id.includes('admin'))
      ) {
        const isCountry =
          id.includes('country') ||
          id.includes('2') ||
          (!id.includes('state') && !id.includes('4') && !id.includes('3'));
        map.setPaintProperty(
          layer.id,
          'line-color',
          isCountry ? '#2563EB' : 'rgba(148, 163, 184, 0.24)'
        );
        map.setPaintProperty(layer.id, 'line-opacity', isCountry ? 0.78 : 0.42);
        if (isCountry) {
          map.setPaintProperty(layer.id, 'line-width', [
            'interpolate',
            ['linear'],
            ['zoom'],
            1,
            0.75,
            3,
            1.05,
            6,
            1.4,
          ]);
        }
      } else if (
        layer.type === 'fill' &&
        (id.includes('building'))
      ) {
        map.setPaintProperty(layer.id, 'fill-color', '#162036');
        map.setPaintProperty(layer.id, 'fill-outline-color', 'rgba(59, 130, 246, 0.24)');
        map.setPaintProperty(layer.id, 'fill-opacity', [
          'interpolate',
          ['linear'],
          ['zoom'],
          12,
          0.35,
          14,
          0.72,
          16,
          0.86,
        ]);
      } else if (
        layer.type === 'line' &&
        (id.includes('waterway') || id.includes('coast'))
      ) {
        map.setPaintProperty(layer.id, 'line-color', '#26344F');
      } else if (
        layer.type === 'line' &&
        (id.includes('road') || id.includes('highway') || id.includes('rail') || id.includes('aeroway'))
      ) {
        if (id.includes('motorway')) {
          map.setPaintProperty(layer.id, 'line-color', id.includes('casing') ? '#0B101B' : '#334155');
          map.setPaintProperty(layer.id, 'line-opacity', [
            'interpolate',
            ['linear'],
            ['zoom'],
            5,
            0.35,
            9,
            0.72,
            14,
            0.88,
          ]);
        } else if (id.includes('major')) {
          map.setPaintProperty(layer.id, 'line-color', id.includes('casing') ? '#0B101B' : '#26344F');
          map.setPaintProperty(layer.id, 'line-opacity', [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            0.3,
            10,
            0.66,
            14,
            0.85,
          ]);
        } else if (id.includes('rail')) {
          map.setPaintProperty(layer.id, 'line-color', 'rgba(100, 116, 139, 0.45)');
          map.setPaintProperty(layer.id, 'line-opacity', [
            'interpolate',
            ['linear'],
            ['zoom'],
            9,
            0.3,
            13,
            0.68,
          ]);
        } else if (id.includes('aeroway')) {
          map.setPaintProperty(layer.id, 'line-color', 'rgba(59, 130, 246, 0.55)');
          map.setPaintProperty(layer.id, 'line-opacity', 0.78);
        } else {
          // Local & minor streets become crisp as user zooms into neighbourhoods
          map.setPaintProperty(layer.id, 'line-color', '#1E293B');
          map.setPaintProperty(layer.id, 'line-opacity', [
            'interpolate',
            ['linear'],
            ['zoom'],
            8,
            0.22,
            12,
            0.55,
            15,
            0.82,
          ]);
        }
      } else if (layer.type === 'symbol') {
        const layout = (layer as { layout?: Record<string, unknown> }).layout;
        const hasTextField = Boolean(layout && 'text-field' in layout && layout['text-field'] != null);
        if (!hasTextField) continue;

        const isContinent = id.includes('continent');
        const isCountry = id.includes('country');
        const isState = id.includes('state') || id.includes('province');
        const isOcean = id.includes('ocean') || id.includes('sea') || id.includes('water');
        const isHighwayName = id.includes('highway_name') || id.includes('highway_ref') || id.includes('road');
        const isLargeCity = id.includes('city_large') || id.includes('capital') || id.includes('major');
        const isCity = id.includes('city') && !isLargeCity;
        const isTown = id.includes('town');
        const isVillage = id.includes('village');
        const isSuburb = id.includes('suburb') || id.includes('other') || id.includes('neighbourhood');

        // Always enforce OpenFreeMap's verified Noto Sans Regular font stack
        map.setLayoutProperty(layer.id, 'text-font', [...MAUSAM_MAP_FONT]);

        // Use clean single-language labels with multilingual fallback
        if (
          isContinent ||
          isCountry ||
          isState ||
          isLargeCity ||
          isCity ||
          isTown ||
          isVillage ||
          isSuburb ||
          isOcean
        ) {
          map.setLayoutProperty(layer.id, 'text-field', [
            'coalesce',
            ['get', 'name:en'],
            ['get', 'name_en'],
            ['get', 'name:latin'],
            ['get', 'name'],
          ]);
        }

        // Progressive label hierarchy across World -> Regional -> Local -> Street zooms
        if (isContinent) {
          map.setLayoutProperty(layer.id, 'text-padding', 16);
          map.setLayoutProperty(layer.id, 'text-letter-spacing', 0.16);
          map.setPaintProperty(layer.id, 'text-color', 'rgba(148, 163, 184, 0.56)');
        } else if (isCountry) {
          map.setLayoutProperty(layer.id, 'text-padding', [
            'interpolate',
            ['linear'],
            ['zoom'],
            1.5,
            22,
            3.0,
            12,
            5.0,
            6,
          ]);
          map.setLayoutProperty(layer.id, 'text-size', [
            'interpolate',
            ['linear'],
            ['zoom'],
            1.5,
            9.5,
            3.5,
            11.8,
            6,
            13.2,
          ]);
          map.setLayoutProperty(layer.id, 'text-allow-overlap', false);
          map.setLayoutProperty(layer.id, 'text-ignore-placement', false);
          map.setLayerZoomRange(layer.id, 1.65, 9);
          map.setPaintProperty(layer.id, 'text-color', '#CBD5E1');
        } else if (isState) {
          map.setLayerZoomRange(layer.id, 3.4, 12);
          map.setLayoutProperty(layer.id, 'text-padding', 8);
          map.setLayoutProperty(layer.id, 'text-letter-spacing', 0.08);
          map.setPaintProperty(layer.id, 'text-color', 'rgba(148, 163, 184, 0.78)');
        } else if (isOcean) {
          map.setLayoutProperty(layer.id, 'text-padding', 14);
          map.setPaintProperty(layer.id, 'text-color', 'rgba(100, 116, 139, 0.72)');
        } else if (isLargeCity) {
          map.setLayerZoomRange(layer.id, 3.2, 14);
          map.setLayoutProperty(layer.id, 'text-padding', 8);
          map.setPaintProperty(layer.id, 'text-color', '#F8FAFC');
        } else if (isCity) {
          map.setLayerZoomRange(layer.id, 4.5, 16);
          map.setLayoutProperty(layer.id, 'text-padding', 6);
          map.setPaintProperty(layer.id, 'text-color', '#CBD5E1');
        } else if (isTown) {
          map.setLayerZoomRange(layer.id, 6.5, 17);
          map.setLayoutProperty(layer.id, 'text-padding', 5);
          map.setPaintProperty(layer.id, 'text-color', '#94A3B8');
        } else if (isVillage) {
          map.setLayerZoomRange(layer.id, 8.5, 18);
          map.setLayoutProperty(layer.id, 'text-padding', 4);
          map.setPaintProperty(layer.id, 'text-color', '#94A3B8');
        } else if (isSuburb) {
          map.setLayerZoomRange(layer.id, 10.5, 18);
          map.setLayoutProperty(layer.id, 'text-padding', 4);
          map.setPaintProperty(layer.id, 'text-color', '#64748B');
        } else if (isHighwayName) {
          const isMotorway = id.includes('motorway') || id.includes('ref');
          map.setLayerZoomRange(layer.id, isMotorway ? 7.5 : 11.5, 18);
          map.setLayoutProperty(layer.id, 'text-padding', 4);
          map.setPaintProperty(layer.id, 'text-color', isMotorway ? '#93C5FD' : '#94A3B8');
        } else {
          map.setLayerZoomRange(layer.id, 10, 18);
          map.setPaintProperty(layer.id, 'text-color', '#94A3B8');
        }

        map.setPaintProperty(layer.id, 'text-halo-color', 'rgba(5, 8, 15, 0.94)');
        map.setPaintProperty(layer.id, 'text-halo-width', 1.35);
      }
    } catch {
      // Ignore individual layer property mutations unsupported on a specific style layer
    }
  }

  // Final pass guaranteeing every text-bearing layer uses Noto Sans Regular
  fixMapGlyphFonts(map);

  // Add subtle 15° lat/lon geographic grid (#141C2E)
  if (!map.getSource('mausam-global-graticule')) {
    map.addSource('mausam-global-graticule', {
      type: 'geojson',
      data: buildGlobalGraticuleGeoJSON(15),
    });

    const firstSymbolId = style.layers.find((l) => l.type === 'symbol')?.id;
    map.addLayer(
      {
        id: 'mausam-graticule-lines',
        type: 'line',
        source: 'mausam-global-graticule',
        paint: {
          'line-color': [
            'case',
            ['==', ['get', 'kind'], 'equator'],
            'rgba(59, 130, 246, 0.22)',
            ['==', ['get', 'kind'], 'prime'],
            'rgba(59, 130, 246, 0.16)',
            '#141C2E',
          ],
          'line-width': [
            'case',
            ['==', ['get', 'kind'], 'equator'],
            1.0,
            0.75,
          ],
        },
      },
      firstSymbolId
    );
  }

  // Apply deep space royal-blue atmospheric rim lighting when MapLibre sky API is available
  try {
    if (typeof (map as unknown as { setSky?: (cfg: Record<string, unknown>) => void }).setSky === 'function') {
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const nav =
        typeof navigator !== 'undefined'
          ? (navigator as Navigator & { deviceMemory?: number })
          : null;
      const lowPowerMobile =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches &&
        window.innerWidth <= 900 &&
        ((typeof nav?.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4) ||
          (typeof nav?.deviceMemory === 'number' && nav.deviceMemory <= 4));

      (map as unknown as { setSky: (cfg: Record<string, unknown>) => void }).setSky({
        'atmosphere-blend':
          reducedMotion || lowPowerMobile
            ? 0.34
            : ['interpolate', ['linear'], ['zoom'], 0, 0.82, 3.5, 0.36, 6, 0],
        'sky-color': '#04070D',
        'horizon-color': '#1D4ED8',
        'sky-horizon-blend': lowPowerMobile ? 0.42 : 0.56,
      });
    }
  } catch {
    // Graceful no-op if sky API unavailable
  }
}
