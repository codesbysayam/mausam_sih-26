import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { scrollElementIntoView } from '../utils/scrollBehavior';
import { RefreshCw, Navigation, MapPin } from 'lucide-react';
import { LocationRecord } from '../types';
import { LocatingPhase } from '../services/geolocationService';
import { WeatherMapMetric } from '../components/map/MapLayerControl';
import { StateWeatherData } from '../components/map/IndiaWeatherMap';
import { INDIA_WEATHER_DATA } from '../data/indiaWeatherData';
import { RadarStation, RadarProductType } from '../types/radar';
import {
  OFFICIAL_RADAR_STATIONS,
  buildRainViewerSatelliteTileUrl,
  RadarApiResponse,
  RadarFrame,
} from '../services/radarService';
import { MausamMap, MausamMapControls } from '../components/map/MausamMap';
import { MapToolbar } from '../components/map/MapToolbar';
import { MapLegendBar } from '../components/map/MapLegendBar';
import { MapLayerRail, MapLayerSelection } from '../components/map/MapLayerRail';
import { MapLocationInspector } from '../components/map/MapLocationInspector';
import { RadarStationNetwork } from '../components/radar/RadarStationNetwork';
import { RadarProductSelector } from '../components/radar/RadarProductSelector';
import { RadarTechnicalSpecs } from '../components/radar/RadarTechnicalSpecs';
import { RadarTimeSpan, type RadarLoopSourceMode } from '../components/radar/RadarTimeLapseController';
import { useFramePlayback } from '../hooks/useFramePlayback';
import { buildRadarPlaybackFrames } from '../services/map/mapFrameService';
import type { BasemapStyleId } from '../utils/mapBasemaps';
import { useProvider } from '../store/providerStore';
import { formatTimestampIST } from '../services/providers/providerStatus';
import { formatCoordinatePair } from '../../shared/weatherContract';
import { formatLocationShort } from '../utils/locationFormatter';
import { SectionReveal } from '../motion';
import { ALL_INDIA_STATES_MET_PROFILES } from '../data/allIndiaStatesProfiles';
import {
  RadarMapLegendPanel,
  type PrecipLevelId,
  ALL_PRECIP_LEVEL_IDS,
} from '../components/radar/RadarMapLegendPanel';
import { RadarTimeLapseController } from '../components/radar/RadarTimeLapseController';
import {
  MapErrorOverlay,
  MapLoadingOverlay,
  MapOpacitySlider,
} from '../components/maps';
import {
  UniversalGlobe,
  type UniversalGlobeCircle,
  type UniversalGlobeControls,
  type UniversalGlobeMarker,
  type UniversalGlobeRadarFilterMode,
} from '../maps/core/UniversalGlobe';
import type { GlobalMapProjection } from '../config/globalMapConfig';
import {
  PageHeader,
  ProvenanceStatus,
  SeverityBanner,
} from '../components/ui/ObservatoryPrimitives';

export interface RadarPageProps {
  selectedLocation?: LocationRecord;
  onDetectLocation?: (forceRefresh?: boolean) => Promise<any>;
  isLocating?: boolean;
  locatePhase?: LocatingPhase;
  locationSource?: 'DEVICE_GPS' | 'MANUAL_SEARCH';
  onOpenLocationCenter?: () => void;
}

