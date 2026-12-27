// ====================================================================
// MAUSAM Spatial Experience Context
// Coordinates Explore (3D), Analyze (Scientific Workstation), and
// Classic (Accessible Linear) modes with continuous location, layer,
// timeline, quality tier, 2D map fallback, and guided tour state.
// ====================================================================

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { MainNavTab } from '../components/layout/MainNavigation';
import type { FooterView } from '../components/layout/FooterNavigation';
import { safeStorageGet, safeStorageSet } from '../utils/safeStorage';
import type { GlobalMapProjection, WorldRegionKey } from '../config/globalMapConfig';
import {
  buildGradientCss,
  DEFAULT_OVERLAY_SCALES,
  loadCustomOverlayScales,
  type CustomOverlayScaleMap,
} from '../utils/overlayColorScales';

export type ExperienceMode = 'explore' | 'analyze' | 'classic';
export type SurfaceTheme = 'paper' | 'dark';
export type DisplayProfile = 'standard' | 'projector' | 'tv';
export type ForecastModelId = 'google' | 'open-meteo' | 'ecmwf' | 'gfs';
export type ForecastSourceKey =
  | 'google_weather_api'
  | 'open_meteo_best_match'
  | 'open_meteo_ecmwf_ifs'
  | 'open_meteo_gfs'
  | 'ecmwf_open_data_ifs'
  | 'noaa_gfs_native';

export interface ForecastSourceOption {
  id: ForecastModelId;
  sourceKey: ForecastSourceKey;
  modelId: string;
  productId: string;
  label: string;
  shortLabel: string;
  providerKind: 'direct-api' | 'open-meteo-composite' | 'open-meteo-proxy' | 'native-grib2';
  integrationStatus: 'INTEGRATED' | 'NOT_INTEGRATED';
  selectable: boolean;
  upstreamEndpoint: string;
  trainingPermitted: boolean;
  description: string;
}

/**
 * Maps every header/timeline source option to its distinct canonical sourceId
 * and upstream adapter. Direct GRIB2 native feeds (ecmwf_open_data_ifs,
 * noaa_gfs_native) are explicitly marked NOT_INTEGRATED and disabled so they
 * never silently share Open-Meteo's endpoint.
 */
export const FORECAST_MODEL_OPTIONS: ReadonlyArray<ForecastSourceOption> = [
  {
    id: 'google',
    sourceKey: 'google_weather_api',
    modelId: 'google_weather_internal',
    productId: 'weather_api_v1',
    label: 'Google Weather API',
    shortLabel: 'Google Weather API',
    providerKind: 'direct-api',
    integrationStatus: 'INTEGRATED',
    selectable: true,
    upstreamEndpoint: '/api/weather/google',
    trainingPermitted: false,
    description:
      'Proprietary Google Weather API (combines global models/observations; WeatherNext is a primary source). Not trainable by MAUSAM; review API terms before archiving/training.',
  },
  {
    id: 'open-meteo',
    sourceKey: 'open_meteo_best_match',
    modelId: 'best_match',
    productId: 'open_meteo_composite_forecast',
    label: 'Open-Meteo Best Match',
    shortLabel: 'Open-Meteo Best Match',
    providerKind: 'open-meteo-composite',
    integrationStatus: 'INTEGRATED',
    selectable: true,
    upstreamEndpoint: 'https://api.open-meteo.com/v1/forecast?models=best_match',
    trainingPermitted: true,
    description:
      'Composite/dynamic model selection managed by Open-Meteo (not a single fixed NWP model).',
  },
  {
    id: 'ecmwf',
    sourceKey: 'open_meteo_ecmwf_ifs',
    modelId: 'ecmwf_ifs025',
    productId: 'open_meteo_ifs_open_data',
    label: 'ECMWF IFS (Open-Meteo)',
    shortLabel: 'ECMWF IFS (Open-Meteo)',
    providerKind: 'open-meteo-proxy',
    integrationStatus: 'INTEGRATED',
    selectable: true,
    upstreamEndpoint: 'https://api.open-meteo.com/v1/forecast?models=ecmwf_ifs025',
    trainingPermitted: true,
    description:
      'ECMWF IFS 0.25° open data via Open-Meteo. Direct GRIB2 Open Data ingestion is not implemented.',
  },
  {
    id: 'gfs',
    sourceKey: 'open_meteo_gfs',
    modelId: 'gfs_seamless',
    productId: 'open_meteo_gfs_seamless',
    label: 'NOAA GFS (Open-Meteo)',
    shortLabel: 'NOAA GFS (Open-Meteo)',
    providerKind: 'open-meteo-proxy',
    integrationStatus: 'INTEGRATED',
    selectable: true,
    upstreamEndpoint: 'https://api.open-meteo.com/v1/forecast?models=gfs_seamless',
    trainingPermitted: true,
    description:
      'NOAA GFS seamless stream via Open-Meteo. Native NOAA GRIB2 ingestion is not implemented.',
  },
];

