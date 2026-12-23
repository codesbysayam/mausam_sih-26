import React, { useState, useMemo } from 'react';
import { scrollElementIntoView } from '../../utils/scrollBehavior';
import { CurrentWeather, HourlyForecastItem, LocationRecord } from '../../types';
import { LocatingPhase } from '../../services/geolocationService';
import { getWeatherVisualConfig } from '../../utils/weatherIcons';
import {
  ArrowRight,
  Droplets,
  Wind,
  Gauge,
  CloudRain,
  Eye,
  Thermometer,
  Crosshair,
  Loader2,
  AlertCircle,
  ChevronDown,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnimatePresence, motion } from 'motion/react';
import { DataPanel, SourceStatus, ProvenanceStatus } from '../ui/ObservatoryPrimitives';
import { DataAvailability } from '../ui/DataAvailability';
import { MetricValue } from '../common/MetricValue';
import { getMetricStatus } from '../../types/dataProvenance';
import { formatLocationTitle } from '../../utils/locationFormatter';
import {
  AmbientBackground,
  AnimatedCounter,
  HumidityRingGauge,
  MagneticButton,
  MAUSAM_MOTION,
  MausamAccentRule,
  MausamMaskHeadline,
  MausamReveal,
  WeatherTransition,
  WindCompassNeedle,
  useMausamMotion,
} from '../../motion';
import { ContourBackground, FocusFrame } from '../motion';

const LazyAtmosphericOrbitalCanvas = React.lazy(
  () => import('../motion/AtmosphericOrbitalCanvas')
);

interface HomeAtmosphericHeroProps {
  weather: CurrentWeather;
  location: LocationRecord;
  hourly?: HourlyForecastItem[];
  onExploreWeather?: () => void;
  onExploreForecast?: () => void;
  onExploreMap?: () => void;
  lastUpdated?: string;
  onDetectLocation?: (forceRefresh?: boolean) => Promise<any>;
  isLocating?: boolean;
  locatePhase?: LocatingPhase;
}

