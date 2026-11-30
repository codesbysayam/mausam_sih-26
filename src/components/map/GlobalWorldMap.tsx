// ====================================================================
// MAUSAM - Global World Map (MapLibre GL JS + OpenFreeMap Vector Tiles)
// Planet-wide 3D Globe & Flat Mercator interactive weather engine preserving
// MAUSAM's exact dark charcoal, muted champagne-gold, atmospheric aesthetic,
// global animated white wind streamlines, RainViewer global radar loop,
// normalized Noto Sans Regular glyphs, debounced viewport sync, and
// resilient error isolation so optional weather feeds never break the map.
// ====================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapLibreMap,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type MapMouseEvent,
  type GeoJSONSource,
  type LayerSpecification,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

if (typeof window !== 'undefined' && typeof maplibreWorkerUrl === 'string' && maplibreWorkerUrl) {
  setWorkerUrl(maplibreWorkerUrl);
}

import {
  computeInitialGlobeZoom,
  GLOBAL_MAJOR_ANCHORS,
  GLOBAL_MAP_CONFIG,
  GLOBAL_MAP_FALLBACK_STYLE,
  GLOBAL_MAP_STYLE,
  GLOBAL_RASTER_FALLBACK_STYLE,
  type GlobalMapProjection,
  type WorldRegionKey,
} from '../../config/globalMapConfig';
import {
  applyMausamCartographicTheme,
  flyToCoordinates,
  flyToRegion,
  resetGlobalView,
  switchMapProjection,
  syncGlobalRadarLayer,
} from '../../utils/globalMapCamera';
import { fixMapGlyphFonts, MAUSAM_MAP_FONT } from '../../utils/map/fixGlyphFonts';
import { registerMissingStyleImageResolver } from '../../utils/map/missingStyleImageResolver';
import { observeElementResize } from '../../utils/map/throttledResizeObserver';
import {
  classifyMapError,
  formatMapErrorMessage,
} from '../../services/map/mapErrorClassifier';
import { attachViewportWeatherSync } from '../../services/map/viewportWeatherSync';
import {
  fetchGlobalAtmosphericField,
  normalizeLongitude,
  sampleGlobalWindField,
  type GlobalAtmosphericField,
} from '../../services/globalWindService';
import { reverseGeocodeGlobalPoint } from '../../services/globalGeocodingService';
import {
  reverseGeocodeMapLocation,
  type ResolvedMapPlace,
} from '../../services/map/reverseGeocodeService';
import {
  extractClickedFeatureInfo,
  installGlobalGeographicLabels,
} from './layers/installGlobalGeographicLabels';
import type { LocationRecord } from '../../types';
import type { WeatherDataBundle } from '../../services/weatherService';
import type { RadarApiResponse } from '../../services/radarService';
import type {
  InspectedSpatialFeature,
  SpatialLayerId,
} from '../../context/ExperienceContext';
import { AlertTriangle, Compass, Globe2, Loader2, Map as MapIcon, RefreshCw } from 'lucide-react';

export interface GlobalWorldMapProps {
  selectedLocation: LocationRecord;
  weatherBundle: WeatherDataBundle;
  radarData?: RadarApiResponse | null;
  activeLayer: SpatialLayerId;
  projection: GlobalMapProjection;
  onProjectionChange?: (projection: GlobalMapProjection) => void;
  timelineIndex: number;
  playbackSpeed: 0.5 | 1 | 1.5 | 2;
  reducedMotion: boolean;
  windFlowPaused: boolean;
  cameraFlyTarget: { lat: number; lng: number; zoom?: number; distance?: number; nonce: number } | null;
  regionFlyTarget?: { region: WorldRegionKey; nonce: number } | null;
  onSelectLocation: (loc: LocationRecord) => void;
  onSelectFeature: (feature: InspectedSpatialFeature) => void;
  onWebGLUnavailable?: (reason: string) => void;
  embedded?: boolean;
}

interface WindParticle {
  lng: number;
  lat: number;
  age: number;
  maxAge: number;
}

const DEG_TO_RAD = Math.PI / 180;

/**
 * Checks whether a geographic coordinate lies on the camera-facing hemisphere
 * of the 3D globe so back-side particles never bleed across the limb.
 */