export const UNINTEGRATED_FORECAST_SOURCE_OPTIONS: ReadonlyArray<
  Omit<ForecastSourceOption, 'id'> & { id: ForecastSourceKey }
> = [
  {
    id: 'ecmwf_open_data_ifs',
    sourceKey: 'ecmwf_open_data_ifs',
    modelId: 'ifs_0p25_grib2',
    productId: 'ecmwf_open_data_native_grib2',
    label: 'ECMWF Open Data IFS (Direct · Not Integrated)',
    shortLabel: 'ECMWF Direct (N/A)',
    providerKind: 'native-grib2',
    integrationStatus: 'NOT_INTEGRATED',
    selectable: false,
    upstreamEndpoint: 'https://data.ecmwf.int/forecasts/',
    trainingPermitted: false,
    description:
      'Direct ECMWF GRIB2 Open Data feed is not connected in this deployment. Use ECMWF IFS (Open-Meteo) instead.',
  },
  {
    id: 'noaa_gfs_native',
    sourceKey: 'noaa_gfs_native',
    modelId: 'gfs_0p25_grib2',
    productId: 'noaa_gfs_native_grib2',
    label: 'NOAA GFS Native (Direct · Not Integrated)',
    shortLabel: 'GFS Direct (N/A)',
    providerKind: 'native-grib2',
    integrationStatus: 'NOT_INTEGRATED',
    selectable: false,
    upstreamEndpoint: 'https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl',
    trainingPermitted: false,
    description:
      'Direct NOAA NOMADS GRIB2 feed is not connected in this deployment. Use NOAA GFS (Open-Meteo) instead.',
  },
];

export type SpatialLayerId =
  | 'conditions'
  | 'wind'
  | 'rain'
  | 'radar'
  | 'satellite'
  | 'mosdac'
  | 'aqi'
  | 'warnings'
  | 'cyclones'
  | 'agromet';

export type LayerCategory =
  | 'Atmosphere'
  | 'Precipitation'
  | 'Environment'
  | 'Hazards'
  | 'Agriculture';

export type RendererMode = '3d' | '2d';
export type QualityTier = 'auto' | 'high' | 'balanced' | 'low';

export interface SpatialLayerDefinition {
  id: SpatialLayerId;
  category: LayerCategory;
  label: string;
  shortLabel: string;
  icon: string;
  unit: string;
  source: string;
  coverage: 'global' | 'regional-india';
  description: string;
  legendMin: string;
  legendMid: string;
  legendMax: string;
  gradientCss: string;
  accentHex: string;
}

