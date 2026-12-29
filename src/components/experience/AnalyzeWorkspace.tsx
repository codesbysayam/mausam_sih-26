// ====================================================================
// MAUSAM Analyze Workspace (Editorial Atmospheric Workstation)
// Serves the editorial overview (/) and every scientific meteorological
// route on the warm paper default canvas (or user-selected theme).
// ====================================================================

import React from 'react';
import type { LocationRecord } from '../../types';
import type { WeatherDataBundle } from '../../services/weatherService';
import type { LocatingPhase, GeolocationServiceError, NearestStationResult } from '../../services/geolocationService';
import type { StateWeatherData } from '../map/IndiaWeatherMap';
import { MainNavTab } from '../layout/MainNavigation';
import { PageContainer } from '../layout/PageContainer';
import { SkeletonPage } from '../common/Skeletons';
import { HomePage } from '../../pages/Home';
import { WeatherPage } from '../../pages/Weather';
import { NotFoundPage } from '../../pages/NotFoundPage';
import { useExperience, AnalyzeOrFooterView } from '../../context/ExperienceContext';
import { useProviderStore } from '../../store/providerStore';
import { getProviderStatusVisual } from '../../services/providers/providerStatus';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { CloudRain, Droplets, Globe, Menu, Thermometer, Wind } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MOTION_SPRING } from '../../motion';
import { RouteTransition } from '../motion';
import {
  formatFiniteNumber,
  isFiniteNumber,
  resolveBundleProvenance,
} from '../../utils/atmosphericEvolution';

const ForecastPage = lazyWithRetry(() => import('../../pages/Forecast'), 'ForecastPage');
const RadarPage = lazyWithRetry(() => import('../../pages/Radar'), 'RadarPage');
const AirQualityPage = lazyWithRetry(() => import('../../pages/AirQuality'), 'AirQualityPage');
const AlertsPage = lazyWithRetry(() => import('../../pages/Alerts'), 'AlertsPage');
const AgrometPage = lazyWithRetry(() => import('../../pages/Agromet'), 'AgrometPage');
const ReportsPage = lazyWithRetry(() => import('../../pages/Reports'), 'ReportsPage');
const PrivacyPolicy = lazyWithRetry(() => import('../../pages/PrivacyPolicy'), 'PrivacyPolicy');
const OpenDataApi = lazyWithRetry(() => import('../../pages/OpenDataApi'), 'OpenDataApi');
const TermsOfObservation = lazyWithRetry(() => import('../../pages/TermsOfObservation'), 'TermsOfObservation');
const ApiDebugPage = lazyWithRetry(() => import('../../pages/ApiDebug'), 'ApiDebugPage');
const DocsPage = lazyWithRetry(() => import('../../pages/DocsPage'), 'DocsPage');
const CycloneTrackerPage = lazyWithRetry(() => import('../../pages/CycloneTracker'), 'CycloneTrackerPage');
const ClimateAnomaliesPage = lazyWithRetry(() => import('../../pages/ClimateAnomalies'), 'ClimateAnomaliesPage');

const ANALYZE_TABS: Array<{ id: MainNavTab; label: string }> = [
  { id: 'home', label: 'Overview' },
  { id: 'weather', label: 'Weather Detail' },
  { id: 'radar', label: 'Weather Map' },
  { id: 'forecast', label: 'Forecast' },
  { id: 'warnings', label: 'Warnings' },
  { id: 'aqi', label: 'Air Quality' },
  { id: 'cyclone-tracker', label: 'Cyclones' },
  { id: 'agromet', label: 'Agromet' },
  { id: 'climate', label: 'Climate' },
  { id: 'reports', label: 'Reports' },
  { id: 'debug', label: 'Data Sources' },
];

interface ContextMetricDef {
  id: string;
  label: string;
  value: number | null | undefined;
  unit: string;
  digits: number;
  detail: string;
  Icon: React.FC<{ className?: string; 'aria-hidden'?: boolean }>;
}

