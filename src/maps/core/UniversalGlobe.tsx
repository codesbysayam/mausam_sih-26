// ====================================================================
// MAUSAM Universal 3D Globe Engine (Shared MapLibre GL Foundation)
// Reuses the exact dark-navy atmospheric theme, cobalt rim, 15° graticule,
// glowing observation points, and warm amber selected-location pin from
// World Explorer (GlobalWorldMap) so every map across MAUSAM shares one
// coherent, geographically accurate 3D globe renderer.
// ====================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Globe2, Map as MapIcon, Plus, Minus, Compass } from 'lucide-react';
import {
  GLOBAL_MAP_CAMERA_MAX_ZOOM,
  GLOBAL_MAP_FALLBACK_STYLE,
  GLOBAL_MAP_STYLE,
  GLOBAL_RASTER_FALLBACK_STYLE,
  type GlobalMapProjection,
} from '../../config/globalMapConfig';
import type {
  GeographicCategoryId,
  GeographicCategoryVisibility,
  GeographicDetailProfile,
} from '../../config/geographicDetailConfig';
import type { GeographicFeature } from '../../services/map/geographicDetailService';
import {
  attachMapLibreGeographicDetail,
  createInitialCategoryVisibility,
  GeographicDetailControl,
  type GeographicDetailController,
} from '../../components/map/GeographicDetailOverlay';
import { GeographicFeatureInspector } from '../../components/map/GeographicFeatureInspector';
import { applyMausamCartographicTheme } from '../../utils/globalMapCamera';
import {
  MAUSAM_RADAR_BUFFER_A_LAYER,
  MAUSAM_RADAR_BUFFER_A_SOURCE,
  MAUSAM_RADAR_BUFFER_B_LAYER,
  MAUSAM_RADAR_BUFFER_B_SOURCE,
  createMapLibreRadarCrossfadeController,
  type MapLibreRadarCrossfadeController,
} from '../../utils/radarCrossfadeController';
import {
  MAP_LABEL_FONT_STACK,
  fixMapGlyphFonts,
  logGlyphDiagnostic,
} from '../../utils/map/fixGlyphFonts';
import { CurrentLocationButton } from '../../components/location/CurrentLocationButton';
import { registerMissingStyleImageResolver } from '../../utils/map/missingStyleImageResolver';
import { sanitizeWoodPatternLayers } from '../../utils/mapImageGuard';
import { installGlobeEaseGuard, safeEaseTo } from '../../utils/mapGlobeCameraGuard';
import { observeElementResize } from '../../utils/map/throttledResizeObserver';
import { buildGeodesicCircleRing, isValidLatLng, splitLineAtAntimeridian } from './geoUtils';

if (typeof window !== 'undefined' && typeof maplibreWorkerUrl === 'string' && maplibreWorkerUrl) {
  setWorkerUrl(maplibreWorkerUrl);
}

export type UniversalGlobeRadarFilterMode =
  | 'all'
  | 'none'
  | 'heavy-plus'
  | 'mod-plus'
  | 'trace-only'
  | 'custom';

export interface UniversalGlobeMarkerDetail {
  label: string;
  value: string;
}

export interface UniversalGlobeCircle {
  id: string;
  lat: number;
  lng: number;
  radiusKm: number;
  color: string;
  fillColor?: string;
  fillOpacity?: number;
  strokeWidth?: number;
  dashed?: boolean;
  label?: string;
}

export interface UniversalGlobeLine {
  id: string;
  /** Array of [lat, lng] coordinates */
  points: readonly [number, number][];
  color: string;
  width?: number;
  dashed?: boolean;
  opacity?: number;
}

export interface UniversalGlobeMarker {
  id: string;
  lat: number;
  lng: number;
  color?: string;
  radius?: number;
  label?: string;
  subtitle?: string;
  /** Structured key/value telemetry shown in the dark popover on click (safe JSX, no raw HTML) */
  details?: readonly UniversalGlobeMarkerDetail[];
  /** Optional footer provenance / note */
  note?: string;
  selected?: boolean;
  pulse?: boolean;
}

export interface UniversalGlobeControls {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  flyTo: (lat: number, lng: number, zoom?: number) => void;
  setProjection: (projection: GlobalMapProjection) => void;
  getProjection: () => GlobalMapProjection;
}