export const SPATIAL_LAYERS: SpatialLayerDefinition[] = [
  {
    id: 'conditions',
    category: 'Atmosphere',
    label: 'Surface Temperature',
    shortLabel: 'Surface',
    icon: 'thermostat',
    unit: '°C',
    source: 'Open-Meteo Global Model Grid',
    coverage: 'global',
    description: '2m surface air temperature across all continents and major observatories.',
    legendMin: '-20°C',
    legendMid: '22°C',
    legendMax: '45°C',
    gradientCss: buildGradientCss(DEFAULT_OVERLAY_SCALES.conditions.stops),
    accentHex: '#F59E0B',
  },
  {
    id: 'wind',
    category: 'Atmosphere',
    label: 'Global Wind Streams',
    shortLabel: 'Wind',
    icon: 'air',
    unit: 'kt',
    source: 'Open-Meteo Global 10m Wind Vectors',
    coverage: 'global',
    description: 'Planet-wide 10m wind streamlines & directional U/V flow across continents and oceans.',
    legendMin: '0 kt',
    legendMid: '20 kt',
    legendMax: '60 kt',
    gradientCss: buildGradientCss(DEFAULT_OVERLAY_SCALES.wind.stops),
    accentHex: '#60A5FA',
  },
  {
    id: 'rain',
    category: 'Precipitation',
    label: 'Global Rainfall & Radar',
    shortLabel: 'Rain',
    icon: 'rainy',
    unit: 'mm/3h',
    source: 'RainViewer Global Composite / Open-Meteo',
    coverage: 'global',
    description: 'Timestamped global precipitation radar echoes and rainfall accumulation.',
    legendMin: '0.2 mm',
    legendMid: '8 mm',
    legendMax: '70 mm',
    gradientCss: buildGradientCss(DEFAULT_OVERLAY_SCALES.rain.stops),
    accentHex: '#3B82F6',
  },
  {
    id: 'radar',
    category: 'Precipitation',
    label: 'Global Radar Mosaic',
    shortLabel: 'Radar',
    icon: 'radar',
    unit: 'mosaic',
    source: 'RainViewer Raster Mosaic Tiles (raw DWR dBZ unavailable)',
    coverage: 'global',
    description: 'External colorized radar mosaic tiles & nowcast frames. Not raw volumetric DWR dBZ reflectivity.',
    legendMin: 'Light',
    legendMid: 'Moderate',
    legendMax: 'Severe',
    gradientCss: 'linear-gradient(90deg, #1E2230 0%, #93C5FD 55%, #3B82F6 100%)',
    accentHex: '#93C5FD',
  },
  {
    id: 'satellite',
    category: 'Precipitation',
    label: 'Global Cloud Cover',
    shortLabel: 'Clouds',
    icon: 'cloud',
    unit: '% cover',
    source: 'Open-Meteo Cloud Analysis (external NWP guidance)',
    coverage: 'global',
    description: 'Planetary tropospheric cloud deck opacity (0–100%) from external NWP guidance.',
    legendMin: '0%',
    legendMid: '50%',
    legendMax: '100%',
    gradientCss: 'linear-gradient(90deg, #11131B 0%, #898B83 50%, #F0EEE7 100%)',
    accentHex: '#C3C9C5',
  },
  {
    id: 'mosdac',
    category: 'Precipitation',
    label: 'ISRO MOSDAC Satellite',
    shortLabel: 'MOSDAC',
    icon: 'satellite_alt',
    unit: 'TIR / VIS',
    source: 'ISRO MOSDAC / IMD · INSAT-3D/3DR Imagery',
    coverage: 'regional-india',
    description:
      'Satellite imagery product (not an NWP or ML model): INSAT-3D/3DR cloud-top thermal infrared, visible, water vapor & RGB sector views.',
    legendMin: 'Clear / Warm',
    legendMid: 'Mid Cloud',
    legendMax: 'Deep Conv.',
    gradientCss: 'linear-gradient(90deg, #0B1324 0%, #2563EB 42%, #93C5FD 76%, #F8FAFC 100%)',
    accentHex: '#60A5FA',
  },
  {
    id: 'aqi',
    category: 'Environment',
    label: 'Air Quality Index',
    shortLabel: 'AQI',
    icon: 'masks',
    unit: 'AQI',
    source: 'Open-Meteo Global Chemistry / CPCB India',
    coverage: 'global',
    description: 'Ambient particulate burden (PM2.5 / PM10 / US EPA AQI) globally + CPCB stations in India.',
    legendMin: 'Good (0–50)',
    legendMid: 'Mod (101–200)',
    legendMax: 'Poor (201+)',
    gradientCss: 'linear-gradient(90deg, #3B82F6 0%, #D8B14F 45%, #D98548 72%, #C94F4B 100%)',
    accentHex: '#3B82F6',
  },
  {
    id: 'warnings',
    category: 'Hazards',
    label: 'Official Warnings (India)',
    shortLabel: 'Alerts',
    icon: 'warning',
    unit: 'Severity',
    source: 'NDMA SACHET CAP / IMD (India Regional)',
    coverage: 'regional-india',
    description: 'Verified IMD & NDMA SACHET color-coded hazard advisories (India coverage).',
    legendMin: 'Normal',
    legendMid: 'Watch / Alert',
    legendMax: 'Red Warning',
    gradientCss: 'linear-gradient(90deg, #3B82F6 0%, #D8B14F 42%, #D98548 72%, #C94F4B 100%)',
    accentHex: '#D8B14F',
  },
  {
    id: 'cyclones',
    category: 'Hazards',
    label: 'Cyclone Monitor (NIO)',
    shortLabel: 'Cyclones',
    icon: 'cyclone',
    unit: 'kt / hPa',
    source: 'RSMC New Delhi (North Indian Ocean)',
    coverage: 'regional-india',
    description: 'RSMC New Delhi tropical disturbance tracking across Bay of Bengal & Arabian Sea.',
    legendMin: 'Calm Basin',
    legendMid: 'Depression',
    legendMax: 'Cyclonic Storm',
    gradientCss: 'linear-gradient(90deg, #60A5FA 0%, #D8B14F 50%, #C94F4B 100%)',
    accentHex: '#D98548',
  },
  {
    id: 'agromet',
    category: 'Agriculture',
    label: 'Agromet & Soil Moisture',
    shortLabel: 'Agromet',
    icon: 'agriculture',
    unit: 'RH % / ET₀',
    source: 'Open-Meteo Global Soil / IMD GKMS India',
    coverage: 'global',
    description: 'Global soil moisture & evapotranspiration with official GKMS advisories in India.',
    legendMin: 'Arid <45%',
    legendMid: 'Moist 65%',
    legendMax: 'Wet >85%',
    gradientCss: 'linear-gradient(90deg, #E6B96B 0%, #94A3B8 55%, #60A5FA 100%)',
    accentHex: '#94A3B8',
  },
];

