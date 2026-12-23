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
  Marker,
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
  computeStageGlobeZoom,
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
} from '../../utils/globalMapCamera';
import {
  createMapLibreRadarCrossfadeController,
  type MapLibreRadarCrossfadeController,
} from '../../utils/radarCrossfadeController';
import {
  fixMapGlyphFonts,
  logGlyphDiagnostic,
  MAUSAM_MAP_FONT,
} from '../../utils/map/fixGlyphFonts';
import { registerMissingStyleImageResolver } from '../../utils/map/missingStyleImageResolver';
import { sanitizeWoodPatternLayers } from '../../utils/mapImageGuard';
import {
  installGlobeEaseGuard,
  safeEaseTo,
} from '../../utils/mapGlobeCameraGuard';
import {
  ensureLocalPlacesLayer,
  fetchLocalPlaceGeoJSON,
  updateLocalPlacesSource,
} from '../../utils/mapLocalLabels';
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
  fetchMosdacSatelliteStatus,
  MOSDAC_SECTOR_COORDS,
  type MosdacChannelId,
  type MosdacSatelliteStatus,
} from '../../services/mosdacService';
import {
  fetchZoomDetailsInBbox,
  type MapPoiItem,
} from '../../services/locationAndPoi';
import {
  extractClickedFeatureInfo,
  installGlobalGeographicLabels,
} from './layers/installGlobalGeographicLabels';
import type { LocationRecord } from '../../types';
import type { WeatherDataBundle } from '../../services/weatherService';
import {
  buildRainViewerTileUrl,
  RAINVIEWER_MAX_NATIVE_ZOOM,
  type RadarApiResponse,
} from '../../services/radarService';
import { formatAccuracyText, isCoarseAccuracy } from '../../services/accurateLocationAndPin';
import type {
  InspectedSpatialFeature,
  SpatialLayerId,
} from '../../context/ExperienceContext';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Compass,
  Globe2,
  Loader2,
  Map as MapIcon,
  MapPin,
  RefreshCw,
} from 'lucide-react';

export interface GlobalWorldMapProps {
  selectedLocation: LocationRecord;
  weatherBundle: WeatherDataBundle;
  radarData?: RadarApiResponse | null;
  activeLayer: SpatialLayerId;
  mosdacChannel?: MosdacChannelId;
  projection: GlobalMapProjection;
  onProjectionChange?: (projection: GlobalMapProjection) => void;
  timelineIndex: number;
  playbackSpeed: 0.5 | 1 | 1.5 | 2 | 4;
  reducedMotion: boolean;
  windFlowPaused: boolean;
  showWindVectors?: boolean;
  showCloudOverlay?: boolean;
  cameraFlyTarget: { lat: number; lng: number; zoom?: number; distance?: number; nonce: number } | null;
  regionFlyTarget?: { region: WorldRegionKey; nonce: number } | null;
  onSelectLocation: (loc: LocationRecord) => void;
  onSelectFeature: (feature: InspectedSpatialFeature) => void;
  onWebGLUnavailable?: (reason: string) => void;
  embedded?: boolean;
  stageBounded?: boolean;
  stageSize?: { width: number; height: number } | null;
  dropPinMode?: boolean;
  onPinDropped?: (lat: number, lng: number) => void;
  activeLocationLabel?: string;
  activeAccuracyMeters?: number | null;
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
  mosdacChannel = 'ir1',
  projection,
  onProjectionChange,
  timelineIndex,
  playbackSpeed,
  reducedMotion,
  windFlowPaused,
  showWindVectors = true,
  showCloudOverlay = false,
  cameraFlyTarget,
  regionFlyTarget,
  onSelectLocation,
  onSelectFeature,
  onWebGLUnavailable,
  embedded = false,
  stageBounded = false,
  stageSize = null,
  dropPinMode = false,
  onPinDropped,
  activeLocationLabel,
  activeAccuracyMeters,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const windCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const stageSizeRef = useRef<{ width: number; height: number } | null>(stageSize);
  stageSizeRef.current = stageSize;
  const styleStageRef = useRef<0 | 1 | 2>(0); // 0 = OpenFreeMap dark, 1 = OpenFreeMap fiord, 2 = Carto global raster
  const styleLoadedOnceRef = useRef<boolean>(false);
  const prevProjectionRef = useRef<GlobalMapProjection>(projection);
  const projectionRef = useRef<GlobalMapProjection>(projection);
  const windFieldRef = useRef<GlobalAtmosphericField | null>(null);
  const activeLayerRef = useRef<SpatialLayerId>(activeLayer);
  const windPausedRef = useRef<boolean>(windFlowPaused);
  const showWindVectorsRef = useRef<boolean>(showWindVectors);
  const showCloudOverlayRef = useRef<boolean>(showCloudOverlay);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const speedRef = useRef<number>(playbackSpeed);
  const selectedLocRef = useRef<LocationRecord>(selectedLocation);
  const onSelectLocRef = useRef(onSelectLocation);
  const onSelectFeatureRef = useRef(onSelectFeature);
  const onPinDroppedRef = useRef(onPinDropped);
  const dropPinModeRef = useRef(dropPinMode);
  const resizeWindCanvasRef = useRef<(() => void) | null>(null);
  const syncWindLoopRef = useRef<(() => void) | null>(null);
  const radarCrossfadeRef = useRef<MapLibreRadarCrossfadeController | null>(null);
  const lastAppliedGridFieldRef = useRef<GlobalAtmosphericField | null>(null);
  const lastAppliedGridStyleRevRef = useRef<number>(-1);
  const geocodeControllerRef = useRef<AbortController | null>(null);
  const geocodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickGeocodeControllerRef = useRef<AbortController | null>(null);
  const poiControllerRef = useRef<AbortController | null>(null);
  const poiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localLabelsControllerRef = useRef<AbortController | null>(null);
  const localLabelsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activePinMarkerRef = useRef<Marker | null>(null);
  const lastGeocodedCenterRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastGeocodedZoomRef = useRef<number | null>(null);
  const lastMosdacImageUrlRef = useRef<string | null>(null);
  const failedMosdacUrlsRef = useRef<Set<string>>(new Set());

