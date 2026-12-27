// ====================================================================
// MAUSAM Floating Weather Conditions & Spatial Inspector HUD
// Compact, collapsible overlay over the 3D Atmospheric Observatory
// displaying honest, provenance-tagged metrics (Observed vs Model Valid),
// deduplicated location titles, active warning status, and Analyze jumps.
// ====================================================================

import React, { useState } from 'react';
import {
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  ChevronDown,
  MapPin,
  ArrowUpRight,
  AlertTriangle,
  X,
} from 'lucide-react';
import type { HourlyForecastItem, LocationRecord } from '../../types';
import type { WeatherDataBundle } from '../../services/weatherService';
import type { CyclonePayload } from '../../types/cyclone';
import { MainNavTab } from '../layout/MainNavigation';
import { FORECAST_MODEL_OPTIONS, useExperience } from '../../context/ExperienceContext';
import { locationService } from '../../services/locationService';
import { formatCoordinatePair } from '../../../shared/weatherContract';
import { calculateSolarAstronomicalData } from '../../utils/astronomyCalculator';
import { formatLocationShort, formatLocationTitle } from '../../utils/locationFormatter';
import { AnimatePresence, motion } from 'motion/react';
import { AnimatedCounter, MOTION_DURATION, MOTION_EASE, WeatherTransition, useMausamMotion } from '../../motion';
import { LiveGpsStatusBar } from '../mausam/LiveGpsStatusBar';
import { PinCodeBadge } from '../mausam/PinCodeBadge';
import { isCoarseAccuracy } from '../../services/accurateLocationAndPin';
import { useFreePinCode } from '../../hooks/useFreePinCode';
import type { LiveLocationState } from '../../hooks/useLiveAccurateLocation';
import type { FullMinuteWeather } from '../../hooks/useMinuteWeather';
import type { UnifiedWeather } from '../../hooks/useGoogleWeatherWithFallback';
import type { MicroLocationDetails } from '../../services/microLocation';
import type { GlobalResolvedLocation } from '../../services/globalLocationResolver';

export interface WeatherHudLiveGpsProps {
  liveLocation: LiveLocationState | null;
  isWatching: boolean;
  isLocating?: boolean;
  statusMessage: string;
  isDropPinMode: boolean;
  isIpFallback?: boolean;
  onRelock: () => void;
  onStop: () => void;
  onToggleDropPin: () => void;
}

interface WeatherHUDProps {
  selectedLocation: LocationRecord;
  weatherBundle: WeatherDataBundle;
  cyclonePayload?: CyclonePayload | null;
  accuracyMeters?: number | null;
  microLocation?: MicroLocationDetails | null;
  globalLocation?: GlobalResolvedLocation | null;
  minuteWeather?: FullMinuteWeather | null;
  weatherSource?: 'GOOGLE_WEATHER' | 'OPEN_METEO';
  googleWeather?: UnifiedWeather | null;
  selectedSourceError?: string | null;
  selectedSourceLoading?: boolean;
  sourceHourly?: HourlyForecastItem[];
  liveGps?: WeatherHudLiveGpsProps;
  onSelectLocation: (loc: LocationRecord) => void;
  onInspectInAnalyze: (tab: MainNavTab) => void;
  onOpenAskMausam: () => void;
  externalMobileOpen?: boolean;
  onExternalMobileClose?: () => void;
}