export interface GuidedTourStep {
  id: string;
  title: string;
  summary: string;
  layer: SpatialLayerId;
  cameraTarget: { lat: number; lng: number; distance: number };
}

export interface GuidedTour {
  id: string;
  label: string;
  shortLabel: string;
  steps: GuidedTourStep[];
}

export const GUIDED_TOURS: GuidedTour[] = [
  {
    id: 'wind-global',
    label: 'Explore global wind corridors',
    shortLabel: 'Global Winds',
    steps: [
      {
        id: 'wind-atlantic',
        title: 'North Atlantic & European Westerlies',
        summary: 'Mid-latitude surface winds stream across the North Atlantic toward Western Europe.',
        layer: 'wind',
        cameraTarget: { lat: 48.0, lng: -12.0, distance: 2.6 },
      },
      {
        id: 'wind-asia-pacific',
        title: 'Indo-Pacific Monsoon & Trade Winds',
        summary: 'Observe directional flow across the Indian Ocean, East Asia, and Western Pacific.',
        layer: 'wind',
        cameraTarget: { lat: 20.0, lng: 102.0, distance: 2.8 },
      },
    ],
  },
  {
    id: 'rain-radar',
    label: 'Follow global radar & rain',
    shortLabel: 'Global Radar',
    steps: [
      {
        id: 'radar-world',
        title: 'RainViewer Global Radar Composite',
        summary: 'Scrub timestamped precipitation echoes across North America, Europe, Asia, and Oceania.',
        layer: 'radar',
        cameraTarget: { lat: 25.0, lng: 20.0, distance: 3.5 },
      },
      {
        id: 'rain-east-asia',
        title: 'East Asia & Pacific Precipitation',
        summary: 'Inspect active convective rain bands across Japan, Korea, and coastal East Asia.',
        layer: 'rain',
        cameraTarget: { lat: 35.6, lng: 139.6, distance: 2.9 },
      },
    ],
  },
  {
    id: 'active-alerts',
    label: 'Inspect South Asia hazard posture',
    shortLabel: 'India Warnings',
    steps: [
      {
        id: 'alerts-national',
        title: 'IMD & NDMA SACHET Warning Network',
        summary: 'Official India regional hazard watches, orange alerts, and red warnings.',
        layer: 'warnings',
        cameraTarget: { lat: 21.8, lng: 79.2, distance: 3.0 },
      },
    ],
  },
  {
    id: 'agromet-outlook',
    label: 'Global surface temperature & moisture',
    shortLabel: 'Surface Thermal',
    steps: [
      {
        id: 'agromet-overview',
        title: 'Planetary Surface Thermal Field',
        summary: 'Compare real Open-Meteo 2m surface temperatures from equatorial tropics to polar zones.',
        layer: 'conditions',
        cameraTarget: { lat: 18.0, lng: 12.0, distance: 3.6 },
      },
    ],
  },
];

