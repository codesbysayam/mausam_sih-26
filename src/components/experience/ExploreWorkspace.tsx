// ====================================================================
// MAUSAM Explore Workspace (Primary Planet-Wide Spatial Stage)
// Full-viewport MapLibre GL JS global globe / flat map powered by
// OpenFreeMap vector tiles (with seamless 2D Leaflet fallback when
// WebGL is unavailable) surrounded by MAUSAM's dark-charcoal & muted-gold
// contextual HUD controls: LayerDock, WeatherHUD, ForecastTimeline,
// FirstVisitGuide, and AlertCenterModal.
// ====================================================================

import React, { Suspense, useEffect, useState } from 'react';
import { Info, ChevronUp, ChevronDown } from 'lucide-react';
import type { LocationRecord } from '../../types';
import type { WeatherDataBundle } from '../../services/weatherService';
import type { RadarApiResponse } from '../../services/radarService';
import type { CyclonePayload } from '../../types/cyclone';
import { MainNavTab } from '../layout/MainNavigation';
import { SPATIAL_LAYERS, useExperience } from '../../context/ExperienceContext';
import { useProvider } from '../../store/providerStore';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { LayerDock } from './LayerDock';
import { WeatherHUD } from './WeatherHUD';
import { ForecastTimeline } from './ForecastTimeline';
import { FirstVisitGuide } from './FirstVisitGuide';
import { useAtomicLocation } from '../../hooks/useAtomicLocation';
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
    mosdacChannel,
    rendererMode,
    setRendererMode,
    mapProjection,
    setMapProjection,
    webglUnavailableReason,
    reportWebGLUnavailable,
    reducedMotion,
    isWindFlowPaused,
    timelineIndex,
    playbackSpeed,
    cameraFlyTarget,
    regionFlyTarget,
    setInspectedFeature,
    flyCameraTo,
    recenterWorld,
    showControlsGuide,
    openControlsGuide,
    dismissControlsGuide,
  } = useExperience();

  const { state: radarProvider } = useProvider<RadarApiResponse>('RADAR');
  const [infoExpanded, setInfoExpanded] = useState(false);
  const [isDropPinMode, setIsDropPinMode] = useState(false);
  const [microLocation, setMicroLocation] = useState<MicroLocationDetails | null>(null);
  const [globalLocation, setGlobalLocation] = useState<GlobalResolvedLocation | null>(null);
  const [isRateLimited, setIsRateLimited] = useState(false);

  useEffect(() => subscribeRateLimitStatus(setIsRateLimited), []);

  const validLat = Number.isFinite(selectedLocation.lat) ? selectedLocation.lat : null;
  const validLng = Number.isFinite(selectedLocation.lng) ? selectedLocation.lng : null;

  const { data: minuteWeather } = useMinuteWeather(validLat, validLng);
  const { weather: unifiedWeather } = useGoogleWeatherWithFallback(validLat, validLng);

  useEffect(() => {
    setMicroLocation(null);
    setGlobalLocation(null);
    if (validLat === null || validLng === null) {
      return;
    }
    const controller = new AbortController();
    let active = true;
    void withTimeout(resolveMicroLocation(validLat, validLng, controller.signal), 4500, null)
      .then((details) => {
        if (!active || controller.signal.aborted || !details) return;
        if (!isWithinGeocodeRadius(validLat, validLng, details.lat, details.lon)) return;
        setMicroLocation(details);
      });
    void withTimeout(resolveGlobalLocation(validLat, validLng, controller.signal), 4500, null)
      .then((resolved) => {
        if (!active || controller.signal.aborted || !resolved) return;
        if (!isWithinGeocodeRadius(validLat, validLng, resolved.lat, resolved.lon)) return;
        setGlobalLocation(resolved);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [validLat, validLng]);

  const atomicLocation = useAtomicLocation({
    onCommit: (loc, meta) => {
      const displayTitle = loc.subLabel ? `${loc.label}, ${loc.subLabel}` : loc.label;
      const nextRecord: LocationRecord = {
        id: `${loc.source === 'ip-fallback' ? 'ip' : loc.source === 'map-click' ? 'pin' : 'live'}-${loc.lat.toFixed(5)}-${loc.lon.toFixed(5)}`,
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
          loc.source === 'ip-fallback'
            ? `${loc.label} Network Estimate`
            : loc.source === 'map-click'
            ? `${loc.label} Pinned`
            : `${loc.label} Live GPS`,
        name: displayTitle,
        displayName: displayTitle,
      };

      onSelectLocation(nextRecord, loc.source === 'map-click' ? 'MANUAL_SEARCH' : 'DEVICE_GPS');

      if (meta.shouldFlyCamera) {
        flyCameraTo(loc.lat, loc.lon, 2.9, loc.source === 'ip-fallback' ? 10 : 12.5);
      }

      if (typeof window !== 'undefined' && loc.source !== 'map-click') {
        window.dispatchEvent(new CustomEvent('mausam_live_location_synced', { detail: nextRecord }));
      }
    },
  });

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

  return (
    <div id="mausam-explore-workspace" data-theme="dark-workspace" className="mausam-explore-stage">
      {/* Primary Atmospheric Observatory Stage: Lazy-loaded so HUD paints instantly */}
      <ErrorBoundary
        scope="widget"
        fallbackTitle={rendererMode === '3d' ? 'Interactive Global Map' : '2D Interactive Map'}
        onReset={() => setRendererMode(rendererMode === '3d' ? '2d' : '3d')}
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
              selectedLocation={selectedLocation}
              weatherBundle={weatherBundle}
              radarData={radarProvider.data}
              activeLayer={activeLayer}
              mosdacChannel={mosdacChannel}
              projection={mapProjection}
              onProjectionChange={setMapProjection}
              timelineIndex={timelineIndex}
              playbackSpeed={playbackSpeed}
              reducedMotion={reducedMotion}
              windFlowPaused={isWindFlowPaused}
              cameraFlyTarget={cameraFlyTarget}
              regionFlyTarget={regionFlyTarget}
              onSelectLocation={onSelectLocation}
              onSelectFeature={(feature) => setInspectedFeature(feature)}
              onWebGLUnavailable={reportWebGLUnavailable}
              dropPinMode={isDropPinMode}
              onPinDropped={(lat, lng) => {
                setIsDropPinMode(false);
                atomicLocation.setFromMapClick(lat, lng);
              }}
              activeLocationLabel={
                validLat !== null &&
                validLng !== null &&
                globalLocation &&
                globalLocation.source !== 'COORDINATES_ONLY' &&
                isWithinGeocodeRadius(validLat, validLng, globalLocation.lat, globalLocation.lon)
                  ? globalLocation.primaryArea
                  : microLocation?.microName || selectedLocation.locality || selectedLocation.city
              }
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

      {/* Scientific Atmospheric Observatory HUD Overlays */}
      <LayerDock onSelectLocation={onSelectLocation} />

      <WeatherHUD
        selectedLocation={selectedLocation}
        weatherBundle={weatherBundle}
        cyclonePayload={cyclonePayload}
        accuracyMeters={activeAccuracyMeters}
        microLocation={
          validLat !== null &&
          validLng !== null &&
          microLocation &&
          isWithinGeocodeRadius(validLat, validLng, microLocation.lat, microLocation.lon)
            ? microLocation
            : null
        }
        globalLocation={
          validLat !== null &&
          validLng !== null &&
          globalLocation &&
          isWithinGeocodeRadius(validLat, validLng, globalLocation.lat, globalLocation.lon)
            ? globalLocation
            : null
        }
        minuteWeather={minuteWeather}
        weatherSource={
          validLat !== null &&
          validLng !== null &&
          unifiedWeather &&
          isWithinGeocodeRadius(validLat, validLng, unifiedWeather.lat, unifiedWeather.lon)
            ? unifiedWeather.source
            : 'OPEN_METEO'
        }
        googleWeather={
          validLat !== null &&
          validLng !== null &&
          unifiedWeather?.source === 'GOOGLE_WEATHER' &&
          isWithinGeocodeRadius(validLat, validLng, unifiedWeather.lat, unifiedWeather.lon)
            ? unifiedWeather
            : null
        }
        liveGps={{
          liveLocation: null,
          isWatching: atomicLocation.isLocating,
          isLocating: atomicLocation.isLocating,
          statusMessage: atomicLocation.statusMessage,
          isDropPinMode,
          isIpFallback:
            atomicLocation.activeLocation?.source === 'ip-fallback' &&
            validLat !== null &&
            validLng !== null &&
            Math.abs(atomicLocation.activeLocation.lat - validLat) < 0.0002 &&
            Math.abs(atomicLocation.activeLocation.lon - validLng) < 0.0002,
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
      />

      <ForecastTimeline
        hourly={weatherBundle.hourly || []}
        current={
          validLat !== null &&
          validLng !== null &&
          unifiedWeather?.source === 'GOOGLE_WEATHER' &&
          isWithinGeocodeRadius(validLat, validLng, unifiedWeather.lat, unifiedWeather.lon)
            ? {
                ...weatherBundle.current,
                temp: unifiedWeather.tempC,
                windSpeed: unifiedWeather.windKmh,
                precipitationProbability:
                  unifiedWeather.rainProbPct ?? weatherBundle.current.precipitationProbability,
              }
            : minuteWeather
            ? {
                ...weatherBundle.current,
                temp: minuteWeather.tempC,
                windSpeed: minuteWeather.windKmh,
                precipitationProbability:
                  minuteWeather.rainProbPct ?? weatherBundle.current.precipitationProbability,
              }
            : weatherBundle.current
        }
        radarData={radarProvider.data}
        locationKey={selectedLocation.id}
      />

      <FirstVisitGuide />

      {isRateLimited && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 top-[68px] z-[30] pointer-events-none px-3 py-1 rounded-full bg-[#070B14]/92 border border-[#F59E0B]/45 text-[10.5px] font-mono text-[#FCD34D] shadow-lg backdrop-blur-md"
        >
          Rate-limited — using cached/grid data
        </div>
      )}

      {/* Bottom-Right Corner Observatory Telemetry Status Micro-Indicator */}
      <div className="obs-live-corner-pill spatial-hud-surface hidden min-[1200px]:inline-flex max-w-[210px]">
        {infoExpanded && (
          <span className="text-[#93C5FD] truncate">
            {selectedLocation.lat.toFixed(2)}°{selectedLocation.lat >= 0 ? 'N' : 'S'},{' '}
            {selectedLocation.lng.toFixed(2)}°{selectedLocation.lng >= 0 ? 'E' : 'W'} ·{' '}
            {weatherBundle.current.dataSource || 'Open-Meteo'}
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
  );
};