export const HomeAtmosphericHero: React.FC<HomeAtmosphericHeroProps> = ({
  weather,
  location,
  hourly = [],
  onExploreWeather,
  onExploreForecast,
  onExploreMap,
  lastUpdated,
  onDetectLocation,
  isLocating = false,
  locatePhase = 'idle',
}) => {
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isPrecipExpanded, setIsPrecipExpanded] = useState(false);
  const { allowThreeJsAmbient, reducedMotion } = useMausamMotion();

  const precipTrendData = useMemo(() => {
    return hourly
      .slice(0, 12)
      .map((item) => {
        const rawProb =
          typeof item.rainProb === 'number' && Number.isFinite(item.rainProb)
            ? item.rainProb
            : typeof item.precipitationProbability === 'number' &&
              Number.isFinite(item.precipitationProbability)
            ? item.precipitationProbability
            : null;
        if (rawProb === null) return null;
        const rawRain =
          typeof item.precipitation === 'number' && Number.isFinite(item.precipitation)
            ? item.precipitation
            : typeof item.qpf === 'number' && Number.isFinite(item.qpf)
            ? item.qpf
            : null;
        return {
          time: item.time,
          probability: Math.max(0, Math.min(100, Math.round(rawProb))),
          rainMm: rawRain !== null ? Number(rawRain.toFixed(1)) : null,
        };
      })
      .filter((point): point is { time: string; probability: number; rainMm: number | null } => point !== null);
  }, [hourly]);

  const peakPrecipProbability = useMemo(() => {
    if (precipTrendData.length === 0) return null;
    return Math.max(...precipTrendData.map((d) => d.probability));
  }, [precipTrendData]);

  const handleToggleExpand = () => {
    setIsPrecipExpanded((prev) => !prev);
  };

  const handleDetectLocation = async () => {
    setLocationError(null);
    if (!onDetectLocation) return;
    try {
      if (typeof window !== 'undefined' && (window as any).MausamAnalytics?.trackCurrentLocationUsed) {
        (window as any).MausamAnalytics.trackCurrentLocationUsed('HERO_PRIMARY_CTA');
      }
      await onDetectLocation(true);
      const target = document.getElementById('current-weather-section') || document.getElementById('telemetry-snapshot');
      if (target) {
        scrollElementIntoView(target);
      }
    } catch (err: any) {
      setLocationError(err?.message || 'Location permission denied. Please select city manually.');
    }
  };

  const visualConfig = getWeatherVisualConfig(weather.condition, weather.isDay, weather.conditionKey);
  const ConditionIcon = visualConfig.icon;

  const isOfficialImd = weather.dataSource === 'IMD';
  const sourceBannerLabel =
    weather.observationSource ||
    (isOfficialImd ? 'IMD Ground Station Telemetry' : 'Open-Meteo Numerical Model Feed');
  const shortSourceLabel = isOfficialImd ? 'IMD Station' : weather.dataSource || 'Open-Meteo';

  const isLoading = weather.observationStatus === 'LOADING';
  const isStale = weather.observationStatus === 'STALE';

  const hasTemp = typeof weather.temp === 'number' && Number.isFinite(weather.temp);
  const currentTemp = hasTemp ? Math.round(weather.temp as number) : null;
  const feelsLike =
    typeof weather.feelsLike === 'number' && Number.isFinite(weather.feelsLike)
      ? Math.round(weather.feelsLike)
      : null;
  const humidity =
    typeof weather.humidity === 'number' && Number.isFinite(weather.humidity)
      ? Math.round(weather.humidity)
      : null;
  const windSpeed =
    typeof weather.windSpeed === 'number' && Number.isFinite(weather.windSpeed)
      ? Math.round(weather.windSpeed)
      : null;
  const windDir = weather.windDirection || '';
  const pressure =
    typeof weather.pressure === 'number' && Number.isFinite(weather.pressure)
      ? Math.round(weather.pressure)
      : null;
  const precipVal =
    typeof weather.precipitation === 'number' && Number.isFinite(weather.precipitation)
      ? weather.precipitation
      : typeof weather.precipitationMm === 'number' && Number.isFinite(weather.precipitationMm)
      ? weather.precipitationMm
      : typeof weather.rainfall === 'number' && Number.isFinite(weather.rainfall)
      ? weather.rainfall
      : null;
  const visKm =
    typeof weather.visibilityKm === 'number' && Number.isFinite(weather.visibilityKm)
      ? Number(weather.visibilityKm.toFixed(1))
      : typeof weather.visibility === 'number' && Number.isFinite(weather.visibility)
      ? Number((weather.visibility / 1000).toFixed(1))
      : null;

  const obsTime = weather.observedAt || weather.validAt || lastUpdated || weather.lastUpdated || null;

  const provenanceStatus: ProvenanceStatus = isLoading
    ? 'LOADING'
    : !hasTemp
    ? 'UNAVAILABLE'
    : isOfficialImd
    ? 'OBSERVED'
    : isStale
    ? 'STALE'
    : 'MODEL_DERIVED';

  const nearestObs =
    location.weatherStation ||
    (location.city?.toLowerCase().includes('chandaka')
      ? 'Bhubaneswar Observatory'
      : `${location.city || location.name} Grid Point`);

  const dewPoint =
    typeof weather.dewPoint === 'number' && Number.isFinite(weather.dewPoint)
      ? `${Math.round(weather.dewPoint)}°C`
      : null;

  const metrics = [
    {
      label: 'FEELS LIKE',
      raw: feelsLike,
      unit: '°C',
      sub:
        currentTemp !== null && feelsLike !== null
          ? currentTemp === feelsLike
            ? 'Identical to ambient'
            : `${feelsLike > currentTemp ? '+' : ''}${feelsLike - currentTemp}°C apparent delta`
          : 'Apparent temperature',
      icon: Thermometer,
      colorVar: 'var(--weather-hot)',
    },
    {
      label: 'HUMIDITY',
      raw: humidity,
      unit: '%',
      sub: dewPoint ? `Dew point ${dewPoint}` : 'Relative moisture',
      icon: Droplets,
      colorVar: 'var(--weather-rain)',
    },
    {
      label: 'WIND',
      raw: windSpeed,
      unit: 'km/h',
      sub: windDir && windDir !== '—' ? `${windDir} surface flow` : 'Surface vector',
      icon: Wind,
      colorVar: 'var(--weather-wind)',
    },
    {
      label: 'PRESSURE',
      raw: pressure,
      unit: 'hPa',
      sub:
        pressure !== null
          ? pressure >= 1013
            ? 'High pressure regime'
            : 'Barometric normal'
          : 'Mean sea level',
      icon: Gauge,
      colorVar: 'var(--m-accent)',
    },
    {
      label: 'RAINFALL',
      raw: precipVal !== null ? Number(precipVal.toFixed(1)) : null,
      unit: 'mm',
      sub:
        typeof weather.precipitationProbability === 'number' && Number.isFinite(weather.precipitationProbability)
          ? `${Math.round(weather.precipitationProbability)}% probability`
          : 'Hourly accumulation',
      icon: CloudRain,
      colorVar: 'var(--weather-rain)',
    },
    {
      label: 'VISIBILITY',
      raw: visKm,
      unit: 'km',
      sub: 'Horizontal atmospheric range',
      icon: Eye,
      colorVar: 'var(--m-info)',
    },
  ];

  const verifiedConditionLabel =
    !hasTemp
      ? isLoading
        ? 'Synchronizing atmospheric feed…'
        : 'Current condition not reported by source'
      : weather.condition && weather.condition !== '—'
      ? weather.condition
      : 'Condition not reported by source';

  return (
    <DataPanel
      id="current-conditions-hero"
      className={`relative overflow-hidden p-4 sm:p-6 transition-colors cursor-pointer ${
        isPrecipExpanded ? 'border-[#3B82F6]/45' : 'hover:border-[var(--m-border-strong)]'
      }`}
      onClick={handleToggleExpand}
    >
      <AmbientBackground condition={weather.condition} isDay={weather.isDay !== false} />
      <ContourBackground variant="hero" />

      {allowThreeJsAmbient && !reducedMotion && (
        <React.Suspense fallback={null}>
          <div
            aria-hidden="true"
            className="hidden xl:block pointer-events-none absolute -right-6 -top-8 w-44 h-44 opacity-55 z-0"
          >
            <LazyAtmosphericOrbitalCanvas className="w-full h-full" />
          </div>
        </React.Suspense>
      )}

      <div className="relative z-10">
      {/* Header bar with authentic provenance */}
      <MausamReveal
        immediate
        direction="down"
        distance={10}
        delay={0.02}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3"
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--m-accent)]">
            Today&apos;s Atmosphere
          </span>
          <span className="text-[var(--m-text-muted)]">·</span>
          <span className="text-xs text-[var(--m-text-secondary)]">{sourceBannerLabel}</span>
        </div>

        <SourceStatus status={provenanceStatus} source={shortSourceLabel} updatedAt={obsTime} />
      </MausamReveal>

      <MausamAccentRule delay={0.08} className="mb-5" />

      {/* Main hero presentation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left 5 Cols: Masked Location Heading, Primary Condition, Temp & Actions */}
        <div className="lg:col-span-5 flex flex-col justify-center border-b lg:border-b-0 lg:border-r border-[var(--m-border)] pb-5 lg:pb-0 lg:pr-6">
          <MausamMaskHeadline
            key={location.id}
            as="h2"
            text={formatLocationTitle(location)}
            delay={0.06}
            className="text-xl sm:text-2xl font-bold text-[var(--m-text-primary)] tracking-[-0.025em] leading-tight mb-3.5"
            style={{ fontFamily: 'var(--font-display)' }}
          />

          <MausamReveal
            immediate
            direction="up"
            distance={16}
            delay={0.12}
            className="flex items-center gap-4 sm:gap-5"
          >
            <WeatherTransition
              transitionKey={`${location.id}-${visualConfig.iconColor}-${verifiedConditionLabel}`}
              className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-[var(--m-surface-inset)] border border-[var(--m-border)] flex items-center justify-center shrink-0"
            >
              <ConditionIcon className={`w-12 h-12 sm:w-14 sm:h-14 ${visualConfig.iconColor}`} />
            </WeatherTransition>

            <div className="flex flex-col">
              <div
                className="flex items-baseline leading-none tabular-nums"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {currentTemp !== null ? (
                  <>
                    <span className="text-5xl sm:text-6xl lg:text-7xl font-bold text-[var(--m-text-primary)] tracking-tight">
                      <AnimatedCounter value={currentTemp} suffix="°" />
                    </span>
                    <span className="text-2xl sm:text-3xl font-light text-[var(--m-text-secondary)] ml-1">
                      C
                    </span>
                  </>
                ) : (
                  <span className="text-lg sm:text-xl font-mono font-semibold text-[var(--m-text-muted)]">
                    {isLoading ? 'Fetching…' : 'Not reported'}
                  </span>
                )}
              </div>
              <WeatherTransition
                transitionKey={`${location.id}-${verifiedConditionLabel}`}
                className="text-base sm:text-lg font-semibold text-[var(--m-text-primary)] mt-1.5"
              >
                {verifiedConditionLabel}
              </WeatherTransition>
            </div>
          </MausamReveal>

          <MausamReveal
            immediate
            direction="up"
            distance={12}
            delay={0.18}
            className="mt-4 pt-4 border-t border-[var(--m-border)] space-y-1"
          >
            <div className="text-xs text-[var(--m-text-secondary)] flex items-center gap-1.5">
              <span>Reference station:</span>
              <strong className="text-[var(--m-accent)] font-medium">{nearestObs}</strong>
            </div>
            {(location.imdStation || location.elevation) && (
              <div className="text-[11px] text-[var(--m-text-muted)] font-mono tabular-nums">
                {location.imdStation ? `Station ID ${location.imdStation}` : ''}
                {location.imdStation && location.elevation ? ' · ' : ''}
                {location.elevation ? `Elev: ${location.elevation}` : ''}
              </div>
            )}
          </MausamReveal>

          <MausamReveal
            immediate
            direction="up"
            distance={12}
            delay={0.24}
            className="mt-4 pt-3 border-t border-[var(--m-border)] flex flex-col gap-2.5"
          >
            {onDetectLocation && (
              <MagneticButton
                type="button"
                id="hero-primary-location-cta"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDetectLocation();
                }}
                disabled={isLocating}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-[7px] bg-[var(--m-accent)] hover:bg-[var(--m-accent-hover)] text-[var(--m-on-accent)] font-semibold text-xs sm:text-sm tracking-wide transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed m-focus-ring"
              >
                {isLocating ? (
                  <>
                    <Loader2 className="w-4 h-4 text-[var(--m-on-accent)] animate-spin" aria-hidden="true" />
                    <span>
                      {locatePhase === 'prompting'
                        ? 'Requesting Geolocation Permission...'
                        : locatePhase === 'locating'
                        ? 'Resolving GPS Coordinates...'
                        : locatePhase === 'geocoding'
                        ? 'Querying Nearest Station...'
                        : 'Acquiring Weather Data...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Crosshair className="w-4 h-4 text-[var(--m-on-accent)] shrink-0" aria-hidden="true" />
                    <span>Check Weather for My Location</span>
                  </>
                )}
              </MagneticButton>
            )}

            {locationError && (
              <div
                className="flex items-start gap-1.5 text-[11px] text-[var(--m-danger)] bg-[var(--m-danger-soft)] border border-[var(--m-danger)]/35 p-2 rounded-lg"
                role="alert"
              >
                <AlertCircle className="w-3.5 h-3.5 text-[var(--m-danger)] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{locationError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
              {onExploreMap && (
                <button
                  type="button"
                  onClick={onExploreMap}
                  className="flex-1 min-h-[40px] py-1.5 px-3 rounded-lg bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] text-[var(--m-text-primary)] border border-[var(--m-border)] hover:border-[var(--m-border-strong)] text-xs font-medium text-center transition-colors cursor-pointer m-focus-ring"
                >
                  Doppler Radar
                </button>
              )}
              {onExploreWeather && (
                <button
                  type="button"
                  id="hero-explore-weather-btn"
                  onClick={onExploreWeather}
                  className="flex-1 min-h-[40px] py-1.5 px-3 rounded-lg bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] border border-[var(--m-border)] hover:border-[var(--m-border-strong)] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer m-focus-ring"
                >
                  <span>Local Detail</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--m-text-muted)]" aria-hidden="true" />
                </button>
              )}
              {onExploreForecast && (
                <button
                  type="button"
                  id="hero-explore-forecast-btn"
                  onClick={onExploreForecast}
                  className="flex-1 min-h-[40px] py-1.5 px-3 rounded-lg bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] border border-[var(--m-border)] hover:border-[var(--m-border-strong)] text-xs font-medium text-center transition-colors cursor-pointer m-focus-ring"
                >
                  7-Day Outlook
                </button>
              )}
            </div>
          </MausamReveal>
        </div>

        {/* Right 7 Cols: Supporting Atmospheric Metrics with Staggered MausamReveal Choreography */}
        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3">
          {metrics.map((m, idx) => {
            const Icon = m.icon;
            const state = getMetricStatus(m.raw, { isLoading, isStale });
            return (
              <MausamReveal
                key={m.label}
                immediate
                direction="up"
                distance={18}
                delay={0.18 + idx * MAUSAM_MOTION.stagger.normal}
                className="h-full"
              >
                <FocusFrame className="h-full m-panel-inset p-3.5 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[var(--m-text-muted)] mb-1">
                    <span className="text-[10px] font-semibold tracking-wider uppercase">
                      {m.label}
                    </span>
                    <Icon className="w-3.5 h-3.5" style={{ color: m.colorVar }} />
                  </div>

                  <div className="my-1 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <MetricValue
                        label={m.label}
                        value={m.raw}
                        unit={m.unit}
                        state={state}
                        source={shortSourceLabel}
                        observedAt={obsTime}
                        className="[&_.metric-value__label]:sr-only [&_.metric-value__reading]:text-xl sm:[&_.metric-value__reading]:text-2xl [&_.metric-value__meta]:hidden"
                      />
                      <div className="text-[11px] text-[var(--m-text-muted)] truncate mt-0.5">
                        {m.sub}
                      </div>
                    </div>
                    {m.label === 'HUMIDITY' && <HumidityRingGauge humidity={humidity} size={38} />}
                    {m.label === 'WIND' && (
                      <WindCompassNeedle direction={windDir} degrees={weather.windDirectionDeg} size={38} />
                    )}
                  </div>

                  <div className="mt-2 pt-1.5 border-t border-[var(--m-border)] flex items-center justify-between text-[10px] text-[var(--m-text-muted)] font-mono">
                    <span className="truncate">{shortSourceLabel}</span>
                    <span className="text-[var(--m-accent)] font-medium">{isOfficialImd ? 'OBS' : 'FEED'}</span>
                  </div>
                </FocusFrame>
              </MausamReveal>
            );
          })}
        </div>
      </div>

      {/* Expandable Trigger Row for Hourly Precipitation Probability Trends */}
      <div className="mt-5 pt-3 border-t border-[var(--m-border)]">
        <button
          type="button"
          id="hero-precip-trend-toggle"
          aria-expanded={isPrecipExpanded}
          aria-controls="hero-precip-trend-panel"
          onClick={(e) => {
            e.stopPropagation();
            handleToggleExpand();
          }}
          className="w-full flex items-center justify-between gap-3 py-1 text-left text-xs text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors cursor-pointer m-focus-ring rounded-md"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <CloudRain className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" aria-hidden="true" />
            <span>Hourly precipitation probability trend</span>
            {peakPrecipProbability !== null && (
              <span className="font-mono tabular-nums text-[11px] text-[#93C5FD] px-1.5 py-0.5 rounded bg-[#3B82F6]/12 border border-[#3B82F6]/30">
                Peak {peakPrecipProbability}%
              </span>
            )}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--m-accent)] shrink-0">
            <span>{isPrecipExpanded ? 'Hide trend' : 'View trend'}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${
                isPrecipExpanded ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </span>
        </button>

        <AnimatePresence initial={false}>
          {isPrecipExpanded && (
            <motion.div
              id="hero-precip-trend-panel"
              initial={reducedMotion ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.2, 0.7, 0.2, 1] }}
              className="overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pt-4">
                {precipTrendData.length >= 2 ? (
                  <div className="rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-inset)] p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div>
                        <div className="text-xs font-semibold text-[var(--m-text-primary)]">
                          Next {precipTrendData.length} Hours · Precipitation Probability
                        </div>
                        <div className="text-[11px] text-[var(--m-text-muted)]">
                          Source: {shortSourceLabel} hourly forecast
                        </div>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                        <span className="text-[#93C5FD]">
                          Peak: <strong>{peakPrecipProbability}%</strong>
                        </span>
                        <span className="text-[var(--m-text-secondary)]">
                          Now: <strong>{precipTrendData[0].probability}%</strong>
                        </span>
                      </div>
                    </div>

                    <div className="h-44 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={precipTrendData} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                          <defs>
                            <linearGradient id="mausamHeroPrecipFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.42} />
                              <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
                          <XAxis
                            dataKey="time"
                            tick={{ fill: '#A6B0C3', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                            axisLine={false}
                            tickLine={false}
                            interval="preserveStartEnd"
                          />
                          <YAxis
                            domain={[0, 100]}
                            tickFormatter={(v) => `${v}%`}
                            tick={{ fill: '#6B768D', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: 'rgba(9, 13, 26, 0.96)',
                              border: '1px solid rgba(59, 130, 246, 0.35)',
                              borderRadius: '10px',
                              color: '#F8FAFC',
                              fontSize: '11px',
                              fontFamily: 'JetBrains Mono, monospace',
                            }}
                            formatter={(value: any, _name: any, item: any) => {
                              const rainMm = item?.payload?.rainMm;
                              return [
                                rainMm !== null && rainMm !== undefined
                                  ? `${value}% (${rainMm} mm)`
                                  : `${value}%`,
                                'Precip prob.',
                              ];
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="probability"
                            stroke="#3B82F6"
                            strokeWidth={2}
                            fillOpacity={1}
                            fill="url(#mausamHeroPrecipFill)"
                            isAnimationActive={!reducedMotion}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : (
                  <DataAvailability
                    title="Hourly Precipitation Probability Unavailable"
                    status="unavailable"
                    source={shortSourceLabel}
                    description="The current forecast response did not include hourly precipitation probability values for this location."
                  />
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      </div>
    </DataPanel>
  );
};

export const HeroSection = HomeAtmosphericHero;