export interface InspectedSpatialFeature {
  kind: 'state' | 'radar' | 'cyclone' | 'location';
  id: string;
  title: string;
  subtitle: string;
  lat: number;
  lng: number;
  metrics: Array<{ label: string; value: string }>;
  warningLevel?: 'normal' | 'watch' | 'alert' | 'severe';
  warningMessage?: string;
  source?: string;
  stateName?: string;
}

export type AnalyzeOrFooterView = MainNavTab | FooterView | 'not-found';

interface ExperienceContextValue {
  mode: ExperienceMode;
  setMode: (mode: ExperienceMode) => void;
  surfaceTheme: SurfaceTheme;
  setSurfaceTheme: (theme: SurfaceTheme) => void;
  displayProfile: DisplayProfile;
  setDisplayProfile: (profile: DisplayProfile) => void;
  isPresentationMode: boolean;
  isTvMode: boolean;
  togglePresentationMode: () => void;
  toggleTvMode: () => void;
  activeLayer: SpatialLayerId;
  setActiveLayer: (layer: SpatialLayerId) => void;
  activeLayerDef: SpatialLayerDefinition;
  mosdacChannel: 'ir1' | 'vis' | 'wv' | 'rgb';
  setMosdacChannel: (channel: 'ir1' | 'vis' | 'wv' | 'rgb') => void;
  rendererMode: RendererMode;
  setRendererMode: (mode: RendererMode) => void;
  mapProjection: GlobalMapProjection;
  setMapProjection: (projection: GlobalMapProjection) => void;
  toggleMapProjection: () => void;
  webglUnavailableReason: string | null;
  reportWebGLUnavailable: (reason: string) => void;
  qualityTier: QualityTier;
  setQualityTier: (tier: QualityTier) => void;
  reducedMotion: boolean;
  setReducedMotion: (reduced: boolean) => void;
  timelineIndex: number;
  setTimelineIndex: React.Dispatch<React.SetStateAction<number>>;
  isTimelinePlaying: boolean;
  setIsTimelinePlaying: React.Dispatch<React.SetStateAction<boolean>>;
  isTimelineLooping: boolean;
  setIsTimelineLooping: React.Dispatch<React.SetStateAction<boolean>>;
  playbackSpeed: 0.5 | 1 | 1.5 | 2 | 4;
  setPlaybackSpeed: React.Dispatch<React.SetStateAction<0.5 | 1 | 1.5 | 2 | 4>>;
  isWindFlowPaused: boolean;
  setIsWindFlowPaused: React.Dispatch<React.SetStateAction<boolean>>;
  showWindVectors: boolean;
  setShowWindVectors: React.Dispatch<React.SetStateAction<boolean>>;
  showCloudOverlay: boolean;
  setShowCloudOverlay: React.Dispatch<React.SetStateAction<boolean>>;
  forecastModel: ForecastModelId;
  setForecastModel: (model: ForecastModelId) => void;
  useUtcClock: boolean;
  setUseUtcClock: React.Dispatch<React.SetStateAction<boolean>>;
  customOverlayScales: CustomOverlayScaleMap;
  setCustomOverlayScales: React.Dispatch<React.SetStateAction<CustomOverlayScaleMap>>;
  inspectedFeature: InspectedSpatialFeature | null;
  setInspectedFeature: (feature: InspectedSpatialFeature | null) => void;
  showControlsGuide: boolean;
  dismissControlsGuide: () => void;
  openControlsGuide: () => void;
  activeTourId: string | null;
  tourStepIndex: number;
  startTour: (tourId: string) => void;
  nextTourStep: () => void;
  stopTour: () => void;
  cameraFlyTarget: { lat: number; lng: number; zoom?: number; distance?: number; nonce: number } | null;
  regionFlyTarget: { region: WorldRegionKey; nonce: number } | null;
  flyCameraTo: (lat: number, lng: number, distance?: number, zoom?: number) => void;
  flyToWorldRegion: (region: WorldRegionKey) => void;
  recenterWorld: () => void;
  recenterIndia: () => void;
  isAlertDrawerOpen: boolean;
  setIsAlertDrawerOpen: (open: boolean) => void;
}