  activeLayerRef.current = activeLayer;
  projectionRef.current = projection;
  windPausedRef.current = windFlowPaused;
  showWindVectorsRef.current = showWindVectors;
  showCloudOverlayRef.current = showCloudOverlay;
  reducedMotionRef.current = reducedMotion;
  speedRef.current = playbackSpeed;
  selectedLocRef.current = selectedLocation;
  onSelectLocRef.current = onSelectLocation;
  onSelectFeatureRef.current = onSelectFeature;
  onPinDroppedRef.current = onPinDropped;
  dropPinModeRef.current = dropPinMode;

  const [isStyleLoading, setIsStyleLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);
  const [overlayNotice, setOverlayNotice] = useState<string | null>(null);
  const [styleProviderLabel, setStyleProviderLabel] = useState<string>('OpenFreeMap Dark Vector');
  const [globalField, setGlobalField] = useState<GlobalAtmosphericField | null>(null);
  const [mosdacStatus, setMosdacStatus] = useState<MosdacSatelliteStatus | null>(null);
  const [styleRevision, setStyleRevision] = useState(0);
  const [resolvedMapPlace, setResolvedMapPlace] = useState<ResolvedMapPlace | null>(null);
  const [cameraZoom, setCameraZoom] = useState<number>(GLOBAL_MAP_CONFIG.zoom ?? 2.1);
  const [syncedRadarTimestamp, setSyncedRadarTimestamp] = useState<number | null>(null);
  const [nearbyPois, setNearbyPois] = useState<MapPoiItem[]>([]);
  const [poiListExpanded, setPoiListExpanded] = useState(false);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      map.getCanvas().style.cursor = dropPinMode ? 'crosshair' : '';
    } catch {
      // Ignore if canvas not ready
    }
  }, [dropPinMode]);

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
    return buildRainViewerTileUrl(radarData.host, activeRadarFrame.frame.path);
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
            '#1D4ED8',
            5,
            '#3B82F6',
            20,
            '#60A5FA',
            30,
            '#F59E0B',
            40,
            '#EF4444',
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

    // 1b. ISRO MOSDAC INSAT-3D/3DR Sector Coverage Footprint Outline
    if (!map.getSource('mausam-mosdac-footprint-src')) {
      const [tl, tr, br, bl] = MOSDAC_SECTOR_COORDS;
      map.addSource('mausam-mosdac-footprint-src', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: { name: 'ISRO MOSDAC INSAT-3D/3DR Sector' },
          geometry: {
            type: 'Polygon',
            coordinates: [[tl, tr, br, bl, tl]],
          },
        },
      });
    }

    if (!map.getLayer('mausam-mosdac-footprint-line')) {
      map.addLayer({
        id: 'mausam-mosdac-footprint-line',
        type: 'line',
        source: 'mausam-mosdac-footprint-src',
        layout: { visibility: 'none' },
        paint: {
          'line-color': '#60A5FA',
          'line-width': 1.5,
          'line-dasharray': [3, 2],
          'line-opacity': 0.85,
        },
      });
    }

    // 2. Global Royal-Blue & Amber Observatory Anchors & Selected Location Beacon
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
        filter: ['!=', ['get', 'isSelected'], true],
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            1.5,
            4.8,
            4,
            7.2,
            7,
            8.5,
          ],
          'circle-color': '#3B82F6',
          'circle-opacity': 0.16,
          'circle-stroke-width': 0,
        },
      });
    }

    if (!map.getLayer('mausam-anchor-dots')) {
      map.addLayer({
        id: 'mausam-anchor-dots',
        type: 'circle',
        source: 'mausam-global-anchors',
        filter: ['!=', ['get', 'isSelected'], true],
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            1.5,
            2.6,
            4,
            3.8,
            7,
            4.6,
          ],
          'circle-color': '#3B82F6',
          'circle-stroke-width': 1.25,
          'circle-stroke-color': '#05080F',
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
        'text-color': '#CBD5E1',
        'text-halo-color': 'rgba(5, 8, 15, 0.94)',
        'text-halo-width': 1.3,
      },
    });

    // Note: active location label is rendered once via the crisp XSS-safe HTML Marker
    // above the pin dot to prevent duplicate overlapping labels beneath the dot.

    // Dynamic OpenStreetMap Overpass POIs (roads z14+, shops/landmarks/amenities z15.5+)
    if (!map.getSource('mausam-overpass-pois')) {
      map.addSource('mausam-overpass-pois', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    if (!map.getLayer('mausam-overpass-poi-dots')) {
      map.addLayer(
        {
          id: 'mausam-overpass-poi-dots',
          type: 'circle',
          source: 'mausam-overpass-pois',
          minzoom: 14,
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2.5, 16, 4, 18, 5],
            'circle-color': [
              'match',
              ['get', 'category'],
              'landmark',
              '#F59E0B',
              'road',
              '#60A5FA',
              'shop',
              '#93C5FD',
              '#CBD5E1',
            ],
            'circle-stroke-width': 1,
            'circle-stroke-color': '#05080F',
            'circle-opacity': 0.9,
          },
        },
        map.getLayer('mausam-anchor-halo') ? 'mausam-anchor-halo' : undefined
      );
    }

    addMausamMapLayer({
      id: 'mausam-overpass-poi-labels',
      type: 'symbol',
      source: 'mausam-overpass-pois',
      minzoom: 14,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [...MAUSAM_MAP_FONT],
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10, 16, 11.2, 18, 12.2],
        'text-offset': [0, 0.85],
        'text-anchor': 'top',
        'text-max-width': 10,
        'text-padding': 4,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-optional': true,
      },
      paint: {
        'text-color': [
          'match',
          ['get', 'category'],
          'landmark',
          '#FCD34D',
          'road',
          '#93C5FD',
          'shop',
          '#E2E8F0',
          '#CBD5E1',
        ],
        'text-halo-color': 'rgba(5, 8, 15, 0.96)',
        'text-halo-width': 1.4,
      },
    });

    // Dynamic sub-locality / neighbourhood / village / town labels (zoom >= 11)
    ensureLocalPlacesLayer(map);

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
      const currentZoom = map.getZoom();

      // At planetary overview zoom (<3.2), show clean global context without unnecessary reverse calls
      if (currentZoom < 3.2) {
        setResolvedMapPlace(null);
        lastGeocodedCenterRef.current = null;
        lastGeocodedZoomRef.current = currentZoom;
        return;
      }

      // Lock protection: never drift away from the user's pinned station while zooming/inspecting near it
      const locked = selectedLocRef.current;
      if (
        locked &&
        Number.isFinite(locked.lat) &&
        Number.isFinite(locked.lng) &&
        Math.abs(locked.lat - lat) < 0.012 &&
        Math.abs(locked.lng - lng) < 0.012
      ) {
        lastGeocodedCenterRef.current = { lat: locked.lat, lng: locked.lng };
        lastGeocodedZoomRef.current = currentZoom;
        setResolvedMapPlace({
          name: locked.city || locked.locality || locked.name || 'Pinned Location',
          displayName: locked.displayName || locked.name || locked.city || 'Pinned Location',
          locality: locked.locality || locked.city || '',
          streetLine: locked.streetLine,
          postcode: locked.pincode,
          district: locked.district || '',
          state: locked.state || '',
          country: locked.country || '',
          latitude: locked.lat,
          longitude: locked.lng,
          category: locked.category || 'Pinned Station',
          dataAvailability: 'LIVE',
          attribution: 'Locked Station',
        });
        return;
      }

      // Skip reverse geocode on pure zoom ticks or small camera drift (< ~2km)
      const prev = lastGeocodedCenterRef.current;
      const prevZoom = lastGeocodedZoomRef.current;
      const isZoomOnly =
        prev !== null &&
        prevZoom !== null &&
        Math.abs(prevZoom - currentZoom) > 0.05 &&
        Math.abs(prev.lat - lat) < 0.02 &&
        Math.abs(prev.lng - lng) < 0.02;
      if (
        isZoomOnly ||
        (prev && Math.abs(prev.lat - lat) < 0.005 && Math.abs(prev.lng - lng) < 0.005)
      ) {
        lastGeocodedZoomRef.current = currentZoom;
        return;
      }

      geocodeControllerRef.current?.abort();
      const controller = new AbortController();
      geocodeControllerRef.current = controller;

      try {
        const place = await reverseGeocodeMapLocation(lat, lng, controller.signal);
        if (!place || controller.signal.aborted) return;
        lastGeocodedCenterRef.current = { lat, lng };
        lastGeocodedZoomRef.current = currentZoom;
        setResolvedMapPlace(place);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
      }
    }, 900);

    // Fetch named sub-localities/neighbourhoods/villages/towns directly on canvas (z >= 11)
    if (localLabelsTimerRef.current) {
      clearTimeout(localLabelsTimerRef.current);
    }
    const z = map.getZoom();
    ensureLocalPlacesLayer(map);
    if (z < 11) {
      localLabelsControllerRef.current?.abort();
      updateLocalPlacesSource(map, { type: 'FeatureCollection', features: [] });
    } else {
      localLabelsTimerRef.current = setTimeout(() => {
        if (map.getZoom() < 11) return;
        const b = map.getBounds();
        localLabelsControllerRef.current?.abort();
        const controller = new AbortController();
        localLabelsControllerRef.current = controller;
        void fetchLocalPlaceGeoJSON(
          b.getSouth(),
          b.getWest(),
          b.getNorth(),
          b.getEast(),
          controller.signal
        )
          .then((fc) => {
            if (!controller.signal.aborted) {
              updateLocalPlacesSource(map, fc);
            }
          })
          .catch(() => {
            // Ignore aborted or transient Overpass requests cleanly
          });
      }, 950);
    }

    // Fetch live OpenStreetMap Overpass roads (z14+) & shops/landmarks/amenities (z15.5+)
    if (poiTimerRef.current) {
      clearTimeout(poiTimerRef.current);
    }
    if (z < 14) {
      poiControllerRef.current?.abort();
      setNearbyPois([]);
      const poiSrc = map.getSource('mausam-overpass-pois') as GeoJSONSource | undefined;
      if (poiSrc) {
        poiSrc.setData({ type: 'FeatureCollection', features: [] });
      }
      return;
    }

    poiTimerRef.current = setTimeout(async () => {
      const currentZoom = map.getZoom();
      if (currentZoom < 14) return;
      const bounds = map.getBounds();
      poiControllerRef.current?.abort();
      const controller = new AbortController();
      poiControllerRef.current = controller;

      try {
        const items = await fetchZoomDetailsInBbox(
          bounds.getSouth(),
          bounds.getWest(),
          bounds.getNorth(),
          bounds.getEast(),
          currentZoom,
          controller.signal
        );
        if (controller.signal.aborted) return;
        setNearbyPois(items);
        const poiSrc = map.getSource('mausam-overpass-pois') as GeoJSONSource | undefined;
        if (poiSrc) {
          poiSrc.setData({
            type: 'FeatureCollection',
            features: items.map((item) => ({
              type: 'Feature',
              properties: {
                id: item.id,
                name: item.name,
                category: item.category,
                kind: item.kind,
              },
              geometry: {
                type: 'Point',
                coordinates: [item.lon, item.lat],
              },
            })),
          });
        }
      } catch {
        // Ignore aborted or offline Overpass requests cleanly
      }
    }, 1100);
  }, []);

  // Initialize MapLibre GL JS once (strict single-mount, full cleanup)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const measuredStage = stageSizeRef.current;
    const initWidth =
      stageBounded && measuredStage && measuredStage.width > 0
        ? measuredStage.width
        : container.clientWidth;
    const initHeight =
      stageBounded && measuredStage && measuredStage.height > 0
        ? measuredStage.height
        : container.clientHeight;

    const initialZoom =
      projectionRef.current === 'globe'
        ? stageBounded
          ? computeStageGlobeZoom(initWidth, initHeight)
          : computeInitialGlobeZoom(initWidth, initHeight)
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
    installGlobeEaseGuard(map);
    radarCrossfadeRef.current = createMapLibreRadarCrossfadeController(map);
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
      radarCrossfadeRef.current?.resetStyleBuffers();
      lastAppliedGridStyleRevRef.current = -1;
      lastMosdacImageUrlRef.current = null;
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
      sanitizeWoodPatternLayers(map);
      ensureNormalizedGlyphFonts();
      setIsStyleLoading(false);
      setMapError(null);
      setStyleRevision((r) => r + 1);
      resolveCurrentMapLocation(map);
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

      // Optional weather overlay errors (e.g., RainViewer radar tiles or CORS-blocked MOSDAC imagery)
      // must NEVER affect or reload the basemap.
      if (sourceId.includes('radar') || normalized.includes('rainviewer')) {
        radarCrossfadeRef.current?.syncFrame({
          visible: false,
          tileUrl: null,
          frameTimestamp: null,
          opacity: 0,
          playbackSpeed,
          reducedMotion: true,
        });
        setOverlayNotice(
          status === 429
            ? 'Radar temporarily rate-limited · basemap active'
            : 'Radar overlay unavailable for this zoom or region · basemap active'
        );
        return;
      }

      if (sourceId.includes('mosdac') || normalized.includes('mausam.imd.gov.in')) {
        if (lastMosdacImageUrlRef.current) {
          failedMosdacUrlsRef.current.add(lastMosdacImageUrlRef.current);
        }
        if (map.getLayer('mausam-mosdac-image-layer')) {
          map.setLayoutProperty('mausam-mosdac-image-layer', 'visibility', 'none');
        }
        if (activeLayerRef.current === 'mosdac' && map.getLayer('mausam-cloud-veil')) {
          map.setLayoutProperty('mausam-cloud-veil', 'visibility', 'visible');
        }
        setOverlayNotice('ISRO MOSDAC direct image blocked by browser CORS · showing cloud cover grid');
        return;
      }

      // Log permanent glyph range misses once in dev without reloading the healthy basemap
      if (normalized.includes('/fonts/') || normalized.includes('.pbf')) {
        const urlMatch = msg.match(/https?:\/\/[^\s)]+\.pbf/);
        logGlyphDiagnostic({
          styleId: 'global-world-map',
          url: urlMatch ? urlMatch[0] : msg,
        });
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
      const coordLabel = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(4)}°${lng >= 0 ? 'E' : 'W'}`;

      // Abort any superseded reverse-geocode request so stale clicks never overwrite the pinned spot
      clickGeocodeControllerRef.current?.abort();
      const clickController = new AbortController();
      clickGeocodeControllerRef.current = clickController;

      let geoPlace: ResolvedMapPlace | null = null;
      try {
        geoPlace = await reverseGeocodeMapLocation(lat, lng, clickController.signal);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        geoPlace = null;
      }
      if (clickController.signal.aborted) return;

      const fallbackLocation =
        geoPlace && geoPlace.dataAvailability !== 'COORDINATES_ONLY'
          ? null
          : await reverseGeocodeGlobalPoint(lat, lng, hintName).catch(() => null);
      if (clickController.signal.aborted) return;

      const primaryTitle =
        clickedVectorFeature?.name ||
        geoPlace?.locality ||
        geoPlace?.name ||
        fallbackLocation?.city ||
        coordLabel;
      const locality = geoPlace?.locality || (fallbackLocation?.city && fallbackLocation.city !== primaryTitle ? fallbackLocation.city : undefined);
      const streetLine = geoPlace?.streetLine || undefined;
      const postcode = geoPlace?.postcode || undefined;
      const district = geoPlace?.district || (fallbackLocation?.district && fallbackLocation.district !== primaryTitle ? fallbackLocation.district : undefined);
      const stateRegion = geoPlace?.state || fallbackLocation?.state || '';
      const countryName = geoPlace?.country || fallbackLocation?.country || stateRegion || 'Global';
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
          : 'Reverse Geocoded (z18)';

      const selectedRecord: LocationRecord = {
        id: `map-${lat.toFixed(5)}-${lng.toFixed(5)}`,
        city: primaryTitle,
        locality: locality || primaryTitle,
        streetLine,
        district: district || primaryTitle,
        state: stateRegion || countryName,
        country: countryName,
        pincode: postcode,
        lat,
        lng,
        timezone:
          (geoPlace?.countryCode || '').toUpperCase() === 'IN'
            ? 'Asia/Kolkata'
            : fallbackLocation?.timezone || 'UTC',
        weatherStation: `${primaryTitle} Grid Point`,
        name: geoPlace?.displayName || fallbackLocation?.name || coordLabel,
        displayName:
          clickedVectorFeature && geoPlace?.displayName && !geoPlace.displayName.toLowerCase().includes(clickedVectorFeature.name.toLowerCase())
            ? `${clickedVectorFeature.name}, ${geoPlace.displayName}`
            : geoPlace?.displayName || fallbackLocation?.displayName || coordLabel,
        category: featureCategory,
      };

      onSelectLocRef.current(selectedRecord);
      if (dropPinModeRef.current) {
        onPinDroppedRef.current?.(lat, lng);
      }
      if (geoPlace) {
        setResolvedMapPlace(geoPlace);
      }

      const windSample = sampleGlobalWindField(windFieldRef.current, lng, lat);
      const hierarchySubtitle = [
        streetLine && streetLine.toLowerCase() !== primaryTitle.toLowerCase() ? streetLine : '',
        locality && locality.toLowerCase() !== primaryTitle.toLowerCase() ? locality : '',
        district && district.toLowerCase() !== primaryTitle.toLowerCase() && district.toLowerCase() !== (locality || '').toLowerCase()
          ? district
          : '',
        stateRegion && stateRegion.toLowerCase() !== primaryTitle.toLowerCase() ? stateRegion : '',
        postcode || '',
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
      const measured = stageSizeRef.current;
      const w =
        stageBounded && measured && measured.width > 0 ? measured.width : container.clientWidth;
      const h =
        stageBounded && measured && measured.height > 0 ? measured.height : container.clientHeight;
      if (w <= 0 || h <= 0) return;
      map.resize();
      resizeWindCanvasRef.current?.();
      // Keep world globe aspect-balanced across resizes/panel collapses without overriding manual zoom
      if (projectionRef.current === 'globe' && !map.isMoving() && map.getZoom() < 2.55) {
        const nextZoom = stageBounded
          ? computeStageGlobeZoom(w, h)
          : computeInitialGlobeZoom(w, h);
        if (Math.abs(map.getZoom() - nextZoom) > 0.08) {
          safeEaseTo(map, { zoom: nextZoom, duration: 220, essential: true });
        }
      }
    });

    return () => {
      if (geocodeTimerRef.current) {
        clearTimeout(geocodeTimerRef.current);
        geocodeTimerRef.current = null;
      }
      if (poiTimerRef.current) {
        clearTimeout(poiTimerRef.current);
        poiTimerRef.current = null;
      }
      if (localLabelsTimerRef.current) {
        clearTimeout(localLabelsTimerRef.current);
        localLabelsTimerRef.current = null;
      }
      geocodeControllerRef.current?.abort();
      geocodeControllerRef.current = null;
      clickGeocodeControllerRef.current?.abort();
      clickGeocodeControllerRef.current = null;
      poiControllerRef.current?.abort();
      poiControllerRef.current = null;
      localLabelsControllerRef.current?.abort();
      localLabelsControllerRef.current = null;
      if (activePinMarkerRef.current) {
        activePinMarkerRef.current.remove();
        activePinMarkerRef.current = null;
      }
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
      radarCrossfadeRef.current?.dispose();
      radarCrossfadeRef.current = null;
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

  // Guaranteed visible HTML Marker label for the active resolved location (XSS-safe textContent)
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !Number.isFinite(selectedLocation.lat) ||
      !Number.isFinite(selectedLocation.lng)
    ) {
      return;
    }

    const label = (
      activeLocationLabel ||
      selectedLocation.locality ||
      selectedLocation.city ||
      ''
    ).trim();
    if (!label) return;

    const isCoarseLocation = isCoarseAccuracy(activeAccuracyMeters);
    const accuracyTag = isCoarseLocation ? formatAccuracyText(activeAccuracyMeters) : '';
    const wrapper = document.createElement('div');
    wrapper.className = isCoarseLocation
      ? 'mausam-live-marker mausam-live-marker--approx'
      : 'mausam-live-marker';
    wrapper.setAttribute('role', 'img');
    wrapper.setAttribute(
      'aria-label',
      isCoarseLocation
        ? `Approximate area (${accuracyTag}): ${label}`
        : `Active location: ${label}`
    );

    const pill = document.createElement('div');
    pill.className = 'mausam-radar-label';
    pill.textContent = isCoarseLocation ? `Approx. ${label} (${accuracyTag})` : label;

    const ringOuter = document.createElement('span');
    ringOuter.className = 'mausam-radar-ring';
    ringOuter.setAttribute('aria-hidden', 'true');
    if (isCoarseLocation) {
      ringOuter.style.borderStyle = 'dashed';
      ringOuter.style.borderColor = 'rgba(245, 158, 11, 0.72)';
      ringOuter.style.width = '78px';
      ringOuter.style.height = '78px';
      ringOuter.style.animation = 'none';
      ringOuter.style.opacity = '0.85';
    }

    const ringInner = document.createElement('span');
    ringInner.className = 'mausam-radar-ring mausam-radar-ring--delayed';
    ringInner.setAttribute('aria-hidden', 'true');
    if (isCoarseLocation) {
      ringInner.style.display = 'none';
    }

    const halo = document.createElement('span');
    halo.className = 'mausam-radar-halo';
    halo.setAttribute('aria-hidden', 'true');
    if (isCoarseLocation) {
      halo.style.background = 'rgba(245, 158, 11, 0.14)';
      halo.style.width = '48px';
      halo.style.height = '48px';
    }

    const core = document.createElement('span');
    core.className = 'mausam-radar-core';
    core.setAttribute('aria-hidden', 'true');
    if (isCoarseLocation) {
      core.style.width = '8px';
      core.style.height = '8px';
      core.style.background = '#F59E0B';
      core.style.boxShadow = '0 0 0 2px rgba(5, 8, 15, 0.9)';
    }

    wrapper.appendChild(ringOuter);
    wrapper.appendChild(ringInner);
    wrapper.appendChild(halo);
    wrapper.appendChild(core);
    wrapper.appendChild(pill);

    if (activePinMarkerRef.current) {
      activePinMarkerRef.current.remove();
    }

    activePinMarkerRef.current = new Marker({ element: wrapper, anchor: 'center' })
      .setLngLat([selectedLocation.lng, selectedLocation.lat])
      .addTo(map);

    // Keep the top-center readout pill synchronized with the active live/pinned location
    const subParts = [
      selectedLocation.district && selectedLocation.district !== label
        ? selectedLocation.district
        : '',
      selectedLocation.state &&
      selectedLocation.state !== label &&
      selectedLocation.state !== selectedLocation.district
        ? selectedLocation.state
        : '',
    ].filter(Boolean);
    setResolvedMapPlace({
      name: label,
      displayName: isCoarseLocation
        ? `Approximate area (${accuracyTag}) · ${label}`
        : subParts.length > 0
        ? `${label}, ${subParts.join(', ')}`
        : label,
      locality: selectedLocation.locality || label,
      streetLine: selectedLocation.streetLine,
      postcode: isCoarseLocation ? undefined : selectedLocation.pincode,
      district: selectedLocation.district || '',
      state: selectedLocation.state || '',
      country: selectedLocation.country || '',
      latitude: selectedLocation.lat,
      longitude: selectedLocation.lng,
      category: isCoarseLocation ? 'Approximate Location' : selectedLocation.category || 'Selected Location',
      dataAvailability: 'LIVE',
      attribution: selectedLocation.weatherStation || 'Selected Location',
    });
  }, [
    activeLocationLabel,
    activeAccuracyMeters,
    selectedLocation.lat,
    selectedLocation.lng,
    selectedLocation.locality,
    selectedLocation.city,
    selectedLocation.district,
    selectedLocation.state,
    selectedLocation.country,
    selectedLocation.streetLine,
    selectedLocation.pincode,
    selectedLocation.category,
    selectedLocation.weatherStation,
    styleRevision,
  ]);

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

  // Sync active weather layer visibility & GSAP timestamp-synchronized radar crossfade
  // (double-buffered A/B raster layers on the existing MapLibre instance — zero map recreation)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const setVis = (layerId: string, visible: boolean) => {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
      }
    };

    const mosdacUrl =
      mosdacStatus?.ok && mosdacStatus.imageUrl && !failedMosdacUrlsRef.current.has(mosdacStatus.imageUrl)
        ? mosdacStatus.imageUrl
        : null;

    setVis('mausam-thermal-glow', activeLayer === 'conditions' || activeLayer === 'agromet' || activeLayer === 'aqi');
    setVis(
      'mausam-cloud-veil',
      showCloudOverlay || activeLayer === 'satellite' || (activeLayer === 'mosdac' && !mosdacUrl)
    );
    setVis('mausam-mosdac-footprint-line', showCloudOverlay || activeLayer === 'mosdac');

    const mosdacSourceId = 'mausam-mosdac-image-src';
    const mosdacLayerId = 'mausam-mosdac-image-layer';
    if (activeLayer === 'mosdac' && mosdacUrl) {
      const existingImgSrc = map.getSource(mosdacSourceId) as
        | { updateImage?: (opts: { url: string; coordinates: typeof MOSDAC_SECTOR_COORDS }) => void }
        | undefined;
      if (existingImgSrc && typeof existingImgSrc.updateImage === 'function') {
        if (lastMosdacImageUrlRef.current !== mosdacUrl) {
          try {
            existingImgSrc.updateImage({
              url: mosdacUrl,
              coordinates: MOSDAC_SECTOR_COORDS,
            });
            lastMosdacImageUrlRef.current = mosdacUrl;
          } catch {
            failedMosdacUrlsRef.current.add(mosdacUrl);
          }
        }
      } else if (!existingImgSrc) {
        try {
          map.addSource(mosdacSourceId, {
            type: 'image',
            url: mosdacUrl,
            coordinates: MOSDAC_SECTOR_COORDS,
          });
          lastMosdacImageUrlRef.current = mosdacUrl;
        } catch {
          failedMosdacUrlsRef.current.add(mosdacUrl);
        }
      }
      if (!map.getLayer(mosdacLayerId) && map.getSource(mosdacSourceId)) {
        const beforeAnchor = map.getLayer('mausam-anchor-halo') ? 'mausam-anchor-halo' : undefined;
        map.addLayer(
          {
            id: mosdacLayerId,
            type: 'raster',
            source: mosdacSourceId,
            layout: { visibility: 'visible' },
            paint: { 'raster-opacity': 0.72, 'raster-fade-duration': 200 },
          },
          beforeAnchor
        );
      } else if (map.getLayer(mosdacLayerId)) {
        map.setLayoutProperty(mosdacLayerId, 'visibility', 'visible');
      }
    } else if (map.getLayer(mosdacLayerId)) {
      map.setLayoutProperty(mosdacLayerId, 'visibility', 'none');
    }

    const wantsRadar = activeLayer === 'radar' || activeLayer === 'rain';
    const frameTimestamp = activeRadarFrame?.frame?.time ?? null;

    radarCrossfadeRef.current?.syncFrame({
      visible: wantsRadar,
      tileUrl: activeRadarTileUrl,
      frameTimestamp,
      opacity: activeLayer === 'radar' ? 0.72 : 0.56,
      playbackSpeed,
      reducedMotion,
      beforeLayerId: 'mausam-anchor-halo',
      onFrameSynced: (ts) => {
        setSyncedRadarTimestamp(typeof ts === 'number' ? ts : null);
      },
    });
  }, [
    activeLayer,
    showCloudOverlay,
    mosdacStatus,
    activeRadarTileUrl,
    activeRadarFrame?.frame?.time,
    playbackSpeed,
    reducedMotion,
    styleRevision,
  ]);

  // Fetch truthful ISRO MOSDAC / INSAT-3D/3DR status when MOSDAC layer is selected
  useEffect(() => {
    if (activeLayer !== 'mosdac') return;
    const controller = new AbortController();
    let cancelled = false;

    fetchMosdacSatelliteStatus(mosdacChannel, controller.signal)
      .then((status) => {
        if (!cancelled) setMosdacStatus(status);
      })
      .catch(() => {
        // Ignore abort errors cleanly
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeLayer, mosdacChannel]);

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

  // React directly to ExploreWorkspace's ResizeObserver measurements on the actual .explore-map-stage container
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !stageBounded || !stageSize) return;
    const { width, height } = stageSize;
    if (width <= 0 || height <= 0) return;

    map.resize();
    resizeWindCanvasRef.current?.();

    if (projectionRef.current === 'globe' && !map.isMoving() && map.getZoom() < 2.55) {
      const nextZoom = computeStageGlobeZoom(width, height);
      if (Math.abs(map.getZoom() - nextZoom) > 0.08) {
        safeEaseTo(map, { zoom: nextZoom, duration: 220, essential: true });
      }
    }
  }, [stageSize, stageBounded, projection]);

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
          (showWindVectorsRef.current || showCloudOverlayRef.current) &&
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
          (!showWindVectorsRef.current && !showCloudOverlayRef.current) ||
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
          if (showWindVectorsRef.current) {
            ctx.beginPath();
            ctx.moveTo(prevPt.x, prevPt.y);
            ctx.lineTo(nextPt.x, nextPt.y);
            ctx.strokeStyle =
              speedRatio > 0.68
                ? `rgba(245, 158, 11, ${(alpha * 0.92).toFixed(3)})`
                : `rgba(96, 165, 250, ${(alpha * 0.9).toFixed(3)})`;
            ctx.lineWidth = speedRatio > 0.68 ? 1.55 : 1.25;
            ctx.lineCap = 'round';
            ctx.stroke();
          }
          if (showCloudOverlayRef.current && i % 2 === 0) {
            const dx = nextPt.x - prevPt.x;
            const dy = nextPt.y - prevPt.y;
            const cloudAlpha = Math.min(0.42, (0.16 + speedRatio * 0.22) * Math.sin((p.age / p.maxAge) * Math.PI));
            ctx.beginPath();
            ctx.moveTo(prevPt.x - dx * 1.4, prevPt.y - dy * 1.4);
            ctx.lineTo(nextPt.x + dx * 0.8, nextPt.y + dy * 0.8);
            ctx.strokeStyle = `rgba(226, 232, 240, ${cloudAlpha.toFixed(3)})`;
            ctx.lineWidth = 4.5 + speedRatio * 3.0;
            ctx.lineCap = 'round';
            ctx.stroke();
          }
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
          (!showWindVectorsRef.current && !showCloudOverlayRef.current) ||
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
  }, [activeLayer, globalField, windFlowPaused, showWindVectors, showCloudOverlay, reducedMotion, styleRevision]);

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
      const isTimestampLocked =
        activeRadarFrame?.frame?.time !== undefined &&
        syncedRadarTimestamp === activeRadarFrame.frame.time;
      const isOverzoomed = cameraZoom > RAINVIEWER_MAX_NATIVE_ZOOM;
      const baseRadarNotice = activeRadarFrame
        ? `RainViewer Radar (${activeRadarFrame.kind}) · ${activeRadarFrame.frame.formattedTime || activeRadarFrame.frame.relativeLabel || 'Recent'}${isTimestampLocked ? ' · Synced' : ''}`
        : 'RainViewer Radar · Observed precipitation coverage where radar stations operate';
      return isOverzoomed
        ? `${baseRadarNotice} · Radar source resolution limited at this zoom (max native Z${RAINVIEWER_MAX_NATIVE_ZOOM})`
        : baseRadarNotice;
    }
    if (activeLayer === 'mosdac') {
      const bandLabel = mosdacChannel.toUpperCase();
      if (mosdacStatus?.ok) {
        return `ISRO MOSDAC · ${mosdacStatus.satellite} (${bandLabel}) · Live Sector Overlay`;
      }
      return `ISRO MOSDAC (${bandLabel}) · Direct feed offline · showing cloud cover grid`;
    }
    if (activeLayer === 'wind') {
      return globalField?.status === 'LIVE'
        ? 'Global 10m Wind Streamlines · Open-Meteo Global Model Grid'
        : 'Syncing Open-Meteo Global 10m Wind Vectors…';
    }
    return `Global Coverage · ${styleProviderLabel}`;
  }, [
    activeLayer,
    mosdacChannel,
    mosdacStatus,
    activeRadarFrame,
    globalField,
    overlayNotice,
    styleProviderLabel,
    syncedRadarTimestamp,
    cameraZoom,
  ]);

  return (
    <div
      className={`mausam-map-surface global-map-shell ${embedded ? 'global-map-shell--embedded' : ''} ${stageBounded ? 'global-map-shell--stage-bounded' : ''}`}
      data-map-interactive="true"
    >
      <div
        ref={containerRef}
        data-stage-bounded={stageBounded ? 'true' : 'false'}
        data-stage-width={stageSize?.width ?? undefined}
        data-stage-height={stageSize?.height ?? undefined}
        className="global-map-canvas"
        aria-label="MAUSAM interactive global world weather map"
      />

      {/* Real Global Wind Streamlines Overlay Canvas */}
      <canvas ref={windCanvasRef} className="global-wind-canvas" aria-hidden="true" />

      {dropPinMode && (
        <div
          role="status"
          className={`pointer-events-none left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-[#F59E0B] text-[#05080F] text-xs font-semibold shadow-lg whitespace-nowrap ${
            stageBounded ? 'absolute top-3' : 'fixed top-[104px]'
          }`}
        >
          Click your exact spot on the map to drop a pin
        </div>
      )}

      {/* Top-Center Projection Switcher (embedded mode only; Explore mode renders inside FloatingBrandBar center column to prevent collisions) */}
      <div
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 max-w-[calc(100%-24px)] ${
          embedded || stageBounded
            ? 'top-2.5'
            : 'explore-map-status-anchor hidden min-[1200px]:flex'
        }`}
      >
        <div className="flex items-center gap-2 max-w-full">
          {embedded && onProjectionChange && (
            <div
              role="group"
              aria-label="Map projection mode"
              className="pointer-events-auto spatial-hud-surface rounded-full p-1 flex items-center gap-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => onProjectionChange('globe')}
                aria-pressed={projection === 'globe'}
                className={`min-h-[30px] px-3 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap transition-colors ${
                  projection === 'globe'
                    ? 'bg-[#2563EB] text-[#F8FAFC] obs-glow-active'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <Globe2 className="w-3.5 h-3.5" />
                <span>Globe</span>
              </button>
              <button
                type="button"
                onClick={() => onProjectionChange('mercator')}
                aria-pressed={projection === 'mercator'}
                className={`min-h-[30px] px-3 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap transition-colors ${
                  projection === 'mercator'
                    ? 'bg-[#2563EB] text-[#F8FAFC] obs-glow-active'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Flat Map</span>
              </button>
            </div>
          )}

          {!embedded && (activeLayer === 'mosdac' || activeLayer === 'radar' || activeLayer === 'rain' || overlayNotice) && (
            <div
              className="spatial-hud-surface rounded-full px-3 py-1 hidden xl:flex items-center gap-2 text-[10px] font-mono text-[var(--m-text-secondary)] max-w-[560px]"
              title={layerCoverageNotice}
            >
              <span className="leading-snug">{layerCoverageNotice}</span>
              <span className="opacity-40 shrink-0">·</span>
              <span className="text-[var(--m-text-muted)] tabular-nums shrink-0 whitespace-nowrap">
                Z{cameraZoom.toFixed(1)}
              </span>
            </div>
          )}
        </div>

        {/* Settled Map Centre Geographic Readout (resolved on moveend) */}
        {resolvedMapPlace && (
          <div
            aria-live="polite"
            className="pointer-events-auto spatial-hud-surface rounded-full px-3 py-1 flex items-center gap-2 text-[10px] font-mono text-[var(--m-text-secondary)] max-w-full"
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
            <Compass className="w-3 h-3 text-[#60A5FA] shrink-0" />
            <span className="text-[var(--m-text-primary)] font-semibold truncate">
              {resolvedMapPlace.displayName}
            </span>
            <span className="opacity-40 shrink-0">·</span>
            <span className="text-[var(--m-text-muted)] tabular-nums shrink-0 whitespace-nowrap">
              {Math.abs(resolvedMapPlace.latitude).toFixed(4)}°
              {resolvedMapPlace.latitude >= 0 ? 'N' : 'S'},{' '}
              {Math.abs(resolvedMapPlace.longitude).toFixed(4)}°
              {resolvedMapPlace.longitude >= 0 ? 'E' : 'W'}
            </span>
          </div>
        )}
      </div>

      {/* Style Loading Indicator */}
      {isStyleLoading && (
        <div
          role="status"
          className="absolute inset-0 z-20 flex items-center justify-center bg-[#05080F]/75 backdrop-blur-xs pointer-events-none"
        >
          <div className="spatial-hud-surface-elevated rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs font-mono text-[#F8FAFC]">
            <Loader2 className="w-4 h-4 text-[#3B82F6] animate-spin" />
            <span>Loading Global Atmospheric World Map…</span>
          </div>
        </div>
      )}

      {/* Street-Level Nearby Roads, Landmarks & Shops Directory (visible at zoom >= 14) */}
      {cameraZoom >= 14 && nearbyPois.length > 0 && (
        <div
          className="spatial-hud-surface-elevated absolute left-3 bottom-28 z-20 rounded-xl overflow-hidden text-xs max-w-[min(300px,calc(100vw-24px))]"
          aria-label="Nearby roads, landmarks, and shops"
        >
          <button
            type="button"
            onClick={() => setPoiListExpanded((prev) => !prev)}
            aria-expanded={poiListExpanded}
            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#93C5FD] hover:bg-[#1E293B]/60 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <MapPin className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
              <span className="truncate">
                Roads, Landmarks &amp; Shops ({nearbyPois.length})
              </span>
            </span>
            {poiListExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>
          {poiListExpanded && (
            <div className="max-h-48 overflow-y-auto px-3 pb-2 divide-y divide-slate-700/40">
              {nearbyPois.slice(0, 25).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    mapRef.current?.flyTo({ center: [item.lon, item.lat], zoom: 17 });
                  }}
                  className="w-full py-1.5 flex items-center justify-between gap-2 text-left text-[11px] text-[#F8FAFC] hover:text-[#93C5FD] cursor-pointer"
                >
                  <span className="truncate">{item.name}</span>
                  <span className="text-[10px] font-mono uppercase text-[#94A3B8] shrink-0">
                    {item.category}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Explicit Basemap Error / Retry Banner (never silently replaced with India-only fallback) */}
      {mapError && (
        <div
          role="alert"
          className="absolute bottom-24 left-1/2 -translate-x-1/2 z-30 spatial-hud-surface-elevated rounded-xl px-4 py-3 flex items-center gap-3 text-xs max-w-[min(460px,calc(100vw-24px))]"
        >
          <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0" />
          <span className="text-[#94A3B8]">{mapError}</span>
          <button
            type="button"
            onClick={handleRetryBasemap}
            className="min-h-[34px] px-3 rounded-full bg-[#2563EB] text-[#F8FAFC] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap hover:bg-[#3B82F6]"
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