function degToCompassShort(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

export const WeatherHUD: React.FC<WeatherHUDProps> = ({
  selectedLocation,
  weatherBundle,
  cyclonePayload,
  accuracyMeters,
  microLocation,
  globalLocation,
  minuteWeather,
  weatherSource = 'OPEN_METEO',
  googleWeather,
  selectedSourceError = null,
  selectedSourceLoading = false,
  sourceHourly,
  liveGps,
  onSelectLocation,
  onInspectInAnalyze,
  onOpenAskMausam,
  externalMobileOpen = false,
  onExternalMobileClose,
}) => {
  const {
    activeLayer,
    forecastModel,
    setForecastModel,
    timelineIndex,
    inspectedFeature,
    setInspectedFeature,
    flyCameraTo,
    recenterWorld,
  } = useExperience();

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
  const [showFullMinuteDetails, setShowFullMinuteDetails] = useState(false);
  const { reducedMotion } = useMausamMotion();

  const current = weatherBundle.current;
  const activeModelOption =
    FORECAST_MODEL_OPTIONS.find((m) => m.id === forecastModel) || FORECAST_MODEL_OPTIONS[1];
  const isGoogleSelected = forecastModel === 'google';
  const isOpenMeteoBestMatch = forecastModel === 'open-meteo';
  const activeMinuteWeather =
    !isGoogleSelected && minuteWeather && minuteWeather.requestedSource === forecastModel
      ? minuteWeather
      : null;
  const useGoogleSnapshot =
    isGoogleSelected && weatherSource === 'GOOGLE_WEATHER' && Boolean(googleWeather);
  const allowBundleFallback = isOpenMeteoBestMatch && !activeMinuteWeather && !selectedSourceLoading;

  const hourlyList = Array.isArray(sourceHourly) && sourceHourly.length > 0
    ? sourceHourly
    : isOpenMeteoBestMatch && Array.isArray(weatherBundle.hourly)
    ? weatherBundle.hourly
    : [];
  const isRadarTimelineMode = activeLayer === 'radar';
  const effectiveHourIndex =
    isRadarTimelineMode || hourlyList.length === 0
      ? 0
      : Math.max(0, Math.min(timelineIndex, hourlyList.length - 1));
  const activeHour = hourlyList[effectiveHourIndex];
  const useGoogleCurrent = effectiveHourIndex === 0 && useGoogleSnapshot;
  const useMinuteSnapshot =
    effectiveHourIndex === 0 && !isGoogleSelected && Boolean(activeMinuteWeather);

  const displayTemp =
    effectiveHourIndex > 0 && typeof activeHour?.temp === 'number' && Number.isFinite(activeHour.temp)
      ? activeHour.temp
      : useGoogleCurrent
      ? googleWeather!.tempC
      : useMinuteSnapshot
      ? activeMinuteWeather!.tempC
      : allowBundleFallback && typeof current.temp === 'number' && Number.isFinite(current.temp)
      ? current.temp
      : null;

  const hasValidTemp = displayTemp !== null;

  const rawCond =
    effectiveHourIndex > 0 && activeHour?.condition
      ? activeHour.condition
      : useGoogleCurrent && googleWeather!.conditionText
      ? googleWeather!.conditionText
      : useMinuteSnapshot && activeMinuteWeather!.hourlySeries[0]?.condition
      ? activeMinuteWeather!.hourlySeries[0].condition
      : allowBundleFallback
      ? current.condition
      : null;
  const displayCond =
    hasValidTemp && rawCond && rawCond !== '—'
      ? rawCond
      : selectedSourceLoading || (allowBundleFallback && current.observationStatus === 'LOADING')
      ? 'Syncing selected source…'
      : selectedSourceError
      ? 'Source unavailable'
      : 'Not reported';

  const displayWind =
    effectiveHourIndex > 0 &&
    typeof activeHour?.windSpeed === 'number' &&
    Number.isFinite(activeHour.windSpeed)
      ? activeHour.windSpeed
      : useGoogleCurrent
      ? googleWeather!.windKmh
      : useMinuteSnapshot
      ? activeMinuteWeather!.windKmh
      : allowBundleFallback && typeof current.windSpeed === 'number' && Number.isFinite(current.windSpeed)
      ? current.windSpeed
      : null;
  const displayWindDir =
    effectiveHourIndex > 0 && activeHour?.windDirection
      ? activeHour.windDirection
      : useGoogleCurrent
      ? googleWeather!.windDirCardinal
      : useMinuteSnapshot && activeMinuteWeather!.windDeg !== null
      ? `${degToCompassShort(activeMinuteWeather!.windDeg)} (${Math.round(activeMinuteWeather!.windDeg)}°)`
      : allowBundleFallback
      ? current.windDirection
      : '—';
  const displayHumidity =
    effectiveHourIndex > 0 &&
    typeof activeHour?.humidity === 'number' &&
    Number.isFinite(activeHour.humidity)
      ? activeHour.humidity
      : useGoogleCurrent
      ? googleWeather!.humidityPct
      : useMinuteSnapshot
      ? activeMinuteWeather!.humidityPct
      : allowBundleFallback && typeof current.humidity === 'number' && Number.isFinite(current.humidity)
      ? current.humidity
      : null;
  const displayRainProb =
    effectiveHourIndex > 0 &&
    typeof activeHour?.rainProb === 'number' &&
    Number.isFinite(activeHour.rainProb)
      ? activeHour.rainProb
      : useGoogleCurrent && googleWeather!.rainProbPct !== null
      ? googleWeather!.rainProbPct
      : useMinuteSnapshot && activeMinuteWeather!.rainProbPct !== null
      ? activeMinuteWeather!.rainProbPct
      : allowBundleFallback &&
        typeof current.precipitationProbability === 'number' &&
        Number.isFinite(current.precipitationProbability)
      ? current.precipitationProbability
      : null;

  const isStationObserved = allowBundleFallback && current.dataSource === 'IMD';

  const obsStatus = selectedSourceLoading && !hasValidTemp
    ? 'LOADING'
    : useGoogleCurrent || (isGoogleSelected && effectiveHourIndex > 0 && hasValidTemp)
    ? 'GOOGLE WEATHER'
    : !hasValidTemp
    ? 'UNAVAILABLE'
    : isStationObserved
    ? 'OBSERVED'
    : allowBundleFallback && current.observationStatus === 'STALE'
    ? 'STALE'
    : isOpenMeteoBestMatch
    ? 'MODEL VALID'
    : 'MODEL VALID';

  const statusColorClass =
    obsStatus === 'OBSERVED' || obsStatus === 'GOOGLE WEATHER'
      ? 'text-[#60A5FA]'
      : obsStatus === 'MODEL VALID'
      ? 'text-[var(--m-accent)]'
      : obsStatus === 'LOADING' || obsStatus === 'STALE'
      ? 'text-[var(--m-watch)]'
      : 'text-[var(--m-danger)]';

  const formatValidStamp = (raw: string): string => {
    const d = new Date(raw);
    return Number.isNaN(d.getTime())
      ? raw
      : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // Explicit truthful time terminology: never call a forecast grid "Observed"
  const timestampLine =
    effectiveHourIndex > 0 && activeHour
      ? `${activeModelOption.label} · ${formatValidStamp(activeHour.time)}`
      : useGoogleCurrent && googleWeather?.updatedAt
      ? `Google Weather API · ${formatValidStamp(googleWeather.updatedAt)}`
      : useMinuteSnapshot && activeMinuteWeather?.validAt
      ? `${activeMinuteWeather.sourceLabel} · valid ${formatValidStamp(activeMinuteWeather.validAt)}${isRadarTimelineMode ? ' · radar scrubber active' : ''}`
      : hasValidTemp && allowBundleFallback && current.lastUpdated
      ? isStationObserved
        ? `Observed: ${current.lastUpdated}`
        : `Model valid: ${current.lastUpdated}${isRadarTimelineMode ? ' · radar scrubber active' : ''}`
      : selectedSourceLoading
      ? `Fetching ${activeModelOption.label}…`
      : selectedSourceError
      ? `${activeModelOption.label} unavailable`
      : 'Awaiting verified feed';

  const activeAlertsCount = Array.isArray(weatherBundle.alerts) ? weatherBundle.alerts.length : 0;
  const activeCycloneCount =
    typeof cyclonePayload?.activeCount === 'number'
      ? cyclonePayload.activeCount
      : Array.isArray(cyclonePayload?.systems)
      ? cyclonePayload.systems.filter((s) => s.status === 'ACTIVE').length
      : 0;
  const leadCyclone =
    Array.isArray(cyclonePayload?.systems) && cyclonePayload.systems.length > 0
      ? cyclonePayload.systems.find((s) => s.status === 'ACTIVE') || cyclonePayload.systems[0]
      : null;

  const elevationMeters =
    typeof (selectedLocation as any)?.elevation === 'number' &&
    Number.isFinite((selectedLocation as any).elevation)
      ? Math.round((selectedLocation as any).elevation)
      : null;

  const solarEphemeris = calculateSolarAstronomicalData(
    selectedLocation.lat,
    selectedLocation.lng
  );

  const hasResolvedGlobal =
    Boolean(globalLocation) &&
    globalLocation!.source !== 'COORDINATES_ONLY' &&
    Boolean(globalLocation!.primaryArea);
  const locationFullTitle = hasResolvedGlobal
    ? globalLocation!.primaryArea
    : microLocation?.microName ||
      (globalLocation?.source === 'COORDINATES_ONLY'
        ? globalLocation.primaryArea
        : formatLocationTitle(selectedLocation));
  const locationShortTitle = hasResolvedGlobal
    ? globalLocation!.primaryArea
    : microLocation?.microName ||
      (globalLocation?.source === 'COORDINATES_ONLY'
        ? globalLocation.primaryArea
        : formatLocationShort(selectedLocation));
  const resolvedAccuracyMeters =
    typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters)
      ? Math.round(accuracyMeters)
      : typeof selectedLocation.accuracyMeters === 'number' &&
        Number.isFinite(selectedLocation.accuracyMeters)
      ? Math.round(selectedLocation.accuracyMeters)
      : null;
  const isLowAccuracyFix = isCoarseAccuracy(resolvedAccuracyMeters);

  const candidatePostalCode = (
    microLocation?.postcode ||
    (hasResolvedGlobal ? globalLocation!.postalCode : '') ||
    selectedLocation.pincode ||
    ''
  ).trim();

  // Zero-cost postal resolution: reuses existing free OpenStreetMap reverse-geocode
  // candidate and verifies Indian 6-digit PINs via India Post (/api/pincode/verify).
  const validLat = Number.isFinite(selectedLocation.lat) ? selectedLocation.lat : null;
  const validLng = Number.isFinite(selectedLocation.lng) ? selectedLocation.lng : null;
  const {
    pinCode: resolvedPinCode,
    loading: isCheckingPin,
    resolution: postalResolution,
  } = useFreePinCode(validLat, validLng, {
    candidatePostalCode: candidatePostalCode || null,
    hasGeocoderResponse: Boolean(microLocation) || hasResolvedGlobal,
    isApproximate: isLowAccuracyFix || Boolean(liveGps?.isIpFallback),
    locality:
      microLocation?.locality ||
      microLocation?.town ||
      (hasResolvedGlobal ? globalLocation!.primaryArea : '') ||
      selectedLocation.locality ||
      selectedLocation.city,
    district: microLocation?.district || selectedLocation.district,
    state:
      microLocation?.state ||
      (hasResolvedGlobal ? globalLocation!.region : '') ||
      selectedLocation.state,
    country: (hasResolvedGlobal ? globalLocation!.country : '') || selectedLocation.country,
  });

  // Preserve full OSM locality / district / state breadcrumbs; only strip duplicate
  // postal fragments that are already rendered cleanly in PinCodeBadge.
  const rawStreetLine =
    (hasResolvedGlobal ? globalLocation!.breadcrumb : '') ||
    microLocation?.breadcrumb ||
    (globalLocation?.source === 'COORDINATES_ONLY' ? globalLocation.breadcrumb : '') ||
    (selectedLocation.streetLine &&
    !locationFullTitle.toLowerCase().includes(selectedLocation.streetLine.toLowerCase())
      ? selectedLocation.streetLine
      : '');
  const streetOrPostcodeLine = rawStreetLine
    .split('·')
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false;
      const normalized = part.replace(/^PIN\s+/i, '').trim();
      if (candidatePostalCode && normalized === candidatePostalCode) return false;
      if (resolvedPinCode && normalized === resolvedPinCode) return false;
      return true;
    })
    .join(' · ');
  const topRegionLine = (() => {
    const r = hasResolvedGlobal ? globalLocation!.region : selectedLocation.state || '';
    const c = hasResolvedGlobal ? globalLocation!.country : selectedLocation.country || '';
    if (c && r && c.toLowerCase() !== r.toLowerCase()) return `${r}, ${c}`;
    return c || r || 'Global Observatory';
  })();

  const displayFeelsLike =
    effectiveHourIndex > 0 && typeof activeHour?.feelsLike === 'number' && Number.isFinite(activeHour.feelsLike)
      ? activeHour.feelsLike
      : useGoogleCurrent
      ? googleWeather!.feelsLikeC
      : useMinuteSnapshot
      ? activeMinuteWeather!.feelsLikeC
      : allowBundleFallback && typeof current.feelsLike === 'number' && Number.isFinite(current.feelsLike)
      ? current.feelsLike
      : null;
  const displayGusts =
    effectiveHourIndex > 0 && typeof activeHour?.windGusts === 'number' && Number.isFinite(activeHour.windGusts)
      ? activeHour.windGusts
      : useGoogleCurrent
      ? googleWeather!.windGustKmh
      : useMinuteSnapshot
      ? activeMinuteWeather!.windGustKmh
      : allowBundleFallback && typeof current.windGusts === 'number' && Number.isFinite(current.windGusts)
      ? current.windGusts
      : null;
  const displayPressure =
    effectiveHourIndex > 0 && typeof activeHour?.pressure === 'number' && Number.isFinite(activeHour.pressure)
      ? activeHour.pressure
      : useGoogleCurrent && googleWeather!.pressureHpa !== null
      ? googleWeather!.pressureHpa
      : useMinuteSnapshot && activeMinuteWeather!.mslPressureHpa !== null
      ? activeMinuteWeather!.mslPressureHpa
      : allowBundleFallback && typeof current.pressure === 'number' && Number.isFinite(current.pressure)
      ? current.pressure
      : null;
  const displayPrecip =
    effectiveHourIndex > 0 &&
    typeof activeHour?.precipitation === 'number' &&
    Number.isFinite(activeHour.precipitation)
      ? activeHour.precipitation
      : useMinuteSnapshot
      ? activeMinuteWeather!.precipMm
      : allowBundleFallback && typeof current.precipitation === 'number' && Number.isFinite(current.precipitation)
      ? current.precipitation
      : allowBundleFallback && typeof current.precipitationMm === 'number' && Number.isFinite(current.precipitationMm)
      ? current.precipitationMm
      : null;
  const displayCloudCover =
    effectiveHourIndex > 0 &&
    typeof activeHour?.cloudCover === 'number' &&
    Number.isFinite(activeHour.cloudCover)
      ? activeHour.cloudCover
      : useGoogleCurrent
      ? googleWeather!.cloudCoverPct
      : useMinuteSnapshot
      ? activeMinuteWeather!.cloudTotalPct
      : allowBundleFallback && typeof current.cloudCover === 'number' && Number.isFinite(current.cloudCover)
      ? current.cloudCover
      : null;
  const displayUv =
    effectiveHourIndex > 0 && typeof activeHour?.uv === 'number' && Number.isFinite(activeHour.uv)
      ? activeHour.uv
      : useGoogleCurrent && googleWeather!.uvIndex !== null
      ? googleWeather!.uvIndex
      : useMinuteSnapshot && activeMinuteWeather!.uvIndex !== null
      ? activeMinuteWeather!.uvIndex
      : allowBundleFallback && typeof current.uvIndex === 'number' && Number.isFinite(current.uvIndex)
      ? current.uvIndex
      : null;
  const displayVisibilityKm =
    effectiveHourIndex > 0 &&
    typeof activeHour?.visibilityKm === 'number' &&
    Number.isFinite(activeHour.visibilityKm)
      ? activeHour.visibilityKm
      : useGoogleCurrent && googleWeather!.visibilityKm !== null
      ? googleWeather!.visibilityKm
      : useMinuteSnapshot && activeMinuteWeather!.visibilityKm !== null
      ? activeMinuteWeather!.visibilityKm
      : allowBundleFallback && typeof current.visibilityKm === 'number' && Number.isFinite(current.visibilityKm)
      ? current.visibilityKm
      : allowBundleFallback && typeof current.visibility === 'number' && Number.isFinite(current.visibility)
      ? Math.round(current.visibility / 100) / 10
      : null;
  // AQI is always sourced independently from Open-Meteo CAMS air-quality model grid
  const displayAqiValue =
    activeMinuteWeather && activeMinuteWeather.usAqi !== null
      ? activeMinuteWeather.usAqi
      : typeof current.aqiIndex === 'number' && Number.isFinite(current.aqiIndex)
      ? current.aqiIndex
      : typeof current.aqi === 'number' && Number.isFinite(current.aqi)
      ? current.aqi
      : null;

  const targetAnalyzeTab: MainNavTab =
    activeLayer === 'radar'
      ? 'radar'
      : activeLayer === 'aqi'
      ? 'aqi'
      : activeLayer === 'warnings'
      ? 'warnings'
      : activeLayer === 'cyclones'
      ? 'cyclone-tracker'
      : activeLayer === 'agromet'
      ? 'agromet'
      : 'weather';

  const handleAnchorInspectedFeature = () => {
    if (!inspectedFeature) return;
    if (inspectedFeature.kind === 'state' && inspectedFeature.stateName) {
      const matched =
        locationService.findLocationByName(inspectedFeature.title) ||
        locationService.findLocationsByState(inspectedFeature.stateName)[0];
      if (matched) {
        onSelectLocation(matched);
        flyCameraTo(matched.lat, matched.lng, 2.95, 6.2);
        return;
      }
    }

    const countryOrRegion = inspectedFeature.stateName || inspectedFeature.subtitle || 'Global';
    const customLoc: LocationRecord = {
      id: inspectedFeature.id || `global-${inspectedFeature.lat.toFixed(3)}-${inspectedFeature.lng.toFixed(3)}`,
      name: inspectedFeature.title,
      city: inspectedFeature.title,
      district: inspectedFeature.title,
      state: countryOrRegion,
      country: countryOrRegion,
      displayName: `${inspectedFeature.title}, ${countryOrRegion}`,
      lat: inspectedFeature.lat,
      lng: inspectedFeature.lng,
      timezone: 'UTC',
      coastalStatus: 'inland',
      weatherStation: `${inspectedFeature.title} (${countryOrRegion})`,
    };
    onSelectLocation(customLoc);
    flyCameraTo(customLoc.lat, customLoc.lng, 2.95, 5.8);
  };

  return (
    <>
      {/* Desktop Right-Edge Collapsible HUD (docked on >=900px, floating on tablet portrait) */}
      <aside
        aria-label="Current Location Atmospheric HUD"
        data-collapsed={isCollapsed ? 'true' : 'false'}
        style={{ zIndex: 'var(--z-floating-panels)' }}
        className="explore-weather-hud hidden md:flex flex-col items-end gap-2 pointer-events-none"
      >
        <AnimatePresence mode="wait" initial={false}>
        {isCollapsed ? (
          <motion.button
            key="hud-collapsed"
            type="button"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 8 }}
            transition={{ duration: reducedMotion ? 0 : MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
            onClick={() => setIsCollapsed(false)}
            className="pointer-events-auto spatial-hud-surface rounded-[11px] px-3 min-h-[40px] flex items-center gap-2 text-xs text-[var(--m-text-primary)] hover:border-[var(--m-border-strong)] cursor-pointer m-focus-ring"
          >
            <ChevronLeft className="w-3.5 h-3.5 text-[var(--m-accent)]" />
            <span className="font-mono font-semibold tabular-nums">
              {hasValidTemp ? `${Math.round(displayTemp as number)}°C` : 'Unavailable'}
            </span>
            <span className="text-[var(--m-text-muted)] truncate max-w-[130px]">
              {locationShortTitle}
            </span>
          </motion.button>
        ) : (
          <motion.div
            key="hud-expanded"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 10 }}
            transition={{ duration: reducedMotion ? 0 : MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
            className="explore-weather-hud-card pointer-events-auto spatial-hud-surface rounded-[11px] flex flex-col overflow-hidden"
          >
            {/* Fixed Compact Location Header */}
            <div className="explore-weather-hud-header shrink-0 flex items-start justify-between gap-2 pb-1.5 border-b border-[var(--m-border)]">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 text-[10.5px] text-[var(--m-accent)] font-medium">
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span className="truncate">{topRegionLine}</span>
                </div>
                <WeatherTransition transitionKey={selectedLocation.id}>
                  <h2
                    className="explore-weather-hud-title text-[14.5px] font-bold text-[var(--m-text-primary)] leading-tight mt-0.5 line-clamp-2"
                    title={locationFullTitle}
                  >
                    {locationFullTitle}
                  </h2>
                </WeatherTransition>
                <div className="text-[9.5px] font-mono text-[var(--m-text-muted)] tabular-nums mt-0.5 leading-snug min-w-0">
                  <div
                    className="break-words"
                    title={`${formatCoordinatePair(selectedLocation.lat, selectedLocation.lng, 5)}${
                      resolvedAccuracyMeters !== null ? ` · ±${resolvedAccuracyMeters}m` : ''
                    }${elevationMeters !== null ? ` · ${elevationMeters}m ASL` : ''}`}
                  >
                    {formatCoordinatePair(selectedLocation.lat, selectedLocation.lng, 5)}
                    {resolvedAccuracyMeters !== null ? ` · ±${resolvedAccuracyMeters}m` : ''}
                    {elevationMeters !== null ? ` · ${elevationMeters}m ASL` : ''}
                  </div>
                  {streetOrPostcodeLine && (
                    <div
                      className="text-[var(--m-text-secondary)] leading-tight mt-0.5 break-words line-clamp-2"
                      title={streetOrPostcodeLine}
                    >
                      {streetOrPostcodeLine}
                    </div>
                  )}
                  <div className="mt-0.5">
                    <PinCodeBadge
                      pinCode={resolvedPinCode}
                      pinVerified={postalResolution.verified}
                      postOfficeMatch={postalResolution.postOfficeMatch}
                      source={postalResolution.source}
                      status={postalResolution.status}
                      isChecking={isCheckingPin}
                    />
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCollapsed(true)}
                aria-label="Collapse weather HUD"
                className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-md text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer shrink-0 m-focus-ring"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Independently Scrollable Weather Telemetry Body */}
            <div className="explore-weather-hud-body flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-thin flex flex-col gap-1.5 pt-1.5 pr-0.5">
            {liveGps ? (
              <LiveGpsStatusBar
                liveLocation={liveGps.liveLocation}
                fallbackLabel={locationShortTitle}
                fallbackAccuracyMeters={resolvedAccuracyMeters}
                fallbackLat={selectedLocation.lat}
                fallbackLng={selectedLocation.lng}
                isWatching={liveGps.isWatching}
                isLocating={liveGps.isLocating}
                isDropPinMode={liveGps.isDropPinMode}
                isIpFallback={liveGps.isIpFallback}
                statusMessage={liveGps.statusMessage}
                onRelock={liveGps.onRelock}
                onStop={liveGps.onStop}
                onToggleDropPin={liveGps.onToggleDropPin}
              />
            ) : (
              isLowAccuracyFix && (
                <div
                  role="status"
                  className="px-2.5 py-1.5 rounded-lg bg-[#F59E0B]/12 border border-[#F59E0B]/40 text-[10px] font-mono text-[#FCD34D] leading-snug"
                >
                  Low GPS accuracy (±{resolvedAccuracyMeters}m). Click your exact spot on the map to drop a pinpoint.
                </div>
              )
            )}

            {/* Active Official Warning Banner inside HUD when warnings exist */}
            {activeAlertsCount > 0 && (
              <button
                type="button"
                onClick={() => onInspectInAnalyze('warnings')}
                className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[var(--m-alert-soft)] border border-[var(--m-alert)]/40 text-[11px] font-semibold text-[var(--m-alert)] flex items-center justify-between gap-2 hover:border-[var(--m-alert)] cursor-pointer m-focus-ring"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {activeAlertsCount} Active Official Warning{activeAlertsCount > 1 ? 's' : ''}
                  </span>
                </span>
                <span className="font-mono text-[10px] shrink-0">View →</span>
              </button>
            )}

            {/* North Indian Ocean Cyclone Basin Posture when Cyclone layer active or storm present */}
            {(activeLayer === 'cyclones' || activeCycloneCount > 0) && (
              <button
                type="button"
                onClick={() => onInspectInAnalyze('cyclone-tracker')}
                className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border-strong)] text-[11px] text-[var(--m-text-primary)] flex items-center justify-between gap-2 hover:border-[var(--m-accent)]/60 cursor-pointer m-focus-ring"
              >
                <span className="truncate">
                  {activeCycloneCount > 0 && leadCyclone
                    ? `NIO Basin: ${leadCyclone.name || leadCyclone.classification}`
                    : cyclonePayload?.verifiedNoActiveCyclone === true ||
                      cyclonePayload?.cycloneSynopticState === 'NO_SYSTEM_VERIFIED'
                    ? 'NIO Basin: No Active Cyclones'
                    : 'NIO Basin: Status Unavailable'}
                </span>
                <span className="font-mono text-[10px] text-[var(--m-accent)] shrink-0 whitespace-nowrap">
                  Tracker →
                </span>
              </button>
            )}

            {/* Primary Temperature & Condition */}
            <div className="weather-primary-reading pb-1.5 border-b border-[var(--mausam-border)]">
              <div
                className="weather-primary-value md-display font-bold text-[var(--mausam-text)] tabular-nums"
                aria-label={
                  hasValidTemp
                    ? `${Math.round(displayTemp as number)} degrees`
                    : 'Temperature unavailable'
                }
              >
                {hasValidTemp ? (
                  <AnimatedCounter value={Math.round(displayTemp as number)} suffix="°" />
                ) : (
                  'Unavailable'
                )}
              </div>
              <div className="weather-primary-meta min-w-0">
                <div className="weather-condition text-[11.5px] font-medium text-[var(--mausam-text)] line-clamp-2">
                  {displayCond}
                  {displayFeelsLike !== null ? (
                    <span className="text-[var(--mausam-text-secondary)]">
                      {' · Feels '}
                      <strong className="md-mono font-semibold text-[var(--mausam-text)]">
                        {Math.round(displayFeelsLike)}°
                      </strong>
                    </span>
                  ) : null}
                </div>
                <div
                  className="md-mono text-[9.5px] text-[var(--ink-muted)] tabular-nums leading-snug line-clamp-2 mt-0.5"
                  title={timestampLine}
                >
                  {timestampLine}
                </div>
              </div>
            </div>

            {/* Explicit Source Error Notice (no silent fallback) */}
            {!selectedSourceLoading && !hasValidTemp && (selectedSourceError || isGoogleSelected) && (
              <div
                role="alert"
                className="px-2.5 py-1.5 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/35 text-[10px] font-mono text-[#FCA5A5] flex flex-col gap-1.5"
              >
                <span className="leading-snug">
                  {selectedSourceError ||
                    `${activeModelOption.label} did not return valid data for this location. No other source was substituted.`}
                </span>
                {forecastModel !== 'open-meteo' && (
                  <button
                    type="button"
                    onClick={() => setForecastModel('open-meteo')}
                    className="self-start px-2 py-0.5 rounded border border-[#FCA5A5]/45 text-[#FEE2E2] hover:bg-[#EF4444]/20 cursor-pointer m-focus-ring"
                  >
                    Switch to Open-Meteo Best Match
                  </button>
                )}
              </div>
            )}

            {/* Bento Telemetry Grid with staggered cubic-bezier(0.22, 1, 0.36, 1) entrance */}
            <div key={`bento-${selectedLocation.id}`} className="md-bento-grid">
              <div
                className="md-bento-tile mo-bento-stagger"
                style={{ '--bento-idx': 0 } as React.CSSProperties}
              >
                <span className="md-tile-label">Wind / Gusts</span>
                <span className="md-tile-value">
                  {displayWind !== null ? (
                    <>
                      <AnimatedCounter value={Math.round(displayWind)} />
                      {displayGusts !== null ? ` / ${Math.round(displayGusts)}` : ''} km/h
                    </>
                  ) : (
                    '—'
                  )}
                </span>
                {displayWindDir && displayWindDir !== '—' && (
                  <span className="md-tile-sub md-mono">{displayWindDir}</span>
                )}
              </div>
              <div
                className="md-bento-tile mo-bento-stagger"
                style={{ '--bento-idx': 1 } as React.CSSProperties}
              >
                <span className="md-tile-label">Rain Prob</span>
                <span className="md-tile-value">
                  {displayRainProb !== null ? (
                    <AnimatedCounter value={Math.round(displayRainProb)} suffix="%" />
                  ) : (
                    '—'
                  )}
                </span>
                <span className="md-tile-sub md-mono">
                  {displayPrecip !== null ? `${displayPrecip.toFixed(1)} mm` : '—'}
                </span>
              </div>
              <div
                className="md-bento-tile mo-bento-stagger"
                style={{ '--bento-idx': 2 } as React.CSSProperties}
              >
                <span className="md-tile-label">Humidity</span>
                <span className="md-tile-value">
                  {displayHumidity !== null ? (
                    <AnimatedCounter value={Math.round(displayHumidity)} suffix="%" />
                  ) : (
                    '—'
                  )}
                </span>
                <span className="md-tile-sub md-mono">
                  Clouds {displayCloudCover !== null ? `${Math.round(displayCloudCover)}%` : '—'}
                </span>
              </div>
              <div
                className="md-bento-tile mo-bento-stagger"
                style={{ '--bento-idx': 3 } as React.CSSProperties}
              >
                <span className="md-tile-label">AQI (US EPA · Model)</span>
                <span className="md-tile-value">
                  {displayAqiValue !== null ? (
                    <AnimatedCounter value={Math.round(displayAqiValue)} />
                  ) : (
                    '—'
                  )}
                </span>
                <span className="md-tile-sub md-mono">
                  {displayAqiValue !== null ? 'Open-Meteo CAMS' : 'Unavailable'}
                </span>
              </div>
              <div
                className="md-bento-tile mo-bento-stagger"
                style={{ '--bento-idx': 4 } as React.CSSProperties}
              >
                <span className="md-tile-label">Pressure</span>
                <span className="md-tile-value">
                  {displayPressure !== null ? `${Math.round(displayPressure)} hPa` : '—'}
                </span>
              </div>
              <div
                className="md-bento-tile mo-bento-stagger"
                style={{ '--bento-idx': 5 } as React.CSSProperties}
              >
                <span className="md-tile-label">UV / Visibility</span>
                <span className="md-tile-value">
                  {displayUv !== null ? displayUv.toFixed(1) : '—'}
                  {' · '}
                  {displayVisibilityKm !== null ? `${displayVisibilityKm.toFixed(1)} km` : '—'}
                </span>
              </div>
            </div>

            {/* Next 60-Min Micro-Forecast Strip (15-min intervals from active Open-Meteo model) */}
            {activeMinuteWeather && activeMinuteWeather.next15MinSteps.length > 0 && (
              <div className="pt-2 border-t border-[var(--mausam-border)]">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[9.5px] font-mono uppercase tracking-wider text-[var(--mausam-accent)]">
                    Next 60-Min (15m Steps)
                  </span>
                  <button
                    type="button"
                    aria-expanded={showFullMinuteDetails}
                    onClick={() => setShowFullMinuteDetails((v) => !v)}
                    className="text-[9.5px] font-mono text-[var(--mausam-text-secondary)] hover:text-[var(--mausam-text)] cursor-pointer m-focus-ring rounded px-1"
                  >
                    {showFullMinuteDetails ? 'Hide details ▲' : 'Full AQI & Sky ▼'}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1 text-[9.5px] font-mono tabular-nums">
                  {activeMinuteWeather.next15MinSteps.map((step, idx) => (
                    <div
                      key={`${step.time}-${idx}`}
                      className="rounded-md bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] px-1 py-1 text-center"
                    >
                      <div className="text-[var(--mausam-text-muted)]">{idx === 0 ? 'Now' : step.time}</div>
                      <div className="text-[var(--mausam-text)] font-semibold">
                        {step.tempC !== null ? `${Math.round(step.tempC)}°` : '—'}
                      </div>
                      <div className="text-[9px] text-[var(--mausam-accent)]">
                        {step.precipMm !== null ? `${step.precipMm.toFixed(1)}mm` : '—'}
                      </div>
                    </div>
                  ))}
                </div>

                {showFullMinuteDetails && (
                  <div className="mt-1.5 rounded-lg bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] p-2 flex flex-col gap-1.5 text-[9.5px] font-mono tabular-nums">
                    <div className="grid grid-cols-3 gap-x-2 gap-y-1">
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">DEW PT</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.dewPointC !== null ? `${activeMinuteWeather.dewPointC.toFixed(1)}°C` : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">SFC PRESS</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.surfacePressureHpa !== null
                            ? `${Math.round(activeMinuteWeather.surfacePressureHpa)} hPa`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">SOLAR</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.solarRadiationWm2 !== null
                            ? `${Math.round(activeMinuteWeather.solarRadiationWm2)} W/m²`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">RAIN / SHW</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.rainMm !== null ? activeMinuteWeather.rainMm.toFixed(1) : '—'}/
                          {activeMinuteWeather.showersMm !== null ? activeMinuteWeather.showersMm.toFixed(1) : '—'}mm
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-[var(--mausam-text-muted)] block">CLOUDS L / M / H</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.cloudLowPct ?? '—'}% / {activeMinuteWeather.cloudMidPct ?? '—'}% / {activeMinuteWeather.cloudHighPct ?? '—'}%
                        </span>
                      </div>
                    </div>
                    <div className="pt-1 border-t border-[var(--mausam-border)] grid grid-cols-3 gap-x-2 gap-y-1">
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">PM2.5</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.pm25 !== null ? activeMinuteWeather.pm25.toFixed(1) : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">PM10</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.pm10 !== null ? activeMinuteWeather.pm10.toFixed(1) : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">NO₂</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.no2 !== null ? activeMinuteWeather.no2.toFixed(1) : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">O₃</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.o3 !== null ? activeMinuteWeather.o3.toFixed(1) : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">SO₂</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.so2 !== null ? activeMinuteWeather.so2.toFixed(1) : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mausam-text-muted)] block">CO</span>
                        <span className="text-[var(--mausam-text)] font-semibold">
                          {activeMinuteWeather.co !== null ? Math.round(activeMinuteWeather.co) : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Compact Astronomical Ephemeris Row: Sunrise · Zenith · Sunset */}
            <div className="pt-2 border-t border-[var(--mausam-border)] grid grid-cols-3 gap-1 text-[10px] font-mono tabular-nums">
              <div>
                <span className="text-[var(--mausam-text-muted)] block uppercase">Sunrise</span>
                <strong className="text-[var(--mausam-text)]">{solarEphemeris.sunriseStr}</strong>
              </div>
              <div className="text-center">
                <span className="text-[var(--mausam-warning)] block uppercase">Zenith</span>
                <strong className="text-[var(--mausam-text)]">
                  {solarEphemeris.solarNoonStr}
                </strong>
              </div>
              <div className="text-right">
                <span className="text-[var(--mausam-text-muted)] block uppercase">Sunset</span>
                <strong className="text-[var(--mausam-text)]">{solarEphemeris.sunsetStr}</strong>
              </div>
            </div>

            {/* Provenance line */}
            <div className="text-[10px] text-[var(--mausam-text-muted)] leading-snug pt-2 border-t border-[var(--mausam-border)] flex flex-wrap items-center justify-between gap-1.5">
              <span
                className="break-words min-w-0"
                title={
                  isGoogleSelected
                    ? 'Selected source: Google Weather API (via /api/weather/google proxy)'
                    : `${activeMinuteWeather?.sourceLabel || activeModelOption.label} (model-derived point forecast; AQI from Open-Meteo CAMS)`
                }
              >
                {activeMinuteWeather?.sourceLabel || activeModelOption.label}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 font-mono shrink-0 font-semibold text-[9px] px-1.5 py-0.5 rounded border ${
                  obsStatus === 'GOOGLE WEATHER'
                    ? 'bg-[var(--mausam-accent-soft)] border-[var(--mausam-border-active)] text-[var(--mausam-accent)]'
                    : 'bg-[var(--mausam-surface-inset)] border-[var(--mausam-border)]'
                } ${statusColorClass}`}
                title={
                  obsStatus === 'MODEL VALID'
                    ? `${activeModelOption.label} forecast grid value.`
                    : obsStatus === 'OBSERVED'
                    ? 'Direct meteorological station observation.'
                    : obsStatus === 'UNAVAILABLE'
                    ? 'Selected source did not return valid data. No silent fallback applied.'
                    : undefined
                }
              >
                {(obsStatus === 'GOOGLE WEATHER' ||
                  obsStatus === 'OBSERVED' ||
                  obsStatus === 'MODEL VALID') && (
                  <span
                    className="inline-flex h-1.5 w-1.5 rounded-full bg-current shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span>{obsStatus}</span>
              </span>
            </div>

            {/* Quick Bridge Actions */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onInspectInAnalyze(targetAnalyzeTab)}
                  className="flex-1 min-h-[34px] px-3 rounded-[10px] bg-[var(--mausam-accent-strong)] hover:bg-[var(--mausam-accent-hover)] text-xs font-semibold text-[var(--mausam-on-accent)] flex items-center justify-center gap-1 transition-colors cursor-pointer m-focus-ring"
                >
                  <span>Analyze</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onOpenAskMausam}
                  className="min-h-[34px] px-3 rounded-[10px] bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] text-xs font-medium text-[var(--mausam-text-secondary)] hover:text-[var(--mausam-text)] hover:border-[var(--mausam-border-strong)] transition-colors cursor-pointer m-focus-ring"
                >
                  Brief
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { tab: 'radar', label: 'Radar' },
                    { tab: 'forecast', label: 'Forecast' },
                    { tab: 'warnings', label: 'Warnings' },
                    { tab: 'aqi', label: 'AQI' },
                    { tab: 'agromet', label: 'Agromet' },
                    { tab: 'climate', label: 'Climate' },
                  ] as Array<{ tab: MainNavTab; label: string }>
                ).map((item) => (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => onInspectInAnalyze(item.tab)}
                    className="min-h-[28px] px-1.5 rounded-lg bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] text-[10px] font-medium text-[var(--mausam-text-secondary)] hover:text-[var(--mausam-text)] hover:bg-[var(--mausam-surface-2)] hover:border-[var(--mausam-border-strong)] transition-colors cursor-pointer whitespace-nowrap truncate m-focus-ring"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </aside>

      {/* Non-Overlapping Contextual Location Bar (centered above bottom playback dock, never collides with right HUD or zoom controls) */}
      <AnimatePresence>
        {inspectedFeature && (
          <motion.div
            key={`feature-${inspectedFeature.id || inspectedFeature.title}`}
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
            role="region"
            aria-label="Selected map location details"
            className="explore-inspected-toast fixed left-1/2 -translate-x-1/2 z-40 pointer-events-auto spatial-hud-surface-elevated rounded-[11px] px-3.5 py-2.5 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--m-accent)] shrink-0">
                    {inspectedFeature.kind === 'radar'
                      ? 'Doppler Radar'
                      : inspectedFeature.kind === 'location'
                      ? 'Global Location'
                      : 'Regional Beacon'}
                  </span>
                  <span className="text-[10px] text-[var(--m-text-muted)] truncate">
                    {inspectedFeature.subtitle}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-[var(--m-text-primary)] truncate leading-snug">
                  {inspectedFeature.title}
                </h3>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {(inspectedFeature.kind === 'state' || inspectedFeature.kind === 'location') && (
                  <button
                    type="button"
                    onClick={handleAnchorInspectedFeature}
                    className="min-h-[30px] px-2.5 rounded-[7px] bg-[var(--m-accent)] text-[var(--m-on-accent)] text-[11px] font-semibold hover:opacity-95 cursor-pointer m-focus-ring whitespace-nowrap"
                  >
                    Anchor
                  </button>
                )}
                {inspectedFeature.kind === 'radar' && (
                  <button
                    type="button"
                    onClick={() => onInspectInAnalyze('radar')}
                    className="min-h-[30px] px-2.5 rounded-[7px] bg-[var(--m-accent)] text-[var(--m-on-accent)] text-[11px] font-semibold hover:opacity-95 cursor-pointer m-focus-ring whitespace-nowrap"
                  >
                    Radar →
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setInspectedFeature(null);
                    recenterWorld();
                  }}
                  className="min-h-[30px] px-2 rounded-[7px] bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[11px] font-medium text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] cursor-pointer m-focus-ring whitespace-nowrap"
                >
                  World
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedFeature(null)}
                  aria-label="Close location bar"
                  className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-md text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer m-focus-ring"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {inspectedFeature.metrics.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-[var(--m-text-secondary)] border-t border-[var(--m-border)] pt-1.5">
                {inspectedFeature.metrics.slice(0, 3).map((m) => (
                  <span key={m.label} className="inline-flex items-center gap-1 min-w-0">
                    <span className="text-[var(--m-text-muted)]">{m.label}:</span>
                    <strong className="text-[var(--m-text-primary)] font-semibold truncate max-w-[140px]">
                      {m.value}
                    </strong>
                  </span>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tablet & Mobile Viewport: Compact Floating Summary + Expandable Bottom Sheet */}
      <div className="explore-weather-mobile md:hidden fixed left-2.5 right-2.5 bottom-[96px] z-[25] pointer-events-none flex flex-col gap-2">
        <div className="pointer-events-auto spatial-hud-surface rounded-[11px] px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="text-lg font-bold text-[var(--m-text-primary)] tabular-nums shrink-0"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {hasValidTemp ? `${Math.round(displayTemp as number)}°C` : '—'}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--m-text-primary)] truncate" title={locationFullTitle}>
                {inspectedFeature ? inspectedFeature.title : locationShortTitle}
              </div>
              <div className="text-[10px] text-[var(--m-text-secondary)] truncate tabular-nums">
                {displayCond} · Wind {displayWind !== null ? `${Math.round(displayWind)} km/h` : '—'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onInspectInAnalyze(targetAnalyzeTab)}
              className="px-3.5 min-h-[38px] rounded-[10px] bg-[var(--mausam-accent-strong)] hover:bg-[var(--mausam-accent-hover)] text-xs font-semibold text-[var(--mausam-on-accent)] cursor-pointer m-focus-ring transition-colors"
            >
              Analyze
            </button>
            <button
              type="button"
              onClick={() => setIsMobileSheetOpen((v) => !v)}
              aria-expanded={isMobileSheetOpen}
              aria-label="Toggle weather details sheet"
              className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-[7px] bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[var(--m-text-secondary)] cursor-pointer m-focus-ring"
            >
              {isMobileSheetOpen ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {isMobileSheetOpen && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
              className="explore-weather-mobile-sheet pointer-events-auto spatial-hud-surface-elevated rounded-[11px] p-3 flex flex-col gap-2 text-xs"
            >
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <div className="text-[10px] text-[var(--m-text-muted)]">Humidity</div>
                  <div className="font-mono font-semibold text-[var(--m-text-primary)] tabular-nums">
                    {displayHumidity !== null ? `${Math.round(displayHumidity)}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--m-text-muted)]">Rain Prob</div>
                  <div className="font-mono font-semibold text-[var(--m-text-primary)] tabular-nums">
                    {displayRainProb !== null ? `${Math.round(displayRainProb)}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--m-text-muted)]">AQI (CAMS)</div>
                  <div className="font-mono font-semibold text-[var(--m-text-primary)] tabular-nums">
                    {displayAqiValue !== null ? Math.round(displayAqiValue) : '—'}
                  </div>
                </div>
              </div>
              <div className="text-[10px] font-mono text-[var(--m-text-muted)] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 border-t border-[var(--m-border)]">
                <span>{formatCoordinatePair(selectedLocation.lat, selectedLocation.lng, 4)}</span>
                {resolvedAccuracyMeters !== null && <span>±{resolvedAccuracyMeters}m</span>}
                <PinCodeBadge
                  pinCode={resolvedPinCode}
                  pinVerified={postalResolution.verified}
                  postOfficeMatch={postalResolution.postOfficeMatch}
                  source={postalResolution.source}
                  status={postalResolution.status}
                  isChecking={isCheckingPin}
                />
                {displayGusts !== null && <span>Gusts {Math.round(displayGusts)} km/h</span>}
                {displayPressure !== null && <span>{Math.round(displayPressure)} hPa</span>}
              </div>
              <div className="text-[10px] font-mono text-[var(--m-text-muted)] pt-1.5 border-t border-[var(--m-border)] flex flex-wrap items-center justify-between gap-2">
                <span className="break-words">{timestampLine}</span>
                <span className={statusColorClass}>{obsStatus}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Unified Mobile Dock Weather Bottom Sheet (Full Station Telemetry) */}
      <AnimatePresence>
        {externalMobileOpen && (
          <>
            <motion.div
              key="weather-dock-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : MOTION_DURATION.FAST }}
              onClick={onExternalMobileClose}
              className="ms-mobile-sheet-backdrop"
              aria-hidden="true"
            />
            <motion.div
              key="weather-dock-sheet"
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
              transition={{ duration: reducedMotion ? 0 : MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
              role="dialog"
              aria-label="Current location weather telemetry"
              className="ms-mobile-sheet spatial-hud-surface-elevated p-3.5 flex flex-col gap-2.5"
            >
              <div className="ms-mobile-sheet-handle" aria-hidden="true" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--m-accent)] font-medium">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">{topRegionLine}</span>
                  </div>
                  <h2 className="text-base font-bold text-[var(--m-text-primary)] leading-snug mt-0.5 break-words">
                    {locationFullTitle}
                  </h2>
                  <div className="text-[10.5px] font-mono text-[var(--m-text-muted)] tabular-nums mt-0.5 leading-snug">
                    <div>
                      {formatCoordinatePair(selectedLocation.lat, selectedLocation.lng, 5)}
                      {resolvedAccuracyMeters !== null ? ` · ±${resolvedAccuracyMeters}m` : ''}
                      {elevationMeters !== null ? ` · ${elevationMeters}m ASL` : ''}
                    </div>
                    {streetOrPostcodeLine && (
                      <div className="text-[var(--m-text-secondary)] mt-0.5 break-words">
                        {streetOrPostcodeLine}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onExternalMobileClose}
                  aria-label="Close weather sheet"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[var(--m-text-muted)] hover:text-[#F8FAFC] hover:bg-[var(--m-surface-2)] cursor-pointer shrink-0 m-focus-ring"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {liveGps && (
                <LiveGpsStatusBar
                  liveLocation={liveGps.liveLocation}
                  fallbackLabel={locationShortTitle}
                  fallbackAccuracyMeters={resolvedAccuracyMeters}
                  fallbackLat={selectedLocation.lat}
                  fallbackLng={selectedLocation.lng}
                  isWatching={liveGps.isWatching}
                  isLocating={liveGps.isLocating}
                  isDropPinMode={liveGps.isDropPinMode}
                  isIpFallback={liveGps.isIpFallback}
                  statusMessage={liveGps.statusMessage}
                  onRelock={() => {
                    liveGps.onRelock();
                  }}
                  onStop={liveGps.onStop}
                  onToggleDropPin={() => {
                    liveGps.onToggleDropPin();
                    onExternalMobileClose?.();
                  }}
                />
              )}

              <div className="weather-primary-reading pb-2 border-b border-[var(--border-subtle)]">
                <div
                  className="weather-primary-value md-display font-bold text-[#F8FAFC] tabular-nums"
                  aria-label={
                    hasValidTemp
                      ? `${Math.round(displayTemp as number)} degrees`
                      : 'Temperature unavailable'
                  }
                >
                  {hasValidTemp ? `${Math.round(displayTemp as number)}°` : 'Unavailable'}
                </div>
                <div className="weather-primary-meta min-w-0">
                  <div className="weather-condition text-[12.5px] font-medium text-[#E2E8F0] line-clamp-2">
                    {displayCond}
                    {displayFeelsLike !== null ? ` · Feels ${Math.round(displayFeelsLike)}°` : ''}
                  </div>
                  <div
                    className="md-mono text-[10px] text-[var(--ink-muted)] tabular-nums line-clamp-2 mt-0.5"
                    title={timestampLine}
                  >
                    {timestampLine}
                  </div>
                </div>
              </div>

              <div className="md-bento-grid">
                <div className="md-bento-tile">
                  <span className="md-tile-label">Wind / Gusts</span>
                  <span className="md-tile-value">
                    {displayWind !== null
                      ? `${Math.round(displayWind)}${displayGusts !== null ? ` / ${Math.round(displayGusts)}` : ''} km/h`
                      : '—'}
                  </span>
                </div>
                <div className="md-bento-tile">
                  <span className="md-tile-label">Rain Prob</span>
                  <span className="md-tile-value">
                    {displayRainProb !== null ? `${Math.round(displayRainProb)}%` : '—'}
                  </span>
                </div>
                <div className="md-bento-tile">
                  <span className="md-tile-label">Humidity</span>
                  <span className="md-tile-value">
                    {displayHumidity !== null ? `${Math.round(displayHumidity)}%` : '—'}
                  </span>
                </div>
                <div className="md-bento-tile">
                  <span className="md-tile-label">AQI (US EPA)</span>
                  <span className="md-tile-value">
                    {displayAqiValue !== null ? Math.round(displayAqiValue) : '--'}
                  </span>
                </div>
                <div className="md-bento-tile">
                  <span className="md-tile-label">Pressure</span>
                  <span className="md-tile-value">
                    {displayPressure !== null ? `${Math.round(displayPressure)} hPa` : '—'}
                  </span>
                </div>
                <div className="md-bento-tile">
                  <span className="md-tile-label">UV / Visibility</span>
                  <span className="md-tile-value">
                    {displayUv !== null ? displayUv.toFixed(1) : '—'} ·{' '}
                    {displayVisibilityKm !== null ? `${displayVisibilityKm.toFixed(1)} km` : '—'}
                  </span>
                </div>
              </div>

              {activeMinuteWeather && activeMinuteWeather.next15MinSteps.length > 0 && (
                <div className="pt-2 border-t border-[var(--mausam-border)]">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--mausam-accent)] mb-1">
                    Next 60-Min (15m Steps)
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums">
                    {activeMinuteWeather.next15MinSteps.map((step, idx) => (
                      <div
                        key={`m-${step.time}-${idx}`}
                        className="rounded-lg bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] px-1 py-1.5 text-center"
                      >
                        <div className="text-[var(--mausam-text-muted)]">{idx === 0 ? 'Now' : step.time}</div>
                        <div className="text-[var(--mausam-text)] font-semibold">
                          {step.tempC !== null ? `${Math.round(step.tempC)}°` : '—'}
                        </div>
                        <div className="text-[9.5px] text-[var(--mausam-accent)]">
                          {step.precipMm !== null ? `${step.precipMm.toFixed(1)}mm` : '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-[var(--mausam-border)] grid grid-cols-3 gap-1 text-[10.5px] font-mono tabular-nums">
                <div>
                  <span className="text-[var(--mausam-text-muted)] block uppercase">Sunrise</span>
                  <strong className="text-[var(--mausam-text)]">{solarEphemeris.sunriseStr}</strong>
                </div>
                <div className="text-center">
                  <span className="text-[var(--mausam-warning)] block uppercase">Zenith</span>
                  <strong className="text-[var(--mausam-text)]">{solarEphemeris.solarNoonStr}</strong>
                </div>
                <div className="text-right">
                  <span className="text-[var(--mausam-text-muted)] block uppercase">Sunset</span>
                  <strong className="text-[var(--mausam-text)]">{solarEphemeris.sunsetStr}</strong>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onExternalMobileClose?.();
                    onInspectInAnalyze(targetAnalyzeTab);
                  }}
                  className="flex-1 min-h-[42px] px-4 rounded-[10px] bg-[var(--mausam-accent-strong)] hover:bg-[var(--mausam-accent-hover)] text-xs font-semibold text-[var(--mausam-on-accent)] flex items-center justify-center gap-1.5 cursor-pointer m-focus-ring"
                >
                  <span>Analyze</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExternalMobileClose?.();
                    onOpenAskMausam();
                  }}
                  className="min-h-[42px] px-4 rounded-[10px] bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] text-xs font-semibold text-[var(--mausam-text)] hover:bg-[var(--mausam-surface-2)] cursor-pointer m-focus-ring"
                >
                  Brief
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
};