export const RadarPage: React.FC<RadarPageProps> = ({
  selectedLocation,
  onDetectLocation,
  isLocating = false,
  locationSource = 'MANUAL_SEARCH',
  onOpenLocationCenter,
}) => {
  const mapWorkspaceRef = useRef<HTMLDivElement>(null);
  const [mapControls, setMapControls] = useState<MausamMapControls | null>(null);
  const [mapProjection, setMapProjection] = useState<GlobalMapProjection>('globe');
  const [activePrecipLevels, setActivePrecipLevels] = useState<PrecipLevelId[]>(ALL_PRECIP_LEVEL_IDS);
  const [isTileLoading, setIsTileLoading] = useState(false);
  const [tileError, setTileError] = useState<string | null>(null);
  const [syncedFrameTimestamp, setSyncedFrameTimestamp] = useState<number | null>(null);

  // Independent RADAR provider state
  const { state: radarProvider, refresh: refreshRadarProvider } = useProvider<RadarApiResponse>('RADAR');
  const radarData = radarProvider.data;
  const isLoadingRadar = radarProvider.status === 'LOADING';

  // Mode Selection: 'synoptic' or 'radar'
  const [viewMode, setViewMode] = useState<'synoptic' | 'radar'>('radar');
  const [activeMetric, setActiveMetric] = useState<WeatherMapMetric>('rainfall');
  const [basemapStyle, setBasemapStyle] = useState<BasemapStyleId>('dark');
  const [radarOpacity, setRadarOpacity] = useState<number>(0.8);
  const [isMapLocked, setIsMapLocked] = useState<boolean>(false);
  const handleToggleLock = useCallback(() => setIsMapLocked((prev) => !prev), []);

  // Custom point inspection coordinates (map click anywhere)
  const [inspectedCoords, setInspectedCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Active Radar Product
  const [selectedProduct, setSelectedProduct] = useState<RadarProductType | 'PRECIP'>('PRECIP');

  // Selected Radar Station
  const [selectedStation, setSelectedStation] = useState<RadarStation>(() => {
    return (
      OFFICIAL_RADAR_STATIONS.find((s) => s.id === 'DWR-MUM') ||
      OFFICIAL_RADAR_STATIONS[0]
    );
  });

  // Selected State in Synoptic Mode
  const [selectedStateName, setSelectedStateName] = useState<string>('Odisha');
  const [timeSpan, setTimeSpan] = useState<RadarTimeSpan>('6h');
  const [loopSource, setLoopSource] = useState<RadarLoopSourceMode>('radar');
  const [crossfadeEnabled, setCrossfadeEnabled] = useState<boolean>(true);
  const handleToggleCrossfade = useCallback(() => setCrossfadeEnabled((prev) => !prev), []);

  const selectedStateData = useMemo<StateWeatherData>(() => {
    const clean = selectedStateName.toLowerCase().trim();
    const found = INDIA_WEATHER_DATA.find(
      (s) =>
        s.name.toLowerCase() === clean ||
        s.id.toLowerCase() === clean ||
        clean.includes(s.name.toLowerCase())
    );
    return found || INDIA_WEATHER_DATA[0];
  }, [selectedStateName]);

  const currentSectorName = useMemo<string>(() => {
    if (inspectedCoords) {
      return `Point (${formatCoordinatePair(inspectedCoords.lat, inspectedCoords.lng, 2)})`;
    }
    if (viewMode === 'radar' && selectedStation) {
      return `${selectedStation.name} Radar Sector (${selectedStation.id})`;
    }
    if (viewMode === 'synoptic' && selectedStateName) {
      return `${selectedStateName} Regional Sector`;
    }
    return 'India Weather Sector';
  }, [inspectedCoords, viewMode, selectedStation, selectedStateName]);

  // Build chronologically ordered OBSERVED + NOWCAST radar frames
  const activeTimelineFrames = useMemo<RadarFrame[]>(() => {
    if (!radarData) return [];

    // Prefer normalized past + nowcast frames filtered by selected lookback window
    const lookbackHours = timeSpan === '1h' ? 1 : timeSpan === '3h' ? 3 : 6;
    const normalized = buildRadarPlaybackFrames(radarData, {
      lookbackHours,
      includeNowcast: true,
    });

    if (normalized.length > 0) {
      return normalized.map((n) => ({
        ...n.raw,
        time: n.time,
        path: n.path,
        tileUrl: n.tileUrl,
        formattedTime: n.formattedTime,
        relativeLabel: n.relativeLabel,
        ageMinutes: n.ageMinutes ?? (n.dataType === 'NOWCAST' ? -10 : 0),
      }));
    }

    // Fallback to sixHourFrames when provided without pre-built tileUrl
    const fallbackFrames =
      radarData.sixHourFrames && radarData.sixHourFrames.length > 0
        ? radarData.sixHourFrames
        : radarData.pastFrames || [];

    if (timeSpan === '1h') return fallbackFrames.slice(-5);
    if (timeSpan === '3h') return fallbackFrames.slice(-13);
    return fallbackFrames;
  }, [radarData, timeSpan]);

  const satelliteTimelineFrames = useMemo<RadarFrame[]>(() => {
    if (!radarData?.satelliteFrames || radarData.satelliteFrames.length === 0) return [];
    return radarData.satelliteFrames;
  }, [radarData?.satelliteFrames]);

  const effectiveTimelineFrames = useMemo<RadarFrame[]>(() => {
    if (loopSource === 'satellite') return satelliteTimelineFrames;
    return activeTimelineFrames;
  }, [loopSource, satelliteTimelineFrames, activeTimelineFrames]);

  // Unified, cleanup-safe playback hook for Radar & Satellite IR Time-Lapse
  const radarPlayback = useFramePlayback<RadarFrame>({
    frames: effectiveTimelineFrames,
    baseIntervalMs: 750,
    initialSpeed: 1,
    initialLoop: true,
    initialPosition: 'latest',
    resetKey: `${loopSource}:${timeSpan}:${selectedStation.id}:${viewMode}`,
    sortByTime: true,
    pauseWhenHidden: true,
  });

  // Sync selected location with radar station and state
  useEffect(() => {
    if (!selectedLocation) return;
    setSelectedStateName(selectedLocation.state);

    const exactMatch = OFFICIAL_RADAR_STATIONS.find(
      (st) =>
        st.name.toLowerCase().includes(selectedLocation.city.toLowerCase()) ||
        st.id.toLowerCase().includes(selectedLocation.city.toLowerCase()) ||
        st.surroundingPlaces?.some((p) =>
          p.name.toLowerCase().includes(selectedLocation.city.toLowerCase())
        )
    );

    if (exactMatch) {
      setSelectedStation(exactMatch);
      return;
    }

    const stateMatch = OFFICIAL_RADAR_STATIONS.find(
      (st) => st.state && st.state.toLowerCase() === selectedLocation.state.toLowerCase()
    );
    if (stateMatch) {
      setSelectedStation(stateMatch);
    }
  }, [selectedLocation]);

  const currentTileUrl = useMemo<string | null>(() => {
    if (!radarData || !radarData.available || !radarPlayback.currentFrame) {
      return null;
    }
    const frame = radarPlayback.currentFrame;
    if (frame.tileUrl && frame.tileUrl.trim()) {
      return frame.tileUrl;
    }
    if (!frame.path || !radarData.host) return null;
    if (loopSource === 'satellite') {
      return buildRainViewerSatelliteTileUrl(radarData.host, frame.path);
    }
    return `${radarData.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
  }, [radarData, radarPlayback.currentFrame, loopSource]);

  const lastFetchTime = useMemo<string>(() => {
    if (radarProvider.lastSuccessfulFetch) {
      return formatTimestampIST(radarProvider.lastSuccessfulFetch);
    }
    if (radarProvider.status === 'LOADING') return 'Syncing feed...';
    return 'Awaiting sync';
  }, [radarProvider.lastSuccessfulFetch, radarProvider.status]);

  const currentObsTimestamp = useMemo<string>(() => {
    if (viewMode === 'radar') {
      if (radarPlayback.currentFrame?.formattedTime) {
        return radarPlayback.currentFrame.formattedTime;
      }
      return lastFetchTime;
    }
    return selectedStateData?.updatedAt
      ? `Reference Baseline (${selectedStateData.updatedAt})`
      : lastFetchTime;
  }, [viewMode, radarPlayback.currentFrame, lastFetchTime, selectedStateData]);

  const currentDataStatus = useMemo<'LIVE' | 'RECENT' | 'STALE' | 'UNAVAILABLE'>(() => {
    if (viewMode === 'radar') {
      if (radarProvider.status === 'ERROR' || radarProvider.status === 'UNAVAILABLE') {
        return 'UNAVAILABLE';
      }
      if (radarData?.status === 'LIVE') return 'LIVE';
      if (radarData?.status === 'RECENT') return 'RECENT';
      if (radarData?.status === 'STALE') return 'STALE';
      return radarProvider.data?.available ? 'RECENT' : 'UNAVAILABLE';
    }
    return 'RECENT';
  }, [viewMode, radarProvider.status, radarProvider.data, radarData]);

  const headerProvenanceStatus: ProvenanceStatus = useMemo(() => {
    if (viewMode === 'synoptic') return 'REFERENCE';
    if (isLoadingRadar && !radarData?.available) return 'LOADING';
    if (radarProvider.status === 'ERROR' || radarProvider.status === 'UNAVAILABLE') return 'UNAVAILABLE';
    if (currentDataStatus === 'LIVE') return 'LIVE';
    if (currentDataStatus === 'STALE') return 'STALE';
    if (currentDataStatus === 'UNAVAILABLE') return 'UNAVAILABLE';
    return 'RECENT';
  }, [viewMode, isLoadingRadar, radarData?.available, radarProvider.status, currentDataStatus]);

  const handleSelectLayer = useCallback((selection: MapLayerSelection) => {
    setViewMode(selection.viewMode);
    setActiveMetric(selection.metric);
  }, []);

  const handleSelectStationFromDirectory = useCallback((station: RadarStation) => {
    setSelectedStation(station);
    setInspectedCoords(null);
    setViewMode('radar');
    scrollElementIntoView(mapWorkspaceRef.current, { block: 'start' });
  }, []);

  const handleMapClick = useCallback((lat: number, lng: number) => {
    setInspectedCoords({ lat, lng });
  }, []);

  const handleZoomIn = () => mapControls?.zoomIn();
  const handleZoomOut = () => mapControls?.zoomOut();
  const handleResetView = () => mapControls?.resetView();
  const hasSelectedCoords =
    typeof selectedLocation?.lat === 'number' &&
    Number.isFinite(selectedLocation.lat) &&
    typeof selectedLocation?.lng === 'number' &&
    Number.isFinite(selectedLocation.lng);

  const handleMyLocation = () => {
    if (hasSelectedCoords && selectedLocation) {
      mapControls?.flyTo(selectedLocation.lat, selectedLocation.lng, 8);
      setInspectedCoords({ lat: selectedLocation.lat, lng: selectedLocation.lng });
    }
  };

  const coordinateSummary = selectedLocation
    ? `${formatLocationShort(selectedLocation)} · ${formatCoordinatePair(selectedLocation.lat, selectedLocation.lng, 2)}`
    : undefined;

  const radarFilterMode = useMemo<UniversalGlobeRadarFilterMode>(() => {
    if (activePrecipLevels.length === ALL_PRECIP_LEVEL_IDS.length) return 'all';
    if (activePrecipLevels.length === 0) return 'none';
    const hasTrace = activePrecipLevels.includes('trace');
    const hasLight = activePrecipLevels.includes('light');
    const hasMod = activePrecipLevels.includes('moderate');
    const hasHeavy = activePrecipLevels.includes('heavy');
    const hasIntense = activePrecipLevels.includes('intense');
    const hasExtreme = activePrecipLevels.includes('extreme');
    if (!hasTrace && !hasLight && !hasMod && (hasHeavy || hasIntense || hasExtreme)) return 'heavy-plus';
    if (!hasTrace && !hasLight && (hasMod || hasHeavy || hasIntense || hasExtreme)) return 'mod-plus';
    if (!hasHeavy && !hasIntense && !hasExtreme && (hasTrace || hasLight)) return 'trace-only';
    return 'custom';
  }, [activePrecipLevels]);

  const effectiveRadarOpacity = useMemo(() => {
    if (activePrecipLevels.length === 0) return 0;
    if (activePrecipLevels.length === ALL_PRECIP_LEVEL_IDS.length) return radarOpacity;
    return Math.max(0.28, (activePrecipLevels.length / ALL_PRECIP_LEVEL_IDS.length) * radarOpacity);
  }, [activePrecipLevels, radarOpacity]);

  const globeCenter = useMemo<[number, number]>(() => {
    if (inspectedCoords) return [inspectedCoords.lat, inspectedCoords.lng];
    if (viewMode === 'radar' && selectedStation) {
      return [selectedStation.latitude, selectedStation.longitude];
    }
    return [22.2, 80.5];
  }, [inspectedCoords, viewMode, selectedStation]);

  const globeZoom = viewMode === 'radar' ? (inspectedCoords ? 6.2 : 5.4) : 4.2;

  const globeCircles = useMemo<UniversalGlobeCircle[]>(() => {
    if (viewMode !== 'radar' || !selectedStation) return [];
    return [
      {
        id: `radar-station-ring-${selectedStation.id}`,
        lat: selectedStation.latitude,
        lng: selectedStation.longitude,
        radiusKm: selectedStation.maxRangeKm || 250,
        color: '#60A5FA',
        fillColor: '#2563EB',
        fillOpacity: 0.08,
        strokeWidth: 1.8,
        dashed: true,
        label: `${selectedStation.name} (${selectedStation.maxRangeKm || 250} km)`,
      },
    ];
  }, [viewMode, selectedStation]);

  const globeMarkers = useMemo<UniversalGlobeMarker[]>(() => {
    if (viewMode === 'radar') {
      const list: UniversalGlobeMarker[] = OFFICIAL_RADAR_STATIONS.map((st) => {
        const isSel = st.id === selectedStation.id;
        return {
          id: st.id,
          lat: st.latitude,
          lng: st.longitude,
          color: isSel ? '#60A5FA' : '#3B82F6',
          radius: isSel ? 6.5 : 4.5,
          label: isSel ? st.name.replace(' DWR', '') : '',
          subtitle: `${st.state || 'India'} · ${st.band}`,
          details: [
            { label: 'Station ID', value: st.id },
            { label: 'Range', value: `${st.maxRangeKm || 250} km` },
            { label: 'Coords', value: formatCoordinatePair(st.latitude, st.longitude, 3) },
          ],
        };
      });
      if (inspectedCoords) {
        list.push({
          id: 'radar-inspected-point',
          lat: inspectedCoords.lat,
          lng: inspectedCoords.lng,
          color: '#FBBF24',
          radius: 6,
          selected: true,
          label: 'Inspected Point',
          subtitle: formatCoordinatePair(inspectedCoords.lat, inspectedCoords.lng, 3),
        });
      }
      return list;
    }

    const refMap = new Map(INDIA_WEATHER_DATA.map((st) => [st.name.toLowerCase(), st]));
    return ALL_INDIA_STATES_MET_PROFILES.map((profile) => {
      const data = refMap.get(profile.name.toLowerCase());
      const isSel = profile.name.toLowerCase() === selectedStateName.toLowerCase();
      let color = '#3B82F6';
      let readout = '—';
      if (activeMetric === 'temperature' && typeof data?.temperature === 'number') {
        readout = `${Math.round(data.temperature)}°C`;
        color = data.temperature >= 36 ? '#EF4444' : data.temperature >= 28 ? '#F97316' : '#60A5FA';
      } else if (activeMetric === 'rainfall' && typeof data?.rainfall === 'number') {
        readout = `${data.rainfall.toFixed(1)} mm`;
        color = data.rainfall >= 20 ? '#EF4444' : data.rainfall >= 5 ? '#F59E0B' : '#3B82F6';
      } else if (activeMetric === 'humidity' && typeof data?.humidity === 'number') {
        readout = `${Math.round(data.humidity)}%`;
        color = data.humidity >= 80 ? '#38BDF8' : data.humidity >= 50 ? '#60A5FA' : '#F59E0B';
      } else if (activeMetric === 'wind' && typeof data?.windSpeed === 'number') {
        readout = `${Math.round(data.windSpeed)} km/h`;
        color = data.windSpeed >= 25 ? '#F97316' : '#60A5FA';
      } else if (activeMetric === 'aqi' && typeof data?.aqi === 'number') {
        readout = `AQI ${data.aqi}`;
        color = data.aqi >= 200 ? '#EF4444' : data.aqi >= 100 ? '#F59E0B' : '#60A5FA';
      } else if (activeMetric === 'warnings') {
        readout = data?.condition || 'Reference';
        color = '#F59E0B';
      }
      return {
        id: `state:${profile.name}`,
        lat: profile.lat,
        lng: profile.lng,
        color: isSel ? '#FBBF24' : color,
        radius: isSel ? 7 : 5,
        label: isSel ? `${profile.name}${readout !== '—' ? ` · ${readout}` : ''}` : '',
        subtitle: `${profile.capital} · Reference Baseline`,
        details: [
          { label: 'Metric', value: readout },
          { label: 'RMC/MC', value: profile.rmcMc },
          { label: 'Radar', value: profile.primaryRadar },
        ],
      };
    });
  }, [viewMode, selectedStation, inspectedCoords, selectedStateName, activeMetric]);

  const handleGlobeControlsReady = useCallback((controls: UniversalGlobeControls | null) => {
    if (!controls) {
      setMapControls(null);
      return;
    }
    setMapControls({
      zoomIn: controls.zoomIn,
      zoomOut: controls.zoomOut,
      resetView: controls.resetView,
      fitIndia: () => controls.flyTo(22.2, 80.5, 4.2),
      flyTo: (lat, lng, z) => controls.flyTo(lat, lng, z),
      toggleLock: handleToggleLock,
      isLocked: isMapLocked,
    });
  }, [handleToggleLock, isMapLocked]);

  return (
    <div className="flex flex-col gap-5 w-full text-[var(--m-text-primary)]">
      <PageHeader
        eyebrow="Doppler Surveillance & Synoptic Map"
        title="Weather Map & Doppler Radar"
        description="Switch atmospheric layers, basemaps (Dark, Satellite, Terrain, Light), scrub observed + nowcast radar sweeps, or inspect live point meteorology."
        coordinates={coordinateSummary}
        status={headerProvenanceStatus}
        source={
          viewMode === 'radar'
            ? 'RainViewer Radar Mosaic · IMD DWR Network'
            : 'Regional Reference Baseline · Open-Meteo Point Query'
        }
        updatedAt={
          radarProvider.latencyMs !== null
            ? `${lastFetchTime} · ${radarProvider.latencyMs}ms`
            : lastFetchTime
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onDetectLocation && (
              <button
                type="button"
                onClick={() => onDetectLocation(true)}
                disabled={isLocating}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] border border-[var(--m-border)] text-xs font-semibold text-[var(--m-text-primary)] flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 m-focus-ring"
                title={
                  locationSource === 'DEVICE_GPS'
                    ? 'Active device GPS lock — click to re-sync coordinates'
                    : 'Detect current device coordinates via GPS'
                }
              >
                <Navigation className={`w-3.5 h-3.5 text-[var(--m-accent)] ${isLocating ? 'animate-spin' : ''}`} />
                <span>{isLocating ? 'Locating…' : 'Detect GPS'}</span>
              </button>
            )}

            {onOpenLocationCenter && (
              <button
                type="button"
                onClick={onOpenLocationCenter}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] border border-[var(--m-border)] text-xs font-semibold text-[var(--m-text-primary)] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 m-focus-ring"
              >
                <MapPin className="w-3.5 h-3.5 text-[var(--m-accent)]" />
                <span>Switch Location</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => refreshRadarProvider(true)}
              disabled={isLoadingRadar}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[var(--m-accent)] hover:opacity-95 text-[var(--m-on-accent)] text-xs font-semibold flex items-center gap-1.5 transition-opacity disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 m-focus-ring"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRadar ? 'animate-spin' : ''}`} />
              <span>{isLoadingRadar ? 'Syncing…' : 'Refresh Radar'}</span>
            </button>
          </div>
        }
      />

      {radarProvider.error && viewMode === 'radar' && (
        <SeverityBanner
          state="UNAVAILABLE"
          title="Radar Composite Feed Unavailable"
          description={`Upstream feed reported (${radarProvider.error}). Station range overlays and Open-Meteo point meteorology inspection remain active.`}
          source="RainViewer Composite Feed"
          action={
            <button
              type="button"
              onClick={() => refreshRadarProvider(true)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[var(--m-watch-soft)] hover:opacity-90 border border-[var(--m-watch)]/35 text-xs font-semibold text-[var(--m-watch)] transition-opacity cursor-pointer whitespace-nowrap shrink-0 m-focus-ring"
            >
              Retry Sync
            </button>
          }
        />
      )}

      {/* Map-First Workstation */}
      <SectionReveal delay={0.04}>
        <section
          ref={mapWorkspaceRef}
          data-theme="dark-workspace"
          className="flex flex-col gap-3 p-3 rounded-2xl bg-[var(--m-canvas)] border border-[var(--m-border)] text-[var(--m-text-primary)]"
        >
          <div className="flex flex-col lg:flex-row gap-3 items-stretch">
            <MapLayerRail
              viewMode={viewMode}
              activeMetric={activeMetric}
              onSelectLayer={handleSelectLayer}
            />

            <div className="flex-1 min-w-0 flex flex-col">
              <MapToolbar
                activeMetric={activeMetric}
                onSelectMetric={(m) => {
                  setViewMode('synoptic');
                  setActiveMetric(m);
                }}
                onZoomIn={handleZoomIn}
                onZoomOut={handleZoomOut}
                onResetView={handleResetView}
                onMyLocation={handleMyLocation}
                hasUserLocation={hasSelectedCoords}
                isLocked={isMapLocked}
                onToggleLock={handleToggleLock}
                sectorName={currentSectorName}
                hideMetricSelector={true}
              />

              <div className="relative border-x border-[var(--m-border)] bg-[#050811] flex-1 h-[480px] md:h-[560px] lg:h-[640px] min-h-[440px]">
                <UniversalGlobe
                  center={globeCenter}
                  zoom={globeZoom}
                  cameraNonce={`${viewMode}:${selectedStation.id}:${inspectedCoords ? `${inspectedCoords.lat.toFixed(2)},${inspectedCoords.lng.toFixed(2)}` : 'none'}`}
                  projection={mapProjection}
                  onProjectionChange={setMapProjection}
                  showModeSwitch={true}
                  showZoomControls={true}
                  locked={isMapLocked}
                  radarTileUrl={viewMode === 'radar' ? currentTileUrl : null}
                  radarTimestamp={viewMode === 'radar' ? radarPlayback.currentFrame?.time ?? null : null}
                  radarOpacity={effectiveRadarOpacity}
                  radarPlaybackSpeed={radarPlayback.speed as 0.5 | 1 | 1.5 | 2 | 4}
                  radarCrossfadeEnabled={crossfadeEnabled}
                  radarVisible={viewMode === 'radar' && Boolean(currentTileUrl)}
                  radarFilterMode={radarFilterMode}
                  onRadarLoadingChange={setIsTileLoading}
                  onRadarError={setTileError}
                  onRadarFrameSynced={setSyncedFrameTimestamp}
                  circles={globeCircles}
                  markers={globeMarkers}
                  selectedLocation={
                    hasSelectedCoords && selectedLocation
                      ? {
                          lat: selectedLocation.lat,
                          lng: selectedLocation.lng,
                          label: formatLocationShort(selectedLocation),
                        }
                      : null
                  }
                  onMapClick={(clickLat, clickLng) => {
                    if (!isMapLocked) handleMapClick(clickLat, clickLng);
                  }}
                  onMarkerClick={(marker) => {
                    if (viewMode === 'radar') {
                      const st = OFFICIAL_RADAR_STATIONS.find((s) => s.id === marker.id);
                      if (st) {
                        setSelectedStation(st);
                        setInspectedCoords(null);
                      }
                    } else if (marker.id.startsWith('state:')) {
                      const stateName = marker.id.slice('state:'.length);
                      setSelectedStateName(stateName);
                      setInspectedCoords(null);
                    }
                  }}
                  onControlsReady={handleGlobeControlsReady}
                  ariaLabel="MAUSAM 3D Doppler Radar and Synoptic Globe"
                  fallback={
                    <MausamMap
                      viewMode={viewMode}
                      activeMetric={activeMetric}
                      basemapStyle={basemapStyle}
                      onBasemapStyleChange={setBasemapStyle}
                      radarOpacity={radarOpacity}
                      onRadarOpacityChange={setRadarOpacity}
                      selectedState={selectedStateName}
                      onSelectState={(state) => {
                        setSelectedStateName(state.name);
                        setInspectedCoords(null);
                      }}
                      selectedStation={selectedStation}
                      onSelectStation={(st) => {
                        setSelectedStation(st);
                        setInspectedCoords(null);
                      }}
                      radarTileUrl={currentTileUrl}
                      userCoords={
                        hasSelectedCoords && selectedLocation
                          ? { lat: selectedLocation.lat, lng: selectedLocation.lng }
                          : null
                      }
                      selectedLocationLabel={
                        selectedLocation ? formatLocationShort(selectedLocation) : undefined
                      }
                      inspectedCoords={inspectedCoords}
                      onMapClick={handleMapClick}
                      onControlsReady={setMapControls}
                      isLocked={isMapLocked}
                      onToggleLock={handleToggleLock}
                      sectorName={currentSectorName}
                      heightClass="h-full min-h-[440px] md:min-h-[540px] lg:min-h-[640px]"
                      showRadarLegend={viewMode === 'radar'}
                      showTimeLapseControl={viewMode === 'radar'}
                      timeLapseFrames={radarPlayback.frames}
                      activeFrameIndex={radarPlayback.currentIndex}
                      onChangeFrame={(idx) => {
                        radarPlayback.pause();
                        radarPlayback.seek(idx);
                      }}
                      onResetPlayback={radarPlayback.reset}
                      isPlaying={radarPlayback.isPlaying}
                      onTogglePlay={radarPlayback.togglePlay}
                      playbackSpeed={radarPlayback.speed}
                      onChangeSpeed={radarPlayback.changeSpeed}
                      loop={radarPlayback.loop}
                      onToggleLoop={radarPlayback.toggleLoop}
                      timeSpan={timeSpan}
                      onChangeTimeSpan={(span) => {
                        radarPlayback.pause();
                        setTimeSpan(span);
                      }}
                      loopSource={loopSource}
                      onChangeLoopSource={(mode) => {
                        radarPlayback.pause();
                        setLoopSource(mode);
                      }}
                      satelliteFrameCount={satelliteTimelineFrames.length}
                      crossfadeEnabled={crossfadeEnabled}
                      onToggleCrossfade={handleToggleCrossfade}
                      motionVector={radarData?.motionVector}
                      dataStatus={currentDataStatus}
                    />
                  }
                >
                  {viewMode === 'radar' && (
                    <>
                      <div
                        data-synced-timestamp={syncedFrameTimestamp ?? ''}
                        className="absolute top-3 left-3 z-20 px-3 py-1.5 rounded-lg bg-[#050811]/90 border border-[#94A3B8]/25 backdrop-blur-md text-xs font-mono flex items-center gap-2 max-w-[calc(100%-210px)]"
                      >
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#3B82F6]/20 text-[#93C5FD]">
                          {loopSource === 'satellite'
                            ? 'SATELLITE IR'
                            : radarPlayback.currentFrame?.relativeLabel?.startsWith('+')
                            ? 'NOWCAST'
                            : 'OBSERVED'}
                        </span>
                        <span className="text-[#F8FAFC] font-semibold truncate tabular-nums">
                          {loopSource === 'satellite' && satelliteTimelineFrames.length === 0
                            ? 'Satellite IR loop unavailable'
                            : currentObsTimestamp}
                        </span>
                      </div>

                      {loopSource === 'satellite' && satelliteTimelineFrames.length === 0 && (
                        <div className="absolute top-14 left-3 z-20 px-3 py-2 rounded-lg bg-[#050811]/92 border border-[#6366F1]/50 text-[11px] text-[#C7D2FE] flex items-center gap-2 max-w-[300px]">
                          <span>RainViewer currently returned no infrared satellite frames for this cycle.</span>
                          <button
                            type="button"
                            onClick={() => setLoopSource('radar')}
                            className="text-[#93C5FD] underline font-semibold shrink-0 cursor-pointer"
                          >
                            Radar
                          </button>
                        </div>
                      )}

                      <div className="absolute bottom-[116px] sm:bottom-[104px] left-3 z-20">
                        <MapOpacitySlider
                          opacity={radarOpacity}
                          onChange={setRadarOpacity}
                          label={loopSource === 'satellite' ? 'Satellite Opacity' : 'Radar Opacity'}
                        />
                      </div>

                      <RadarMapLegendPanel
                        initialMetric="all"
                        positionClass="bottom-[116px] sm:bottom-[104px] right-3"
                        activePrecipLevels={activePrecipLevels}
                        onPrecipLevelsChange={setActivePrecipLevels}
                        sectorName={currentSectorName}
                        stationName={selectedStation.name}
                        timestamp={radarPlayback.currentFrame?.time}
                      />

                      <div className="absolute bottom-2.5 left-2.5 right-2.5 z-20">
                        <RadarTimeLapseController
                          frames={radarPlayback.frames}
                          activeFrameIndex={radarPlayback.currentIndex}
                          onChangeFrame={(idx) => {
                            radarPlayback.pause();
                            radarPlayback.seek(idx);
                          }}
                          isPlaying={radarPlayback.isPlaying}
                          onTogglePlay={radarPlayback.togglePlay}
                          onReset={radarPlayback.reset}
                          playbackSpeed={radarPlayback.speed}
                          onChangeSpeed={radarPlayback.changeSpeed}
                          loop={radarPlayback.loop}
                          onToggleLoop={radarPlayback.toggleLoop}
                          timeSpan={timeSpan}
                          onChangeTimeSpan={(span) => {
                            radarPlayback.pause();
                            setTimeSpan(span);
                          }}
                          sourceMode={loopSource}
                          onChangeSourceMode={(mode) => {
                            radarPlayback.pause();
                            setLoopSource(mode);
                          }}
                          satelliteFrameCount={satelliteTimelineFrames.length}
                          crossfadeEnabled={crossfadeEnabled}
                          onToggleCrossfade={handleToggleCrossfade}
                          motionVector={loopSource === 'radar' ? radarData?.motionVector : undefined}
                          dataStatus={currentDataStatus}
                          isFrameLoading={isTileLoading}
                          isCollapsible={true}
                        />
                      </div>

                      <MapLoadingOverlay visible={isTileLoading} label={loopSource === 'satellite' ? 'Syncing satellite IR frame…' : 'Syncing radar frame…'} />
                      <MapErrorOverlay message={tileError} onRetry={() => setTileError(null)} />
                    </>
                  )}
                </UniversalGlobe>
              </div>

              <MapLegendBar
                viewMode={viewMode}
                activeMetric={activeMetric}
                sourceName={
                  viewMode === 'radar'
                    ? 'RainViewer Global Radar Composite / IMD DWR Reference'
                    : 'Regional Reference Baseline + Open-Meteo Point Query'
                }
                observationTime={currentObsTimestamp}
                dataStatus={currentDataStatus}
              />
            </div>

            <div className="w-full lg:w-80 shrink-0">
              <MapLocationInspector
                inspectedCoords={inspectedCoords}
                onClearInspectedCoords={() => setInspectedCoords(null)}
                viewMode={viewMode}
                station={selectedStation}
                stateData={selectedStateData}
                observationTime={currentObsTimestamp}
                dataStatus={currentDataStatus}
              />
            </div>
          </div>
        </section>
      </SectionReveal>

      <SectionReveal delay={0.08}>
        <RadarStationNetwork
          selectedStationId={selectedStation.id}
          onSelectStation={handleSelectStationFromDirectory}
        />
      </SectionReveal>

      <SectionReveal delay={0.1}>
        <RadarProductSelector
          selectedProduct={selectedProduct}
          onSelectProduct={setSelectedProduct}
          radarSourceLabel="RainViewer precipitation radar"
          isRadarMode={viewMode === 'radar'}
        />
      </SectionReveal>

      <SectionReveal delay={0.12}>
        <RadarTechnicalSpecs
          station={selectedStation}
          radarSourceLabel="RainViewer precipitation radar / IMD Doppler Network"
        />
      </SectionReveal>
    </div>
  );
};

export default RadarPage;
