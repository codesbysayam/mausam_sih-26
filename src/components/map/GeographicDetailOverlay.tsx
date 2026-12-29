// ====================================================================
// MAUSAM — Shared Hyperlocal Geographic Detail Overlay
// Engine-specific thin render adapters backed by geographicDetailService:
//   1. attachMapLibreGeographicDetail(map, options) — MapLibre GL JS
//   2. LeafletGeographicDetailOverlay — React-Leaflet component
//   3. attachLeafletGeographicDetailLayer(map, options) — Raw Leaflet
//   4. GeographicDetailControl — Compact toggle + category filter UI
//
// Strictly preserves existing basemap/weather/radar/cyclone/warning layers,
// cleans up ONLY MAUSAM-owned overlay layers, debounces moveend (520ms),
// aborts stale requests, respects reduced-motion and hidden tabs, and
// displays source attribution + incomplete-coverage notice honestly.
// ====================================================================

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useMap } from 'react-leaflet';
import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl';
import { Layers, ChevronDown, ChevronUp, Info } from 'lucide-react';
import {
  DEFAULT_CATEGORY_VISIBILITY,
  GEOGRAPHIC_CATEGORIES,
  GEO_DETAIL_MOVEEND_DEBOUNCE_MS,
  INCOMPLETE_COVERAGE_NOTICE,
  MAUSAM_GEO_ATTRIBUTION_TEXT,
  MAUSAM_GEO_DETAIL_LAYER_IDS,
  MAUSAM_GEO_DETAIL_SOURCE_ID,
  PROFILE_CATEGORY_DEFAULTS,
  getCategoryColor,
  resolveDetailBand,
  type GeographicCategoryId,
  type GeographicCategoryVisibility,
  type GeographicDetailProfile,
} from '../../config/geographicDetailConfig';
import {
  buildFeatureCollection,
  featurePropsToDetail,
  fetchGeographicDetailForViewport,
  type GeoBounds,
  type GeographicFeature,
} from '../../services/map/geographicDetailService';
import { MAUSAM_MAP_FONT } from '../../utils/map/fixGlyphFonts';
import { isMapStyleReady } from './mapStyleLifecycle';
import { installGlobalGeographicLabels } from './layers/installGlobalGeographicLabels';

export interface GeographicDetailAdapterOptions {
  enabled?: boolean;
  profile?: GeographicDetailProfile;
  categories?: Partial<GeographicCategoryVisibility>;
  theme?: 'dark' | 'light';
  /** Reduce label density in 3D globe mode */
  isGlobeProjection?: boolean;
  /** Optional MapLibre layer ID to insert geo-detail layers beneath (keeps beacons/tracks on top) */
  beforeLayerId?: string;
  /** Include verified IMD & DWR station points inside bounds */
  includeVerifiedStations?: boolean;
  /** Include curated reference settlements at z5–10.9 (useful on raster Leaflet maps) */
  includeCuratedReferences?: boolean;
  /** Callback when a user clicks a geographic detail feature */
  onFeatureSelect?: (feature: GeographicFeature) => void;
  /** Callback when loading/status changes */
  onStatusChange?: (status: {
    loading: boolean;
    levelLabel: string;
    featureCount: number;
    warning?: string;
  }) => void;
}

export interface GeographicDetailController {
  updateOptions: (next: Partial<GeographicDetailAdapterOptions>) => void;
  refreshNow: () => void;
  destroy: () => void;
}

function collectExistingVectorNames(map: MapLibreMap): Set<string> {
  const names = new Set<string>();
  try {
    const rendered = map.queryRenderedFeatures(undefined, {
      layers: [
        'place_label_city',
        'place_label_town',
        'place_label_village',
        'place_label_suburb',
        'place_label_neighbourhood',
        'mausam-geo-park-labels',
        'mausam-geo-aerodrome-labels',
        'mausam-geo-poi-transit',
        'mausam-geo-poi-medical',
        'mausam-geo-poi-education',
        'mausam-geo-poi-civic-landmark',
      ].filter((id) => Boolean(map.getLayer(id))),
    });
    for (const f of rendered) {
      const p = (f.properties || {}) as Record<string, unknown>;
      const raw = p['name:en'] ?? p.name_en ?? p.name ?? '';
      if (typeof raw === 'string' && raw.trim()) {
        names.add(raw.trim().toLowerCase());
      }
    }
  } catch {
    // Style may not support querying all candidate layers
  }
  return names;
}