const GUIDE_DISMISSED_KEY = 'mausam_observatory_guide_dismissed_v2';
const SURFACE_THEME_KEY = 'mausam_surface_theme_v3';
const DISPLAY_PROFILE_KEY = 'mausam_display_profile_v1';
const FORECAST_MODEL_KEY = 'mausam_forecast_model_v1';

const ExperienceContext = createContext<ExperienceContextValue | undefined>(undefined);

function detectInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function readInitialSurfaceTheme(): SurfaceTheme {
  const saved = safeStorageGet('local', SURFACE_THEME_KEY);
  if (saved === 'dark' || saved === 'paper') return saved;
  return 'dark';
}

function readInitialDisplayProfile(): DisplayProfile {
  const saved = safeStorageGet('local', DISPLAY_PROFILE_KEY);
  if (saved === 'standard' || saved === 'projector' || saved === 'tv') {
    return saved;
  }
  return 'standard';
}

function readInitialForecastModel(): ForecastModelId {
  const saved = safeStorageGet('local', FORECAST_MODEL_KEY);
  if (saved === 'google' || saved === 'open-meteo' || saved === 'ecmwf' || saved === 'gfs') {
    return saved;
  }
  return 'open-meteo';
}

export const ExperienceProvider: React.FC<{
  initialMode?: ExperienceMode;
  children: React.ReactNode;
}> = ({ initialMode = 'explore', children }) => {
  const [mode, setModeState] = useState<ExperienceMode>(initialMode);
  const [surfaceTheme, setSurfaceThemeState] = useState<SurfaceTheme>(readInitialSurfaceTheme);
  const [displayProfile, setDisplayProfileState] = useState<DisplayProfile>(readInitialDisplayProfile);
  const [activeLayer, setActiveLayer] = useState<SpatialLayerId>('wind');
  const [mosdacChannel, setMosdacChannel] = useState<'ir1' | 'vis' | 'wv' | 'rgb'>('ir1');
  const [rendererMode, setRendererMode] = useState<RendererMode>('3d');
  const [mapProjection, setMapProjection] = useState<GlobalMapProjection>('globe');
  const [webglUnavailableReason, setWebglUnavailableReason] = useState<string | null>(null);
  const [qualityTier, setQualityTier] = useState<QualityTier>('balanced');
  const [reducedMotion, setReducedMotion] = useState<boolean>(detectInitialReducedMotion);
  const [timelineIndex, setTimelineIndex] = useState<number>(0);
  const [isTimelinePlaying, setIsTimelinePlaying] = useState<boolean>(false);
  const [isTimelineLooping, setIsTimelineLooping] = useState<boolean>(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 1.5 | 2 | 4>(1);
  const [isWindFlowPaused, setIsWindFlowPaused] = useState<boolean>(false);
  const [showWindVectors, setShowWindVectors] = useState<boolean>(true);
  const [showCloudOverlay, setShowCloudOverlay] = useState<boolean>(false);
  const [forecastModel, setForecastModelState] = useState<ForecastModelId>(readInitialForecastModel);
  const [useUtcClock, setUseUtcClock] = useState<boolean>(false);
  const [customOverlayScales, setCustomOverlayScales] = useState<CustomOverlayScaleMap>(
    () => loadCustomOverlayScales()
  );
  const [inspectedFeature, setInspectedFeature] = useState<InspectedSpatialFeature | null>(null);
  const [isAlertDrawerOpen, setIsAlertDrawerOpen] = useState<boolean>(false);

  const setForecastModel = useCallback((nextModel: ForecastModelId) => {
    setForecastModelState(nextModel);
    safeStorageSet('local', FORECAST_MODEL_KEY, nextModel);
  }, []);

  const toggleMapProjection = useCallback(() => {
    setMapProjection((prev) => (prev === 'globe' ? 'mercator' : 'globe'));
  }, []);

  const setSurfaceTheme = useCallback((nextTheme: SurfaceTheme) => {
    setSurfaceThemeState(nextTheme);
    safeStorageSet('local', SURFACE_THEME_KEY, nextTheme);
  }, []);

  const setDisplayProfile = useCallback((nextProfile: DisplayProfile) => {
    setDisplayProfileState(nextProfile);
    safeStorageSet('local', DISPLAY_PROFILE_KEY, nextProfile);
  }, []);

  const togglePresentationMode = useCallback(() => {
    setDisplayProfileState((prev) => {
      const next: DisplayProfile = prev === 'projector' ? 'standard' : 'projector';
      safeStorageSet('local', DISPLAY_PROFILE_KEY, next);
      return next;
    });
  }, []);

  const toggleTvMode = useCallback(() => {
    setDisplayProfileState((prev) => {
      const next: DisplayProfile = prev === 'tv' ? 'standard' : 'tv';
      safeStorageSet('local', DISPLAY_PROFILE_KEY, next);
      return next;
    });
  }, []);

  const isPresentationMode = displayProfile === 'projector';
  const isTvMode = displayProfile === 'tv';

  // Sync displayProfile classes cleanly to <html> and remove on unmount
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('presentation-mode', displayProfile === 'projector');
    root.classList.toggle('tv-mode', displayProfile === 'tv');
    root.setAttribute('data-display-profile', displayProfile);
    return () => {
      root.classList.remove('presentation-mode', 'tv-mode');
      root.removeAttribute('data-display-profile');
    };
  }, [displayProfile]);

  // Calm first load: frame the entire Earth cleanly without a blocking intro modal
  const [showControlsGuide, setShowControlsGuide] = useState<boolean>(false);

  const [activeTourId, setActiveTourId] = useState<string | null>(null);
  const [tourStepIndex, setTourStepIndex] = useState<number>(0);
  const [cameraFlyTarget, setCameraFlyTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    distance?: number;
    nonce: number;
  } | null>(null);
  const [regionFlyTarget, setRegionFlyTarget] = useState<{
    region: WorldRegionKey;
    nonce: number;
  } | null>(null);

  const setMode = useCallback((nextMode: ExperienceMode) => {
    setModeState(nextMode);
    if (nextMode !== 'explore') {
      setIsTimelinePlaying(false);
    }
  }, []);

  const reportWebGLUnavailable = useCallback((reason: string) => {
    setWebglUnavailableReason(reason);
    setRendererMode('2d');
  }, []);

  const dismissControlsGuide = useCallback(() => {
    setShowControlsGuide(false);
    safeStorageSet('local', GUIDE_DISMISSED_KEY, '1');
  }, []);

  const openControlsGuide = useCallback(() => {
    setShowControlsGuide(true);
  }, []);

  const flyCameraTo = useCallback((lat: number, lng: number, distance = 3.25, zoom?: number) => {
    setCameraFlyTarget({ lat, lng, distance, zoom, nonce: Date.now() + Math.random() });
  }, []);

  const flyToWorldRegion = useCallback((region: WorldRegionKey) => {
    setRegionFlyTarget({ region, nonce: Date.now() + Math.random() });
  }, []);

  const recenterWorld = useCallback(() => {
    setRegionFlyTarget({ region: 'global', nonce: Date.now() + Math.random() });
  }, []);

  const recenterIndia = useCallback(() => {
    setRegionFlyTarget({ region: 'southAsia', nonce: Date.now() + Math.random() });
  }, []);

  const startTour = useCallback(
    (tourId: string) => {
      const tour = GUIDED_TOURS.find((t) => t.id === tourId);
      if (!tour || tour.steps.length === 0) return;
      setModeState('explore');
      setActiveTourId(tourId);
      setTourStepIndex(0);
      const first = tour.steps[0];
      setActiveLayer(first.layer);
      flyCameraTo(first.cameraTarget.lat, first.cameraTarget.lng, first.cameraTarget.distance);
      dismissControlsGuide();
    },
    [dismissControlsGuide, flyCameraTo]
  );

  const stopTour = useCallback(() => {
    setActiveTourId(null);
    setTourStepIndex(0);
  }, []);

  const nextTourStep = useCallback(() => {
    if (!activeTourId) return;
    const tour = GUIDED_TOURS.find((t) => t.id === activeTourId);
    if (!tour) {
      stopTour();
      return;
    }
    const nextIdx = tourStepIndex + 1;
    if (nextIdx >= tour.steps.length) {
      stopTour();
      return;
    }
    const step = tour.steps[nextIdx];
    setTourStepIndex(nextIdx);
    setActiveLayer(step.layer);
    flyCameraTo(step.cameraTarget.lat, step.cameraTarget.lng, step.cameraTarget.distance);
  }, [activeTourId, tourStepIndex, flyCameraTo, stopTour]);

  // Listen for OS prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const activeLayerDef = useMemo(
    () => SPATIAL_LAYERS.find((l) => l.id === activeLayer) || SPATIAL_LAYERS[0],
    [activeLayer]
  );

  const value = useMemo<ExperienceContextValue>(
    () => ({
      mode,
      setMode,
      surfaceTheme,
      setSurfaceTheme,
      displayProfile,
      setDisplayProfile,
      isPresentationMode,
      isTvMode,
      togglePresentationMode,
      toggleTvMode,
      activeLayer,
      setActiveLayer,
      activeLayerDef,
      mosdacChannel,
      setMosdacChannel,
      rendererMode,
      setRendererMode,
      mapProjection,
      setMapProjection,
      toggleMapProjection,
      webglUnavailableReason,
      reportWebGLUnavailable,
      qualityTier,
      setQualityTier,
      reducedMotion,
      setReducedMotion,
      timelineIndex,
      setTimelineIndex,
      isTimelinePlaying,
      setIsTimelinePlaying,
      isTimelineLooping,
      setIsTimelineLooping,
      playbackSpeed,
      setPlaybackSpeed,
      isWindFlowPaused,
      setIsWindFlowPaused,
      showWindVectors,
      setShowWindVectors,
      showCloudOverlay,
      setShowCloudOverlay,
      forecastModel,
      setForecastModel,
      useUtcClock,
      setUseUtcClock,
      customOverlayScales,
      setCustomOverlayScales,
      inspectedFeature,
      setInspectedFeature,
      showControlsGuide,
      dismissControlsGuide,
      openControlsGuide,
      activeTourId,
      tourStepIndex,
      startTour,
      nextTourStep,
      stopTour,
      cameraFlyTarget,
      regionFlyTarget,
      flyCameraTo,
      flyToWorldRegion,
      recenterWorld,
      recenterIndia,
      isAlertDrawerOpen,
      setIsAlertDrawerOpen,
    }),
    [
      mode,
      setMode,
      surfaceTheme,
      setSurfaceTheme,
      displayProfile,
      setDisplayProfile,
      isPresentationMode,
      isTvMode,
      togglePresentationMode,
      toggleTvMode,
      activeLayer,
      activeLayerDef,
      mosdacChannel,
      rendererMode,
      mapProjection,
      toggleMapProjection,
      webglUnavailableReason,
      reportWebGLUnavailable,
      qualityTier,
      reducedMotion,
      timelineIndex,
      isTimelinePlaying,
      isTimelineLooping,
      playbackSpeed,
      isWindFlowPaused,
      showWindVectors,
      showCloudOverlay,
      forecastModel,
      setForecastModel,
      useUtcClock,
      customOverlayScales,
      inspectedFeature,
      showControlsGuide,
      dismissControlsGuide,
      openControlsGuide,
      activeTourId,
      tourStepIndex,
      startTour,
      nextTourStep,
      stopTour,
      cameraFlyTarget,
      regionFlyTarget,
      flyCameraTo,
      flyToWorldRegion,
      recenterWorld,
      recenterIndia,
      isAlertDrawerOpen,
    ]
  );

  return <ExperienceContext.Provider value={value}>{children}</ExperienceContext.Provider>;
};

export function useExperience(): ExperienceContextValue {
  const ctx = useContext(ExperienceContext);
  if (!ctx) {
    throw new Error('useExperience must be used inside ExperienceProvider');
  }
  return ctx;
}