function isPointOnFrontHemisphere(
  lng: number,
  lat: number,
  centerLng: number,
  centerLat: number
): boolean {
  const lat1 = lat * DEG_TO_RAD;
  const lat2 = centerLat * DEG_TO_RAD;
  const dLng = (lng - centerLng) * DEG_TO_RAD;
  const cosAngle =
    Math.sin(lat1) * Math.sin(lat2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return cosAngle > 0.04;
}

function buildGlobalAnchorGeoJSON(selectedLocation: LocationRecord): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = GLOBAL_MAJOR_ANCHORS.map((anchor) => ({
    type: 'Feature',
    properties: {
      id: anchor.id,
      city: anchor.city,
      country: anchor.country || anchor.state,
      continent: anchor.continent,
      iso2: anchor.iso2,
      displayName: anchor.displayName,
      isSelected:
        Math.abs(anchor.lat - selectedLocation.lat) < 0.25 &&
        Math.abs(anchor.lng - selectedLocation.lng) < 0.25,
    },
    geometry: {
      type: 'Point',
      coordinates: [anchor.lng, anchor.lat],
    },
  }));

  // Also include the currently selected location if it is not already in GLOBAL_MAJOR_ANCHORS
  const alreadyPresent = features.some((f) => Boolean(f.properties?.isSelected));
  if (!alreadyPresent && Number.isFinite(selectedLocation.lat) && Number.isFinite(selectedLocation.lng)) {
    features.push({
      type: 'Feature',
      properties: {
        id: selectedLocation.id,
        city: selectedLocation.city || selectedLocation.name || 'Selected',
        country: selectedLocation.country || selectedLocation.state || 'Global',
        continent: 'Selected',
        iso2: '',
        displayName: selectedLocation.displayName || selectedLocation.name || 'Selected Location',
        isSelected: true,
      },
      geometry: {
        type: 'Point',
        coordinates: [selectedLocation.lng, selectedLocation.lat],
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

function buildAtmosphericGridGeoJSON(
  field: GlobalAtmosphericField | null
): GeoJSON.FeatureCollection {
  if (!field || field.status !== 'LIVE') {
    return { type: 'FeatureCollection', features: [] };
  }

  return {
    type: 'FeatureCollection',
    features: field.samples.map((s, idx) => ({
      type: 'Feature',
      properties: {
        id: `grid-${idx}`,
        temp: s.temperatureC ?? 20,
        wind: s.windSpeedKmh,
        rain: s.rainMm ?? 0,
        cloud: s.cloudCoverPct ?? 0,
      },
      geometry: {
        type: 'Point',
        coordinates: [s.lng, s.lat],
      },
    })),
  };
}

export const GlobalWorldMap: React.FC<GlobalWorldMapProps> = ({
  selectedLocation,
  radarData,
  activeLayer,
  projection,
  onProjectionChange,
  timelineIndex,
  playbackSpeed,
  reducedMotion,
  windFlowPaused,
  cameraFlyTarget,
  regionFlyTarget,
  onSelectLocation,
  onSelectFeature,
  onWebGLUnavailable,
  embedded = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const windCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleStageRef = useRef<0 | 1 | 2>(0); // 0 = OpenFreeMap dark, 1 = OpenFreeMap fiord, 2 = Carto global raster
  const styleLoadedOnceRef = useRef<boolean>(false);
  const prevProjectionRef = useRef<GlobalMapProjection>(projection);
  const projectionRef = useRef<GlobalMapProjection>(projection);
  const windFieldRef = useRef<GlobalAtmosphericField | null>(null);
  const activeLayerRef = useRef<SpatialLayerId>(activeLayer);
  const windPausedRef = useRef<boolean>(windFlowPaused);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const speedRef = useRef<number>(playbackSpeed);
  const selectedLocRef = useRef<LocationRecord>(selectedLocation);
  const onSelectLocRef = useRef(onSelectLocation);
  const onSelectFeatureRef = useRef(onSelectFeature);
  const resizeWindCanvasRef = useRef<(() => void) | null>(null);
  const syncWindLoopRef = useRef<(() => void) | null>(null);
  const lastRadarTileUrlRef = useRef<string | null>(null);
  const lastAppliedGridFieldRef = useRef<GlobalAtmosphericField | null>(null);
  const lastAppliedGridStyleRevRef = useRef<number>(-1);
  const geocodeControllerRef = useRef<AbortController | null>(null);
  const geocodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastGeocodedCenterRef = useRef<{ lat: number; lng: number } | null>(null);

  activeLayerRef.current = activeLayer;
  projectionRef.current = projection;
  windPausedRef.current = windFlowPaused;
  reducedMotionRef.current = reducedMotion;
  speedRef.current = playbackSpeed;
  selectedLocRef.current = selectedLocation;
  onSelectLocRef.current = onSelectLocation;
  onSelectFeatureRef.current = onSelectFeature;

  const [isStyleLoading, setIsStyleLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);
  const [overlayNotice, setOverlayNotice] = useState<string | null>(null);
  const [styleProviderLabel, setStyleProviderLabel] = useState<string>('OpenFreeMap Dark Vector');
  const [globalField, setGlobalField] = useState<GlobalAtmosphericField | null>(null);
  const [styleRevision, setStyleRevision] = useState(0);
  const [resolvedMapPlace, setResolvedMapPlace] = useState<ResolvedMapPlace | null>(null);
  const [cameraZoom, setCameraZoom] = useState<number>(GLOBAL_MAP_CONFIG.zoom ?? 2.1);

  // Resolve active RainViewer global radar frame synced to ForecastTimeline
  const activeRadarFrame = useMemo(() => {
    if (!radarData?.host) return null;
    const past = Array.isArray(radarData.pastFrames) ? radarData.pastFrames : [];
    const nowcast = Array.isArray(radarData.nowcastFrames) ? radarData.nowcastFrames : [];
    const combined = [
      ...past.map((frame) => ({ frame, kind: 'OBSERVED' as const })),
      ...nowcast.map((frame) => ({ frame, kind: 'NOWCAST' as const })),
    ];
    if (combined.length === 0) return null;
    const safeIdx = Math.max(0, Math.min(timelineIndex, combined.length - 1));
    return combined[safeIdx];
  }, [radarData, timelineIndex]);

  const activeRadarTileUrl = useMemo(() => {
    if (!radarData?.host || !activeRadarFrame?.frame?.path) return null;
    return `${radarData.host}${activeRadarFrame.frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
  }, [radarData, activeRadarFrame]);

  // Attach MAUSAM custom overlays (global anchors, thermal/cloud grid) & normalize glyph fonts
  const attachMausamOverlayLayers = useCallback((map: MapLibreMap) => {
    applyMausamCartographicTheme(map);

    // 1. Global Atmospheric Grid (Temperature / Cloud / Rain surface veil)
    if (!map.getSource('mausam-global-grid')) {
      map.addSource('mausam-global-grid', {
        type: 'geojson',
        data: buildAtmosphericGridGeoJSON(windFieldRef.current),
      });
    }

    if (!map.getLayer('mausam-thermal-glow')) {
      map.addLayer({
        id: 'mausam-thermal-glow',
        type: 'circle',
        source: 'mausam-global-grid',
        layout: { visibility: 'none' },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 0.8, 34, 3, 62, 6, 90],
          'circle-blur': 0.92,
          'circle-opacity': 0.36,
          'circle-color': [
            'interpolate',
            ['linear'],
            ['get', 'temp'],
            -15,
            '#6086B8',
            5,
            '#78AEB6',
            20,
            '#89977B',
            30,
            '#E6B96B',
            40,
            '#E27B55',
          ],
        },
      });
    }

    if (!map.getLayer('mausam-cloud-veil')) {
      map.addLayer({
        id: 'mausam-cloud-veil',
        type: 'circle',
        source: 'mausam-global-grid',
        layout: { visibility: 'none' },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 0.8, 38, 3, 72, 6, 110],
          'circle-blur': 0.95,
          'circle-opacity': [
            'interpolate',
            ['linear'],
            ['get', 'cloud'],
            0,
            0.0,
            50,
            0.22,
            100,
            0.46,
          ],
          'circle-color': '#DFE4E2',
        },
      });
    }

    // 2. Global Gold Observatory Anchors & Selected Location Beacon
    if (!map.getSource('mausam-global-anchors')) {
      map.addSource('mausam-global-anchors', {
        type: 'geojson',
        data: buildGlobalAnchorGeoJSON(selectedLocRef.current),
      });
    }

    if (!map.getLayer('mausam-anchor-halo')) {
      map.addLayer({
        id: 'mausam-anchor-halo',
        type: 'circle',
        source: 'mausam-global-anchors',
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            1.5,
            ['case', ['boolean', ['get', 'isSelected'], false], 12.5, 4.8],
            4,
            ['case', ['boolean', ['get', 'isSelected'], false], 14, 7.2],
            7,
            ['case', ['boolean', ['get', 'isSelected'], false], 15.5, 8.5],
          ],
          'circle-color': '#E6B96B',
          'circle-opacity': [
            'case',
            ['boolean', ['get', 'isSelected'], false],
            0.28,
            0.12,
          ],
          'circle-stroke-width': [
            'case',
            ['boolean', ['get', 'isSelected'], false],
            1.5,
            0,
          ],
          'circle-stroke-color': '#E6B96B',
        },
      });
    }

    if (!map.getLayer('mausam-anchor-dots')) {
      map.addLayer({
        id: 'mausam-anchor-dots',
        type: 'circle',
        source: 'mausam-global-anchors',
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            1.5,
            ['case', ['boolean', ['get', 'isSelected'], false], 5.2, 2.6],
            4,
            ['case', ['boolean', ['get', 'isSelected'], false], 5.6, 3.8],
            7,
            ['case', ['boolean', ['get', 'isSelected'], false], 6.0, 4.6],
          ],
          'circle-color': [
            'case',
            ['boolean', ['get', 'isSelected'], false],
            '#F5D89E',
            '#C5A46D',
          ],
          'circle-stroke-width': 1.25,
          'circle-stroke-color': '#15191A',
        },
      });
    }

    // Helper to register any custom MAUSAM layer and immediately normalize text glyphs
    const addMausamMapLayer = (layer: LayerSpecification) => {
      if (!map.getLayer(layer.id)) {
        map.addLayer(layer);
      }
      if (layer.type === 'symbol') {
        fixMapGlyphFonts(map);
      }
    };

    // Curated observatory beacon labels:
    // - Unselected hub labels only appear at regional overview zooms (3.4–6.5)
    //   so native OpenFreeMap vector city/town labels never render duplicates.
    // - Selected beacon stays clearly visible across all zoom levels.
    addMausamMapLayer({
      id: 'mausam-anchor-labels',
      type: 'symbol',
      source: 'mausam-global-anchors',
      minzoom: 3.4,
      maxzoom: 6.5,
      filter: ['!', ['boolean', ['get', 'isSelected'], false]],
      layout: {
        'text-field': ['get', 'city'],
        'text-font': [...MAUSAM_MAP_FONT],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3.4, 10, 6, 11.5],
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-padding': 8,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-optional': true,
      },
      paint: {
        'text-color': '#D4CFC0',
        'text-halo-color': 'rgba(15, 18, 18, 0.92)',
        'text-halo-width': 1.3,
      },
    });

    addMausamMapLayer({
      id: 'mausam-selected-anchor-label',
      type: 'symbol',
      source: 'mausam-global-anchors',
      minzoom: 1.5,
      filter: ['boolean', ['get', 'isSelected'], false],
      layout: {
        'text-field': ['get', 'city'],
        'text-font': [...MAUSAM_MAP_FONT],
        'text-size': ['interpolate', ['linear'], ['zoom'], 1.5, 10.5, 6, 12.5, 14, 13.5],
        'text-offset': [0, 1.2],
        'text-anchor': 'top',
        'text-padding': 6,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-optional': true,
      },
      paint: {
        'text-color': '#F5D89E',
        'text-halo-color': 'rgba(15, 18, 18, 0.95)',
        'text-halo-width': 1.5,
      },
    });

    // Guarantee every text-bearing layer uses Noto Sans Regular (eliminates 404 glyph requests)
    fixMapGlyphFonts(map);
  }, []);

  // Debounced current-map-centre reverse geocoding (runs strictly on moveend after camera settles)
  const resolveCurrentMapLocation = useCallback((map: MapLibreMap) => {
    setCameraZoom(Math.round(map.getZoom() * 10) / 10);

    if (geocodeTimerRef.current) {
      clearTimeout(geocodeTimerRef.current);
    }

    geocodeTimerRef.current = setTimeout(async () => {
      const center = map.getCenter();
      const lat = Math.max(-85, Math.min(85, center.lat));
      const lng = normalizeLongitude(center.lng);

      // Skip redundant lookup when camera moved less than ~100m
      const prev = lastGeocodedCenterRef.current;
      if (prev && Math.abs(prev.lat - lat) < 0.001 && Math.abs(prev.lng - lng) < 0.001) {
        return;
      }

      // At planetary overview zoom (<3.2), show clean global context without unnecessary reverse calls
      if (map.getZoom() < 3.2) {
        setResolvedMapPlace(null);
        lastGeocodedCenterRef.current = null;
        return;
      }

      geocodeControllerRef.current?.abort();
      const controller = new AbortController();
      geocodeControllerRef.current = controller;

      try {
        const place = await reverseGeocodeMapLocation(lat, lng, controller.signal);
        if (!place || controller.signal.aborted) return;
        lastGeocodedCenterRef.current = { lat, lng };
        setResolvedMapPlace(place);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
      }
    }, 650);
  }, []);

  // Initialize MapLibre GL JS once (strict single-mount, full cleanup)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const initialZoom =
      projectionRef.current === 'globe'
        ? computeInitialGlobeZoom(container.clientWidth, container.clientHeight)
        : 1.5;

    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container,
        style: GLOBAL_MAP_STYLE,
        ...GLOBAL_MAP_CONFIG,
        zoom: initialZoom,
        pitch: projectionRef.current === 'mercator' ? 0 : GLOBAL_MAP_CONFIG.pitch,
        bearing: projectionRef.current === 'mercator' ? 0 : GLOBAL_MAP_CONFIG.bearing,
        attributionControl: false,
      });
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'WebGL context unavailable for global vector map.';
      setMapError(reason);
      setIsStyleLoading(false);
      onWebGLUnavailable?.(reason);
      return;
    }

    mapRef.current = map;
    styleLoadedOnceRef.current = false;

    // Immediately register local gold-halo fallback sprite resolver for missing 'circle-11' icons
    const unregisterMissingImageResolver = registerMissingStyleImageResolver(map);

    map.addControl(
      new NavigationControl({ visualizePitch: true, showCompass: true }),
      'bottom-right'
    );
    map.addControl(
      new ScaleControl({ maxWidth: 110, unit: 'metric' }),
      'bottom-left'
    );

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
      styleLoadedOnceRef.current = true;
      lastRadarTileUrlRef.current = null;
      lastAppliedGridStyleRevRef.current = -1;
      ensureNormalizedGlyphFonts();
      try {
        if (typeof map.setProjection === 'function') {
          map.setProjection({ type: projectionRef.current });
        }
      } catch {
        // Fallback smoothly if projection switch is unsupported
      }
      attachMausamOverlayLayers(map);
      installGlobalGeographicLabels(map);
      ensureNormalizedGlyphFonts();
      setIsStyleLoading(false);
      setMapError(null);
      setStyleRevision((r) => r + 1);
    };

    const handleStyleData = () => {
      if (!styleLoadedOnceRef.current) return;
      ensureNormalizedGlyphFonts();
    };

    const handleError = (ev: {
      error?: { message?: string; status?: number };
      message?: string;
      status?: number;
      sourceId?: string;
    }) => {
      const msg = String(ev?.error?.message || ev?.message || '');
      const status = ev?.error?.status ?? ev?.status;
      const sourceId = String(ev?.sourceId || '');
      const normalized = msg.toLowerCase();
      const category = classifyMapError(status, msg);

      // Optional weather overlay errors (e.g., RainViewer radar tiles) must NEVER affect the basemap
      if (sourceId.includes('radar') || normalized.includes('rainviewer')) {
        setOverlayNotice(formatMapErrorMessage(category, 'Radar overlay'));
        return;
      }

      // Ignore glyph range misses or individual tile 404s once the basemap style is running
      if (normalized.includes('/fonts/') || normalized.includes('.pbf')) {
        return;
      }

      if (styleLoadedOnceRef.current) {
        // Never reload or break a healthy basemap during zoom/pan due to transient tile misses
        return;
      }

      // Only cascade basemap style fallback on initial style bootstrap network/5xx failures
      const isBootstrapStyleFailure =
        category === 'network' ||
        category === 'provider' ||
        normalized.includes('styles/');

      if (!isBootstrapStyleFailure) {
        return;
      }

      if (styleStageRef.current === 0) {
        styleStageRef.current = 1;
        setStyleProviderLabel('OpenFreeMap Fiord Vector');
        map.setStyle(GLOBAL_MAP_FALLBACK_STYLE);
      } else if (styleStageRef.current === 1) {
        styleStageRef.current = 2;
        setStyleProviderLabel('CARTO Global Dark Raster Fallback');
        map.setStyle(GLOBAL_RASTER_FALLBACK_STYLE);
      } else {
        setIsStyleLoading(false);
        setMapError(formatMapErrorMessage(category, 'Global basemap'));
      }
    };

    // Debounced, abort-safe viewport sync: refreshes cached global atmospheric field
    // only after camera movement settles (`moveend`), never per wheel/zoom tick
    const detachViewportSync = attachViewportWeatherSync<GlobalAtmosphericField>(map, {
      debounceMs: 750,
      cacheTtlMs: 60_000,
      fetcher: async (_viewport, signal) => fetchGlobalAtmosphericField(false, signal),
      onData: (field) => {
        if (field.status === 'LIVE' || !windFieldRef.current) {
          windFieldRef.current = field;
          setGlobalField(field);
        }
        if (field.status === 'LIVE') {
          setOverlayNotice(null);
        }
      },
      onError: (_err, category) => {
        setOverlayNotice(formatMapErrorMessage(category, 'Wind & surface grid'));
      },
    });

    // Interactive click handler: select anchor beacon OR click any country/point on Earth
    const handleClick = async (e: MapMouseEvent) => {
      const clickedAnchors = map.getLayer('mausam-anchor-dots')
        ? map.queryRenderedFeatures(e.point, { layers: ['mausam-anchor-dots'] })
        : [];

      if (clickedAnchors.length > 0) {
        const props = clickedAnchors[0].properties || {};
        const anchor = GLOBAL_MAJOR_ANCHORS.find((a) => a.id === props.id);
        if (anchor) {
          onSelectLocRef.current(anchor);
          flyToCoordinates(
            map,
            anchor.lng,
            anchor.lat,
            Math.max(map.getZoom(), 4.6),
            projectionRef.current
          );
          const windSample = sampleGlobalWindField(windFieldRef.current, anchor.lng, anchor.lat);
          onSelectFeatureRef.current({
            kind: 'location',
            id: anchor.id,
            title: anchor.city,
            subtitle: `${anchor.country || anchor.state} · ${anchor.continent}`,
            lat: anchor.lat,
            lng: anchor.lng,
            stateName: anchor.country || anchor.state,
            source: 'Open-Meteo Global Model Grid',
            metrics: [
              { label: 'Country', value: anchor.country || anchor.state },
              { label: 'Continent', value: anchor.continent },
              {
                label: 'Wind (10m)',
                value: windSample ? `${Math.round(windSample.speedKmh)} km/h` : 'Syncing…',
              },
              { label: 'ISO Code', value: anchor.iso2 },
            ],
          });
          return;
        }
      }

      // Inspect rendered vector features under cursor to identify specific POI, landmark, road, waterbody, or place
      let clickedVectorFeature = null;
      let hintName = '';
      try {
        const features = map.queryRenderedFeatures(e.point);
        clickedVectorFeature = extractClickedFeatureInfo(features);
        if (clickedVectorFeature) {
          hintName = clickedVectorFeature.name;
        } else {
          for (const f of features) {
            const p = f.properties || {};
            const candidate =
              p['name:en'] || p.name_en || p.name || p.country || p.admin || '';
            if (typeof candidate === 'string' && candidate.trim().length > 1) {
              hintName = candidate.trim();
              break;
            }
          }
        }
      } catch {
        // Ignore query failures on fallback raster styles
      }

      const lat = Math.max(-85, Math.min(85, e.lngLat.lat));
      const lng = normalizeLongitude(e.lngLat.lng);
      const coordLabel = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(2)}°${lng >= 0 ? 'E' : 'W'}`;

      const [geoPlace, fallbackLocation] = await Promise.all([
        reverseGeocodeMapLocation(lat, lng).catch(() => null),
        reverseGeocodeGlobalPoint(lat, lng, hintName),
      ]);

      const primaryTitle = clickedVectorFeature?.name || geoPlace?.name || fallbackLocation.city;
      const locality = geoPlace?.locality || (fallbackLocation.city !== primaryTitle ? fallbackLocation.city : undefined);
      const district = geoPlace?.district || (fallbackLocation.district !== primaryTitle ? fallbackLocation.district : undefined);
      const stateRegion = geoPlace?.state || fallbackLocation.state;
      const countryName = geoPlace?.country || fallbackLocation.country || stateRegion;
      const featureCategory =
        clickedVectorFeature?.category ||
        geoPlace?.category ||
        (geoPlace?.dataAvailability === 'NEAREST_FEATURE'
          ? 'Ocean / Remote Terrain'
          : 'Geographic Location');
      const dataAvailabilityLabel =
        clickedVectorFeature
          ? 'Verified Vector Feature'
          : geoPlace?.dataAvailability === 'NEAREST_FEATURE'
          ? 'Nearest Named Feature'
          : geoPlace?.dataAvailability === 'COORDINATES_ONLY'
          ? 'Coordinates Only'
          : 'Reverse Geocoded';

      const selectedRecord: LocationRecord = {
        ...fallbackLocation,
        city: primaryTitle,
        district: district || fallbackLocation.district,
        state: stateRegion || fallbackLocation.state,
        country: countryName || fallbackLocation.country,
        name: geoPlace?.displayName || fallbackLocation.name,
        displayName:
          clickedVectorFeature && geoPlace?.displayName && !geoPlace.displayName.toLowerCase().includes(clickedVectorFeature.name.toLowerCase())
            ? `${clickedVectorFeature.name}, ${geoPlace.displayName}`
            : geoPlace?.displayName || fallbackLocation.displayName,
        category: featureCategory,
      };

      onSelectLocRef.current(selectedRecord);
      if (geoPlace) {
        setResolvedMapPlace(geoPlace);
      }

      const windSample = sampleGlobalWindField(windFieldRef.current, lng, lat);
      const hierarchySubtitle = [
        locality && locality.toLowerCase() !== primaryTitle.toLowerCase() ? locality : '',
        district && district.toLowerCase() !== primaryTitle.toLowerCase() && district.toLowerCase() !== (locality || '').toLowerCase()
          ? district
          : '',
        stateRegion && stateRegion.toLowerCase() !== primaryTitle.toLowerCase() ? stateRegion : '',
        countryName && countryName.toLowerCase() !== primaryTitle.toLowerCase() && countryName.toLowerCase() !== (stateRegion || '').toLowerCase()
          ? countryName
          : '',
      ]
        .filter(Boolean)
        .join(', ');

      const detailMetrics: Array<{ label: string; value: string }> = [
        { label: 'Category', value: clickedVectorFeature?.iata ? `${featureCategory} (${clickedVectorFeature.iata})` : featureCategory },
        {
          label: 'District / Region',
          value: [district, stateRegion].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i).join(', ') || countryName || 'International',
        },
        { label: 'Country', value: countryName || 'International Waters' },
        { label: 'Coordinates', value: coordLabel },
        {
          label: 'Wind (10m)',
          value: windSample ? `${Math.round(windSample.speedKmh)} km/h` : 'Syncing…',
        },
        { label: 'Data Status', value: dataAvailabilityLabel },
      ];

      onSelectFeatureRef.current({
        kind: 'location',
        id: selectedRecord.id,
        title: primaryTitle,
        subtitle: hierarchySubtitle || countryName || coordLabel,
        lat: selectedRecord.lat,
        lng: selectedRecord.lng,
        stateName: stateRegion || countryName,
        source: geoPlace?.attribution || '© OpenStreetMap · OpenFreeMap · Open-Meteo',
        metrics: detailMetrics,
      });
    };

    const handleMoveEndCenter = () => {
      resolveCurrentMapLocation(map);
    };

    const handleMouseEnterAnchor = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleMouseLeaveAnchor = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('style.load', handleStyleLoad);
    map.on('styledata', handleStyleData);
    map.on('error', handleError as unknown as () => void);
    map.on('click', handleClick);
    map.on('moveend', handleMoveEndCenter);
    map.on('mouseenter', 'mausam-anchor-dots', handleMouseEnterAnchor);
    map.on('mouseleave', 'mausam-anchor-dots', handleMouseLeaveAnchor);

    const stopObservingResize = observeElementResize(container, () => {
      map.resize();
      resizeWindCanvasRef.current?.();
    });

    return () => {
      if (geocodeTimerRef.current) {
        clearTimeout(geocodeTimerRef.current);
        geocodeTimerRef.current = null;
      }
      geocodeControllerRef.current?.abort();
      geocodeControllerRef.current = null;
      detachViewportSync();
      unregisterMissingImageResolver();
      stopObservingResize();
      map.off('style.load', handleStyleLoad);
      map.off('styledata', handleStyleData);
      map.off('error', handleError as unknown as () => void);
      map.off('click', handleClick);
      map.off('moveend', handleMoveEndCenter);
      map.off('mouseenter', 'mausam-anchor-dots', handleMouseEnterAnchor);
      map.off('mouseleave', 'mausam-anchor-dots', handleMouseLeaveAnchor);
      map.remove();
      mapRef.current = null;
    };
  }, [attachMausamOverlayLayers, onWebGLUnavailable, resolveCurrentMapLocation]);

  // Switch seamlessly between 3D Globe & Flat Mercator ONLY when projection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const changed = prevProjectionRef.current !== projection;
    if (!changed) return;
    prevProjectionRef.current = projection;

    try {
      switchMapProjection(map, projection);
    } catch {
      // Ignore if projection switch is unsupported
    }
  }, [projection]);

  // Update anchor GeoJSON only when selectedLocation or styleRevision changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const anchorSrc = map.getSource('mausam-global-anchors') as GeoJSONSource | undefined;
    if (anchorSrc) {
      anchorSrc.setData(buildGlobalAnchorGeoJSON(selectedLocation));
    }
  }, [selectedLocation, styleRevision]);

  // Update atmospheric grid GeoJSON only when globalField or styleRevision actually changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded() || !globalField) return;
    if (
      lastAppliedGridFieldRef.current === globalField &&
      lastAppliedGridStyleRevRef.current === styleRevision
    ) {
      return;
    }
    const gridSrc = map.getSource('mausam-global-grid') as GeoJSONSource | undefined;
    if (gridSrc) {
      gridSrc.setData(buildAtmosphericGridGeoJSON(globalField));
      lastAppliedGridFieldRef.current = globalField;
      lastAppliedGridStyleRevRef.current = styleRevision;
    }
  }, [globalField, styleRevision]);

  // Sync active weather layer visibility & idempotent RainViewer Global Radar raster tiles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const setVis = (layerId: string, visible: boolean) => {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
      }
    };

    setVis('mausam-thermal-glow', activeLayer === 'conditions' || activeLayer === 'agromet' || activeLayer === 'aqi');
    setVis('mausam-cloud-veil', activeLayer === 'satellite');

    const wantsRadar = activeLayer === 'radar' || activeLayer === 'rain';
    lastRadarTileUrlRef.current = syncGlobalRadarLayer(map, {
      visible: wantsRadar,
      tileUrl: activeRadarTileUrl,
      opacity: activeLayer === 'radar' ? 0.72 : 0.56,
      lastAppliedTileUrl: lastRadarTileUrlRef.current,
      beforeLayerId: 'mausam-anchor-halo',
    });
  }, [activeLayer, activeRadarTileUrl, styleRevision]);

  // Respond to external camera flyTo commands (global search, station click, recenter World)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraFlyTarget) return;
    if (cameraFlyTarget.zoom !== undefined && cameraFlyTarget.zoom <= 1.8) {
      resetGlobalView(map, projection);
      return;
    }
    const targetZoom =
      cameraFlyTarget.zoom ??
      (cameraFlyTarget.distance && cameraFlyTarget.distance >= 3.4 ? 2.1 : 5.4);
    try {
      flyToCoordinates(map, cameraFlyTarget.lng, cameraFlyTarget.lat, targetZoom, projection);
    } catch {
      resetGlobalView(map, projection);
    }
  }, [cameraFlyTarget, projection]);

  // Respond to continent / region quick-jump commands
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !regionFlyTarget) return;
    flyToRegion(map, regionFlyTarget.region, projection);
  }, [regionFlyTarget, projection]);

  // Global Animated White Wind Streamlines Canvas Overlay
  // 30 FPS capped, delta-time advection, adaptive particle budget (35–180),
  // paused during map movement/tab hidden/inactive layer, zero idle rAF
  useEffect(() => {
    const canvas = windCanvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const FRAME_INTERVAL = 1000 / 30;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const getParticleBudget = (w: number): number => {
      if (w < 600) return 35;
      if (w < 900) return 65;
      if (w < 1400) return 100;
      if (w < 1920) return 140;
      return 180;
    };

    const spawnParticle = (): WindParticle => ({
      lng: Math.random() * 360 - 180,
      lat: Math.random() * 124 - 62,
      age: Math.floor(Math.random() * 55),
      maxAge: 55 + Math.floor(Math.random() * 55),
    });

    let animationId = 0;
    let disposed = false;
    let lastFrameTime = 0;
    let mapIsMoving = false;
    let width = container.clientWidth || 800;
    let height = container.clientHeight || 500;
    const particles: WindParticle[] = Array.from(
      { length: getParticleBudget(width) },
      spawnParticle
    );

    const clearCanvas = () => {
      ctx.clearRect(0, 0, width, height);
    };

    const stopWindAnimation = () => {
      if (animationId) {
        window.cancelAnimationFrame(animationId);
        animationId = 0;
      }
    };

    const shouldAnimate = (): boolean => {
      const map = mapRef.current;
      return Boolean(
        !disposed &&
          map &&
          !document.hidden &&
          activeLayerRef.current === 'wind' &&
          windFieldRef.current?.status === 'LIVE' &&
          !windPausedRef.current &&
          !reducedMotionRef.current &&
          !mapIsMoving
      );
    };

    let attachedMap: MapLibreMap | null = null;

    const handleMoveStart = () => {
      mapIsMoving = true;
      stopWindAnimation();
      clearCanvas();
    };

    const handleMoveEnd = () => {
      mapIsMoving = false;
      startWindAnimation();
    };

    const bindMapMotionListeners = (map: MapLibreMap) => {
      if (attachedMap === map) return;
      if (attachedMap) {
        attachedMap.off('movestart', handleMoveStart);
        attachedMap.off('moveend', handleMoveEnd);
      }
      attachedMap = map;
      map.on('movestart', handleMoveStart);
      map.on('moveend', handleMoveEnd);
    };

    const renderFrame = (timestamp: number) => {
      animationId = 0;
      const map = mapRef.current;

      if (!shouldAnimate() || !map) {
        if (
          !map ||
          activeLayerRef.current !== 'wind' ||
          windFieldRef.current?.status !== 'LIVE' ||
          mapIsMoving
        ) {
          clearCanvas();
        }
        return;
      }

      bindMapMotionListeners(map);

      const elapsed = lastFrameTime ? timestamp - lastFrameTime : FRAME_INTERVAL;
      if (lastFrameTime && elapsed < FRAME_INTERVAL) {
        animationId = window.requestAnimationFrame(renderFrame);
        return;
      }
      lastFrameTime = timestamp;
      // Normalize movement step to 30 FPS baseline so speed is independent of display refresh rate
      const dtScale = Math.min(2.0, Math.max(0.5, elapsed / FRAME_INTERVAL));

      // Soft translucent fade for crisp atmospheric streamline tails
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.86)';
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';

      const zoom = map.getZoom();
      const center = map.getCenter();
      const isGlobeClipActive = projectionRef.current === 'globe' && zoom < 4.5;
      const stepScale =
        (0.011 / Math.max(0.7, Math.pow(zoom, 0.72))) * (speedRef.current || 1) * dtScale;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.age += 1;
        if (p.age >= p.maxAge || p.lat < -75 || p.lat > 78) {
          particles[i] = spawnParticle();
          continue;
        }

        const sample = sampleGlobalWindField(windFieldRef.current, p.lng, p.lat);
        if (!sample || sample.speedKmh < 0.8) {
          particles[i] = spawnParticle();
          continue;
        }

        const nextLng = normalizeLongitude(p.lng + sample.u * stepScale);
        const nextLat = Math.max(-76, Math.min(78, p.lat + sample.v * stepScale * 0.85));

        // Skip drawing particles on the back hemisphere of the 3D globe
        if (
          isGlobeClipActive &&
          (!isPointOnFrontHemisphere(p.lng, p.lat, center.lng, center.lat) ||
            !isPointOnFrontHemisphere(nextLng, nextLat, center.lng, center.lat))
        ) {
          p.lng = nextLng;
          p.lat = nextLat;
          continue;
        }

        const prevPt = map.project([p.lng, p.lat]);
        const nextPt = map.project([nextLng, nextLat]);

        if (
          !Number.isFinite(prevPt.x) ||
          !Number.isFinite(prevPt.y) ||
          !Number.isFinite(nextPt.x) ||
          !Number.isFinite(nextPt.y)
        ) {
          p.lng = nextLng;
          p.lat = nextLat;
          continue;
        }

        // Prevent long horizontal artifact streaks across antimeridian or globe edge wrap
        const screenDist = Math.hypot(nextPt.x - prevPt.x, nextPt.y - prevPt.y);
        if (
          screenDist > 0.35 &&
          screenDist < 38 &&
          nextPt.x >= -16 &&
          nextPt.x <= width + 16 &&
          nextPt.y >= -16 &&
          nextPt.y <= height + 16
        ) {
          const speedRatio = Math.min(1, sample.speedKmh / 48);
          const alpha = (0.38 + speedRatio * 0.52) * Math.sin((p.age / p.maxAge) * Math.PI);
          ctx.beginPath();
          ctx.moveTo(prevPt.x, prevPt.y);
          ctx.lineTo(nextPt.x, nextPt.y);
          ctx.strokeStyle =
            speedRatio > 0.68
              ? `rgba(230, 185, 107, ${alpha.toFixed(3)})`
              : `rgba(244, 242, 235, ${alpha.toFixed(3)})`;
          ctx.lineWidth = speedRatio > 0.68 ? 1.55 : 1.15;
          ctx.lineCap = 'round';
          ctx.stroke();
        }

        p.lng = nextLng;
        p.lat = nextLat;
      }

      if (shouldAnimate()) {
        animationId = window.requestAnimationFrame(renderFrame);
      }
    };

    const startWindAnimation = () => {
      const map = mapRef.current;
      if (map) {
        bindMapMotionListeners(map);
      }

      if (!shouldAnimate()) {
        stopWindAnimation();
        if (
          !map ||
          activeLayerRef.current !== 'wind' ||
          windFieldRef.current?.status !== 'LIVE' ||
          mapIsMoving
        ) {
          clearCanvas();
        }
        return;
      }

      if (!animationId) {
        lastFrameTime = 0;
        animationId = window.requestAnimationFrame(renderFrame);
      }
    };

    const resizeCanvas = () => {
      width = container.clientWidth || 800;
      height = container.clientHeight || 500;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = getParticleBudget(width);
      if (particles.length > targetCount) {
        particles.length = targetCount;
      } else {
        while (particles.length < targetCount) {
          particles.push(spawnParticle());
        }
      }

      clearCanvas();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopWindAnimation();
      } else {
        startWindAnimation();
      }
    };

    resizeCanvas();
    resizeWindCanvasRef.current = resizeCanvas;
    syncWindLoopRef.current = startWindAnimation;
    document.addEventListener('visibilitychange', handleVisibilityChange);
    startWindAnimation();

    return () => {
      disposed = true;
      stopWindAnimation();
      resizeWindCanvasRef.current = null;
      syncWindLoopRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (attachedMap) {
        attachedMap.off('movestart', handleMoveStart);
        attachedMap.off('moveend', handleMoveEnd);
        attachedMap = null;
      }
    };
  }, []);

  // Restart or stop wind streamline loop cleanly whenever layer, field, pause, or motion settings change
  useEffect(() => {
    syncWindLoopRef.current?.();
  }, [activeLayer, globalField, windFlowPaused, reducedMotion, styleRevision]);

  const handleRetryBasemap = () => {
    const map = mapRef.current;
    if (!map) return;
    styleStageRef.current = 0;
    styleLoadedOnceRef.current = false;
    setMapError(null);
    setOverlayNotice(null);
    setIsStyleLoading(true);
    setStyleProviderLabel('OpenFreeMap Dark Vector');
    map.setStyle(GLOBAL_MAP_STYLE);
  };

  // Coverage notice for layers whose official feed is regional vs global
  const layerCoverageNotice = useMemo(() => {
    if (overlayNotice) {
      return overlayNotice;
    }
    if (activeLayer === 'warnings' || activeLayer === 'agromet' || activeLayer === 'cyclones') {
      return 'Official SACHET / IMD / GKMS network: India & North Indian Ocean · Global surface grid active everywhere else';
    }
    if (activeLayer === 'radar' || activeLayer === 'rain') {
      return activeRadarFrame
        ? `RainViewer Global Radar Composite (${activeRadarFrame.kind}) · ${activeRadarFrame.frame.formattedTime || activeRadarFrame.frame.relativeLabel || 'Live'}`
        : 'RainViewer Global Radar · Regional precipitation coverage where radar stations operate';
    }
    if (activeLayer === 'wind') {
      return globalField?.status === 'LIVE'
        ? 'Global 10m Wind Streamlines · Open-Meteo Global Model Grid'
        : 'Syncing Open-Meteo Global 10m Wind Vectors…';
    }
    return `Global Coverage · ${styleProviderLabel}`;
  }, [activeLayer, activeRadarFrame, globalField, overlayNotice, styleProviderLabel]);

  return (
    <div
      className={`global-map-shell ${embedded ? 'global-map-shell--embedded' : ''}`}
      data-map-interactive="true"
    >
      <div
        ref={containerRef}
        className="global-map-canvas"
        aria-label="MAUSAM interactive global world weather map"
      />

      {/* Real Global Wind Streamlines Overlay Canvas */}
      <canvas ref={windCanvasRef} className="global-wind-canvas" aria-hidden="true" />

      {/* Top-Center Compact Projection Switcher (Globe / Flat Map), Live Map Centre Location & Attribution */}
      <div className="pointer-events-none absolute top-[72px] left-1/2 -translate-x-1/2 z-20 hidden md:flex flex-col items-center gap-1.5 max-w-[calc(100vw-580px)]">
        <div className="flex items-center gap-2 max-w-full">
          {onProjectionChange && (
            <div
              role="group"
              aria-label="Map projection mode"
              className="pointer-events-auto spatial-hud-surface rounded-[10px] p-1 flex items-center gap-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => onProjectionChange('globe')}
                aria-pressed={projection === 'globe'}
                className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap ${
                  projection === 'globe'
                    ? 'bg-[var(--m-accent)] text-[#111314]'
                    : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
                }`}
              >
                <Globe2 className="w-3.5 h-3.5" />
                <span>Globe</span>
              </button>
              <button
                type="button"
                onClick={() => onProjectionChange('mercator')}
                aria-pressed={projection === 'mercator'}
                className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap ${
                  projection === 'mercator'
                    ? 'bg-[var(--m-accent)] text-[#111314]'
                    : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Flat Map</span>
              </button>
            </div>
          )}

          <div className="spatial-hud-surface rounded-[10px] px-2.5 min-h-[32px] hidden xl:flex items-center gap-2 text-[10px] font-mono text-[var(--m-text-secondary)] truncate">
            <span className="truncate">{layerCoverageNotice}</span>
            <span className="opacity-40 shrink-0">·</span>
            <span className="text-[var(--m-text-muted)] tabular-nums shrink-0">
              Z{cameraZoom.toFixed(1)}
            </span>
          </div>
        </div>

        {/* Settled Map Centre Geographic Readout (resolved on moveend) */}
        {resolvedMapPlace && (
          <div
            aria-live="polite"
            className="pointer-events-auto spatial-hud-surface rounded-lg px-2.5 py-1 flex items-center gap-2 text-[10px] font-mono text-[var(--m-text-secondary)] max-w-full"
            title={
              [
                resolvedMapPlace.displayName,
                resolvedMapPlace.district ? `District: ${resolvedMapPlace.district}` : '',
                resolvedMapPlace.country ? `Country: ${resolvedMapPlace.country}` : '',
                resolvedMapPlace.attribution ? `Source: ${resolvedMapPlace.attribution}` : '',
              ]
                .filter(Boolean)
                .join(' · ')
            }
          >
            <Compass className="w-3 h-3 text-[var(--m-accent)] shrink-0" />
            <span className="text-[var(--m-text-primary)] font-semibold truncate">
              {resolvedMapPlace.displayName}
            </span>
            <span className="opacity-40 shrink-0">·</span>
            <span className="text-[var(--m-text-muted)] tabular-nums shrink-0 whitespace-nowrap">
              {Math.abs(resolvedMapPlace.latitude).toFixed(2)}°
              {resolvedMapPlace.latitude >= 0 ? 'N' : 'S'},{' '}
              {Math.abs(resolvedMapPlace.longitude).toFixed(2)}°
              {resolvedMapPlace.longitude >= 0 ? 'E' : 'W'}
            </span>
          </div>
        )}
      </div>

      {/* Required OpenStreetMap / OpenFreeMap / OpenMapTiles Cartographic Attribution */}
      <div
        aria-label="Map data attribution"
        className="pointer-events-auto absolute bottom-2 right-2 lg:bottom-[104px] lg:right-[calc(clamp(268px,24vw,308px)+70px)] z-20 inline-flex items-center gap-1.5 rounded-md bg-[#111414]/82 backdrop-blur-xs border border-[rgba(197,164,109,0.2)] px-2 py-0.5 text-[9.5px] font-mono text-[#a9a496]"
      >
        <a
          href="https://openfreemap.org"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-[#e6b96b] transition-colors"
        >
          © OpenFreeMap
        </a>
        <span className="opacity-40">·</span>
        <a
          href="https://www.openmaptiles.org/"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-[#e6b96b] transition-colors"
        >
          © OpenMapTiles
        </a>
        <span className="opacity-40">·</span>
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-[#e6b96b] transition-colors"
        >
          © OpenStreetMap
        </a>
      </div>

      {/* Style Loading Indicator */}
      {isStyleLoading && (
        <div
          role="status"
          className="absolute inset-0 z-20 flex items-center justify-center bg-[#15191A]/75 backdrop-blur-xs pointer-events-none"
        >
          <div className="spatial-hud-surface-elevated rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs font-mono text-[var(--m-text-primary)]">
            <Loader2 className="w-4 h-4 text-[var(--m-accent)] animate-spin" />
            <span>Loading Global Atmospheric World Map…</span>
          </div>
        </div>
      )}

      {/* Explicit Basemap Error / Retry Banner (never silently replaced with India-only fallback) */}
      {mapError && (
        <div
          role="alert"
          className="absolute bottom-24 left-1/2 -translate-x-1/2 z-30 spatial-hud-surface-elevated rounded-xl px-4 py-3 flex items-center gap-3 text-xs max-w-[min(460px,calc(100vw-24px))]"
        >
          <AlertTriangle className="w-4 h-4 text-[var(--m-watch)] shrink-0" />
          <span className="text-[var(--m-text-secondary)]">{mapError}</span>
          <button
            type="button"
            onClick={handleRetryBasemap}
            className="min-h-[34px] px-3 rounded-lg bg-[var(--m-accent)] text-[#111314] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default GlobalWorldMap;