const CurrentAtmosphericContextStrip: React.FC<{
  weatherBundle: WeatherDataBundle;
  selectedLocation: LocationRecord;
  isLoadingWeather: boolean;
}> = ({ weatherBundle, selectedLocation, isLoadingWeather }) => {
  const cur = weatherBundle.current;
  const prov = resolveBundleProvenance(weatherBundle, selectedLocation.timezone, {
    isLoadingOverride: isLoadingWeather,
  });

  const windDir =
    typeof cur.windDirection === 'string' && cur.windDirection.trim() !== '' && cur.windDirection.trim() !== '—'
      ? cur.windDirection.trim()
      : null;

  const metrics: ContextMetricDef[] = [
    {
      id: 'temp',
      label: 'Air Temperature',
      value: cur.temp,
      unit: '°C',
      digits: 1,
      detail: prov.isUnavailable ? 'Source unavailable' : '2m surface reading',
      Icon: Thermometer,
    },
    {
      id: 'humidity',
      label: 'Relative Humidity',
      value: cur.humidity,
      unit: '%',
      digits: 0,
      detail: prov.isUnavailable ? 'Source unavailable' : 'Relative moisture',
      Icon: Droplets,
    },
    {
      id: 'wind',
      label: '10m Wind',
      value: cur.windSpeed,
      unit: 'km/h',
      digits: 0,
      detail: windDir ? `Direction: ${windDir}` : 'Direction unavailable',
      Icon: Wind,
    },
    {
      id: 'precip',
      label: 'Precipitation',
      value: cur.precipitation,
      unit: 'mm',
      digits: 1,
      detail: prov.isUnavailable ? 'Source unavailable' : 'Current accumulation',
      Icon: CloudRain,
    },
  ];

  const badgeTone = prov.isLoading
    ? 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/30'
    : prov.isUnavailable
    ? 'bg-[var(--m-danger-soft)] text-[var(--m-danger)] border-[var(--m-danger)]/35'
    : prov.isStale
    ? 'bg-[var(--m-watch-soft)] text-[var(--m-watch)] border-[var(--m-watch)]/35'
    : 'bg-[var(--m-ok-soft)] text-[var(--m-ok)] border-[var(--m-ok)]/30';

  const timestampNode = prov.isModelData
    ? prov.validLabel
      ? `Valid: ${prov.validLabel}`
      : prov.observedLabel
      ? `Observed: ${prov.observedLabel}`
      : 'Valid time unavailable'
    : prov.observedLabel
    ? `Observed: ${prov.observedLabel}`
    : prov.validLabel
    ? `Valid: ${prov.validLabel}`
    : 'Observation time unavailable';

  return (
    <section
      aria-label="Current Atmospheric Context"
      data-testid="analyze-context-strip"
      className="w-full border-b border-[var(--m-border)] bg-[var(--m-canvas)]"
    >
      <div className="mausam-page py-3 analyze-context-shell">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="mausam-eyebrow text-[var(--m-text-muted)]">
              Current Atmospheric Context
            </span>
            {selectedLocation.city && (
              <span className="text-[11px] font-medium text-[var(--m-text-secondary)] truncate">
                {selectedLocation.city}
                {selectedLocation.state ? `, ${selectedLocation.state}` : ''}
              </span>
            )}
          </div>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold uppercase tracking-wide whitespace-nowrap ${badgeTone}`}
          >
            {prov.statusLabel}
          </span>
        </div>

        <div className="analyze-context-grid">
          {metrics.map(({ id, label, value, unit, digits, detail, Icon }) => {
            const valid = isFiniteNumber(value);
            return (
              <div
                key={id}
                className="min-w-0 rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-1)] px-3 py-2.5 flex flex-col justify-between gap-1"
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-[11px] font-medium text-[var(--m-text-secondary)] truncate">
                    {label}
                  </span>
                  <Icon className="w-3.5 h-3.5 text-[var(--m-accent)] shrink-0" aria-hidden={true} />
                </div>

                {prov.isLoading ? (
                  <div
                    className="h-6 w-20 rounded bg-[var(--m-surface-3)] animate-pulse my-0.5"
                    aria-label={`Loading ${label}`}
                  />
                ) : valid ? (
                  <div className="flex items-baseline gap-1 min-w-0 tabular-nums">
                    <span className="text-lg font-bold tracking-tight text-[var(--m-text-primary)] leading-tight">
                      {formatFiniteNumber(value, digits)}
                    </span>
                    <span className="text-xs font-mono text-[var(--m-text-muted)]">{unit}</span>
                  </div>
                ) : (
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-lg font-bold text-[var(--m-text-muted)] leading-tight">
                      —
                    </span>
                    <span className="text-[11px] font-mono text-[var(--m-text-muted)]">
                      Unavailable
                    </span>
                  </div>
                )}

                <span className="text-[11px] text-[var(--m-text-muted)] leading-snug break-words">
                  {valid ? detail : 'Not reported by source'}
                </span>
              </div>
            );
          })}
        </div>

        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[var(--m-text-muted)] break-words">
          <span>Source: {prov.sourceLabel}</span>
          <span>{timestampNode}</span>
          {prov.fetchedLabel && <span>Retrieved: {prov.fetchedLabel}</span>}
          {prov.isStale && (
            <span className="text-[var(--m-watch)] font-semibold">
              Cached reading — awaiting fresh update
            </span>
          )}
        </p>
      </div>
    </section>
  );
};

interface AnalyzeWorkspaceProps {
  activeTab: AnalyzeOrFooterView;
  onNavigateTab: (tab: AnalyzeOrFooterView) => void;
  weatherBundle: WeatherDataBundle;
  selectedLocation: LocationRecord;
  isLoadingWeather: boolean;
  onRefreshWeather: () => void;
  onSelectLocation: (loc: LocationRecord) => void;
  onStateSelect: (state: StateWeatherData) => void;
  onDetectLocation: (forceRefresh?: boolean) => Promise<any>;
  isLocating: boolean;
  locatePhase: LocatingPhase;
  locateError: GeolocationServiceError | null;
  locationSource: 'DEVICE_GPS' | 'MANUAL_SEARCH';
  accuracyMeters: number | null;
  nearestStationInfo: NearestStationResult | null;
  onOpenLocationCenter: () => void;
  onOpenPrivacyModal: () => void;
  onOpenMobileMenu?: () => void;
}

export const AnalyzeWorkspace: React.FC<AnalyzeWorkspaceProps> = ({
  activeTab,
  onNavigateTab,
  weatherBundle,
  selectedLocation,
  isLoadingWeather,
  onRefreshWeather,
  onSelectLocation,
  onStateSelect,
  onDetectLocation,
  isLocating,
  locatePhase,
  locateError,
  locationSource,
  accuracyMeters,
  nearestStationInfo,
  onOpenLocationCenter,
  onOpenPrivacyModal,
  onOpenMobileMenu,
}) => {
  const { setMode } = useExperience();
  const { providers } = useProviderStore();
  const effectiveTab: AnalyzeOrFooterView = activeTab;
  const activeTabLabel =
    ANALYZE_TABS.find((t) => t.id === effectiveTab)?.label || 'Overview';

  return (
    <div
      id="mausam-analyze-workspace"
      className="pb-12 min-h-screen w-full bg-[var(--m-canvas)] text-[var(--m-text-primary)]"
    >
      {/* Editorial Domain Navigation Strip */}
      <div className="relative z-20 w-full bg-[var(--m-surface-1)] border-b border-[var(--m-border)]">
        <div className="mausam-page min-h-[48px] py-2 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label={`Open sections menu (Current: ${activeTabLabel})`}
              className="md:hidden shrink-0 min-h-[44px] px-3 rounded-xl border border-[var(--m-border-strong)] bg-[var(--m-surface-2)] text-xs font-semibold text-[var(--m-text-primary)] inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap"
            >
              <Menu className="w-4 h-4 text-[var(--m-accent)]" />
              <span>{activeTabLabel}</span>
            </button>
          )}
          <nav
            aria-label="Primary Meteorological Sections"
            className="flex items-center flex-nowrap md:flex-wrap gap-1 min-w-0 flex-1 overflow-x-auto md:overflow-visible overscroll-x-contain pb-0.5 md:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {ANALYZE_TABS.map((t) => {
              const isActive = effectiveTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onNavigateTab(t.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative px-3 min-h-[40px] md:min-h-[36px] rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0 m-focus-ring ${
                    isActive
                      ? 'bg-[var(--m-surface-2)] text-[var(--m-text-primary)] font-semibold'
                      : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)]/60'
                  }`}
                >
                  {t.label}
                  {isActive && (
                    <motion.span
                      layoutId="mausam-analyze-tab-indicator"
                      transition={MOTION_SPRING.INDICATOR}
                      aria-hidden="true"
                      className="absolute left-3 right-3 -bottom-1 h-[2px] bg-[var(--m-accent)] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Compact Provider Status & Spatial Map Trigger */}
          <div className="hidden sm:flex items-center flex-wrap gap-2.5 min-w-0 max-w-full ml-auto lg:pl-3 lg:border-l lg:border-[var(--m-border)]">
            <button
              type="button"
              onClick={() => onNavigateTab('debug')}
              className="flex items-center flex-wrap gap-2 text-[11px] font-mono text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] transition-colors cursor-pointer min-w-0"
              title="Inspect live provider status and telemetry provenance"
            >
              {(['WEATHER', 'RADAR', 'SACHET'] as const).map((pid) => {
                const vis = getProviderStatusVisual(providers[pid].status);
                const statusColor =
                  vis.tone === 'live'
                    ? 'text-[var(--m-ok)]'
                    : vis.tone === 'stale' || vis.tone === 'unavailable'
                    ? 'text-[var(--m-watch)]'
                    : vis.tone === 'error'
                    ? 'text-[var(--m-danger)]'
                    : 'text-[var(--m-accent)]';
                return (
                  <span key={pid} className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span>{pid}:</span>
                    <span className={`font-semibold ${statusColor}`}>{vis.label}</span>
                  </span>
                );
              })}
            </button>

            <button
              type="button"
              onClick={() => setMode('explore')}
              className="px-2.5 min-h-[34px] rounded-lg border border-[var(--m-border-strong)] bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] text-xs font-semibold text-[var(--m-text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 m-focus-ring transition-colors"
            >
              <Globe className="w-3.5 h-3.5 text-[var(--m-accent)] shrink-0" />
              <span>3D Map</span>
            </button>
          </div>
        </div>
      </div>

      {/* Compact Current Atmospheric Context Strip */}
      <CurrentAtmosphericContextStrip
        weatherBundle={weatherBundle}
        selectedLocation={selectedLocation}
        isLoadingWeather={isLoadingWeather}
      />

      {/* Active Route View (Route-Isolated ErrorBoundary + Seamless RouteTransition) */}
      <PageContainer id="mausam-main-page-container" fluid={effectiveTab === 'radar'}>
        <AnimatePresence mode="wait" initial={false}>
          <RouteTransition
            key={`analyze-page-${effectiveTab}`}
            routeKey={`analyze-${effectiveTab}`}
            preserveSpatialCanvas={
              effectiveTab === 'radar' ||
              effectiveTab === 'cyclone-tracker' ||
              effectiveTab === 'warnings'
            }
            showAccentSweep={true}
            className="w-full"
          >
        <ErrorBoundary
          key={`analyze-route-${effectiveTab}`}
          scope="workspace"
          fallbackTitle={
            ANALYZE_TABS.find((t) => t.id === effectiveTab)?.label || 'Meteorological View'
          }
          onNavigateHome={() => onNavigateTab('home')}
        >
        {effectiveTab === 'home' && (
          <HomePage
            weatherBundle={weatherBundle}
            selectedLocation={selectedLocation}
            onNavigateToTab={(tab) => onNavigateTab(tab)}
            onSelectLocation={onSelectLocation}
            onStateSelect={onStateSelect}
            onDetectLocation={onDetectLocation}
            isLocating={isLocating}
            locatePhase={locatePhase}
            locationSource={locationSource}
            onOpenLocationCenter={onOpenLocationCenter}
          />
        )}

        {effectiveTab === 'weather' && (
          <WeatherPage
            weatherBundle={weatherBundle}
            selectedLocation={selectedLocation}
            onRefresh={onRefreshWeather}
            onSelectLocation={onSelectLocation}
            onChangeLocationClick={onOpenLocationCenter}
            onNavigateToTab={(tab) => onNavigateTab(tab as AnalyzeOrFooterView)}
            onDetectLocation={onDetectLocation}
            isLocating={isLocating}
            locatePhase={locatePhase}
            locateError={locateError}
            locationSource={locationSource}
            accuracyMeters={accuracyMeters}
            nearestStationInfo={nearestStationInfo}
            onOpenLocationCenter={onOpenLocationCenter}
            onOpenPrivacyModal={onOpenPrivacyModal}
          />
        )}

        <React.Suspense fallback={<SkeletonPage />}>
          {effectiveTab === 'forecast' && (
            <ForecastPage
              weatherBundle={weatherBundle}
              selectedLocation={selectedLocation}
              onRefresh={onRefreshWeather}
              onSelectLocation={onSelectLocation}
              onNavigateToTab={(tab) => onNavigateTab(tab as AnalyzeOrFooterView)}
              isLoadingWeather={isLoadingWeather}
              onDetectLocation={onDetectLocation}
              isLocating={isLocating}
              locatePhase={locatePhase}
              locationSource={locationSource}
              onOpenLocationCenter={onOpenLocationCenter}
            />
          )}

          {effectiveTab === 'warnings' && (
            <AlertsPage
              weatherBundle={weatherBundle}
              selectedLocation={selectedLocation}
            />
          )}

          {effectiveTab === 'radar' && (
            <RadarPage
              selectedLocation={selectedLocation}
              onDetectLocation={onDetectLocation}
              isLocating={isLocating}
              locatePhase={locatePhase}
              locationSource={locationSource}
              onOpenLocationCenter={onOpenLocationCenter}
            />
          )}

          {effectiveTab === 'cyclone-tracker' && <CycloneTrackerPage />}

          {effectiveTab === 'climate' && (
            <ClimateAnomaliesPage selectedLocation={selectedLocation} />
          )}

          {effectiveTab === 'aqi' && (
            <AirQualityPage
              weatherBundle={weatherBundle}
              selectedLocation={selectedLocation}
              onSelectLocation={onSelectLocation}
              onStateSelect={onStateSelect}
              onDetectLocation={onDetectLocation}
              isLocating={isLocating}
              locatePhase={locatePhase}
              locationSource={locationSource}
              onOpenLocationCenter={onOpenLocationCenter}
            />
          )}

          {effectiveTab === 'agromet' && (
            <AgrometPage
              weatherBundle={weatherBundle}
              selectedLocation={selectedLocation}
              onNavigateToTab={(tab) => onNavigateTab(tab as AnalyzeOrFooterView)}
              onDetectLocation={onDetectLocation}
              isLocating={isLocating}
              locatePhase={locatePhase}
              locationSource={locationSource}
              onOpenLocationCenter={onOpenLocationCenter}
            />
          )}

          {effectiveTab === 'reports' && (
            <ReportsPage weatherBundle={weatherBundle} selectedLocation={selectedLocation} />
          )}

          {effectiveTab === 'privacy' && (
            <PrivacyPolicy onNavigateHome={() => onNavigateTab('home')} />
          )}

          {effectiveTab === 'api' && (
            <OpenDataApi onNavigateHome={() => onNavigateTab('home')} />
          )}

          {effectiveTab === 'terms' && (
            <TermsOfObservation onNavigateHome={() => onNavigateTab('home')} />
          )}

          {effectiveTab === 'docs' && (
            <DocsPage onNavigateHome={() => onNavigateTab('home')} />
          )}

          {effectiveTab === 'debug' && <ApiDebugPage />}

          {effectiveTab === 'not-found' && (
            <NotFoundPage
              onNavigateHome={() => onNavigateTab('home')}
              onNavigateTab={(tab) => onNavigateTab(tab)}
            />
          )}
        </React.Suspense>
        </ErrorBoundary>
          </RouteTransition>
        </AnimatePresence>
      </PageContainer>
    </div>
  );
};
