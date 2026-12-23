import React from 'react';
import { WeatherDataBundle } from '../services/weatherService';
import { LocationRecord } from '../types';
import { LocatingPhase } from '../services/geolocationService';
import { StateWeatherData } from '../components/map/IndiaWeatherMap';
import { MainNavTab } from '../components/layout/MainNavigation';
import { PageHeader, ProvenanceStatus } from '../components/ui/ObservatoryPrimitives';
import { DataAvailability, AvailabilityStatus } from '../components/ui/DataAvailability';
import { formatCoordinatePair } from '../../shared/weatherContract';
import { formatLocationShort } from '../utils/locationFormatter';

import { HomeAtmosphericHero } from '../components/home/HomeAtmosphericHero';
import { HomeHourlyTimeline } from '../components/home/HomeHourlyTimeline';
import { HomeSevenDayForecast } from '../components/home/HomeSevenDayForecast';
import { HomeRadarPreview } from '../components/home/HomeRadarPreview';
import { HomeSevereWeatherStrip } from '../components/home/HomeSevereWeatherStrip';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { useProviderStore } from '../store/providerStore';
import { getProviderStatusVisual } from '../services/providers/providerStatus';
import {
  Activity,
  ArrowRight,
  Calendar,
  CloudLightning,
  Crosshair,
  Database,
  Droplets,
  FileText,
  Gauge,
  MapPin,
  Radio,
  ShieldAlert,
  Sprout,
  SunMedium,
  TrendingUp,
} from 'lucide-react';

interface HomePageProps {
  weatherBundle: WeatherDataBundle;
  selectedLocation: LocationRecord;
  onNavigateToTab: (tab: MainNavTab) => void;
  onSelectLocation: (loc: LocationRecord) => void;
  onStateSelect: (state: StateWeatherData) => void;
  onDetectLocation?: (forceRefresh?: boolean) => Promise<any>;
  isLocating?: boolean;
  locatePhase?: LocatingPhase;
  locationSource?: 'DEVICE_GPS' | 'MANUAL_SEARCH';
  onOpenLocationCenter?: () => void;
}

const SPECIALIST_WORKSPACES: Array<{
  tab: MainNavTab;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
}> = [
  {
    tab: 'radar',
    title: 'Weather Map & Radar',
    desc: 'Interactive atmospheric overlays, radar playback, and point inspection.',
    icon: Radio,
    iconColor: 'text-[#3B82F6]',
  },
  {
    tab: 'forecast',
    title: 'Forecast & Models',
    desc: 'Hourly and 7-day forecast guidance across numerical weather providers.',
    icon: Calendar,
    iconColor: 'text-[#60A5FA]',
  },
  {
    tab: 'warnings',
    title: 'Official Warnings',
    desc: 'Active warning bulletins, CAP alerts, and regional impact advisories.',
    icon: ShieldAlert,
    iconColor: 'text-[#F59E0B]',
  },
  {
    tab: 'aqi',
    title: 'Air Quality',
    desc: 'Live particulate concentrations, AQI exposure status, and health notes.',
    icon: Activity,
    iconColor: 'text-[#F97316]',
  },
  {
    tab: 'cyclone-tracker',
    title: 'Cyclones',
    desc: 'Basin monitoring, tropical disturbance advisories, and storm tracks.',
    icon: CloudLightning,
    iconColor: 'text-[#EF4444]',
  },
  {
    tab: 'agromet',
    title: 'Agromet',
    desc: 'Soil moisture, evapotranspiration, and agricultural spray guidance.',
    icon: Sprout,
    iconColor: 'text-[#93C5FD]',
  },
  {
    tab: 'climate',
    title: 'Climate Archive',
    desc: 'Provenance-gated historical climate dataset status and documentation.',
    icon: TrendingUp,
    iconColor: 'text-[#A6B0C3]',
  },
  {
    tab: 'reports',
    title: 'Citizen Reports',
    desc: 'Local draft weather observation log with strict verification labeling.',
    icon: FileText,
    iconColor: 'text-[#CBD5E1]',
  },
  {
    tab: 'debug',
    title: 'Data Sources',
    desc: 'Provider health checks, fetch timestamps, and feed diagnostics.',
    icon: Database,
    iconColor: 'text-[#3B82F6]',
  },
];

