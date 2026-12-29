// ====================================================================
// MAUSAM — Map Source Zoom, Coverage & Credential Contract Registry
// Every basemap, raster overlay, satellite image, and GeoJSON source
// declares its native zoom limits, tileSize, attribution, overzoom
// policy, fallback behavior, and keyless status in one typed place.
// ====================================================================

import {
  GLOBAL_MAP_CAMERA_MAX_ZOOM,
  OPENFREEMAP_VECTOR_SOURCE_MAX_ZOOM,
} from '../../config/globalMapConfig';
import { RAINVIEWER_MAX_NATIVE_ZOOM } from '../radarService';

export type MapSourceType =
  | 'vector'
  | 'raster'
  | 'raster-dem'
  | 'geojson'
  | 'image'
  | 'video';

export interface MapSourceContract {
  sourceId: string;
  provider: string;
  type: MapSourceType;
  minzoom: number;
  maxzoom: number;
  cameraMaxZoom: number;
  tileSize?: number;
  attribution: string;
  coverage: 'global' | 'regional-india-nio';
  overzoomSupported: boolean;
  fallbackSourceId: string | null;
  requiresCredential: boolean;
}

export const MAP_SOURCE_CONTRACTS: Readonly<Record<string, MapSourceContract>> = Object.freeze({
  'openmaptiles-dark': {
    sourceId: 'openmaptiles',
    provider: 'OpenFreeMap Dark Vector',
    type: 'vector',
    minzoom: 0,
    maxzoom: OPENFREEMAP_VECTOR_SOURCE_MAX_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: 'openmaptiles-fiord',
    requiresCredential: false,
  },
  'openmaptiles-fiord': {
    sourceId: 'openmaptiles',
    provider: 'OpenFreeMap Fiord Vector',
    type: 'vector',
    minzoom: 0,
    maxzoom: OPENFREEMAP_VECTOR_SOURCE_MAX_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: 'carto-dark-global',
    requiresCredential: false,
  },
  'carto-dark-global': {
    sourceId: 'carto-dark-global',
    provider: 'CARTO Dark Raster Fallback',
    type: 'raster',
    minzoom: 0,
    maxzoom: 19,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    tileSize: 256,
    attribution: '© OpenStreetMap contributors · © CARTO',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
  'mausam-global-radar-src-a': {
    sourceId: 'mausam-global-radar-src-a',
    provider: 'RainViewer Public Radar Composite',
    type: 'raster',
    minzoom: 0,
    maxzoom: RAINVIEWER_MAX_NATIVE_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    tileSize: 256,
    attribution: 'Weather radar composite data by RainViewer',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
  'mausam-global-radar-src-b': {
    sourceId: 'mausam-global-radar-src-b',
    provider: 'RainViewer Public Radar Composite',
    type: 'raster',
    minzoom: 0,
    maxzoom: RAINVIEWER_MAX_NATIVE_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    tileSize: 256,
    attribution: 'Weather radar composite data by RainViewer',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
  'mausam-mosdac-image-src': {
    sourceId: 'mausam-mosdac-image-src',
    provider: 'ISRO MOSDAC / IMD INSAT-3D/3DR',
    type: 'image',
    minzoom: 0,
    maxzoom: 10,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: 'ISRO MOSDAC / IMD Satellite Division',
    coverage: 'regional-india-nio',
    overzoomSupported: true,
    fallbackSourceId: 'mausam-global-grid',
    requiresCredential: false,
  },
  'mausam-global-grid': {
    sourceId: 'mausam-global-grid',
    provider: 'Open-Meteo Global Model Grid',
    type: 'geojson',
    minzoom: 0,
    maxzoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: 'Open-Meteo Global Atmospheric Grid',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
  'mausam-global-anchors': {
    sourceId: 'mausam-global-anchors',
    provider: 'MAUSAM Global Observatory Anchors',
    type: 'geojson',
    minzoom: 0,
    maxzoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: 'MAUSAM Observatory Registry',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
  'mausam-mosdac-footprint-src': {
    sourceId: 'mausam-mosdac-footprint-src',
    provider: 'ISRO MOSDAC Sector Footprint',
    type: 'geojson',
    minzoom: 0,
    maxzoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: 'ISRO MOSDAC / IMD Satellite Coverage Bounds',
    coverage: 'regional-india-nio',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
  'mausam-overpass-pois': {
    sourceId: 'mausam-overpass-pois',
    provider: 'OpenStreetMap Overpass POIs',
    type: 'geojson',
    minzoom: 14,
    maxzoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: '© OpenStreetMap contributors',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
  'mausam-local-places-src': {
    sourceId: 'mausam-local-places-src',
    provider: 'OpenStreetMap Overpass Sub-Localities',
    type: 'geojson',
    minzoom: 11,
    maxzoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: '© OpenStreetMap contributors',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
  'mausam-geo-detail-src': {
    sourceId: 'mausam-geo-detail-src',
    provider: 'MAUSAM Unified Geographic Detail (OSM Overpass + Verified IMD Registry)',
    type: 'geojson',
    minzoom: 5,
    maxzoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    cameraMaxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
    attribution: '© OpenStreetMap contributors · IMD Station Registry',
    coverage: 'global',
    overzoomSupported: true,
    fallbackSourceId: null,
    requiresCredential: false,
  },
});

export function getMapSourceContract(sourceId: string): MapSourceContract | null {
  return MAP_SOURCE_CONTRACTS[sourceId] ?? null;
}

export function isZoomOverNativeMax(sourceId: string, zoom: number): boolean {
  const contract = getMapSourceContract(sourceId);
  if (!contract || !Number.isFinite(zoom)) return false;
  return zoom > contract.maxzoom;
}
