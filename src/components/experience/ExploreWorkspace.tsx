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
import { useLiveAccurateLocation } from '../../hooks/useLiveAccurateLocation';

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
  onSelectLocation: (loc: LocationRecord) => void;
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
    recenterWorld,
    showControlsGuide,
    openControlsGuide,
    dismissControlsGuide,
  } = useExperience();

  const { state: radarProvider } = useProvider<RadarApiResponse>('RADAR');
  const [infoExpanded, setInfoExpanded] = useState(false);
  const [isDropPinMode, setIsDropPinMode] = useState(false);

  const liveGps = useLiveAccurateLocation({
    autoStart: false,
    maxAcceptedAccuracyMeters: 500,
    onLocationUpdate: (loc) => {
      const nextRecord: LocationRecord = {
        id: `live-${loc.lat.toFixed(5)}-${loc.lon.toFixed(5)}`,
        city: loc.locality || loc.placeLabel,
        locality: loc.locality || loc.placeLabel,
        streetLine: loc.streetLine,
        district: loc.district || loc.placeLabel,
        state: loc.state || loc.country || 'India',
        country: loc.country || 'India',
        pincode: loc.postcode,
        lat: loc.lat,
        lng: loc.lon,
        accuracyMeters: Math.round(loc.accuracyMeters),
        timezone: 'auto',
        weatherStation: `${loc.placeLabel} Live GPS`,
        name: loc.subLabel ? `${loc.placeLabel}, ${loc.subLabel}` : loc.placeLabel,
        displayName: loc.subLabel ? `${loc.placeLabel}, ${loc.subLabel}` : loc.placeLabel,
      };
      onSelectLocation(nextRecord);
    },
  });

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
                liveGps.setManualPinLocation(lat, lng);
              }}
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
        accuracyMeters={liveGps.liveLocation?.accuracyMeters ?? accuracyMeters}
        liveGps={{
          liveLocation: liveGps.liveLocation,
          isWatching: liveGps.isWatching,
          statusMessage: liveGps.statusMessage,
          isDropPinMode,
          onRelock: () => {
            setIsDropPinMode(false);
            liveGps.startLiveTracking();
          },
          onStop: liveGps.stopLiveTracking,
          onToggleDropPin: () => {
            if (!isDropPinMode) {
              liveGps.stopLiveTracking();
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
        current={weatherBundle.current}
        radarData={radarProvider.data}
        locationKey={selectedLocation.id}
      />

      <FirstVisitGuide />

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