function applyVectorLayerVisibility(
  map: MapLibreMap,
  enabled: boolean,
  visibility: GeographicCategoryVisibility
): void {
  if (!isMapStyleReady(map)) return;
  for (const cat of GEOGRAPHIC_CATEGORIES) {
    const visible = enabled && visibility[cat.id];
    for (const layerId of cat.vectorLayerIds) {
      if (map.getLayer(layerId)) {
        try {
          map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
        } catch {
          // Ignore non-fatal layout updates
        }
      }
    }
  }
}

function resolveBeforeLayer(map: MapLibreMap, preferred?: string): string | undefined {
  if (preferred && map.getLayer(preferred)) return preferred;
  for (const candidate of [
    'mausam-anchor-halo',
    'mausam-anchor-dots',
    'ug-circles-fill',
    'ug-lines-layer',
    'ug-markers-halo',
  ]) {
    if (map.getLayer(candidate)) return candidate;
  }
  return undefined;
}

function ensureMapLibreGeoDetailLayers(
  map: MapLibreMap,
  theme: 'dark' | 'light',
  beforeLayerId?: string,
  isGlobe = false
): void {
  if (!isMapStyleReady(map)) return;

  if (!map.getSource(MAUSAM_GEO_DETAIL_SOURCE_ID)) {
    map.addSource(MAUSAM_GEO_DETAIL_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  const beforeId = resolveBeforeLayer(map, beforeLayerId);
  const textColor = theme === 'light' ? '#1e293b' : '#dce6f2';
  const haloColor = theme === 'light' ? 'rgba(248,250,252,0.92)' : 'rgba(5,9,18,0.94)';

  if (!map.getLayer('mausam-geo-detail-points')) {
    try {
      map.addLayer(
        {
          id: 'mausam-geo-detail-points',
          type: 'circle',
          source: MAUSAM_GEO_DETAIL_SOURCE_ID,
          filter: ['!=', ['get', 'isStation'], true],
          minzoom: 11,
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 15, 3.6, 17, 4.6],
            'circle-color': [
              'match',
              ['get', 'category'],
              'transport',
              '#E0BC7A',
              'healthcare',
              '#E69A8E',
              'education',
              '#A4C0D6',
              'civic',
              '#D9D1C0',
              'parks',
              '#86EFAC',
              'waterways',
              '#7DD3FC',
              'businesses',
              '#BDB6A7',
              '#CBD5E1',
            ],
            'circle-stroke-color': haloColor,
            'circle-stroke-width': 1,
            'circle-opacity': 0.88,
          },
        },
        beforeId
      );
    } catch {
      // Non-fatal fallback
    }
  }

  if (!map.getLayer('mausam-geo-detail-labels')) {
    try {
      map.addLayer(
        {
          id: 'mausam-geo-detail-labels',
          type: 'symbol',
          source: MAUSAM_GEO_DETAIL_SOURCE_ID,
          filter: ['!=', ['get', 'isStation'], true],
          minzoom: 11,
          layout: {
            'text-field': ['get', 'name'],
            'text-font': [...MAUSAM_MAP_FONT],
            'text-size': ['interpolate', ['linear'], ['zoom'], 11, 9.5, 14, 11, 17, 12.5],
            'text-anchor': 'top',
            'text-offset': [0, 0.55],
            'text-padding': isGlobe ? 8 : 4,
            'text-max-width': 9,
            'text-allow-overlap': false,
            'text-optional': true,
          },
          paint: {
            'text-color': textColor,
            'text-halo-color': haloColor,
            'text-halo-width': 1.35,
          },
        },
        beforeId
      );
    } catch {
      // Non-fatal fallback
    }
  }

  if (!map.getLayer('mausam-geo-detail-stations')) {
    try {
      map.addLayer(
        {
          id: 'mausam-geo-detail-stations',
          type: 'circle',
          source: MAUSAM_GEO_DETAIL_SOURCE_ID,
          filter: ['==', ['get', 'isStation'], true],
          minzoom: 5,
          paint: {
            'circle-radius': ['case', ['==', ['get', 'stationType'], 'IMD_DWR'], 5, 3.6],
            'circle-color': ['case', ['==', ['get', 'stationType'], 'IMD_DWR'], '#3B82F6', '#93C5FD'],
            'circle-stroke-color': '#F8FAFC',
            'circle-stroke-width': 1.4,
            'circle-opacity': 0.92,
          },
        },
        beforeId
      );
    } catch {
      // Non-fatal fallback
    }
  }

  if (!map.getLayer('mausam-geo-detail-station-labels')) {
    try {
      map.addLayer(
        {
          id: 'mausam-geo-detail-station-labels',
          type: 'symbol',
          source: MAUSAM_GEO_DETAIL_SOURCE_ID,
          filter: ['==', ['get', 'isStation'], true],
          minzoom: 7,
          layout: {
            'text-field': ['get', 'name'],
            'text-font': [...MAUSAM_MAP_FONT],
            'text-size': ['interpolate', ['linear'], ['zoom'], 7, 9, 12, 10.5],
            'text-anchor': 'top',
            'text-offset': [0, 0.7],
            'text-padding': 5,
            'text-optional': true,
            'text-allow-overlap': false,
          },
          paint: {
            'text-color': theme === 'light' ? '#1d4ed8' : '#93c5fd',
            'text-halo-color': haloColor,
            'text-halo-width': 1.35,
          },
        },
        beforeId
      );
    } catch {
      // Non-fatal fallback
    }
  }
}