export const HomePage: React.FC<HomePageProps> = ({
  weatherBundle,
  selectedLocation,
  onNavigateToTab,
  onDetectLocation,
  isLocating = false,
  locatePhase = 'idle',
  locationSource = 'MANUAL_SEARCH',
  onOpenLocationCenter,
}) => {
  const { current, hourly = [], daily = [], alerts = [], lastFetchedAt } = weatherBundle;
  const { providers, systemStatus } = useProviderStore();

  const hasValidCurrentTemp =
    typeof current.temp === 'number' && Number.isFinite(current.temp);

  const headerProvenance: ProvenanceStatus =
    current.observationStatus === 'LOADING'
      ? 'LOADING'
      : !hasValidCurrentTemp
      ? 'UNAVAILABLE'
      : current.dataSource === 'IMD'
      ? 'OBSERVED'
      : current.observationStatus === 'STALE'
      ? 'STALE'
      : 'MODEL_DERIVED';

  const coordDisplay =
    typeof selectedLocation.lat === 'number' &&
    Number.isFinite(selectedLocation.lat) &&
    typeof selectedLocation.lng === 'number' &&
    Number.isFinite(selectedLocation.lng)
      ? formatCoordinatePair(selectedLocation.lat, selectedLocation.lng, 4)
      : undefined;

  const retrievedAtFormatted = lastFetchedAt
    ? new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(lastFetchedAt) + ' IST'
    : null;

  const aqiValue =
    typeof current.aqi === 'number' && Number.isFinite(current.aqi)
      ? current.aqi
      : typeof current.aqiIndex === 'number' && Number.isFinite(current.aqiIndex)
      ? current.aqiIndex
      : null;

  const hasEnvironmentalData =
    aqiValue !== null ||
    (typeof current.aqiPm25 === 'number' && Number.isFinite(current.aqiPm25)) ||
    (typeof current.uvIndex === 'number' && Number.isFinite(current.uvIndex)) ||
    (typeof current.humidity === 'number' && Number.isFinite(current.humidity)) ||
    (typeof current.pressure === 'number' && Number.isFinite(current.pressure));

  const envAvailabilityStatus: AvailabilityStatus = !hasEnvironmentalData
    ? 'unavailable'
    : current.observationStatus === 'STALE'
    ? 'stale'
    : 'live';

  const systemBadgeTone =
    systemStatus === 'LIVE'
      ? 'text-[#93C5FD] bg-[#3B82F6]/12 border-[#3B82F6]/35'
      : systemStatus === 'PARTIAL'
      ? 'text-[#FCD34D] bg-[#F59E0B]/12 border-[#F59E0B]/35'
      : 'text-[#FCA5A5] bg-[#EF4444]/12 border-[#EF4444]/35';

  const systemBadgeLabel =
    systemStatus === 'LIVE'
      ? 'Feeds Connected'
      : systemStatus === 'PARTIAL'
      ? 'Partial Feed Availability'
      : 'Feeds Unavailable';

  return (
    <div id="mausam-home-view" className="w-full min-w-0 pb-14 flex flex-col gap-5 sm:gap-6">
      {/* 01. Selected Location & Header */}
      <PageHeader
        eyebrow={`MAUSAM OPERATIONAL OVERVIEW · ${locationSource === 'DEVICE_GPS' ? 'DEVICE GPS' : 'SELECTED LOCATION'}`}
        title={formatLocationShort(selectedLocation)}
        description="Current conditions, active warnings, live radar, forecast progression, and source availability for the selected location."
        coordinates={coordDisplay}
        status={headerProvenance}
        source={current.source || 'Open-Meteo Surface Analysis'}
        updatedAt={current.lastUpdated || null}
        retrievedAt={retrievedAtFormatted}
        actions={
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {onDetectLocation && (
              <button
                type="button"
                onClick={() => onDetectLocation(true)}
                disabled={isLocating}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] border border-[var(--m-border-strong)] text-xs font-semibold text-[var(--m-text-primary)] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 m-focus-ring"
              >
                <Crosshair className={`w-3.5 h-3.5 text-[var(--m-accent)] shrink-0 ${isLocating ? 'animate-spin' : ''}`} />
                <span>{isLocating ? 'Locating…' : 'Use GPS'}</span>
              </button>
            )}
            {onOpenLocationCenter && (
              <button
                type="button"
                onClick={onOpenLocationCenter}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[var(--m-accent)] hover:opacity-95 text-xs font-semibold text-[var(--m-on-accent)] transition-opacity cursor-pointer whitespace-nowrap shrink-0 m-focus-ring"
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>Change Location</span>
              </button>
            )}
          </div>
        }
      />

      {/* 02. Official Warnings */}
      <HomeSevereWeatherStrip
        alerts={alerts}
        selectedLocation={selectedLocation}
        lastUpdated={current.lastUpdated}
        onNavigateToWarnings={() => onNavigateToTab('warnings')}
      />

      {/* 03. Current Conditions */}
      <HomeAtmosphericHero
        weather={current}
        location={selectedLocation}
        hourly={hourly}
        lastUpdated={current.lastUpdated}
        onExploreMap={() => onNavigateToTab('radar')}
        onExploreWeather={() => onNavigateToTab('weather')}
        onExploreForecast={() => onNavigateToTab('forecast')}
        onDetectLocation={onDetectLocation}
        isLocating={isLocating}
        locatePhase={locatePhase}
      />

      {/* 04. Live Atmospheric Map / Radar */}
      <ErrorBoundary fallbackTitle="Live Radar Preview">
        <HomeRadarPreview
          location={selectedLocation}
          onNavigateToRadar={() => onNavigateToTab('radar')}
        />
      </ErrorBoundary>

      {/* 05. Hourly & 7-Day Forecast */}
      <div className="flex flex-col gap-5">
        <HomeHourlyTimeline
          hourly={hourly}
          onNavigateToHourly={() => onNavigateToTab('weather')}
        />
        <HomeSevenDayForecast
          daily={daily}
          onNavigateToForecast={() => onNavigateToTab('forecast')}
        />
      </div>

      {/* 06. Environmental Conditions (Live Only) */}
      <section className="mausam-surface p-4 sm:p-5 flex flex-col gap-4" aria-labelledby="home-env-heading">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="mausam-eyebrow">Environmental Conditions</span>
            <h2 id="home-env-heading" className="text-base sm:text-lg font-bold text-[var(--m-text-primary)] tracking-tight mt-0.5">
              Air Quality, UV &amp; Surface Moisture
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToTab('aqi')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--m-accent)] hover:underline cursor-pointer self-start sm:self-auto m-focus-ring"
          >
            <span>Open Air Quality</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <DataAvailability
          title={aqiValue !== null ? `AQI ${aqiValue} (${current.aqiStatus})` : 'Environmental Telemetry'}
          status={envAvailabilityStatus}
          source={current.source || 'Open-Meteo Air Quality & Surface Feed'}
          observedAt={current.lastUpdated || retrievedAtFormatted || undefined}
          description={
            aqiValue !== null
              ? 'Values below reflect the latest provider response for the selected location.'
              : 'Live air-quality index is unavailable for this request; metrics with valid readings appear below.'
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
          <div className="rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-2)] p-3.5">
            <div className="flex items-center gap-1.5 font-sans text-[11px] text-[var(--m-text-muted)]">
              <Activity className="w-3.5 h-3.5 text-[#F97316]" />
              <span>AQI / PM2.5</span>
            </div>
            <div className="text-lg font-bold text-[var(--m-text-primary)] mt-1">
              {aqiValue !== null ? aqiValue : '—'}
            </div>
            <div className="text-[11px] text-[var(--m-text-secondary)] mt-0.5">
              {typeof current.aqiPm25 === 'number' && Number.isFinite(current.aqiPm25)
                ? `PM2.5: ${current.aqiPm25} µg/m³`
                : 'PM2.5 unavailable'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-2)] p-3.5">
            <div className="flex items-center gap-1.5 font-sans text-[11px] text-[var(--m-text-muted)]">
              <SunMedium className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>UV Index</span>
            </div>
            <div className="text-lg font-bold text-[var(--m-text-primary)] mt-1">
              {typeof current.uvIndex === 'number' && Number.isFinite(current.uvIndex)
                ? current.uvIndex
                : '—'}
            </div>
            <div className="text-[11px] text-[var(--m-text-secondary)] mt-0.5">
              {typeof current.uvIndex === 'number' && Number.isFinite(current.uvIndex)
                ? 'Current / peak exposure'
                : 'UV unavailable'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-2)] p-3.5">
            <div className="flex items-center gap-1.5 font-sans text-[11px] text-[var(--m-text-muted)]">
              <Droplets className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>Relative Humidity</span>
            </div>
            <div className="text-lg font-bold text-[var(--m-text-primary)] mt-1">
              {typeof current.humidity === 'number' && Number.isFinite(current.humidity)
                ? `${current.humidity}%`
                : '—'}
            </div>
            <div className="text-[11px] text-[var(--m-text-secondary)] mt-0.5">
              {typeof current.dewPoint === 'number' && Number.isFinite(current.dewPoint)
                ? `Dew point: ${current.dewPoint}°C`
                : 'Dew point unavailable'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-2)] p-3.5">
            <div className="flex items-center gap-1.5 font-sans text-[11px] text-[var(--m-text-muted)]">
              <Gauge className="w-3.5 h-3.5 text-[#60A5FA]" />
              <span>Surface Pressure</span>
            </div>
            <div className="text-lg font-bold text-[var(--m-text-primary)] mt-1">
              {typeof current.pressure === 'number' && Number.isFinite(current.pressure)
                ? `${current.pressure} hPa`
                : '—'}
            </div>
            <div className="text-[11px] text-[var(--m-text-secondary)] mt-0.5">
              {current.pressureTendency || 'Tendency unavailable'}
            </div>
          </div>
        </div>
      </section>

      {/* 07. Specialist Workspaces & Feed Diagnostics */}
      <section className="flex flex-col gap-3.5" aria-labelledby="home-workspaces-heading">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="mausam-eyebrow">Specialist Workspaces</span>
            <h2 id="home-workspaces-heading" className="text-base sm:text-lg font-bold text-[var(--m-text-primary)] tracking-tight mt-0.5">
              Focused Analysis Modules
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {SPECIALIST_WORKSPACES.map((tool) => {
            const ToolIcon = tool.icon;
            return (
              <button
                key={tool.tab}
                type="button"
                onClick={() => onNavigateToTab(tool.tab)}
                className="mausam-surface hover:border-[var(--m-accent)] transition-colors p-4 text-left flex items-start gap-3 group cursor-pointer m-focus-ring"
              >
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-[var(--m-surface-2)] border border-[var(--m-border)] ${tool.iconColor}`}>
                  <ToolIcon className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--m-text-primary)] group-hover:text-[var(--m-accent)] transition-colors">
                      {tool.title}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-[var(--m-text-muted)] group-hover:text-[var(--m-accent)] transition-colors shrink-0" />
                  </div>
                  <p className="text-xs text-[var(--m-text-secondary)] mt-1 leading-snug">{tool.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Compact Live Provider Provenance Strip */}
      <section className="mausam-surface px-4 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold border ${systemBadgeTone}`}>
            {systemBadgeLabel}
          </span>
          <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono text-[var(--m-text-muted)]">
            {(['WEATHER', 'RADAR', 'AQI', 'NWP', 'SACHET', 'IMD'] as const).map((pid) => {
              const st = providers[pid];
              const vis = getProviderStatusVisual(st.status);
              return (
                <span key={pid} className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--m-surface-2)] border border-[var(--m-border)]">
                  <span className={`w-1.5 h-1.5 rounded-full ${vis.dotClass}`} />
                  <span className="text-[var(--m-text-primary)] font-semibold">{pid}</span>
                  <span className="text-[var(--m-text-secondary)]">{vis.label}</span>
                </span>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateToTab('debug')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--m-accent)] hover:underline shrink-0 cursor-pointer self-start md:self-auto m-focus-ring"
        >
          <Database className="w-3.5 h-3.5" />
          <span>Data Sources &amp; Diagnostics</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </section>
    </div>
  );
};
