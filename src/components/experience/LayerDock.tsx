// ====================================================================
// MAUSAM Interactive Atmospheric Layer Dock & Global Station Directory
// Collapsible desktop rail (and <1024px drawer) with domain-grouped layers,
// truthful GLOBAL vs INDIA coverage indicators, active scientific scale
// legend, quick continent jumps, and accessible Global Hubs (42) +
// India State Stations (36) selector.
// ====================================================================

import React, { useMemo, useState } from 'react';
import type { LocationRecord } from '../../types';
import {
  FORECAST_MODEL_OPTIONS,
  InspectedSpatialFeature,
  LayerCategory,
  SPATIAL_LAYERS,
  SpatialLayerId,
  useExperience,
} from '../../context/ExperienceContext';
import {
  GLOBAL_MAJOR_ANCHORS,
  type GlobalAnchorCity,
  type WorldRegionKey,
} from '../../config/globalMapConfig';
import { MOSDAC_CHANNELS, type MosdacChannelId } from '../../services/mosdacService';
import { getLayerProvenanceBadge } from '../../services/modelProvenanceService';
import {
  getActiveCalibrationManifest,
  MINIMUM_CALIBRATION_SAMPLE_GATE,
} from '../../services/modelCalibrationService';
import { speedDirToUv } from '../../services/windComponentService';
import { getMergedStatePoints } from '../scene/geoMath';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudRain,
  Gauge,
  Globe2,
  Layers,
  MapPin,
  Orbit,
  Palette,
  Pause,
  Play,
  Radio,
  Satellite,
  Sprout,
  Thermometer,
  Wind,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MAUSAM_MOTION, MOTION_SPRING, useMausamMotion } from '../../motion';
import {
  getScaleLegendLabels,
  isCustomizableOverlayId,
  type CustomizableOverlayId,
} from '../../utils/overlayColorScales';
import { ColorScaleCustomizerModal } from './ColorScaleCustomizerModal';

const CATEGORY_ORDER: LayerCategory[] = [
  'Atmosphere',
  'Precipitation',
  'Environment',
  'Hazards',
  'Agriculture',
];

const LAYER_DATA_MODE: Record<SpatialLayerId, 'MODEL' | 'OBS' | 'SAT' | 'OFFICIAL'> = {
  conditions: 'MODEL',
  wind: 'MODEL',
  rain: 'MODEL',
  radar: 'OBS',
  satellite: 'MODEL',
  mosdac: 'SAT',
  aqi: 'MODEL',
  warnings: 'OFFICIAL',
  cyclones: 'OFFICIAL',
  agromet: 'MODEL',
};

const QUICK_WORLD_REGIONS: Array<{ key: WorldRegionKey; label: string }> = [
  { key: 'global', label: 'World' },
  { key: 'northAmerica', label: 'N. America' },
  { key: 'southAmerica', label: 'S. America' },
  { key: 'europe', label: 'Europe' },
  { key: 'africa', label: 'Africa' },
  { key: 'asia', label: 'Asia' },
  { key: 'southAsia', label: 'India' },
  { key: 'australia', label: 'Oceania' },
];

function LayerIcon({
  layerId,
  color,
}: {
  layerId: SpatialLayerId;
  color: string;
}) {
  const props = { className: 'w-4 h-4 shrink-0', style: { color } };
  switch (layerId) {
    case 'conditions':
      return <Thermometer {...props} />;
    case 'wind':
      return <Wind {...props} />;
    case 'rain':
      return <CloudRain {...props} />;
    case 'radar':
      return <Radio {...props} />;
    case 'satellite':
      return <Cloud {...props} />;
    case 'mosdac':
      return <Satellite {...props} />;
    case 'aqi':
      return <Gauge {...props} />;
    case 'warnings':
      return <AlertTriangle {...props} />;
    case 'cyclones':
      return <Orbit {...props} />;
    case 'agromet':
      return <Sprout {...props} />;
    default:
      return <Thermometer {...props} />;
  }
}

interface LayerDockProps {
  onSelectLocation?: (loc: LocationRecord) => void;
  externalMobileOpen?: boolean;
  onExternalMobileClose?: () => void;
  currentWindSpeedKmh?: number | null;
  currentWindDirectionDeg?: number | null;
}