function removeMapLibreGeoDetailLayers(map: MapLibreMap): void {
  try {
    for (const layerId of MAUSAM_GEO_DETAIL_LAYER_IDS) {
      if (map.getLayer(layerId)) {
        map.removeLayer(layerId);
      }
    }
    if (map.getSource(MAUSAM_GEO_DETAIL_SOURCE_ID)) {
      map.removeSource(MAUSAM_GEO_DETAIL_SOURCE_ID);
    }
  } catch {
    // Map may already be disposed
  }
}

/**
 * Attaches the unified hyperlocal geographic detail overlay directly to a
 * MapLibre GL map instance. Safe across style reloads and clean on unmount.
 */
export function attachMapLibreGeographicDetail(
  map: MapLibreMap,
  initialOptions: GeographicDetailAdapterOptions = {}
): GeographicDetailController {
  let opts: GeographicDetailAdapterOptions = {
    enabled: true,
    profile: 'standard',
    theme: 'dark',
    includeVerifiedStations: true,
    includeCuratedReferences: false,
    ...initialOptions,
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  let controller: AbortController | null = null;
  let destroyed = false;

  const getVisibility = (): GeographicCategoryVisibility => ({
    ...PROFILE_CATEGORY_DEFAULTS[opts.profile ?? 'standard'],
    ...(opts.categories ?? {}),
  });

  const setSourceData = (fc: GeoJSON.FeatureCollection) => {
    if (destroyed || !isMapStyleReady(map)) return;
    const src = map.getSource(MAUSAM_GEO_DETAIL_SOURCE_ID) as GeoJSONSource | undefined;
    if (src) {
      src.setData(fc);
    }
  };

  const syncLayerSetup = () => {
    if (destroyed || !isMapStyleReady(map)) return;
    installGlobalGeographicLabels(map);
    ensureMapLibreGeoDetailLayers(
      map,
      opts.theme ?? 'dark',
      opts.beforeLayerId,
      Boolean(opts.isGlobeProjection)
    );
    applyVectorLayerVisibility(map, opts.enabled !== false, getVisibility());
    const overlayVis = opts.enabled !== false ? 'visible' : 'none';
    for (const id of MAUSAM_GEO_DETAIL_LAYER_IDS) {
      if (map.getLayer(id)) {
        try {
          map.setLayoutProperty(id, 'visibility', overlayVis);
        } catch {
          // Ignore layout error
        }
      }
    }
    if (map.getLayer('mausam-geo-detail-labels')) {
      try {
        map.setLayoutProperty(
          'mausam-geo-detail-labels',
          'text-padding',
          opts.isGlobeProjection ? 8 : 4
        );
      } catch {
        // Ignore
      }
    }
  };

  const executeFetch = async () => {
    if (destroyed || !isMapStyleReady(map)) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (opts.enabled === false) {
      controller?.abort();
      setSourceData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const z = map.getZoom();
    const band = resolveDetailBand(z);
    const b = map.getBounds();
    const bounds: GeoBounds = {
      south: Math.max(-85, b.getSouth()),
      west: Math.max(-180, b.getWest()),
      north: Math.min(85, b.getNorth()),
      east: Math.min(180, b.getEast()),
    };

    controller?.abort();
    const nextController = new AbortController();
    controller = nextController;

    const existingVectorNames = z >= 11 ? collectExistingVectorNames(map) : undefined;
    opts.onStatusChange?.({
      loading: true,
      levelLabel: band.label,
      featureCount: 0,
    });

    try {
      const result = await fetchGeographicDetailForViewport({
        bounds,
        zoom: z,
        categories: getVisibility(),
        profile: opts.profile ?? 'standard',
        signal: nextController.signal,
        existingVectorNames,
        includeVerifiedStations: opts.includeVerifiedStations !== false,
        includeCuratedReferences: Boolean(opts.includeCuratedReferences),
      });

      if (destroyed || nextController.signal.aborted) return;
      setSourceData(buildFeatureCollection(result.features));
      opts.onStatusChange?.({
        loading: false,
        levelLabel: band.label,
        featureCount: result.features.length,
        warning: result.warning,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      opts.onStatusChange?.({
        loading: false,
        levelLabel: band.label,
        featureCount: 0,
        warning: INCOMPLETE_COVERAGE_NOTICE,
      });
    }
  };

  const scheduleFetch = () => {
    if (destroyed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void executeFetch();
    }, GEO_DETAIL_MOVEEND_DEBOUNCE_MS);
  };

  const handleStyleLoad = () => {
    if (destroyed) return;
    syncLayerSetup();
    scheduleFetch();
  };

  const handleClick = (e: MapMouseEvent) => {
    if (destroyed || !opts.onFeatureSelect || !isMapStyleReady(map)) return;
    const interactiveLayers = [
      'mausam-geo-detail-stations',
      'mausam-geo-detail-station-labels',
      'mausam-geo-detail-points',
      'mausam-geo-detail-labels',
    ].filter((id) => Boolean(map.getLayer(id)));
    if (interactiveLayers.length === 0) return;

    try {
      const hits = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });
      if (hits.length === 0) return;
      const top = hits[0];
      const props = (top.properties || {}) as Record<string, unknown>;
      const detail = featurePropsToDetail(props, e.lngLat.lng, e.lngLat.lat);
      if (detail) {
        opts.onFeatureSelect(detail);
      }
    } catch {
      // Ignore query errors
    }
  };

  map.on('style.load', handleStyleLoad);
  map.on('moveend', scheduleFetch);
  map.on('zoomend', scheduleFetch);
  map.on('click', handleClick);

  if (isMapStyleReady(map)) {
    syncLayerSetup();
    scheduleFetch();
  }

  return {
    updateOptions(next) {
      opts = { ...opts, ...next };
      syncLayerSetup();
      scheduleFetch();
    },
    refreshNow() {
      if (timer) clearTimeout(timer);
      void executeFetch();
    },
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      controller?.abort();
      map.off('style.load', handleStyleLoad);
      map.off('moveend', scheduleFetch);
      map.off('zoomend', scheduleFetch);
      map.off('click', handleClick);
      removeMapLibreGeoDetailLayers(map);
    },
  };
}

