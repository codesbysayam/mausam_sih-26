// ====================================================================
// MAUSAM Explore Workspace (Primary Planet-Wide Spatial Stage)
// Full-viewport MapLibre GL JS global globe / flat map powered by
// OpenFreeMap vector tiles (with seamless 2D Leaflet fallback when
// WebGL is unavailable) surrounded by MAUSAM's dark-charcoal & muted-gold
// contextual HUD controls: LayerDock, WeatherHUD, ForecastTimeline,
// FirstVisitGuide, and AlertCenterModal.
// ====================================================================

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Info, ChevronUp, ChevronDown } from 'lucide-react';
import type { LocationRecord } from '../../types';
import type { WeatherDataBundle } from '../../services/weatherService';
import type { RadarApiResponse } from '../../services/radarService';
import type { CyclonePayload } from '../../types/cyclone';
import { MainNavTab } from '../layout/MainNavigation';
import {
  FORECAST_MODEL_OPTIONS,
  SPATIAL_LAYERS,
  useExperience,
  type ForecastModelId,
  type SpatialLayerId,
} from '../../context/ExperienceContext';
import { useProvider } from '../../store/providerStore';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { LayerDock } from './LayerDock';
import { WeatherHUD } from './WeatherHUD';
import { ForecastTimeline } from './ForecastTimeline';
import { FirstVisitGuide } from './FirstVisitGuide';
import { MobileObservatoryDock, type MobilePanelId } from '../mausam/MobileObservatoryDock';
import { useAtomicLocation } from '../../hooks/useAtomicLocation';
import { MAX_LIVE_GEOCODE_KM } from '../../hooks/useActualLiveLocationOnly';
import { useMinuteWeather } from '../../hooks/useMinuteWeather';
import { useGoogleWeatherWithFallback } from '../../hooks/useGoogleWeatherWithFallback';
import { resolveMicroLocation, type MicroLocationDetails } from '../../services/microLocation';
import {
  resolveGlobalLocation,
  isWithinGeocodeRadius,
  type GlobalResolvedLocation,
} from '../../services/globalLocationResolver';
import { subscribeRateLimitStatus } from '../../utils/rateLimitGuard';
import { withTimeout } from '../../utils/withTimeout';

const GlobalWorldMap = lazyWithRetry(
  () => import('../map/GlobalWorldMap'),
  'GlobalWorldMap'
);
const AccessibleMapFallback = lazyWithRetry(
  () => import('./AccessibleMapFallback'),
  'AccessibleMapFallback'
);

interface ExploreWorkspaceProps {
  selectedLocation: LocationRecord;
  weatherBundle: WeatherDataBundle;
  cyclonePayload?: CyclonePayload | null;
  accuracyMeters?: number | null;
  onSelectLocation: (loc: LocationRecord, source?: 'DEVICE_GPS' | 'MANUAL_SEARCH') => void;
  onOpenAnalyzeTab: (tab: MainNavTab) => void;
  onOpenAskMausam: () => void;
}