export const LayerDock: React.FC<LayerDockProps> = ({
  onSelectLocation,
  externalMobileOpen = false,
  onExternalMobileClose,
  currentWindSpeedKmh = null,
  currentWindDirectionDeg = null,
}) => {
  const {
    activeLayer,
    setActiveLayer,
    activeLayerDef,
    forecastModel,
    mosdacChannel,
    setMosdacChannel,
    setInspectedFeature,
    flyCameraTo,
    flyToWorldRegion,
    isWindFlowPaused,
    setIsWindFlowPaused,
    showWindVectors,
    setShowWindVectors,
    showCloudOverlay,
    setShowCloudOverlay,
    customOverlayScales,
    setCustomOverlayScales,
  } = useExperience();

  const activeSourceOption = useMemo(
    () =>
      FORECAST_MODEL_OPTIONS.find((opt) => opt.id === forecastModel) ||
      FORECAST_MODEL_OPTIONS[0],
    [forecastModel]
  );

  const windComponents = useMemo(() => {
    if (
      typeof currentWindSpeedKmh !== 'number' ||
      !Number.isFinite(currentWindSpeedKmh) ||
      typeof currentWindDirectionDeg !== 'number' ||
      !Number.isFinite(currentWindDirectionDeg)
    ) {
      return null;
    }
    return speedDirToUv(currentWindSpeedKmh, currentWindDirectionDeg);
  }, [currentWindSpeedKmh, currentWindDirectionDeg]);

  const activeLayerManifest = useMemo(() => {
    if (
      activeLayer === 'conditions' ||
      activeLayer === 'wind' ||
      activeLayer === 'rain' ||
      activeLayer === 'satellite'
    ) {
      return getActiveCalibrationManifest(activeLayer, activeSourceOption.sourceKey);
    }
    return null;
  }, [activeLayer, activeSourceOption.sourceKey]);

  const [isDesktopCollapsed, setIsDesktopCollapsed] = useState(false);
  const [activeRailTab, setActiveRailTab] = useState<'layers' | 'stations'>('layers');
  const [stationScope, setStationScope] = useState<'global' | 'india'>('global');
  const [stationFilter, setStationFilter] = useState('');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isScaleModalOpen, setIsScaleModalOpen] = useState(false);
  const [isLegendExpanded, setIsLegendExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth >= 1500 && window.innerHeight >= 850;
  });
  const { reducedMotion } = useMausamMotion();

  const customizableOverlayId: CustomizableOverlayId = isCustomizableOverlayId(activeLayer)
    ? activeLayer
    : 'wind';
  const activeLegendScale = useMemo(() => {
    if (isCustomizableOverlayId(activeLayer)) {
      return getScaleLegendLabels(activeLayer, customOverlayScales);
    }
    return {
      min: activeLayerDef.legendMin,
      mid: activeLayerDef.legendMid,
      max: activeLayerDef.legendMax,
      unit: activeLayerDef.unit,
      gradientCss: activeLayerDef.gradientCss,
      isCustom: false,
    };
  }, [activeLayer, activeLayerDef, customOverlayScales]);

  const stationPoints = useMemo(() => getMergedStatePoints(), []);

  const filteredGlobalHubs = useMemo(() => {
    const q = stationFilter.trim().toLowerCase();
    if (!q) return GLOBAL_MAJOR_ANCHORS;
    return GLOBAL_MAJOR_ANCHORS.filter(
      (hub) =>
        hub.city.toLowerCase().includes(q) ||
        hub.country.toLowerCase().includes(q) ||
        hub.continent.toLowerCase().includes(q) ||
        hub.iso2.toLowerCase().includes(q)
    );
  }, [stationFilter]);

  const filteredStations = useMemo(() => {
    const q = stationFilter.trim().toLowerCase();
    if (!q) return stationPoints;
    return stationPoints.filter(
      (pt) =>
        pt.state.name.toLowerCase().includes(q) ||
        (pt.state.city || '').toLowerCase().includes(q) ||
        pt.code.toLowerCase().includes(q)
    );
  }, [stationPoints, stationFilter]);

  const handleSelectGlobalHub = (hub: GlobalAnchorCity) => {
    if (onSelectLocation) {
      onSelectLocation(hub);
    }
    setInspectedFeature({
      kind: 'location',
      id: hub.id,
      title: hub.city,
      subtitle: `${hub.country} · ${hub.continent}`,
      lat: hub.lat,
      lng: hub.lng,
      stateName: hub.country,
      source: 'Open-Meteo Global Model Grid',
      metrics: [
        { label: 'Region', value: hub.continent },
        { label: 'Country', value: hub.country },
        {
          label: 'Coordinates',
          value: `${Math.abs(hub.lat).toFixed(2)}°${hub.lat >= 0 ? 'N' : 'S'}, ${Math.abs(hub.lng).toFixed(2)}°${hub.lng >= 0 ? 'E' : 'W'}`,
        },
        { label: 'ISO', value: hub.iso2 },
      ],
    });
    flyCameraTo(hub.lat, hub.lng, 2.95, 5.8);
    setIsDrawerOpen(false);
  };

  const handleInspectStation = (pt: (typeof stationPoints)[number]) => {
    const feature: InspectedSpatialFeature = {
      kind: 'state',
      id: pt.state.id,
      title: pt.state.name,
      subtitle: pt.state.city ? `${pt.state.city} · ${pt.code}` : pt.code,
      lat: pt.lat,
      lng: pt.lng,
      stateName: pt.state.name,
      warningLevel: pt.state.warningLevel,
      warningMessage: pt.state.warningMessage,
      source: pt.state.dataSource,
      metrics: [
        { label: 'Temperature', value: `${pt.state.temperature}°C` },
        { label: 'Wind', value: `${pt.state.windSpeed} km/h ${pt.state.windDir}` },
        { label: 'Rainfall', value: `${pt.state.rainfall} mm` },
        { label: 'Humidity', value: `${pt.state.humidity}%` },
        { label: 'AQI', value: `${pt.state.aqi}` },
      ],
    };
    setInspectedFeature(feature);
    flyCameraTo(pt.lat, pt.lng, 2.95, 6.2);
    setIsDrawerOpen(false);
  };

  return (
    <>
      {/* Desktop (>=900px): Docked Left Observatory Rail */}
      <aside
        aria-label="Atmospheric Layers and Global Stations"
        data-collapsed={isDesktopCollapsed ? 'true' : 'false'}
        style={{ zIndex: 'var(--z-floating-panels)' }}
        className="explore-layer-rail hidden min-[900px]:flex flex-col gap-2 pointer-events-none"
      >
        {isDesktopCollapsed ? (
          <button
            type="button"
            onClick={() => setIsDesktopCollapsed(false)}
            aria-label="Expand layer dock"
            className="pointer-events-auto spatial-hud-surface rounded-full px-3.5 min-h-[38px] flex items-center gap-2 text-xs font-medium text-[#F8FAFC] hover:border-[var(--m-border-strong)] cursor-pointer m-focus-ring"
          >
            <LayerIcon layerId={activeLayerDef.id} color={activeLayerDef.accentHex} />
            <span className="text-[#94A3B8]">Layer:</span>
            <span className="font-semibold">
              {activeLayerDef.shortLabel} ({LAYER_DATA_MODE[activeLayerDef.id]})
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8]" />
          </button>
        ) : (
          <div className="pointer-events-auto flex-1 min-h-0 flex flex-col gap-2 w-full overflow-hidden">
            {/* Rail Header: Layers / Global Hubs Tabs + Collapse */}
            <div className="shrink-0 spatial-hud-surface rounded-[11px] p-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveRailTab('layers')}
                aria-pressed={activeRailTab === 'layers'}
                className={`relative flex-1 min-w-0 min-h-[32px] px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer m-focus-ring ${
                  activeRailTab === 'layers'
                    ? 'text-[var(--m-text-primary)]'
                    : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)]'
                }`}
              >
                {activeRailTab === 'layers' && (
                  <motion.span
                    layoutId={reducedMotion ? undefined : 'mausam-layer-rail-tab'}
                    transition={MOTION_SPRING.INDICATOR}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-[var(--m-accent-soft)] border border-[var(--m-accent)]/40 -z-10"
                  />
                )}
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Layers</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveRailTab('stations')}
                aria-pressed={activeRailTab === 'stations'}
                className={`relative flex-1 min-w-0 min-h-[32px] px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer m-focus-ring ${
                  activeRailTab === 'stations'
                    ? 'text-[var(--m-text-primary)]'
                    : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)]'
                }`}
              >
                {activeRailTab === 'stations' && (
                  <motion.span
                    layoutId={reducedMotion ? undefined : 'mausam-layer-rail-tab'}
                    transition={MOTION_SPRING.INDICATOR}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-[var(--m-accent-soft)] border border-[var(--m-accent)]/40 -z-10"
                  />
                )}
                <Globe2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">World ({GLOBAL_MAJOR_ANCHORS.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setIsDesktopCollapsed(true)}
                aria-label="Collapse layer rail"
                className="min-w-[28px] min-h-[32px] flex items-center justify-center rounded-lg text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer shrink-0 m-focus-ring"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            {activeRailTab === 'layers' ? (
              <>
                <div className="explore-layer-rail-scroll flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain spatial-hud-surface rounded-[11px] p-1.5 flex flex-col gap-1.5 scrollbar-thin">
                  {/* Dedicated Wind Particle Vectors Toggle (always visible across every layer) */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showWindVectors}
                    onClick={() => setShowWindVectors((prev) => !prev)}
                    className={`w-full px-2.5 min-h-[32px] rounded-lg border flex items-center justify-between gap-2 text-[11px] font-medium transition-colors cursor-pointer m-focus-ring ${
                      showWindVectors
                        ? 'bg-[var(--mausam-accent-soft)] border-[var(--mausam-border-active)] text-[var(--mausam-text)]'
                        : 'bg-[var(--mausam-surface-inset)] border-[var(--mausam-border)] text-[var(--mausam-text-secondary)] hover:text-[var(--mausam-text)]'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 flex-1">
                      <Wind
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: showWindVectors ? 'var(--mausam-accent)' : 'var(--mausam-text-muted)' }}
                      />
                      <span className="truncate">Wind Vectors</span>
                    </span>
                    <span
                      className={`inline-flex items-center w-8 h-4 rounded-full p-0.5 transition-colors shrink-0 ${
                        showWindVectors ? 'bg-[var(--mausam-accent-strong)]' : 'bg-[var(--mausam-surface-3)]'
                      }`}
                      aria-hidden="true"
                    >
                      <span
                        className={`w-3 h-3 rounded-full bg-[var(--mausam-on-accent)] transition-transform ${
                          showWindVectors ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>

                  {/* Dedicated Cloud Vectors & Satellite Overlay Toggle */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showCloudOverlay}
                    onClick={() => setShowCloudOverlay((prev) => !prev)}
                    className={`w-full px-2.5 min-h-[32px] rounded-lg border flex items-center justify-between gap-2 text-[11px] font-medium transition-colors cursor-pointer m-focus-ring ${
                      showCloudOverlay
                        ? 'bg-[var(--mausam-accent-soft)] border-[var(--mausam-border-active)] text-[var(--mausam-text)]'
                        : 'bg-[var(--mausam-surface-inset)] border-[var(--mausam-border)] text-[var(--mausam-text-secondary)] hover:text-[var(--mausam-text)]'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 flex-1">
                      <Cloud
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: showCloudOverlay ? 'var(--mausam-accent)' : 'var(--mausam-text-muted)' }}
                      />
                      <span className="truncate">Cloud &amp; Satellite</span>
                    </span>
                    <span
                      className={`inline-flex items-center w-8 h-4 rounded-full p-0.5 transition-colors shrink-0 ${
                        showCloudOverlay ? 'bg-[var(--mausam-accent-strong)]' : 'bg-[var(--mausam-surface-3)]'
                      }`}
                      aria-hidden="true"
                    >
                      <span
                        className={`w-3 h-3 rounded-full bg-[var(--mausam-on-accent)] transition-transform ${
                          showCloudOverlay ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>

                  {CATEGORY_ORDER.map((category) => {
                    const items = SPATIAL_LAYERS.filter((l) => l.category === category);
                    return (
                      <div key={category} className="flex flex-col gap-0.5">
                        <span className="px-2 py-0.5 text-[9.5px] font-mono font-semibold uppercase tracking-[0.08em] text-[var(--m-text-muted)]">
                          {category}
                        </span>
                        {items.map((layer) => {
                          const isActive = layer.id === activeLayer;
                          const provenance = getLayerProvenanceBadge(layer.id);
                          const dataTag = LAYER_DATA_MODE[layer.id];
                          const isRegional = layer.coverage === 'regional-india';
                          return (
                            <button
                              key={layer.id}
                              type="button"
                              onClick={() => setActiveLayer(layer.id as SpatialLayerId)}
                              aria-pressed={isActive}
                              title={provenance.tooltip}
                              className={`relative w-full text-left px-2 min-h-[32px] rounded-lg flex items-center gap-1.5 text-[11.5px] transition-colors cursor-pointer m-focus-ring ${
                                isActive
                                  ? 'text-[var(--m-text-primary)] font-semibold'
                                  : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] border border-transparent'
                              }`}
                            >
                              {isActive && (
                                <motion.span
                                  layoutId={reducedMotion ? undefined : 'mausam-layer-active-item'}
                                  transition={MOTION_SPRING.INDICATOR}
                                  aria-hidden="true"
                                  className="absolute inset-0 rounded-lg bg-[var(--m-accent-soft)] border border-[var(--m-accent)]/45 -z-10"
                                />
                              )}
                              <LayerIcon
                                layerId={layer.id}
                                color={isActive ? layer.accentHex : 'var(--m-text-muted)'}
                              />
                              <span className="min-w-0 flex-1 truncate">{layer.shortLabel}</span>
                              <span className="ml-auto flex items-center gap-1 shrink-0">
                                {isRegional && (
                                  <span
                                    title="Official India / North Indian Ocean Regional Network"
                                    className="text-[8px] font-mono uppercase tracking-wider px-1 py-0.5 rounded bg-[var(--m-accent-soft)] text-[var(--m-accent)] border border-[var(--m-accent)]/35"
                                  >
                                    IN
                                  </span>
                                )}
                                <span
                                  title={provenance.tooltip}
                                  className="text-[8.5px] font-mono uppercase tracking-wider px-1 py-0.5 rounded bg-[var(--m-surface-inset)] text-[var(--m-text-muted)] border border-[var(--m-border)]"
                                >
                                  {dataTag}
                                </span>
                                <span className="hidden xl:inline text-[9.5px] font-mono tabular-nums text-[var(--m-text-muted)]">
                                  {layer.unit}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>

                {/* Active Layer Scientific Scale Legend — compact collapsible footer inside the rail */}
                <div className="explore-layer-legend shrink-0 spatial-hud-surface rounded-[11px] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIsLegendExpanded((prev) => !prev)}
                    aria-expanded={isLegendExpanded}
                    aria-label={
                      isLegendExpanded
                        ? `Collapse ${activeLayerDef.label} legend`
                        : `Expand ${activeLayerDef.label} legend`
                    }
                    className="w-full px-2.5 py-2 flex flex-col gap-1 text-left cursor-pointer hover:bg-[var(--mausam-surface-2)] transition-colors m-focus-ring"
                  >
                    <div className="w-full flex items-center justify-between gap-2 min-w-0">
                      <span className="text-[10.5px] font-semibold text-[var(--mausam-text)] leading-tight truncate">
                        {activeLayerDef.label}
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        <span className="text-[9.5px] font-mono tabular-nums text-[var(--mausam-accent)]">
                          {activeLegendScale.unit}
                        </span>
                        {isLegendExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-[var(--mausam-text-muted)]" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 text-[var(--mausam-text-muted)]" />
                        )}
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-sm border border-[var(--mausam-border)]"
                      style={{ background: activeLegendScale.gradientCss }}
                    />
                    <div className="w-full flex items-center justify-between text-[9px] font-mono text-[var(--m-text-muted)] tabular-nums leading-none">
                      <span>{activeLegendScale.min}</span>
                      {isLegendExpanded && <span>{activeLegendScale.mid}</span>}
                      <span>{activeLegendScale.max}</span>
                    </div>
                  </button>

                  {isLegendExpanded && (
                    <div className="explore-layer-legend-body px-2.5 pb-2.5 pt-1.5 border-t border-[var(--m-border)] flex flex-col gap-1.5 max-h-[min(30dvh,196px)] overflow-y-auto overscroll-contain scrollbar-thin">
                      {activeLayer === 'wind' && (
                        <div className="flex flex-col gap-1 p-1.5 rounded-lg bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] text-[9.5px] font-mono">
                          <div className="flex items-center justify-between gap-1 text-[#93C5FD]">
                            <span>u10 / v10 Components</span>
                            <span className="text-[8.5px] text-[var(--m-text-muted)]">km/h</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 tabular-nums text-[var(--mausam-text)]">
                            <span>u10: {windComponents ? `${windComponents.u10 >= 0 ? '+' : ''}${windComponents.u10}` : '—'}</span>
                            <span>v10: {windComponents ? `${windComponents.v10 >= 0 ? '+' : ''}${windComponents.v10}` : '—'}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[8.5px] text-[var(--m-text-muted)]">
                            <span>Circular Dir MAE: not evaluated</span>
                            <span>Vector RMSE: —</span>
                          </div>
                          <div className="text-[8.5px] text-[var(--m-text-muted)] leading-snug">
                            Global 10m field (kt) · right panel reports local wind (km/h)
                          </div>
                          <div className="text-[8.5px] text-[var(--m-text-muted)] leading-snug">
                            Source: {activeSourceOption.label} ·{' '}
                            {activeLayerManifest
                              ? `${activeLayerManifest.deploymentMode} (n=${activeLayerManifest.matchedPairCount})`
                              : `CALIBRATION NOT AVAILABLE (min ${MINIMUM_CALIBRATION_SAMPLE_GATE} pairs)`}
                          </div>
                        </div>
                      )}
                      {activeLayer === 'conditions' && (
                        <div className="flex flex-col gap-0.5 p-1.5 rounded-lg bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] text-[8.5px] font-mono text-[var(--m-text-muted)] leading-snug">
                          <div className="text-[#93C5FD]">AWS QC &amp; Surface Bias</div>
                          <div>Source: {activeSourceOption.label}</div>
                          <div>Temp / MSLP MAE: not evaluated</div>
                          <div>
                            {activeLayerManifest
                              ? `${activeLayerManifest.deploymentMode} (n=${activeLayerManifest.matchedPairCount})`
                              : `CALIBRATION NOT AVAILABLE (min ${MINIMUM_CALIBRATION_SAMPLE_GATE} pairs)`}
                          </div>
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-1.5 text-[9.5px] text-[var(--m-text-muted)] leading-snug">
                        <span className="break-words min-w-0">Source: {activeLayerDef.source}</span>
                        <span className="font-mono text-[8.5px] uppercase px-1 py-0.5 rounded bg-[var(--m-surface-inset)] border border-[var(--m-border)] shrink-0">
                          {activeLayerDef.coverage === 'global' ? 'GLOBAL' : 'INDIA'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsScaleModalOpen(true)}
                        className="w-full min-h-[28px] px-2 py-1 rounded-lg bg-[var(--mausam-surface-inset)] hover:bg-[var(--mausam-surface-2)] border border-[var(--mausam-border)] hover:border-[var(--mausam-border-active)] text-[10px] font-mono font-medium text-[var(--mausam-text-secondary)] hover:text-[var(--mausam-text)] flex items-center justify-center gap-1.5 cursor-pointer transition-colors m-focus-ring"
                      >
                        <Palette className="w-3 h-3 text-[var(--mausam-accent)]" />
                        <span>{activeLegendScale.isCustom ? 'Customize scale (Custom)' : 'Customize scale'}</span>
                      </button>
                      {activeLayer === 'wind' && (
                        <button
                          type="button"
                          onClick={() => setIsWindFlowPaused((p) => !p)}
                          aria-pressed={isWindFlowPaused}
                          className="w-full min-h-[28px] px-2.5 py-1 rounded-lg bg-[var(--m-surface-inset)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] text-[10.5px] font-mono font-semibold text-[var(--m-text-primary)] flex items-center justify-center gap-1.5 cursor-pointer m-focus-ring"
                        >
                          {isWindFlowPaused ? (
                            <>
                              <Play className="w-3 h-3 text-[var(--m-accent)]" />
                              <span>Resume Wind Flow</span>
                            </>
                          ) : (
                            <>
                              <Pause className="w-3 h-3 text-[var(--m-accent)]" />
                              <span>Pause Wind Flow</span>
                            </>
                          )}
                        </button>
                      )}
                      {activeLayer === 'mosdac' && (
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono text-[var(--mausam-text-muted)]">
                            <span className="uppercase tracking-wider">INSAT-3D/3DR Band</span>
                            <a
                              href="https://www.mosdac.gov.in/"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--mausam-accent)] hover:underline"
                            >
                              mosdac.gov.in ↗
                            </a>
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {MOSDAC_CHANNELS.map((ch) => {
                              const active = mosdacChannel === ch.id;
                              return (
                                <button
                                  key={ch.id}
                                  type="button"
                                  onClick={() => setMosdacChannel(ch.id as MosdacChannelId)}
                                  aria-pressed={active}
                                  title={`${ch.label} (${ch.band}) — ${ch.description}`}
                                  className={`min-h-[26px] px-1 rounded-md text-[10px] font-mono font-semibold border cursor-pointer transition-colors m-focus-ring ${
                                    active
                                      ? 'bg-[var(--mausam-accent-strong)] text-[var(--mausam-on-accent)] border-[var(--mausam-border-active)]'
                                      : 'bg-[var(--mausam-surface-inset)] text-[var(--mausam-text-secondary)] border-[var(--mausam-border)] hover:text-[var(--mausam-text)]'
                                  }`}
                                >
                                  {ch.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Accessible Global Observatory Hubs & Region Directory */
              <div className="explore-world-directory flex-1 min-h-0 spatial-hud-surface rounded-[11px] overflow-hidden">
                {/* Quick World Continent / Region Jump Buttons */}
                <div className="explore-world-regions grid grid-cols-4 gap-1">
                  {QUICK_WORLD_REGIONS.map((reg) => (
                    <button
                      key={reg.key}
                      type="button"
                      onClick={() => flyToWorldRegion(reg.key)}
                      className="explore-world-region-button rounded-md bg-[var(--m-surface-inset)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] hover:border-[var(--m-accent)]/50 font-mono text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] cursor-pointer m-focus-ring"
                    >
                      {reg.label}
                    </button>
                  ))}
                </div>

                {/* Scope Toggle: Global Hubs (42) vs India Stations (36) */}
                <div className="explore-world-scope grid grid-cols-2 gap-1 bg-[var(--m-surface-inset)] p-0.5 rounded-lg border border-[var(--m-border)]">
                  <button
                    type="button"
                    onClick={() => setStationScope('global')}
                    aria-pressed={stationScope === 'global'}
                    className={`explore-world-scope-button min-h-[28px] rounded-md text-[10px] font-mono font-semibold transition-colors cursor-pointer m-focus-ring ${
                      stationScope === 'global'
                        ? 'bg-[var(--m-accent-soft)] text-[var(--m-text-primary)] border border-[var(--m-accent)]/40'
                        : 'text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)]'
                    }`}
                  >
                    Global ({GLOBAL_MAJOR_ANCHORS.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStationScope('india')}
                    aria-pressed={stationScope === 'india'}
                    className={`explore-world-scope-button min-h-[28px] rounded-md text-[10px] font-mono font-semibold transition-colors cursor-pointer m-focus-ring ${
                      stationScope === 'india'
                        ? 'bg-[var(--m-accent-soft)] text-[var(--m-text-primary)] border border-[var(--m-accent)]/40'
                        : 'text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)]'
                    }`}
                  >
                    India ({stationPoints.length})
                  </button>
                </div>

                <div className="explore-world-filter relative flex items-center min-w-0">
                  <input
                    type="text"
                    value={stationFilter}
                    onChange={(e) => setStationFilter(e.target.value)}
                    placeholder={
                      stationScope === 'global'
                        ? 'Search city, country or region…'
                        : 'Search state or station…'
                    }
                    aria-label="Filter observatory stations"
                    className="w-full min-w-0 max-w-full bg-[var(--m-surface-inset)] border border-[var(--m-border)] rounded-lg pl-2.5 pr-7 min-h-[34px] text-xs text-[var(--m-text-primary)] placeholder:text-[var(--m-text-muted)] focus:outline-none focus:border-[var(--m-accent)] m-focus-ring"
                  />
                  {stationFilter.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setStationFilter('')}
                      aria-label="Clear station filter"
                      className="absolute right-1.5 w-5 h-5 rounded flex items-center justify-center text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] text-xs cursor-pointer m-focus-ring"
                    >
                      ×
                    </button>
                  )}
                </div>

                {stationScope === 'global' ? (
                  filteredGlobalHubs.length === 0 ? (
                    <div role="status" className="px-2.5 py-4 text-center flex flex-col items-center gap-2 text-xs text-[var(--m-text-muted)]">
                      <span>No matching global hubs for &ldquo;{stationFilter.trim()}&rdquo;.</span>
                      <button
                        type="button"
                        onClick={() => setStationFilter('')}
                        className="px-2.5 min-h-[28px] rounded-md border border-[var(--m-border)] text-[11px] font-medium text-[var(--m-accent)] hover:bg-[var(--m-surface-2)] cursor-pointer m-focus-ring"
                      >
                        Clear filter
                      </button>
                    </div>
                  ) : (
                    <div
                      role="list"
                      aria-label="Global Weather Observatory Hubs"
                      className="explore-world-results explore-layer-stations-scroll scrollbar-thin flex flex-col gap-1"
                    >
                      {filteredGlobalHubs.map((hub) => (
                        <button
                          key={hub.id}
                          type="button"
                          role="listitem"
                          onClick={() => handleSelectGlobalHub(hub)}
                          className="explore-world-result w-full text-left rounded-lg bg-[var(--m-surface-inset)]/60 hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] hover:border-[var(--m-border-strong)] flex items-center justify-between transition-colors cursor-pointer m-focus-ring"
                        >
                          <div className="explore-world-result-copy min-w-0">
                            <div className="explore-world-result-city text-xs font-semibold text-[var(--m-text-primary)]">
                              {hub.city}
                            </div>
                            <div className="explore-world-result-meta text-[10px] text-[var(--m-text-muted)]">
                              {hub.country} · {hub.continent}
                            </div>
                          </div>
                          <span className="explore-world-result-code text-[10px] font-mono text-[var(--m-accent)] shrink-0">
                            {hub.iso2}
                          </span>
                        </button>
                      ))}
                    </div>
                  )
                ) : filteredStations.length === 0 ? (
                  <div role="status" className="px-2.5 py-4 text-center flex flex-col items-center gap-2 text-xs text-[var(--m-text-muted)]">
                    <span>No matching Indian stations for &ldquo;{stationFilter.trim()}&rdquo;.</span>
                    <button
                      type="button"
                      onClick={() => setStationFilter('')}
                      className="px-2.5 min-h-[28px] rounded-md border border-[var(--m-border)] text-[11px] font-medium text-[var(--m-accent)] hover:bg-[var(--m-surface-2)] cursor-pointer m-focus-ring"
                    >
                      Clear filter
                    </button>
                  </div>
                ) : (
                  <div
                    role="list"
                    aria-label="Indian State and UT Weather Beacons"
                    className="explore-world-results explore-layer-stations-scroll scrollbar-thin flex flex-col gap-1"
                  >
                    {filteredStations.map((pt) => {
                      const hasWarn = pt.state.warningLevel && pt.state.warningLevel !== 'normal';
                      return (
                        <button
                          key={pt.state.id}
                          type="button"
                          role="listitem"
                          onClick={() => handleInspectStation(pt)}
                          className="explore-world-result w-full text-left rounded-lg bg-[var(--m-surface-inset)]/60 hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] hover:border-[var(--m-border-strong)] flex items-center justify-between transition-colors cursor-pointer m-focus-ring"
                        >
                          <div className="explore-world-result-copy min-w-0">
                            <div className="explore-world-result-city text-xs font-semibold text-[var(--m-text-primary)]">
                              {pt.state.name}
                            </div>
                            <div className="explore-world-result-meta text-[10px] text-[var(--m-text-muted)]">
                              {pt.state.city || pt.code} · {pt.state.windSpeed} km/h {pt.state.windDir}
                            </div>
                          </div>
                          <div className="explore-world-result-code text-right shrink-0 flex flex-col items-end">
                            <span className="text-xs font-mono font-semibold text-[var(--m-text-primary)] tabular-nums">
                              {pt.state.temperature}°C
                            </span>
                            {hasWarn && (
                              <span
                                className={`text-[9px] font-mono uppercase ${
                                  pt.state.warningLevel === 'severe'
                                    ? 'text-[var(--m-danger)]'
                                    : pt.state.warningLevel === 'alert'
                                    ? 'text-[var(--m-alert)]'
                                    : 'text-[var(--m-watch)]'
                                }`}
                              >
                                {pt.state.warningLevel}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Tablet & Mobile (<1024px): Compact Layer & Global Hub Drawer (anchored below dynamic header) */}
      <div className="explore-layer-mobile min-[900px]:hidden fixed left-2.5 right-2.5 z-30 pointer-events-none flex flex-col items-start gap-1.5 max-w-[360px]">
        <button
          type="button"
          onClick={() => setIsDrawerOpen((v) => !v)}
          aria-expanded={isDrawerOpen}
          className="pointer-events-auto spatial-hud-surface rounded-full px-3.5 min-h-[40px] flex items-center gap-2 text-xs font-semibold text-[#F8FAFC] cursor-pointer m-focus-ring"
        >
          <LayerIcon layerId={activeLayerDef.id} color={activeLayerDef.accentHex} />
          <span className="text-[#94A3B8] font-medium">Layer:</span>
          <span>{activeLayerDef.shortLabel}</span>
          <span className="text-[10px] font-mono text-[#93C5FD]">
            ({LAYER_DATA_MODE[activeLayerDef.id]})
          </span>
          {isDrawerOpen ? (
            <ChevronUp className="w-4 h-4 text-[var(--m-text-muted)]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--m-text-muted)]" />
          )}
        </button>

        <AnimatePresence>
        {isDrawerOpen && (
          <motion.div
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.985 }}
            transition={{ duration: reducedMotion ? 0 : MAUSAM_MOTION.duration.fast, ease: MAUSAM_MOTION.ease.out }}
            className="explore-layer-mobile-drawer pointer-events-auto w-full spatial-hud-surface-elevated rounded-[11px] p-2.5 flex flex-col gap-2 scrollbar-thin"
          >
            <div className="flex items-center gap-1 border-b border-[var(--m-border)] pb-2">
              <button
                type="button"
                onClick={() => setActiveRailTab('layers')}
                className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold cursor-pointer ${
                  activeRailTab === 'layers'
                    ? 'bg-[var(--m-accent-soft)] text-[var(--m-text-primary)] border border-[var(--m-accent)]/40'
                    : 'text-[var(--m-text-secondary)]'
                }`}
              >
                Layers
              </button>
              <button
                type="button"
                onClick={() => setActiveRailTab('stations')}
                className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold cursor-pointer ${
                  activeRailTab === 'stations'
                    ? 'bg-[var(--m-accent-soft)] text-[var(--m-text-primary)] border border-[var(--m-accent)]/40'
                    : 'text-[var(--m-text-secondary)]'
                }`}
              >
                World ({GLOBAL_MAJOR_ANCHORS.length})
              </button>
            </div>

            {activeRailTab === 'layers' ? (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-3 gap-1.5">
                  {SPATIAL_LAYERS.map((layer) => {
                    const isActive = layer.id === activeLayer;
                    return (
                      <button
                        key={layer.id}
                        type="button"
                        onClick={() => {
                          setActiveLayer(layer.id);
                          if (layer.id !== 'mosdac') setIsDrawerOpen(false);
                        }}
                        className={`px-2 py-2 min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-1 text-[11px] border cursor-pointer m-focus-ring ${
                          isActive
                            ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                            : 'bg-[var(--m-surface-inset)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)]'
                        }`}
                      >
                        <LayerIcon
                          layerId={layer.id}
                          color={isActive ? layer.accentHex : 'var(--m-text-muted)'}
                        />
                        <span className="truncate max-w-full">{layer.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
                {activeLayer === 'mosdac' && (
                  <div className="pt-2 border-t border-[var(--m-border)] flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#94A3B8]">
                      <span>ISRO MOSDAC Band</span>
                      <a
                        href="https://www.mosdac.gov.in/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#60A5FA] hover:underline"
                      >
                        mosdac.gov.in ↗
                      </a>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {MOSDAC_CHANNELS.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            setMosdacChannel(ch.id);
                            setIsDrawerOpen(false);
                          }}
                          aria-pressed={mosdacChannel === ch.id}
                          className={`min-h-[32px] rounded-md text-[10px] font-mono font-semibold border cursor-pointer ${
                            mosdacChannel === ch.id
                              ? 'bg-[#2563EB] text-[#F8FAFC] border-[#3B82F6]'
                              : 'bg-[#070B14] text-[#94A3B8] border-[var(--m-border)]'
                          }`}
                        >
                          {ch.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="explore-world-directory-inline flex flex-col gap-1.5">
                <div className="explore-world-regions grid grid-cols-4 gap-1 pb-1">
                  {QUICK_WORLD_REGIONS.map((reg) => (
                    <button
                      key={reg.key}
                      type="button"
                      onClick={() => {
                        flyToWorldRegion(reg.key);
                        setIsDrawerOpen(false);
                      }}
                      className="explore-world-region-button px-1.5 min-h-[30px] rounded-md bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[10px] font-mono text-[var(--m-text-secondary)] cursor-pointer"
                    >
                      {reg.label}
                    </button>
                  ))}
                </div>
                {GLOBAL_MAJOR_ANCHORS.map((hub) => (
                  <button
                    key={hub.id}
                    type="button"
                    onClick={() => handleSelectGlobalHub(hub)}
                    className="w-full text-left px-2.5 py-2 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <span className="font-semibold text-[var(--m-text-primary)] truncate">
                      {hub.city}, {hub.country}
                    </span>
                    <span className="font-mono text-[var(--m-accent)] text-[10px] shrink-0">
                      {hub.iso2}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
        </AnimatePresence>
      </div>

      {/* Unified Mobile Dock Bottom Sheet (phones & short landscape only) */}
      <AnimatePresence>
        {externalMobileOpen && (
          <>
            <motion.div
              key="layers-dock-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : MAUSAM_MOTION.duration.fast }}
              onClick={onExternalMobileClose}
              className="ms-mobile-sheet-backdrop"
              aria-hidden="true"
            />
            <motion.div
              key="layers-dock-sheet"
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
              transition={{ duration: reducedMotion ? 0 : MAUSAM_MOTION.duration.fast, ease: MAUSAM_MOTION.ease.out }}
              role="dialog"
              aria-label="Atmospheric layers and world locations"
              className="ms-mobile-sheet spatial-hud-surface-elevated p-3.5 flex flex-col gap-3"
            >
              <div className="ms-mobile-sheet-handle" aria-hidden="true" />
              <div className="flex items-center gap-1.5 border-b border-[var(--m-border)] pb-2.5">
                <button
                  type="button"
                  onClick={() => setActiveRailTab('layers')}
                  className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer ${
                    activeRailTab === 'layers'
                      ? 'bg-[var(--m-accent-soft)] text-[var(--m-text-primary)] border border-[var(--m-accent)]/45'
                      : 'text-[var(--m-text-secondary)] bg-[#070B14]/60 border border-transparent'
                  }`}
                >
                  Layers
                </button>
                <button
                  type="button"
                  onClick={() => setActiveRailTab('stations')}
                  className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer ${
                    activeRailTab === 'stations'
                      ? 'bg-[var(--m-accent-soft)] text-[var(--m-text-primary)] border border-[var(--m-accent)]/45'
                      : 'text-[var(--m-text-secondary)] bg-[#070B14]/60 border border-transparent'
                  }`}
                >
                  World ({GLOBAL_MAJOR_ANCHORS.length})
                </button>
                <button
                  type="button"
                  onClick={onExternalMobileClose}
                  aria-label="Close layers sheet"
                  className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[var(--m-text-muted)] hover:text-[#F8FAFC] hover:bg-[var(--m-surface-2)] cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>

              {activeRailTab === 'layers' ? (
                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showWindVectors}
                    onClick={() => setShowWindVectors((prev) => !prev)}
                    className={`w-full px-3 min-h-[42px] rounded-xl border flex items-center justify-between gap-2 text-xs font-medium cursor-pointer m-focus-ring ${
                      showWindVectors
                        ? 'bg-[#2563EB]/18 border-[#3B82F6]/55 text-[#F8FAFC]'
                        : 'bg-[#070B14] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <Wind
                        className="w-4 h-4 shrink-0"
                        style={{ color: showWindVectors ? '#60A5FA' : 'var(--m-text-muted)' }}
                      />
                      <span>Animated Wind Vectors</span>
                    </span>
                    <span
                      className={`inline-flex items-center w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                        showWindVectors ? 'bg-[#3B82F6]' : 'bg-[#1E293B]'
                      }`}
                      aria-hidden="true"
                    >
                      <span
                        className={`w-4 h-4 rounded-full bg-[#F8FAFC] transition-transform ${
                          showWindVectors ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={showCloudOverlay}
                    onClick={() => setShowCloudOverlay((prev) => !prev)}
                    className={`w-full px-3 min-h-[42px] rounded-xl border flex items-center justify-between gap-2 text-xs font-medium cursor-pointer m-focus-ring ${
                      showCloudOverlay
                        ? 'bg-[#2563EB]/18 border-[#3B82F6]/55 text-[#F8FAFC]'
                        : 'bg-[#070B14] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <Cloud
                        className="w-4 h-4 shrink-0"
                        style={{ color: showCloudOverlay ? '#93C5FD' : 'var(--m-text-muted)' }}
                      />
                      <span>Cloud &amp; Satellite Overlay</span>
                    </span>
                    <span
                      className={`inline-flex items-center w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                        showCloudOverlay ? 'bg-[#3B82F6]' : 'bg-[#1E293B]'
                      }`}
                      aria-hidden="true"
                    >
                      <span
                        className={`w-4 h-4 rounded-full bg-[#F8FAFC] transition-transform ${
                          showCloudOverlay ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>

                  <div className="grid grid-cols-3 gap-2">
                    {SPATIAL_LAYERS.map((layer) => {
                      const isActive = layer.id === activeLayer;
                      return (
                        <button
                          key={layer.id}
                          type="button"
                          onClick={() => {
                            setActiveLayer(layer.id);
                            if (layer.id !== 'mosdac') onExternalMobileClose?.();
                          }}
                          className={`px-2 py-2.5 min-h-[58px] rounded-xl flex flex-col items-center justify-center gap-1.5 text-[11px] border cursor-pointer m-focus-ring ${
                            isActive
                              ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                              : 'bg-[#070B14] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                          }`}
                        >
                          <LayerIcon
                            layerId={layer.id}
                            color={isActive ? layer.accentHex : 'var(--m-text-muted)'}
                          />
                          <span className="truncate max-w-full">{layer.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                  {activeLayer === 'mosdac' && (
                    <div className="pt-2 border-t border-[var(--m-border)] flex flex-col gap-2">
                      <div className="flex items-center justify-between text-[10.5px] font-mono text-[#94A3B8]">
                        <span>ISRO MOSDAC Band</span>
                        <a
                          href="https://www.mosdac.gov.in/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#60A5FA] hover:underline"
                        >
                          mosdac.gov.in ↗
                        </a>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {MOSDAC_CHANNELS.map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => {
                              setMosdacChannel(ch.id);
                              onExternalMobileClose?.();
                            }}
                            aria-pressed={mosdacChannel === ch.id}
                            className={`min-h-[40px] rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
                              mosdacChannel === ch.id
                                ? 'bg-[#2563EB] text-[#F8FAFC] border-[#3B82F6]'
                                : 'bg-[#070B14] text-[#94A3B8] border-[var(--m-border)]'
                            }`}
                          >
                            {ch.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="rounded-xl bg-[#070B14]/85 border border-[var(--m-border)] px-3 py-2 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#F8FAFC] truncate">{activeLayerDef.label}</span>
                      <span className="font-mono text-[#60A5FA] shrink-0">{activeLegendScale.unit}</span>
                    </div>
                    <div
                      className="h-2 w-full rounded-sm border border-[#94A3B8]/15"
                      style={{ background: activeLegendScale.gradientCss }}
                    />
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#94A3B8] tabular-nums">
                      <span>{activeLegendScale.min}</span>
                      <span>{activeLegendScale.mid}</span>
                      <span>{activeLegendScale.max}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsScaleModalOpen(true)}
                      className="mt-0.5 w-full min-h-[34px] px-2.5 rounded-lg bg-[#0C1220] border border-[#94A3B8]/20 text-[11px] font-mono text-[#A6B0C3] hover:text-[#F8FAFC] flex items-center justify-center gap-1.5 cursor-pointer m-focus-ring"
                    >
                      <Palette className="w-3.5 h-3.5 text-[#60A5FA]" />
                      <span>{activeLegendScale.isCustom ? 'Customize scale (Custom)' : 'Customize scale'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="explore-world-directory-inline flex flex-col gap-2">
                  <div className="explore-world-regions grid grid-cols-4 gap-1.5">
                    {QUICK_WORLD_REGIONS.map((reg) => (
                      <button
                        key={reg.key}
                        type="button"
                        onClick={() => {
                          flyToWorldRegion(reg.key);
                          onExternalMobileClose?.();
                        }}
                        className="explore-world-region-button px-1.5 min-h-[38px] rounded-lg bg-[#070B14] border border-[var(--m-border)] text-[10.5px] font-mono text-[var(--m-text-secondary)] cursor-pointer"
                      >
                        {reg.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {GLOBAL_MAJOR_ANCHORS.map((hub) => (
                      <button
                        key={hub.id}
                        type="button"
                        onClick={() => {
                          handleSelectGlobalHub(hub);
                          onExternalMobileClose?.();
                        }}
                        className="w-full text-left px-3 min-h-[44px] py-2 rounded-xl bg-[#070B14] border border-[var(--m-border)] flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <span className="font-semibold text-[var(--m-text-primary)] truncate">
                          {hub.city}, {hub.country}
                        </span>
                        <span className="font-mono text-[var(--m-accent)] text-[10.5px] shrink-0">
                          {hub.iso2}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
      <ColorScaleCustomizerModal
        isOpen={isScaleModalOpen}
        initialOverlayId={customizableOverlayId}
        customScales={customOverlayScales}
        onClose={() => setIsScaleModalOpen(false)}
        onChangeScales={setCustomOverlayScales}
      />
    </>
  );
};