// ====================================================================
// Raw Leaflet Adapter (for L.map() instances in fallback modes)
// ====================================================================

const LEAFLET_PANE_NAME = 'mausamGeoDetailPane';

export function attachLeafletGeographicDetailLayer(
  map: L.Map,
  initialOptions: GeographicDetailAdapterOptions = {}
): GeographicDetailController {
  let opts: GeographicDetailAdapterOptions = {
    enabled: true,
    profile: 'standard',
    theme: 'dark',
    includeVerifiedStations: true,
    includeCuratedReferences: true,
    ...initialOptions,
  };

  if (!map.getPane(LEAFLET_PANE_NAME)) {
    const pane = map.createPane(LEAFLET_PANE_NAME);
    // Above raster basemap & radar tiles (200-300), below markers (600) & popups (700)
    pane.style.zIndex = '360';
    pane.style.pointerEvents = 'none';
  }

  const group = L.layerGroup([], { pane: LEAFLET_PANE_NAME }).addTo(map);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let controller: AbortController | null = null;
  let destroyed = false;

  const getVisibility = (): GeographicCategoryVisibility => ({
    ...PROFILE_CATEGORY_DEFAULTS[opts.profile ?? 'standard'],
    ...(opts.categories ?? {}),
  });

  const renderFeatures = (features: readonly GeographicFeature[]) => {
    if (destroyed) return;
    group.clearLayers();
    if (opts.enabled === false) return;

    const zoom = map.getZoom();
    const isLight = opts.theme === 'light';
    const labelColor = isLight ? '#0f172a' : '#e2e8f0';
    const labelBg = isLight ? 'rgba(248,250,252,0.86)' : 'rgba(6,10,18,0.84)';
    const labelBorder = isLight ? 'rgba(15,23,42,0.16)' : 'rgba(148,163,184,0.22)';

    // Cap rendered labels to avoid visual crowding at dense zooms
    const maxLabels = zoom >= 14 ? 55 : zoom >= 11 ? 42 : 28;
    let labeled = 0;

    for (const feature of features) {
      const [lon, lat] = feature.center;
      const isStation = feature.category === 'stations';
      const isDwr = feature.stationMeta?.stationType === 'IMD_DWR';
      const color = isStation ? (isDwr ? '#3B82F6' : '#93C5FD') : getCategoryColor(feature.category);

      const marker = L.circleMarker([lat, lon], {
        pane: LEAFLET_PANE_NAME,
        radius: isStation ? (isDwr ? 4.8 : 3.4) : zoom >= 14 ? 3.5 : 2.6,
        color: isLight ? '#0f172a' : '#f8fafc',
        weight: isStation ? 1.3 : 0.9,
        fillColor: color,
        fillOpacity: isStation ? 0.9 : 0.8,
        interactive: true,
      });

      marker.on('click', (ev: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(ev);
        opts.onFeatureSelect?.(feature);
      });

      if (labeled < maxLabels && (isStation ? zoom >= 7 : zoom >= 5)) {
        marker.bindTooltip(feature.name, {
          permanent: zoom >= 11 || isDwr || feature.subcategory === 'Capital',
          direction: 'top',
          offset: [0, -5],
          opacity: 0.94,
          className: 'mausam-geo-detail-tooltip',
        });
        labeled += 1;
      }

      const el = marker.getElement() as HTMLElement | undefined;
      if (el) el.style.pointerEvents = 'auto';

      group.addLayer(marker);
    }

    // Apply scoped tooltip styling via CSS custom properties on container
    const container = map.getContainer();
    container.style.setProperty('--mausam-geo-tip-color', labelColor);
    container.style.setProperty('--mausam-geo-tip-bg', labelBg);
    container.style.setProperty('--mausam-geo-tip-border', labelBorder);
  };

  const executeFetch = async () => {
    if (destroyed) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (opts.enabled === false) {
      controller?.abort();
      group.clearLayers();
      return;
    }

    const b = map.getBounds();
    const zoom = map.getZoom();
    const band = resolveDetailBand(zoom);
    const bounds: GeoBounds = {
      south: Math.max(-85, b.getSouth()),
      west: Math.max(-180, b.getWest()),
      north: Math.min(85, b.getNorth()),
      east: Math.min(180, b.getEast()),
    };

    controller?.abort();
    const nextController = new AbortController();
    controller = nextController;

    opts.onStatusChange?.({
      loading: true,
      levelLabel: band.label,
      featureCount: 0,
    });

    try {
      const result = await fetchGeographicDetailForViewport({
        bounds,
        zoom,
        categories: getVisibility(),
        profile: opts.profile ?? 'standard',
        signal: nextController.signal,
        includeVerifiedStations: opts.includeVerifiedStations !== false,
        includeCuratedReferences: opts.includeCuratedReferences !== false,
      });

      if (destroyed || nextController.signal.aborted) return;
      renderFeatures(result.features);
      opts.onStatusChange?.({
        loading: false,
        levelLabel: band.label,
        featureCount: result.features.length,
        warning: result.warning,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      opts.onStatusChange?.({
        loading: false,
        levelLabel: band.label,
        featureCount: 0,
        warning: INCOMPLETE_COVERAGE_NOTICE,
      });
    }
  };

  const scheduleFetch = () => {
    if (destroyed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void executeFetch();
    }, GEO_DETAIL_MOVEEND_DEBOUNCE_MS);
  };

  map.on('moveend', scheduleFetch);
  map.on('zoomend', scheduleFetch);
  scheduleFetch();

  return {
    updateOptions(next) {
      opts = { ...opts, ...next };
      scheduleFetch();
    },
    refreshNow() {
      if (timer) clearTimeout(timer);
      void executeFetch();
    },
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      controller?.abort();
      map.off('moveend', scheduleFetch);
      map.off('zoomend', scheduleFetch);
      group.clearLayers();
      map.removeLayer(group);
    },
  };
}