export interface UniversalGlobeProps {
  /** Initial / controlled center [lat, lng] */
  center: [number, number];
  /** Initial / controlled zoom level */
  zoom: number;
  /** Increment to trigger a smooth camera flyTo without re-creating the globe */
  cameraNonce?: number | string;
  /** Default projection — strictly 'globe' unless user toggles Flat Map */
  projection?: GlobalMapProjection;
  onProjectionChange?: (projection: GlobalMapProjection) => void;
  /** Show the shared compact Globe / Flat Map switch pill */
  showModeSwitch?: boolean;
  /** Positioning class override for top-right mode/zoom control cluster */
  controlsPositionClass?: string;
  /** Show compact + / - / reset zoom controls */
  showZoomControls?: boolean;
  /** Show the shared paper-plane CurrentLocationButton inside the map control stack */
  showCurrentLocationButton?: boolean;
  /** Lock pan/zoom interactions when user locks viewport */
  locked?: boolean;
  /** Live RainViewer or XYZ Web Mercator radar tile template */
  radarTileUrl?: string | null;
  radarTimestamp?: number | null;
  radarOpacity?: number;
  radarPlaybackSpeed?: 0.5 | 1 | 1.5 | 2 | 4;
  radarCrossfadeEnabled?: boolean;
  radarVisible?: boolean;
  radarFilterMode?: UniversalGlobeRadarFilterMode;
  onRadarLoadingChange?: (loading: boolean) => void;
  onRadarError?: (err: string | null) => void;
  onRadarFrameSynced?: (ts: number | null) => void;
  /** Geodesic range rings / zones drawn conformally on the sphere */
  circles?: readonly UniversalGlobeCircle[];
  /** Great-circle tracks / forecast lines drawn conformally on the sphere */
  lines?: readonly UniversalGlobeLine[];
  /** Glowing observation points / markers */
  markers?: readonly UniversalGlobeMarker[];
  /** Active selected/current location highlight (warm amber pulsing pin + label) */
  selectedLocation?: { lat: number; lng: number; label?: string } | null;
  /** Click handler on the globe surface */
  onMapClick?: (lat: number, lng: number) => void;
  /** Click handler on a domain marker */
  onMarkerClick?: (marker: UniversalGlobeMarker) => void;
  /** Optional cursor coordinate reporting for HUD readouts */
  onCursorMove?: (lat: number, lng: number) => void;
  onCursorLeave?: () => void;
  /** Imperative camera/zoom/projection handle */
  onControlsReady?: (controls: UniversalGlobeControls | null) => void;
  /** Optional custom accessible fallback if WebGL is unavailable */
  fallback?: React.ReactNode;
  onWebGLUnavailable?: (reason: string) => void;
  /** Hyperlocal geographic detail profile for this map surface */
  detailProfile?: GeographicDetailProfile;
  /** Enable progressive geographic detail labels/stations/POIs (default true) */
  enableGeographicDetail?: boolean;
  /** Render the compact collapsible Places & Detail control pill */
  showGeographicDetailControl?: boolean;
  ariaLabel?: string;
  className?: string;
  children?: React.ReactNode;
}

const CIRCLES_SOURCE_ID = 'ug-circles-src';
const CIRCLES_FILL_LAYER_ID = 'ug-circles-fill';
const CIRCLES_LINE_LAYER_ID = 'ug-circles-line';
const LINES_SOURCE_ID = 'ug-lines-src';
const LINES_LAYER_ID = 'ug-lines-layer';
const LINES_DASHED_LAYER_ID = 'ug-lines-dashed-layer';
const MARKERS_SOURCE_ID = 'ug-markers-src';
const MARKERS_HALO_LAYER_ID = 'ug-markers-halo';
const MARKERS_CORE_LAYER_ID = 'ug-markers-core';
const MARKERS_LABEL_LAYER_ID = 'ug-markers-label';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function buildCirclesGeoJSON(
  circles: readonly UniversalGlobeCircle[],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: circles
      .filter((c) => isValidLatLng(c.lat, c.lng) && Number.isFinite(c.radiusKm) && c.radiusKm > 0)
      .map((c) => ({
        type: 'Feature',
        id: c.id,
        properties: {
          id: c.id,
          color: c.color,
          fillColor: c.fillColor ?? c.color,
          fillOpacity: c.fillOpacity ?? 0.08,
          strokeWidth: c.strokeWidth ?? 1.6,
          dashed: c.dashed ? 1 : 0,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [buildGeodesicCircleRing(c.lat, c.lng, c.radiusKm, 72)],
        },
      })),
  };
}

function buildLinesGeoJSON(lines: readonly UniversalGlobeLine[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const line of lines) {
    const lngLat = line.points
      .filter(([lat, lng]) => isValidLatLng(lat, lng))
      .map(([lat, lng]): [number, number] => [lng, lat]);
    const segments = splitLineAtAntimeridian(lngLat);
    segments.forEach((seg, idx) => {
      features.push({
        type: 'Feature',
        properties: {
          id: `${line.id}-${idx}`,
          color: line.color,
          width: line.width ?? 2.4,
          dashed: line.dashed ? 1 : 0,
          opacity: line.opacity ?? 0.92,
        },
        geometry: {
          type: 'LineString',
          coordinates: seg,
        },
      });
    });
  }
  return { type: 'FeatureCollection', features };
}

function buildMarkersGeoJSON(
  markers: readonly UniversalGlobeMarker[],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: markers
      .filter((m) => isValidLatLng(m.lat, m.lng))
      .map((m) => ({
        type: 'Feature',
        properties: {
          id: m.id,
          color: m.selected ? '#F97316' : m.color ?? '#3B82F6',
          radius: m.selected ? 7 : m.radius ?? 5,
          label: m.label ?? '',
          subtitle: m.subtitle ?? '',
          selected: m.selected ? 1 : 0,
        },
        geometry: {
          type: 'Point',
          coordinates: [m.lng, m.lat],
        },
      })),
  };
}