export const ExploreWorkspace: React.FC<ExploreWorkspaceProps> = ({
  selectedLocation,
  weatherBundle,
  cyclonePayload,
  accuracyMeters,
  onSelectLocation,
  onOpenAnalyzeTab,
  onOpenAskMausam,
}) => {
  const {
    activeLayer,
    setActiveLayer,
    mosdacChannel,
    rendererMode,
    setRendererMode,
    mapProjection,
    setMapProjection,
    webglUnavailableReason,
    reportWebGLUnavailable,
    reducedMotion,
    isWindFlowPaused,
    showWindVectors,
    showCloudOverlay,
    forecastModel,
    setForecastModel,
    timelineIndex,
    setTimelineIndex,
    playbackSpeed,
    cameraFlyTarget,
    regionFlyTarget,
    setInspectedFeature,
    flyCameraTo,
    recenterWorld,
    showControlsGuide,
    openControlsGuide,
    dismissControlsGuide,
    setIsAlertDrawerOpen,
  } = useExperience();

  const { state: radarProvider } = useProvider<RadarApiResponse>('RADAR');
  const [infoExpanded, setInfoExpanded] = useState(false);
  const [isDropPinMode, setIsDropPinMode] = useState(false);
  const [microLocation, setMicroLocation] = useState<MicroLocationDetails | null>(null);
  const [globalLocation, setGlobalLocation] = useState<GlobalResolvedLocation | null>(null);
  const [isRateLimited, setIsRateLimited] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<MobilePanelId>('map');
  const [mapInstanceKey, setMapInstanceKey] = useState(0);

  useEffect(() => subscribeRateLimitStatus(setIsRateLimited), []);

  // Hydrate overlay, model, and timeline slot once from URL hash if present
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawHash = window.location.hash.replace(/^#/, '');
    if (!rawHash || !rawHash.includes('=')) return;
    const params = new URLSearchParams(rawHash);
    const hashOverlay = params.get('overlay');
    if (hashOverlay && SPATIAL_LAYERS.some((l) => l.id === hashOverlay)) {
      setActiveLayer(hashOverlay as SpatialLayerId);
    }
    const hashModel = params.get('model');
    if (hashModel && FORECAST_MODEL_OPTIONS.some((m) => m.id === hashModel)) {
      setForecastModel(hashModel as ForecastModelId);
    }
    const hashStep = params.get('t');
    if (hashStep !== null) {
      const parsedStep = Number.parseInt(hashStep, 10);
      if (Number.isFinite(parsedStep) && parsedStep >= 0 && parsedStep < 48) {
        setTimelineIndex(parsedStep);
      }
    }
    // Only parse initial hash once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const validLat = Number.isFinite(selectedLocation.lat) ? selectedLocation.lat : null;
  const validLng = Number.isFinite(selectedLocation.lng) ? selectedLocation.lng : null;

  // Debounced URL hash state sync (does not push Back history entries)
  useEffect(() => {
    if (typeof window === 'undefined' || validLat === null || validLng === null) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      params.set('lat', validLat.toFixed(4));
      params.set('lon', validLng.toFixed(4));
      params.set('overlay', activeLayer);
      params.set('model', forecastModel);
      params.set('t', String(Math.max(0, Math.round(timelineIndex))));
      const nextHash = `#${params.toString()}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [validLat, validLng, activeLayer, forecastModel, timelineIndex]);

  const {
    data: minuteWeather,
    loading: minuteLoading,
    error: minuteError,
  } = useMinuteWeather(validLat, validLng, forecastModel);
  const {
    weather: unifiedWeather,
    loading: googleLoading,
    error: googleError,
  } = useGoogleWeatherWithFallback(validLat, validLng, {
    enabled: forecastModel === 'google',
    allowFallback: false,
  });

  const activeModelOption =
    FORECAST_MODEL_OPTIONS.find((m) => m.id === forecastModel) || FORECAST_MODEL_OPTIONS[1];
  const validGoogleWeather =
    forecastModel === 'google' &&
    validLat !== null &&
    validLng !== null &&
    unifiedWeather?.source === 'GOOGLE_WEATHER' &&
    isWithinGeocodeRadius(validLat, validLng, unifiedWeather.lat, unifiedWeather.lon, MAX_LIVE_GEOCODE_KM)
      ? unifiedWeather
      : null;
  const matchingMinuteWeather =
    forecastModel !== 'google' && minuteWeather?.requestedSource === forecastModel
      ? minuteWeather
      : null;
  const selectedSourceLoading = forecastModel === 'google' ? googleLoading : minuteLoading;
  const selectedSourceError = forecastModel === 'google' ? googleError : minuteError;
  const activeSourceHourly =
    forecastModel === 'google'
      ? validGoogleWeather?.hourlySeries ?? []
      : matchingMinuteWeather?.hourlySeries ?? [];

  const atomicLocation = useAtomicLocation({
    onCommit: (loc, meta) => {
      const displayTitle = loc.subLabel ? `${loc.label}, ${loc.subLabel}` : loc.label;
      const nextRecord: LocationRecord = {
        id: `${loc.source === 'map-click' ? 'pin' : 'live'}-${loc.lat.toFixed(5)}-${loc.lon.toFixed(5)}`,
        city: loc.label,
        locality: loc.label,
        district: loc.district || loc.label,
        state: loc.state || loc.country || '',
        country: loc.country || '',
        pincode: loc.postcode,
        lat: loc.lat,
        lng: loc.lon,
        accuracyMeters:
          loc.accuracyMeters !== null && Number.isFinite(loc.accuracyMeters)
            ? Math.round(loc.accuracyMeters)
            : undefined,
        timezone: 'auto',
        weatherStation:
          loc.source === 'map-click'
            ? `${loc.label} Pinned`
            : `${loc.label} (Device location)`,
        name: displayTitle,
        displayName: displayTitle,
      };

      onSelectLocation(nextRecord, loc.source === 'map-click' ? 'MANUAL_SEARCH' : 'DEVICE_GPS');

      if (meta.shouldFlyCamera) {
        const acc = loc.accuracyMeters;
        const targetZoom =
          typeof acc === 'number' && Number.isFinite(acc) && acc > 10000
            ? 6.5
            : typeof acc === 'number' && Number.isFinite(acc) && acc > 1000
            ? 9.2
            : 12.5;
        flyCameraTo(loc.lat, loc.lon, 2.9, targetZoom);
      }

      if (typeof window !== 'undefined' && loc.source !== 'map-click') {
        window.dispatchEvent(new CustomEvent('mausam_live_location_synced', { detail: nextRecord }));
      }
    },
  });

  // Skip parallel reverse-geocode lookups while liveOnlyMode is active so only
  // the strict live GPS fix (<= 1.5 km geocode guard) defines the label & coords.
  useEffect(() => {
    setMicroLocation(null);
    setGlobalLocation(null);
    if (atomicLocation.liveOnlyMode || validLat === null || validLng === null) {
      return;
    }
    const controller = new AbortController();
    let active = true;
    void withTimeout(resolveMicroLocation(validLat, validLng, controller.signal), 4500, null)
      .then((details) => {
        if (!active || controller.signal.aborted || !details) return;
        if (!isWithinGeocodeRadius(validLat, validLng, details.lat, details.lon, MAX_LIVE_GEOCODE_KM)) return;
        setMicroLocation(details);
      });
    void withTimeout(resolveGlobalLocation(validLat, validLng, controller.signal), 4500, null)
      .then((resolved) => {
        if (!active || controller.signal.aborted || !resolved) return;
        if (!isWithinGeocodeRadius(validLat, validLng, resolved.lat, resolved.lon, MAX_LIVE_GEOCODE_KM)) return;
        setGlobalLocation(resolved);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [atomicLocation.liveOnlyMode, validLat, validLng]);

  // Keep atomicLocation locked to any external selection (Search, Map click, Header GPS, Hub click)
  // and immediately cancel any superseded in-flight GPS lookup so stale coords can never leak back.
  useEffect(() => {
    if (validLat === null || validLng === null) return;
    const current = atomicLocation.activeLocation;
    const matchesCurrent =
      current !== null &&
      Math.abs(current.lat - validLat) < 0.0002 &&
      Math.abs(current.lon - validLng) < 0.0002;
    if (matchesCurrent) return;

    atomicLocation.syncExternalSelection({
      lat: validLat,
      lon: validLng,
      label: selectedLocation.locality || selectedLocation.city || selectedLocation.name || 'Selected Location',
      subLabel: [selectedLocation.district, selectedLocation.state, selectedLocation.country]
        .filter((v, i, arr) => v && arr.indexOf(v) === i)
        .join(' · '),
      district: selectedLocation.district,
      state: selectedLocation.state,
      country: selectedLocation.country,
      postcode: selectedLocation.pincode,
      accuracyMeters:
        typeof selectedLocation.accuracyMeters === 'number' &&
        Number.isFinite(selectedLocation.accuracyMeters)
          ? selectedLocation.accuracyMeters
          : null,
      source: selectedLocation.id?.startsWith('ip-')
        ? 'ip-fallback'
        : selectedLocation.id?.startsWith('live-') || selectedLocation.id?.startsWith('gps-')
        ? 'gps'
        : 'search',
    });
  }, [
    validLat,
    validLng,
    selectedLocation.id,
    selectedLocation.locality,
    selectedLocation.city,
    selectedLocation.name,
    selectedLocation.district,
    selectedLocation.state,
    selectedLocation.country,
    selectedLocation.pincode,
    selectedLocation.accuracyMeters,
    atomicLocation.activeLocation,
    atomicLocation.syncExternalSelection,
  ]);

  const isGpsRecord =
    Boolean(selectedLocation.id?.startsWith('live-')) ||
    Boolean(selectedLocation.id?.startsWith('gps-'));

  const activeAccuracyMeters =
    atomicLocation.activeLocation &&
    validLat !== null &&
    validLng !== null &&
    Math.abs(atomicLocation.activeLocation.lat - validLat) < 0.0002 &&
    Math.abs(atomicLocation.activeLocation.lon - validLng) < 0.0002
      ? atomicLocation.activeLocation.accuracyMeters
      : typeof selectedLocation.accuracyMeters === 'number' &&
        Number.isFinite(selectedLocation.accuracyMeters)
      ? selectedLocation.accuracyMeters
      : isGpsRecord
      ? accuracyMeters ?? null
      : null;

  // Global Observatory keyboard shortcuts (R resets world view, ? toggles guide, Escape clears inspector)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        if (showControlsGuide) dismissControlsGuide();
        else openControlsGuide();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        recenterWorld();
      } else if (e.key === 'Escape') {
        if (showControlsGuide) {
          dismissControlsGuide();
        } else {
          setInspectedFeature(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showControlsGuide,
    openControlsGuide,
    dismissControlsGuide,
    setInspectedFeature,
    recenterWorld,
  ]);

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const mapStageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number } | null>(null);

  // Dynamically measure the actual unobstructed .explore-map-stage container via ResizeObserver
  // so globe framing and canvas sizing respond immediately to viewport resizes, zoom, and rail collapse.
  useEffect(() => {
    const stageEl = mapStageRef.current;
    if (!stageEl || typeof window === 'undefined') return;

    let rafId = 0;
    const syncStageSize = () => {
      const rect = stageEl.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (width <= 0 || height <= 0) return;

      const wsEl = workspaceRef.current;
      if (wsEl) {
        const wVal = `${width}px`;
        const hVal = `${height}px`;
        if (wsEl.style.getPropertyValue('--explore-stage-width') !== wVal) {
          wsEl.style.setProperty('--explore-stage-width', wVal);
        }
        if (wsEl.style.getPropertyValue('--explore-stage-height') !== hVal) {
          wsEl.style.setProperty('--explore-stage-height', hVal);
        }
      }

      setStageSize((prev) => {
        if (prev && Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1) {
          return prev;
        }
        return { width, height };
      });
    };

    const scheduleSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncStageSize();
      });
    };

    syncStageSize();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleSync);
      ro.observe(stageEl);
    }
    const vv = window.visualViewport;
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    vv?.addEventListener('resize', scheduleSync, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
      vv?.removeEventListener('resize', scheduleSync);
    };
  }, []);

  return (
    <div
      ref={workspaceRef}
      id="mausam-explore-workspace"
      data-theme="dark-workspace"
      data-mobile-panel={mobilePanel}
      className="mausam-explore-stage ms-mobile-dock-active ms-force-app"
    >
      {/* Reserved header band matching measured FloatingBrandBar height on desktop */}
      <div className="explore-header-spacer" aria-hidden="true" />

      {/* Coordinated 3-column desktop workspace body (absolute full-bleed on tablet/mobile) */}
      <div className="explore-workspace-body">
        <LayerDock
          onSelectLocation={onSelectLocation}
          externalMobileOpen={mobilePanel === 'layers'}
          onExternalMobileClose={() => setMobilePanel('map')}
          currentWindSpeedKmh={
            typeof weatherBundle.current.windSpeed === 'number'
              ? weatherBundle.current.windSpeed
              : null
          }
          currentWindDirectionDeg={
            typeof weatherBundle.current.windDirectionDeg === 'number'
              ? weatherBundle.current.windDirectionDeg
              : null
          }
        />

        {/* Unobstructed Primary Atmospheric Observatory Map Stage */}
        <div
          ref={mapStageRef}
          data-testid="map-stage"
          data-stage-width={stageSize?.width ?? undefined}
          data-stage-height={stageSize?.height ?? undefined}
          className="explore-map-stage"
        >
          <ErrorBoundary
            scope="widget"
            fallbackTitle={rendererMode === '3d' ? 'Interactive Global Map' : '2D Interactive Map'}
            onReset={() => setMapInstanceKey((k) => k + 1)}
            secondaryAction={
              rendererMode === '3d'
                ? { label: 'Switch to 2D Map', onClick: () => setRendererMode('2d') }
                : undefined
            }
          >
            <Suspense
              fallback={
                <div
                  role="status"
                  aria-live="polite"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#05080F] text-[#94A3B8]"
                >
                  <div className="w-8 h-8 rounded-full border-2 border-[#3B82F6]/25 border-t-[#3B82F6] animate-spin" />
                  <span className="text-xs font-mono tracking-wider uppercase">
                    Initializing Observatory Map…
                  </span>
                </div>
              }
            >
              {rendererMode === '3d' ? (
                <GlobalWorldMap
                  key={mapInstanceKey}
                  selectedLocation={selectedLocation}
                  weatherBundle={weatherBundle}
                  radarData={radarProvider.data}
                  activeLayer={activeLayer}
                  forecastModel={forecastModel}
                  mosdacChannel={mosdacChannel}
                  projection={mapProjection}
                  onProjectionChange={setMapProjection}
                  timelineIndex={timelineIndex}
                  playbackSpeed={playbackSpeed}
                  reducedMotion={reducedMotion}
                  windFlowPaused={isWindFlowPaused}
                  showWindVectors={showWindVectors}
                  showCloudOverlay={showCloudOverlay}
                  cameraFlyTarget={cameraFlyTarget}
                  regionFlyTarget={regionFlyTarget}
                  onSelectLocation={onSelectLocation}
                  onSelectFeature={(feature) => setInspectedFeature(feature)}
                  onWebGLUnavailable={reportWebGLUnavailable}
                  onRetryInstance={() => setMapInstanceKey((k) => k + 1)}
                  stageBounded={true}
                  stageSize={stageSize}
                  dropPinMode={isDropPinMode}
                  onPinDropped={(lat, lng) => {
                    setIsDropPinMode(false);
                    atomicLocation.setFromMapClick(lat, lng);
                  }}
                  activeLocationLabel={
                    atomicLocation.liveOnlyMode &&
                    atomicLocation.activeLocation &&
                    validLat !== null &&
                    validLng !== null &&
                    Math.abs(atomicLocation.activeLocation.lat - validLat) < 0.0002 &&
                    Math.abs(atomicLocation.activeLocation.lon - validLng) < 0.0002
                      ? atomicLocation.activeLocation.label
                      : validLat !== null &&
                        validLng !== null &&
                        globalLocation &&
                        globalLocation.source !== 'COORDINATES_ONLY' &&
                        isWithinGeocodeRadius(validLat, validLng, globalLocation.lat, globalLocation.lon, MAX_LIVE_GEOCODE_KM)
                      ? globalLocation.primaryArea
                      : microLocation?.microName || selectedLocation.locality || selectedLocation.city
                  }
                  activeAccuracyMeters={activeAccuracyMeters}
                />
              ) : (
                <AccessibleMapFallback
                  activeLayer={activeLayer}
                  selectedLocation={selectedLocation}
                  radarData={radarProvider.data}
                  timelineIndex={timelineIndex}
                  reason={webglUnavailableReason || 'User switched to 2D Interactive Map'}
                  onSelectFeature={(feature) => setInspectedFeature(feature)}
                  onSwitchBackTo3D={() => setRendererMode('3d')}
                />
              )}
            </Suspense>
          </ErrorBoundary>

          {isRateLimited && (
            <div
              role="status"
              aria-live="polite"
              style={{ zIndex: 'var(--z-floating-panels)' }}
              className="explore-rate-limit-pill pointer-events-none px-3 py-1 rounded-full bg-[#070B14]/92 border border-[#F59E0B]/45 text-[10.5px] font-mono text-[#FCD34D] shadow-lg backdrop-blur-md max-w-[calc(100%-24px)] text-center"
            >
              Rate-limited — using cached/grid data
            </div>
          )}
        </div>

        <WeatherHUD
          selectedLocation={selectedLocation}
          weatherBundle={weatherBundle}
          cyclonePayload={cyclonePayload}
          accuracyMeters={activeAccuracyMeters}
          microLocation={
            !atomicLocation.liveOnlyMode &&
            validLat !== null &&
            validLng !== null &&
            microLocation &&
            isWithinGeocodeRadius(validLat, validLng, microLocation.lat, microLocation.lon, MAX_LIVE_GEOCODE_KM)
              ? microLocation
              : null
          }
          globalLocation={
            !atomicLocation.liveOnlyMode &&
            validLat !== null &&
            validLng !== null &&
            globalLocation &&
            isWithinGeocodeRadius(validLat, validLng, globalLocation.lat, globalLocation.lon, MAX_LIVE_GEOCODE_KM)
              ? globalLocation
              : null
          }
          minuteWeather={matchingMinuteWeather}
          weatherSource={validGoogleWeather ? 'GOOGLE_WEATHER' : 'OPEN_METEO'}
          googleWeather={validGoogleWeather}
          selectedSourceError={selectedSourceError}
          selectedSourceLoading={selectedSourceLoading}
          sourceHourly={activeSourceHourly}
          liveGps={{
            liveLocation: null,
            isWatching: atomicLocation.isLocating,
            isLocating: atomicLocation.isLocating,
            statusMessage: atomicLocation.statusMessage,
            isDropPinMode,
            isIpFallback: false,
            onRelock: () => {
              setIsDropPinMode(false);
              atomicLocation.relockGps();
            },
            onStop: atomicLocation.cancelInFlight,
            onToggleDropPin: () => {
              if (!isDropPinMode) {
                atomicLocation.cancelInFlight();
              }
              setIsDropPinMode((v) => !v);
            },
          }}
          onSelectLocation={onSelectLocation}
          onInspectInAnalyze={onOpenAnalyzeTab}
          onOpenAskMausam={onOpenAskMausam}
          externalMobileOpen={mobilePanel === 'weather'}
          onExternalMobileClose={() => setMobilePanel('map')}
        />
      </div>

      {/* Dedicated Bottom Playback Timeline Row (never overlaps globe on desktop) */}
      <div className="explore-timeline-dock">
        <ForecastTimeline
          hourly={
            activeSourceHourly.length > 0
              ? activeSourceHourly
              : forecastModel === 'open-meteo'
              ? weatherBundle.hourly || []
              : []
          }
          current={
            forecastModel === 'google'
              ? {
                  ...weatherBundle.current,
                  temp: validGoogleWeather?.tempC ?? Number.NaN,
                  windSpeed: validGoogleWeather?.windKmh ?? Number.NaN,
                  precipitationProbability: validGoogleWeather?.rainProbPct ?? 0,
                  dataSource: activeModelOption.label,
                  observationStatus: validGoogleWeather
                    ? 'LIVE'
                    : googleLoading
                    ? 'LOADING'
                    : 'UNAVAILABLE',
                }
              : matchingMinuteWeather
              ? {
                  ...weatherBundle.current,
                  temp: matchingMinuteWeather.tempC ?? Number.NaN,
                  windSpeed: matchingMinuteWeather.windKmh ?? Number.NaN,
                  precipitationProbability: matchingMinuteWeather.rainProbPct ?? 0,
                  dataSource: matchingMinuteWeather.sourceLabel,
                  observationStatus:
                    matchingMinuteWeather.tempC !== null ? 'LIVE' : 'UNAVAILABLE',
                }
              : forecastModel === 'open-meteo'
              ? weatherBundle.current
              : {
                  ...weatherBundle.current,
                  temp: Number.NaN,
                  windSpeed: Number.NaN,
                  precipitationProbability: 0,
                  dataSource: activeModelOption.label,
                  observationStatus: minuteLoading ? 'LOADING' : 'UNAVAILABLE',
                }
          }
          radarData={radarProvider.data}
          locationKey={`${selectedLocation.id}:${forecastModel}`}
        />

        {/* Telemetry Status Micro-Indicator tucked beside timeline in reserved dock */}
        <div className="obs-live-corner-pill spatial-hud-surface hidden min-[1200px]:inline-flex max-w-[220px] shrink-0">
          {infoExpanded && (
            <span className="text-[#93C5FD] truncate">
              {selectedLocation.lat.toFixed(2)}°{selectedLocation.lat >= 0 ? 'N' : 'S'},{' '}
              {selectedLocation.lng.toFixed(2)}°{selectedLocation.lng >= 0 ? 'E' : 'W'} ·{' '}
              {activeModelOption.label}
            </span>
          )}
          <Info className="w-3 h-3 text-[#60A5FA] shrink-0" />
          <span className="tabular-nums text-[#F8FAFC] shrink-0">{SPATIAL_LAYERS.length}</span>
          <button
            type="button"
            onClick={() => setInfoExpanded((v) => !v)}
            aria-expanded={infoExpanded}
            aria-label="Toggle observatory telemetry details"
            className="text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer flex items-center m-focus-ring rounded shrink-0"
          >
            {infoExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      <FirstVisitGuide />

      <MobileObservatoryDock
        activePanel={mobilePanel}
        onSelectPanel={setMobilePanel}
        tempLabel={(() => {
          const t =
            forecastModel === 'google'
              ? validGoogleWeather?.tempC ?? null
              : matchingMinuteWeather?.tempC ??
                (forecastModel === 'open-meteo' ? weatherBundle.current.temp : null);
          return typeof t === 'number' && Number.isFinite(t) ? `${Math.round(t)}°C` : '—';
        })()}
        alertCount={Array.isArray(weatherBundle.alerts) ? weatherBundle.alerts.length : 0}
        rendererMode={rendererMode}
        mapProjection={mapProjection}
        onSetProjection={(renderer, proj) => {
          setRendererMode(renderer);
          setMapProjection(proj);
        }}
        onRecenterWorld={recenterWorld}
        onOpenAlerts={() => setIsAlertDrawerOpen(true)}
        onOpenAskMausam={onOpenAskMausam}
        onOpenControlsGuide={openControlsGuide}
      />
    </div>
  );
};

export default ExploreWorkspace;