/**
 * React-Leaflet drop-in overlay backed by attachLeafletGeographicDetailLayer.
 */
export const LeafletGeographicDetailOverlay: React.FC<GeographicDetailAdapterOptions> = (
  props
) => {
  const map = useMap();
  const controllerRef = useRef<GeographicDetailController | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const ctrl = attachLeafletGeographicDetailLayer(map, propsRef.current);
    controllerRef.current = ctrl;
    return () => {
      ctrl.destroy();
      controllerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    controllerRef.current?.updateOptions(props);
  }, [
    props.enabled,
    props.profile,
    props.theme,
    props.includeVerifiedStations,
    props.includeCuratedReferences,
    props.categories,
    props.onFeatureSelect,
    props.onStatusChange,
  ]);

  return null;
};

// ====================================================================
// Compact "Places & Geographic Detail" Control UI
// ====================================================================

export interface GeographicDetailControlProps {
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  categories: GeographicCategoryVisibility;
  onToggleCategory: (id: GeographicCategoryId) => void;
  levelLabel?: string;
  featureCount?: number;
  loading?: boolean;
  placement?: 'top-left' | 'bottom-right';
  className?: string;
}

export const GeographicDetailControl: React.FC<GeographicDetailControlProps> = ({
  enabled,
  onToggleEnabled,
  categories,
  onToggleCategory,
  levelLabel,
  featureCount,
  loading = false,
  placement = 'top-left',
  className = '',
}) => {
  const [expanded, setExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!expanded) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setExpanded(false);
        toggleBtnRef.current?.focus();
      }
    };

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (rootRef.current && target && !rootRef.current.contains(target)) {
        setExpanded(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [expanded]);

  const isBottomRight = placement === 'bottom-right';

  return (
    <div
      ref={rootRef}
      data-testid="places-detail-control"
      data-placement={placement}
      className={`relative rounded-xl bg-[#0b1019]/92 border border-white/15 text-slate-100 backdrop-blur-md shadow-lg text-[11px] font-mono mausam-places-detail-control ${className}`}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1 px-2 min-h-[40px] sm:min-h-[34px]">
        <button
          type="button"
          onClick={() => onToggleEnabled(!enabled)}
          aria-pressed={enabled}
          aria-label="Places & Detail"
          className={`inline-flex items-center gap-1.5 px-1.5 min-h-[32px] rounded cursor-pointer transition-colors m-focus-ring ${
            enabled ? 'text-[#93c5fd] font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle Places & Geographic Detail overlay"
        >
          <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="mausam-places-label-full whitespace-nowrap">Places &amp; Detail</span>
          <span className="mausam-places-label-short whitespace-nowrap">Places</span>
        </button>

        {levelLabel && (
          <span className="mausam-places-scope text-[10px] text-slate-400 border-l border-white/10 pl-1.5 whitespace-nowrap">
            {loading
              ? 'Loading…'
              : `${levelLabel}${typeof featureCount === 'number' && featureCount > 0 ? ` · ${featureCount}` : ''}`}
          </span>
        )}

        <button
          ref={toggleBtnRef}
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-haspopup="true"
          aria-label={
            expanded
              ? 'Hide Places & Detail categories'
              : 'Show Places & Detail categories'
          }
          className="ml-0.5 min-w-[28px] min-h-[32px] inline-flex items-center justify-center rounded hover:bg-white/10 text-slate-300 cursor-pointer m-focus-ring"
        >
          {expanded ? (
            isBottomRight ? (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            )
          ) : isBottomRight ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded && (
        <div
          role="dialog"
          aria-label="Places & Detail options"
          className={`${
            isBottomRight
              ? 'absolute bottom-full right-0 mb-1.5 z-40 rounded-xl bg-[#0b1019]/96 border border-white/15 shadow-2xl backdrop-blur-md'
              : 'border-t border-white/10'
          } px-2.5 py-2.5 flex flex-col gap-2 w-[252px] max-w-[calc(100vw-24px)] max-h-[min(52dvh,320px)] overflow-y-auto overscroll-contain`}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
            <span className="text-[11px] font-semibold text-slate-100 whitespace-nowrap">
              Places &amp; Detail
            </span>
            {levelLabel && (
              <span className="text-[10px] text-[#93c5fd] whitespace-nowrap">
                {loading
                  ? 'Loading…'
                  : `${levelLabel}${typeof featureCount === 'number' && featureCount > 0 ? ` · ${featureCount}` : ''}`}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GEOGRAPHIC_CATEGORIES.map((cat) => {
              const active = Boolean(categories[cat.id]);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onToggleCategory(cat.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1 px-2 min-h-[30px] rounded-md border text-[10px] cursor-pointer transition-colors m-focus-ring ${
                    active
                      ? 'bg-white/10 border-[#60a5fa]/50 text-white'
                      : 'bg-transparent border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: cat.color }}
                    aria-hidden="true"
                  />
                  <span>{cat.shortLabel}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-start gap-1 text-[9.5px] text-slate-400 leading-snug pt-1 border-t border-white/10">
            <Info className="w-3 h-3 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {INCOMPLETE_COVERAGE_NOTICE} {MAUSAM_GEO_ATTRIBUTION_TEXT}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export function createInitialCategoryVisibility(
  profile: GeographicDetailProfile = 'standard'
): GeographicCategoryVisibility {
  return { ...DEFAULT_CATEGORY_VISIBILITY, ...PROFILE_CATEGORY_DEFAULTS[profile] };
}