function applyRadarPaintFilter(
  map: MapLibreMap,
  mode: UniversalGlobeRadarFilterMode,
): void {
  const layers = [MAUSAM_RADAR_BUFFER_A_LAYER, MAUSAM_RADAR_BUFFER_B_LAYER];
  let contrast = 0;
  let saturation = 0;
  let brightnessMax = 1;
  let hueRotate = 0;

  switch (mode) {
    case 'heavy-plus':
      contrast = 0.55;
      saturation = 0.45;
      brightnessMax = 1;
      break;
    case 'mod-plus':
      contrast = 0.35;
      saturation = 0.3;
      brightnessMax = 1;
      break;
    case 'trace-only':
      contrast = 0.2;
      saturation = 0.2;
      hueRotate = 170;
      break;
    case 'custom':
      contrast = 0.28;
      saturation = 0.25;
      break;
    default:
      break;
  }

  for (const layerId of layers) {
    if (!map.getLayer(layerId)) continue;
    try {
      map.setPaintProperty(layerId, 'raster-contrast', contrast);
      map.setPaintProperty(layerId, 'raster-saturation', saturation);
      map.setPaintProperty(layerId, 'raster-brightness-max', brightnessMax);
      map.setPaintProperty(layerId, 'raster-hue-rotate', hueRotate);
    } catch {
      // Ignore while style reloads
    }
  }
}

export const UniversalGlobe: React.FC<UniversalGlobeProps> = ({
  center,
  zoom,
  cameraNonce,
  projection: controlledProjection,
  onProjectionChange,
  showModeSwitch = true,
  controlsPositionClass = 'top-3 right-3',
  showZoomControls = true,
  showCurrentLocationButton = true,
  locked = false,
  radarTileUrl = null,
  radarTimestamp = null,
  radarOpacity = 0.76,
  radarPlaybackSpeed = 1,
  radarCrossfadeEnabled = true,
  radarVisible = true,
  radarFilterMode = 'all',
  onRadarLoadingChange,
  onRadarError,
  onRadarFrameSynced,
  circles = [],
  lines = [],
  markers = [],
  selectedLocation = null,
  onMapClick,
  onMarkerClick,
  onCursorMove,
  onCursorLeave,
  onControlsReady,
  fallback,
  onWebGLUnavailable,
  detailProfile = 'standard',
  enableGeographicDetail = true,
  showGeographicDetailControl = false,
  ariaLabel = 'Interactive MAUSAM 3D atmospheric globe',
  className = '',
  children,
}) => {
  const [internalProjection, setInternalProjection] = useState<GlobalMapProjection>(
    controlledProjection ?? 'globe',
  );
  const activeProjection = controlledProjection ?? internalProjection;

  const setProjection = (next: GlobalMapProjection) => {
    setInternalProjection(next);
    onProjectionChange?.(next);
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const radarControllerRef = useRef<MapLibreRadarCrossfadeController | null>(null);
  const selectedMarkerRef = useRef<Marker | null>(null);
  const styleStageRef = useRef<0 | 1 | 2>(0);
  const styleReadyRef = useRef(false);
  const lastCenterRef = useRef<[number, number]>(center);
  const lastZoomRef = useRef<number>(zoom);
  const lastCameraNonceRef = useRef<number | string | undefined>(cameraNonce);
  const onMapClickRef = useRef(onMapClick);
  const onMarkerClickRef = useRef(onMarkerClick);
  const onCursorMoveRef = useRef(onCursorMove);
  const onCursorLeaveRef = useRef(onCursorLeave);
  const onRadarLoadingChangeRef = useRef(onRadarLoadingChange);
  const onRadarErrorRef = useRef(onRadarError);
  const onRadarFrameSyncedRef = useRef(onRadarFrameSynced);
  const onControlsReadyRef = useRef(onControlsReady);
  const onProjectionChangeRef = useRef(onProjectionChange);
  const markersRef = useRef(markers);
  const projectionRef = useRef<GlobalMapProjection>(activeProjection);
  const centerPropRef = useRef<[number, number]>(center);
  const zoomPropRef = useRef<number>(zoom);

  onMapClickRef.current = onMapClick;
  onMarkerClickRef.current = onMarkerClick;
  onCursorMoveRef.current = onCursorMove;
  onCursorLeaveRef.current = onCursorLeave;
  onRadarLoadingChangeRef.current = onRadarLoadingChange;
  onRadarErrorRef.current = onRadarError;
  onRadarFrameSyncedRef.current = onRadarFrameSynced;
  onControlsReadyRef.current = onControlsReady;
  onProjectionChangeRef.current = onProjectionChange;
  markersRef.current = markers;
  projectionRef.current = activeProjection;
  centerPropRef.current = center;
  zoomPropRef.current = zoom;

  const [webglFailed, setWebglFailed] = useState<string | null>(null);
  const [styleRevision, setStyleRevision] = useState(0);
  const [hoveredMarker, setHoveredMarker] = useState<UniversalGlobeMarker | null>(null);
  const geoDetailCtrlRef = useRef<GeographicDetailController | null>(null);
  const [geoDetailEnabled, setGeoDetailEnabled] = useState<boolean>(enableGeographicDetail);
  const [geoDetailCategories, setGeoDetailCategories] = useState<GeographicCategoryVisibility>(() =>
    createInitialCategoryVisibility(detailProfile)
  );
  const [inspectedGeoFeature, setInspectedGeoFeature] = useState<GeographicFeature | null>(null);
  const [geoDetailStatus, setGeoDetailStatus] = useState<{
    loading: boolean;
    levelLabel: string;
    featureCount: number;
    warning?: string;
  }>({ loading: false, levelLabel: '', featureCount: 0 });

  const circlesGeo = useMemo(() => buildCirclesGeoJSON(circles), [circles]);
  const linesGeo = useMemo(() => buildLinesGeoJSON(lines), [lines]);
  const markersGeo = useMemo(() => buildMarkersGeoJSON(markers), [markers]);

  const circlesGeoRef = useRef(circlesGeo);
  const linesGeoRef = useRef(linesGeo);
  const markersGeoRef = useRef(markersGeo);
  circlesGeoRef.current = circlesGeo;
  linesGeoRef.current = linesGeo;
  markersGeoRef.current = markersGeo;

  const ensureOverlayLayers = (map: MapLibreMap) => {
    if (!map.getSource(CIRCLES_SOURCE_ID)) {
      map.addSource(CIRCLES_SOURCE_ID, { type: 'geojson', data: circlesGeoRef.current });
      map.addLayer({
        id: CIRCLES_FILL_LAYER_ID,
        type: 'fill',
        source: CIRCLES_SOURCE_ID,
        paint: {
          'fill-color': ['coalesce', ['get', 'fillColor'], '#3B82F6'],
          'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.08],
        },
      });
      map.addLayer({
        id: CIRCLES_LINE_LAYER_ID,
        type: 'line',
        source: CIRCLES_SOURCE_ID,
        paint: {
          'line-color': ['coalesce', ['get', 'color'], '#3B82F6'],
          'line-width': ['coalesce', ['get', 'strokeWidth'], 1.6],
          'line-opacity': 0.85,
          'line-dasharray': [2, 2],
        },
      });
    }

    if (!map.getSource(LINES_SOURCE_ID)) {
      map.addSource(LINES_SOURCE_ID, { type: 'geojson', data: linesGeoRef.current });
      map.addLayer({
        id: LINES_LAYER_ID,
        type: 'line',
        source: LINES_SOURCE_ID,
        filter: ['==', ['get', 'dashed'], 0],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'color'], '#60A5FA'],
          'line-width': ['coalesce', ['get', 'width'], 2.4],
          'line-opacity': ['coalesce', ['get', 'opacity'], 0.92],
        },
      });
      map.addLayer({
        id: LINES_DASHED_LAYER_ID,
        type: 'line',
        source: LINES_SOURCE_ID,
        filter: ['==', ['get', 'dashed'], 1],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'color'], '#F97316'],
          'line-width': ['coalesce', ['get', 'width'], 2],
          'line-opacity': ['coalesce', ['get', 'opacity'], 0.85],
          'line-dasharray': [2, 2],
        },
      });
    }

    if (!map.getSource(MARKERS_SOURCE_ID)) {
      map.addSource(MARKERS_SOURCE_ID, { type: 'geojson', data: markersGeoRef.current });
      map.addLayer({
        id: MARKERS_HALO_LAYER_ID,
        type: 'circle',
        source: MARKERS_SOURCE_ID,
        paint: {
          'circle-radius': ['+', ['coalesce', ['get', 'radius'], 5], 7],
          'circle-color': ['coalesce', ['get', 'color'], '#3B82F6'],
          'circle-opacity': 0.22,
          'circle-blur': 0.65,
        },
      });
      map.addLayer({
        id: MARKERS_CORE_LAYER_ID,
        type: 'circle',
        source: MARKERS_SOURCE_ID,
        paint: {
          'circle-radius': ['coalesce', ['get', 'radius'], 5],
          'circle-color': ['coalesce', ['get', 'color'], '#3B82F6'],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#F8FAFC',
        },
      });
      map.addLayer({
        id: MARKERS_LABEL_LAYER_ID,
        type: 'symbol',
        source: MARKERS_SOURCE_ID,
        filter: ['!=', ['coalesce', ['get', 'label'], ''], ''],
        layout: {
          'text-field': ['get', 'label'],
          'text-font': [...MAP_LABEL_FONT_STACK],
          'text-size': 10.5,
          'text-offset': [0, 1.35],
          'text-anchor': 'top',
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': '#E2E8F0',
          'text-halo-color': 'rgba(5, 8, 17, 0.92)',
          'text-halo-width': 1.4,
        },
      });
    }
  };

  // Initialize MapLibre GL 3D Globe once per mount
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const initLat = isValidLatLng(center[0], center[1]) ? center[0] : 20;
    const initLng = isValidLatLng(center[0], center[1]) ? center[1] : 78;

    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container,
        style: GLOBAL_MAP_STYLE,
        center: [initLng, initLat],
        zoom: Number.isFinite(zoom) ? zoom : 2.6,
        pitch: projectionRef.current === 'globe' ? 12 : 0,
        bearing: projectionRef.current === 'globe' ? -4 : 0,
        minZoom: 0.8,
        maxZoom: GLOBAL_MAP_CAMERA_MAX_ZOOM,
        attributionControl: false,
        canvasContextAttributes: { antialias: true },
        fadeDuration: 150,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'WebGL globe unavailable';
      setWebglFailed(reason);
      onWebGLUnavailable?.(reason);
      return;
    }

    mapRef.current = map;
    installGlobeEaseGuard(map);
    registerMissingStyleImageResolver(map);

    const radarController = createMapLibreRadarCrossfadeController(map);
    radarControllerRef.current = radarController;

    const geoDetailCtrl = attachMapLibreGeographicDetail(map, {
      enabled: geoDetailEnabled,
      profile: detailProfile,
      categories: geoDetailCategories,
      theme: 'dark',
      isGlobeProjection: projectionRef.current === 'globe',
      beforeLayerId: CIRCLES_FILL_LAYER_ID,
      onFeatureSelect: (feat) => {
        setHoveredMarker(null);
        setInspectedGeoFeature(feat);
      },
      onStatusChange: (status) => setGeoDetailStatus(status),
    });
    geoDetailCtrlRef.current = geoDetailCtrl;

    let isNormalizingGlyphs = false;
    const ensureNormalizedGlyphFonts = () => {
      if (isNormalizingGlyphs) return;
      isNormalizingGlyphs = true;
      try {
        fixMapGlyphFonts(map);
      } finally {
        isNormalizingGlyphs = false;
      }
    };

    const handleStyleLoad = () => {
      styleReadyRef.current = true;
      radarController.resetStyleBuffers();
      try {
        if (typeof map.setProjection === 'function') {
          map.setProjection({ type: projectionRef.current });
        }
      } catch {
        // Fallback gracefully if projection API unavailable
      }
      try {
        applyMausamCartographicTheme(map);
        sanitizeWoodPatternLayers(map);
      } catch {
        // Non-fatal style customization guard
      }
      try {
        ensureOverlayLayers(map);
      } catch {
        // Ignore if style interrupted
      }
      // Run glyph font normalization AFTER all overlay layers are added
      try {
        ensureNormalizedGlyphFonts();
      } catch {
        // Ignore transient style errors
      }
      setStyleRevision((r) => r + 1);
    };

    const handleStyleData = () => {
      if (!styleReadyRef.current) return;
      ensureNormalizedGlyphFonts();
    };

    const handleError = (e: any) => {
      const srcId = e?.sourceId;
      const rawMsg = String(e?.error?.message ?? e?.message ?? '');
      const msg = rawMsg.toLowerCase();
      if (msg.includes('/fonts/') || msg.includes('.pbf')) {
        const urlMatch = rawMsg.match(/https?:\/\/[^\s)]+\.pbf/);
        logGlyphDiagnostic({
          styleId: `universal-globe-stage-${styleStageRef.current}`,
          url: urlMatch ? urlMatch[0] : rawMsg,
        });
        return;
      }
      if (
        styleReadyRef.current &&
        (srcId === MAUSAM_RADAR_BUFFER_A_SOURCE || srcId === MAUSAM_RADAR_BUFFER_B_SOURCE)
      ) {
        onRadarLoadingChangeRef.current?.(false);
        onRadarErrorRef.current?.('Unable to fetch radar tile from upstream RainViewer.');
        return;
      }
      if (styleReadyRef.current) return;
      if (msg.includes('webgl')) {
        setWebglFailed(msg);
        onWebGLUnavailable?.(msg);
        return;
      }
      if (styleStageRef.current === 0) {
        styleStageRef.current = 1;
        map.setStyle(GLOBAL_MAP_FALLBACK_STYLE);
      } else if (styleStageRef.current === 1) {
        styleStageRef.current = 2;
        map.setStyle(GLOBAL_RASTER_FALLBACK_STYLE);
      }
    };

    const handleClick = (e: MapMouseEvent) => {
      try {
        if (map.getLayer(MARKERS_CORE_LAYER_ID)) {
          const hits = map.queryRenderedFeatures(e.point, { layers: [MARKERS_CORE_LAYER_ID] });
          if (hits.length > 0) {
            const hitId = String(hits[0].properties?.id ?? '');
            const found = markersRef.current.find((m) => m.id === hitId);
            if (found) {
              setHoveredMarker(found);
              onMarkerClickRef.current?.(found);
              return;
            }
          }
        }
      } catch {
        // Continue to map click callback
      }
      setHoveredMarker(null);
      onMapClickRef.current?.(e.lngLat.lat, e.lngLat.lng);
    };

    const handleMouseMove = (e: MapMouseEvent) => {
      onCursorMoveRef.current?.(e.lngLat.lat, e.lngLat.lng);
    };

    const handleCanvasMouseLeave = () => {
      onCursorLeaveRef.current?.();
    };

    const handleMouseEnter = () => {
      try {
        map.getCanvas().style.cursor = 'pointer';
      } catch {
        // Ignore
      }
    };
    const handleMouseLeave = () => {
      try {
        map.getCanvas().style.cursor = '';
      } catch {
        // Ignore
      }
    };

    map.on('style.load', handleStyleLoad);
    map.on('styledata', handleStyleData);
    map.on('error', handleError);
    map.on('click', handleClick);
    map.on('mousemove', handleMouseMove);
    map.on('mouseout', handleCanvasMouseLeave);
    map.on('mouseenter', MARKERS_CORE_LAYER_ID, handleMouseEnter);
    map.on('mouseleave', MARKERS_CORE_LAYER_ID, handleMouseLeave);

    onControlsReadyRef.current?.({
      zoomIn: () => map.zoomIn({ duration: 250 }),
      zoomOut: () => map.zoomOut({ duration: 250 }),
      resetView: () => {
        const [lat, lng] = centerPropRef.current;
        map.flyTo({
          center: [lng, lat],
          zoom: zoomPropRef.current,
          pitch: projectionRef.current === 'globe' ? 12 : 0,
          bearing: 0,
          duration: 550,
        });
      },
      flyTo: (lat, lng, targetZoom) => {
        if (!isValidLatLng(lat, lng)) return;
        map.flyTo({
          center: [lng, lat],
          zoom: targetZoom ?? map.getZoom(),
          pitch: projectionRef.current === 'globe' ? 12 : 0,
          duration: 650,
          essential: true,
        });
      },
      setProjection: (next) => {
        setInternalProjection(next);
        onProjectionChangeRef.current?.(next);
      },
      getProjection: () => projectionRef.current,
    });

    const stopResize = observeElementResize(container, () => {
      try {
        map.resize();
      } catch {
        // Ignore if disposed
      }
    });

    return () => {
      stopResize();
      onControlsReadyRef.current?.(null);
      map.off('style.load', handleStyleLoad);
      map.off('styledata', handleStyleData);
      map.off('error', handleError);
      map.off('click', handleClick);
      map.off('mousemove', handleMouseMove);
      map.off('mouseout', handleCanvasMouseLeave);
      map.off('mouseenter', MARKERS_CORE_LAYER_ID, handleMouseEnter);
      map.off('mouseleave', MARKERS_CORE_LAYER_ID, handleMouseLeave);
      radarController.dispose();
      radarControllerRef.current = null;
      geoDetailCtrl.destroy();
      geoDetailCtrlRef.current = null;
      selectedMarkerRef.current?.remove();
      selectedMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
  }, []);

  // Sync hyperlocal geographic detail options on state/projection change
  useEffect(() => {
    setGeoDetailEnabled(enableGeographicDetail);
  }, [enableGeographicDetail]);

  useEffect(() => {
    setGeoDetailCategories(createInitialCategoryVisibility(detailProfile));
  }, [detailProfile]);

  useEffect(() => {
    geoDetailCtrlRef.current?.updateOptions({
      enabled: geoDetailEnabled,
      profile: detailProfile,
      categories: geoDetailCategories,
      isGlobeProjection: activeProjection === 'globe',
      beforeLayerId: CIRCLES_FILL_LAYER_ID,
    });
  }, [geoDetailEnabled, detailProfile, geoDetailCategories, activeProjection, styleRevision]);

  // Lock/unlock interaction handlers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const toggle = locked ? 'disable' : 'enable';
      map.dragPan[toggle]();
      map.scrollZoom[toggle]();
      map.boxZoom[toggle]();
      map.doubleClickZoom[toggle]();
      map.keyboard[toggle]();
      map.touchZoomRotate[toggle]();
    } catch {
      // Ignore
    }
  }, [locked]);

  // Switch seamlessly between 3D Globe & Flat Mercator
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    try {
      if (typeof map.setProjection === 'function') {
        map.setProjection({ type: activeProjection });
      }
      safeEaseTo(map, {
        pitch: activeProjection === 'globe' ? 12 : 0,
        bearing: activeProjection === 'globe' ? -4 : 0,
        duration: 420,
        essential: true,
      });
    } catch {
      // Ignore
    }
  }, [activeProjection]);

  // Smooth camera flyTo on controlled center/zoom/nonce change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isValidLatLng(center[0], center[1])) return;
    const nonceChanged = cameraNonce !== undefined && cameraNonce !== lastCameraNonceRef.current;
    const moved =
      Math.abs(center[0] - lastCenterRef.current[0]) > 0.005 ||
      Math.abs(center[1] - lastCenterRef.current[1]) > 0.005 ||
      Math.abs(zoom - lastZoomRef.current) > 0.05;

    if (!nonceChanged && !moved) return;
    lastCenterRef.current = center;
    lastZoomRef.current = zoom;
    lastCameraNonceRef.current = cameraNonce;

    try {
      map.flyTo({
        center: [center[1], center[0]],
        zoom,
        pitch: activeProjection === 'globe' ? 12 : 0,
        duration: 750,
        essential: true,
      });
    } catch {
      // Ignore
    }
  }, [center, zoom, cameraNonce, activeProjection]);

  // Sync geodesic circles, lines & markers incrementally without recreating globe
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const src = map.getSource(CIRCLES_SOURCE_ID) as GeoJSONSource | undefined;
    src?.setData(circlesGeo);
  }, [circlesGeo, styleRevision]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const src = map.getSource(LINES_SOURCE_ID) as GeoJSONSource | undefined;
    src?.setData(linesGeo);
  }, [linesGeo, styleRevision]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const src = map.getSource(MARKERS_SOURCE_ID) as GeoJSONSource | undefined;
    src?.setData(markersGeo);
  }, [markersGeo, styleRevision]);

  // Sync live RainViewer / XYZ Web Mercator radar frames onto the 3D sphere via double-buffered crossfade
  useEffect(() => {
    const controller = radarControllerRef.current;
    const map = mapRef.current;
    if (!controller || !map || !styleReadyRef.current) return;

    const effectiveVisible = Boolean(radarVisible && radarTileUrl && radarFilterMode !== 'none');
    const effectiveOpacity = effectiveVisible ? Math.max(0, Math.min(1, radarOpacity)) : 0;

    if (effectiveVisible) {
      onRadarLoadingChangeRef.current?.(true);
    } else {
      onRadarLoadingChangeRef.current?.(false);
    }

    try {
      controller.syncFrame({
        visible: effectiveVisible,
        tileUrl: radarTileUrl,
        frameTimestamp: radarTimestamp ?? null,
        opacity: effectiveOpacity,
        playbackSpeed: radarPlaybackSpeed,
        reducedMotion: prefersReducedMotion() || !radarCrossfadeEnabled,
        beforeLayerId: map.getLayer(CIRCLES_FILL_LAYER_ID) ? CIRCLES_FILL_LAYER_ID : undefined,
        onFrameSynced: (ts) => {
          onRadarLoadingChangeRef.current?.(false);
          onRadarErrorRef.current?.(null);
          onRadarFrameSyncedRef.current?.(typeof ts === 'number' ? ts : null);
        },
      });
      if (effectiveVisible) {
        applyRadarPaintFilter(map, radarFilterMode);
      }
    } catch (err) {
      onRadarLoadingChangeRef.current?.(false);
      onRadarErrorRef.current?.(
        err instanceof Error ? err.message : 'Unable to render radar tile frame',
      );
    }
  }, [
    radarVisible,
    radarTileUrl,
    radarTimestamp,
    radarOpacity,
    radarPlaybackSpeed,
    radarCrossfadeEnabled,
    radarFilterMode,
    styleRevision,
  ]);

  // Warm amber pulsing selected-location marker matching World Explorer reference
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!selectedLocation || !isValidLatLng(selectedLocation.lat, selectedLocation.lng)) {
      selectedMarkerRef.current?.remove();
      selectedMarkerRef.current = null;
      return;
    }

    if (!selectedMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'mausam-ug-selected-wrap';
      el.style.display = 'flex';
      el.style.flexDirection = 'column';
      el.style.alignItems = 'center';
      el.style.pointerEvents = 'none';
      el.style.transform = 'translateY(-6px)';

      const labelEl = document.createElement('span');
      labelEl.className = 'mausam-ug-selected-label';
      labelEl.style.marginBottom = '6px';
      labelEl.style.padding = '3px 9px';
      labelEl.style.borderRadius = '999px';
      labelEl.style.background = 'rgba(5,8,17,0.92)';
      labelEl.style.border = '1px solid rgba(148,163,184,0.32)';
      labelEl.style.color = '#F8FAFC';
      labelEl.style.fontFamily = "var(--font-sans,'Inter',sans-serif)";
      labelEl.style.fontSize = '11px';
      labelEl.style.fontWeight = '600';
      labelEl.style.whiteSpace = 'nowrap';
      labelEl.style.boxShadow = '0 6px 18px rgba(0,0,0,0.45)';
      labelEl.style.display = 'none';

      const dotEl = document.createElement('span');
      dotEl.className = 'mausam-map-selected-pulse';
      dotEl.style.width = '14px';
      dotEl.style.height = '14px';
      dotEl.style.borderRadius = '999px';
      dotEl.style.background = '#FBBF24';
      dotEl.style.border = '2.5px solid #F97316';
      dotEl.style.boxShadow = '0 0 14px rgba(249,115,22,0.85)';

      el.appendChild(labelEl);
      el.appendChild(dotEl);

      selectedMarkerRef.current = new Marker({ element: el, anchor: 'bottom' })
        .setLngLat([selectedLocation.lng, selectedLocation.lat])
        .addTo(map);
    } else {
      selectedMarkerRef.current.setLngLat([selectedLocation.lng, selectedLocation.lat]);
    }

    const labelEl = selectedMarkerRef.current
      .getElement()
      .querySelector<HTMLSpanElement>('.mausam-ug-selected-label');
    if (labelEl) {
      if (selectedLocation.label) {
        labelEl.textContent = selectedLocation.label;
        labelEl.style.display = 'inline-block';
      } else {
        labelEl.style.display = 'none';
      }
    }
  }, [selectedLocation]);

  if (webglFailed) {
    if (fallback) return <>{fallback}</>;
    return (
      <div
        role="alert"
        className={`mausam-map-surface flex flex-col items-center justify-center gap-2 p-6 text-center bg-[#050811] text-[#A6B0C3] rounded-xl border border-[#94A3B8]/20 ${className}`}
      >
        <Globe2 className="w-6 h-6 text-[#60A5FA]" aria-hidden="true" />
        <p className="text-sm font-semibold text-[#F8FAFC]">3D WebGL globe unavailable</p>
        <p className="text-xs max-w-sm">{webglFailed}</p>
      </div>
    );
  }

  return (
    <div
      className={`mausam-map-surface relative w-full h-full overflow-hidden bg-[#050811] ${className}`.trim()}
      data-globe-projection={activeProjection}
      aria-label={ariaLabel}
    >
      <div ref={containerRef} className="w-full h-full" />

      {/* Top-Right Compact Controls: Globe / Flat Map Toggle + Current Location + Zoom */}
      {(showModeSwitch || showZoomControls || showCurrentLocationButton) && (
        <div
          className={`pointer-events-none absolute ${controlsPositionClass} z-20 flex flex-col items-end gap-2`}
        >
          {showModeSwitch && (
            <div
              role="group"
              aria-label="Map projection mode"
              className="pointer-events-auto mausam-map-mode-switch"
            >
              <button
                type="button"
                data-active={activeProjection === 'globe' ? 'true' : 'false'}
                aria-pressed={activeProjection === 'globe'}
                onClick={() => setProjection('globe')}
                className="mausam-map-mode-btn"
              >
                <Globe2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Globe</span>
              </button>
              <button
                type="button"
                data-active={activeProjection === 'mercator' ? 'true' : 'false'}
                aria-pressed={activeProjection === 'mercator'}
                onClick={() => setProjection('mercator')}
                className="mausam-map-mode-btn"
              >
                <MapIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Flat Map</span>
              </button>
            </div>
          )}

          {showCurrentLocationButton && (
            <CurrentLocationButton
              onLocated={(loc) => {
                if (!isValidLatLng(loc.lat, loc.lng)) return;
                const acc = typeof loc.accuracyMeters === 'number' ? loc.accuracyMeters : 0;
                const targetZoom = acc > 5000 ? 7.5 : acc > 1000 ? 9.5 : acc > 100 ? 11 : 12;
                mapRef.current?.flyTo({
                  center: [loc.lng, loc.lat],
                  zoom: Math.max(targetZoom, Math.min(mapRef.current.getZoom(), 12)),
                  pitch: activeProjection === 'globe' ? 12 : 0,
                  duration: prefersReducedMotion() ? 0 : 700,
                  essential: true,
                });
              }}
            />
          )}

          {showZoomControls && (
            <div className="pointer-events-auto flex flex-col rounded-xl overflow-hidden mausam-map-chrome">
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
                className="w-9 h-9 flex items-center justify-center text-[#F8FAFC] hover:bg-[#1E293B]/80 hover:text-[#60A5FA] transition-colors cursor-pointer border-b border-[#94A3B8]/18"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
                className="w-9 h-9 flex items-center justify-center text-[#F8FAFC] hover:bg-[#1E293B]/80 hover:text-[#60A5FA] transition-colors cursor-pointer border-b border-[#94A3B8]/18"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Recenter map"
                onClick={() =>
                  mapRef.current?.flyTo({
                    center: [center[1], center[0]],
                    zoom,
                    pitch: activeProjection === 'globe' ? 12 : 0,
                    bearing: 0,
                    duration: prefersReducedMotion() ? 0 : 550,
                  })
                }
                className="w-9 h-9 flex items-center justify-center text-[#A6B0C3] hover:bg-[#1E293B]/80 hover:text-[#60A5FA] transition-colors cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Selected Marker Info Popover (Safe structured JSX — zero HTML injection) */}
      {hoveredMarker && (
        <div
          role="dialog"
          aria-label={hoveredMarker.label || 'Marker details'}
          className="absolute bottom-14 right-3 z-30 max-w-[272px] rounded-xl p-3 mausam-map-chrome text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold text-[#F8FAFC] truncate">
                {hoveredMarker.label || 'Observation Point'}
              </div>
              {hoveredMarker.subtitle && (
                <div className="text-[11px] text-[#A6B0C3] mt-0.5">
                  {hoveredMarker.subtitle}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setHoveredMarker(null)}
              aria-label="Dismiss marker details"
              className="text-[#94A3B8] hover:text-[#F8FAFC] text-xs px-1 cursor-pointer leading-none"
            >
              ×
            </button>
          </div>
          {hoveredMarker.details && hoveredMarker.details.length > 0 && (
            <dl className="mt-2 pt-2 border-t border-[#94A3B8]/16 space-y-1 text-[11px] mausam-map-mono">
              {hoveredMarker.details.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3">
                  <dt className="text-[#94A3B8]">{row.label}</dt>
                  <dd className="text-[#F8FAFC] font-medium text-right">{row.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {hoveredMarker.note && (
            <p className="mt-2 pt-1.5 border-t border-[#94A3B8]/14 text-[10px] text-[#94A3B8] leading-relaxed">
              {hoveredMarker.note}
            </p>
          )}
        </div>
      )}

      {showGeographicDetailControl && (
        <div className="pointer-events-auto absolute bottom-3 left-3 z-20">
          <GeographicDetailControl
            enabled={geoDetailEnabled}
            onToggleEnabled={setGeoDetailEnabled}
            categories={geoDetailCategories}
            onToggleCategory={(id: GeographicCategoryId) =>
              setGeoDetailCategories((prev) => ({ ...prev, [id]: !prev[id] }))
            }
            levelLabel={geoDetailStatus.levelLabel}
            featureCount={geoDetailStatus.featureCount}
            loading={geoDetailStatus.loading}
          />
        </div>
      )}

      {inspectedGeoFeature && (
        <div className="pointer-events-auto absolute bottom-14 right-3 z-30">
          <GeographicFeatureInspector
            feature={inspectedGeoFeature}
            onClose={() => setInspectedGeoFeature(null)}
            coverageNote={geoDetailStatus.warning}
          />
        </div>
      )}

      {children}
    </div>
  );
};
