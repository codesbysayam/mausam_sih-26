// ====================================================================
// MAUSAM Classic Workspace (Low-GPU Accessible Editorial Edition)
// Deliberate 1480px responsive linear briefing optimized for keyboard
// navigation, screen readers, slow networks, and zero WebGL overhead.
// ====================================================================

import React from 'react';
import type { LocationRecord } from '../../types';
import type { WeatherDataBundle } from '../../services/weatherService';
import type { LocatingPhase } from '../../services/geolocationService';
import type { StateWeatherData } from '../map/IndiaWeatherMap';
import { MainNavTab } from '../layout/MainNavigation';
import { MetricValue } from '../common/MetricValue';
import { getMetricStatus } from '../../types/dataProvenance';
import { useExperience } from '../../context/ExperienceContext';
import { useProvider } from '../../store/providerStore';
import { getAlertFeedAvailability } from '../../services/providers/providerStatus';
import { formatCoordinates } from '../../context/LocationContext';
import { formatLocationTitle } from '../../utils/locationFormatter';
import { AlertTriangle, ArrowUpRight, Cloud, Droplets, Globe, Info, MapPin, Navigation, ShieldAlert, Sun, Wind } from 'lucide-react';
import { AnimatedCounter, MausamMaskHeadline, MausamReveal, usePrefersReducedMotion } from '../../motion';
import { FocusFrame } from '../motion';
import {
  buildTemperaturePathSegments,
  deriveWeatherHighlights,
  formatFiniteNumber,
  isFiniteNumber,
  resolveBundleProvenance,
  selectNext24Hours,
} from '../../utils/atmosphericEvolution';

interface ClassicWorkspaceProps {
  weatherBundle: WeatherDataBundle;
  selectedLocation: LocationRecord;
  onNavigateToAnalyze: (tab: MainNavTab) => void;
  onSelectLocation: (loc: LocationRecord) => void;
  onStateSelect: (state: StateWeatherData) => void;
  onDetectLocation: (forceRefresh?: boolean) => Promise<any>;
  isLocating: boolean;
  locatePhase: LocatingPhase;
  locationSource: 'DEVICE_GPS' | 'MANUAL_SEARCH';
  onOpenLocationCenter: () => void;
}

interface DomainSectionItem {
  tab: MainNavTab;
  title: string;
  summary: string;
}

const DOMAIN_SECTION_GROUPS: Array<{
  heading: string;
  items: DomainSectionItem[];
}> = [
  {
    heading: 'Surface & Forecast Guidance',
    items: [
      {
        tab: 'weather',
        title: 'Local Weather Detail',
        summary: 'Full surface readings, solar ephemeris, and hourly chart.',
      },
      {
        tab: 'forecast',
        title: 'Forecast & NWP Guidance',
        summary: 'Multi-model numerical weather forecast curves and daily outlook.',
      },
      {
        tab: 'radar',
        title: 'Doppler Radar Network',
        summary: 'Precipitation mosaic and Indian Doppler radar coverage.',
      },
    ],
  },
  {
    heading: 'Hazards & Public Advisories',
    items: [
      {
        tab: 'warnings',
        title: 'Official Warnings',
        summary: 'SACHET / IMD hazard bulletins and state advisories.',
      },
      {
        tab: 'cyclone-tracker',
        title: 'Cyclone Basin Monitor',
        summary: 'North Indian Ocean tropical disturbance status and RSMC feeds.',
      },
      {
        tab: 'reports',
        title: 'Bulletins & Reports',
        summary: 'Meteorological publications and printable district briefings.',
      },
    ],
  },
  {
    heading: 'Environment & Agriculture',
    items: [
      {
        tab: 'aqi',
        title: 'Air Quality & Pollutants',
        summary: 'PM2.5, PM10, NO2, O3, and CPCB NAQI health breakdown.',
      },
      {
        tab: 'agromet',
        title: 'Agromet Advisories',
        summary: 'Soil moisture, evapotranspiration, and district crop guidance.',
      },
    ],
  },
];

interface ClassicSevenDayTrendChartProps {
  daily: WeatherDataBundle['daily'];
  reduceMotion: boolean;
}

const ClassicSevenDayTrendChart: React.FC<ClassicSevenDayTrendChartProps> = ({
  daily,
  reduceMotion,
}) => {
  const [metric, setMetric] = React.useState<'rainProb' | 'precipMm'>('rainProb');
  const [selectedIdx, setSelectedIdx] = React.useState<number>(0);

  React.useEffect(() => {
    if (selectedIdx >= daily.length) {
      setSelectedIdx(0);
    }
  }, [daily.length, selectedIdx]);

  const points = daily.slice(0, 7);
  if (points.length === 0) return null;

  const width = 720;
  const height = 210;
  const padLeft = 40;
  const padRight = 22;
  const padTop = 20;
  const padBottom = 38;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const temps = points
    .flatMap((d) => [d.high, d.low])
    .filter((v): v is number => isFiniteNumber(v));
  const minTemp = temps.length > 0 ? Math.floor(Math.min(...temps) - 2) : 10;
  const maxTemp = temps.length > 0 ? Math.ceil(Math.max(...temps) + 2) : 40;
  const tempSpan = Math.max(4, maxTemp - minTemp);

  const precipVals = points
    .map((d) => (metric === 'rainProb' ? d.rainProb : d.precipMm))
    .filter((v): v is number => isFiniteNumber(v));
  const maxPrecip =
    metric === 'rainProb'
      ? 100
      : Math.max(5, precipVals.length > 0 ? Math.ceil(Math.max(...precipVals) * 1.15) : 5);

  const xFor = (i: number) =>
    points.length === 1 ? padLeft + chartW / 2 : padLeft + (i / (points.length - 1)) * chartW;
  const yTemp = (t: number) => padTop + (1 - (t - minTemp) / tempSpan) * chartH;

  const validPairs = points
    .map((d, i) => ({
      i,
      x: xFor(i),
      high: isFiniteNumber(d.high) ? d.high : null,
      low: isFiniteNumber(d.low) ? d.low : null,
    }))
    .filter((p): p is { i: number; x: number; high: number; low: number } => p.high !== null && p.low !== null);

  const highPath = validPairs
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${yTemp(p.high).toFixed(1)}`)
    .join(' ');
  const lowPath = validPairs
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${yTemp(p.low).toFixed(1)}`)
    .join(' ');
  const bandPath =
    validPairs.length >= 2
      ? `${highPath} ${[...validPairs]
          .reverse()
          .map((p) => `L ${p.x.toFixed(1)} ${yTemp(p.low).toFixed(1)}`)
          .join(' ')} Z`
      : '';

  const activeDay = points[selectedIdx] ?? points[0];
  const barWidth = Math.min(34, Math.max(14, (chartW / Math.max(1, points.length)) * 0.42));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSelectedIdx((prev) => Math.min(points.length - 1, prev + 1));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSelectedIdx((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSelectedIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSelectedIdx(points.length - 1);
    }
  };

  return (
    <div className="m-panel p-4 mb-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[var(--m-text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 rounded bg-[#f97316]" aria-hidden="true" />
            <span>High °C</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 rounded bg-[#38bdf8]" aria-hidden="true" />
            <span>Low °C</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[var(--m-accent)]/35 border border-[var(--m-accent)]/55" aria-hidden="true" />
            <span>{metric === 'rainProb' ? 'Rain %' : 'Precip mm'}</span>
          </span>
        </div>

        <div
          className="inline-flex rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-inset)] p-0.5 text-[11px] font-mono"
          role="group"
          aria-label="Precipitation metric toggle"
        >
          <button
            type="button"
            onClick={() => setMetric('rainProb')}
            className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors m-focus-ring ${
              metric === 'rainProb'
                ? 'bg-[var(--m-accent)] text-[var(--m-on-accent)] font-semibold'
                : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
            }`}
          >
            Rain %
          </button>
          <button
            type="button"
            onClick={() => setMetric('precipMm')}
            className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors m-focus-ring ${
              metric === 'precipMm'
                ? 'bg-[var(--m-accent)] text-[var(--m-on-accent)] font-semibold'
                : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
            }`}
          >
            Precip mm
          </button>
        </div>
      </div>

      {/* Live selected-day readout */}
      <div
        className="m-panel-inset px-3 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs"
        aria-live="polite"
      >
        <div className="flex items-center gap-2 min-w-0">
          <strong className="text-[var(--m-text-primary)]">{activeDay.day}</strong>
          <span className="text-[var(--m-text-muted)] font-mono text-[11px]">{activeDay.date}</span>
          <span className="text-[var(--m-text-secondary)] truncate">{activeDay.condition}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-[11px] text-[var(--m-text-secondary)]">
          <span>
            <strong className="text-[#f97316]">{isFiniteNumber(activeDay.high) ? `${activeDay.high}°` : 'Not reported'}</strong>
            {' / '}
            <strong className="text-[#38bdf8]">{isFiniteNumber(activeDay.low) ? `${activeDay.low}°C` : 'Not reported'}</strong>
          </span>
          <span>
            Rain:{' '}
            <strong className="text-[var(--m-text-primary)]">
              {isFiniteNumber(activeDay.rainProb) ? `${activeDay.rainProb}%` : 'Not reported'}
            </strong>
          </span>
          <span>
            Precip:{' '}
            <strong className="text-[var(--m-text-primary)]">
              {isFiniteNumber(activeDay.precipMm) ? `${activeDay.precipMm.toFixed(1)} mm` : 'Not reported'}
            </strong>
          </span>
          <span>
            Wind:{' '}
            <strong className="text-[var(--m-text-primary)]">
              {activeDay.wind && activeDay.wind !== '—' ? activeDay.wind : 'Not reported'}
            </strong>
          </span>
        </div>
      </div>

      {/* Responsive SVG chart */}
      <div
        className="w-full overflow-x-auto outline-none m-focus-ring rounded-lg"
        role="region"
        aria-label="Interactive 7-day temperature range and precipitation trend chart. Use Left and Right arrow keys to inspect each day."
        tabIndex={0}
        onKeyDown={handleKeyDown}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[460px] h-[210px] block"
          preserveAspectRatio="xMidYMid meet"
        >
          {/* Horizontal temperature reference lines */}
          {[0, 0.5, 1].map((t) => {
            const val = minTemp + t * tempSpan;
            const y = yTemp(val);
            return (
              <g key={t}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.12}
                  strokeDasharray="3 4"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[var(--m-text-muted)] text-[10px] font-mono tabular-nums"
                >
                  {Math.round(val)}°
                </text>
              </g>
            );
          })}

          {/* Precipitation bars */}
          {points.map((d, i) => {
            const rawVal = metric === 'rainProb' ? d.rainProb : d.precipMm;
            if (!isFiniteNumber(rawVal) || rawVal <= 0) return null;
            const frac = Math.min(1, rawVal / maxPrecip);
            const barH = Math.max(4, frac * (chartH * 0.52));
            const x = xFor(i) - barWidth / 2;
            const y = padTop + chartH - barH;
            const isActive = i === selectedIdx;
            return (
              <rect
                key={`bar-${d.day}-${i}`}
                x={x}
                y={y}
                width={barWidth}
                height={barH}
                rx={4}
                fill="var(--m-accent)"
                fillOpacity={isActive ? 0.52 : 0.24}
                stroke="var(--m-accent)"
                strokeOpacity={isActive ? 0.85 : 0.35}
                strokeWidth={1}
              />
            );
          })}

          {/* Temperature range band */}
          {bandPath && (
            <path
              d={bandPath}
              fill="url(#mausamSevenDayRangeFill)"
              opacity={0.75}
            />
          )}
          <defs>
            <linearGradient id="mausamSevenDayRangeFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f97316" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.16" />
            </linearGradient>
          </defs>

          {/* High / Low trend lines */}
          {highPath && (
            <path
              d={highPath}
              fill="none"
              stroke="#f97316"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={100}
              className={`classic-evo-path ${reduceMotion ? '' : 'classic-evo-path--animated'}`}
            />
          )}
          {lowPath && (
            <path
              d={lowPath}
              fill="none"
              stroke="#38bdf8"
              strokeWidth={2.1}
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={100}
              className={`classic-evo-path ${reduceMotion ? '' : 'classic-evo-path--animated'}`}
            />
          )}

          {/* Selected-day vertical guide */}
          <line
            x1={xFor(selectedIdx)}
            y1={padTop}
            x2={xFor(selectedIdx)}
            y2={padTop + chartH}
            stroke="var(--m-accent)"
            strokeOpacity={0.55}
            strokeWidth={1}
            strokeDasharray="3 3"
          />

          {/* Data nodes + interactive hit targets */}
          {points.map((d, i) => {
            const x = xFor(i);
            const isActive = i === selectedIdx;
            const slotW = points.length === 1 ? chartW : chartW / (points.length - 1);
            return (
              <g
                key={`day-${d.day}-${i}`}
                onMouseEnter={() => setSelectedIdx(i)}
                onClick={() => setSelectedIdx(i)}
                className="cursor-pointer"
              >
                <rect
                  x={x - slotW / 2}
                  y={0}
                  width={slotW}
                  height={height}
                  fill="transparent"
                />
                {isFiniteNumber(d.high) && (
                  <circle
                    cx={x}
                    cy={yTemp(d.high)}
                    r={isActive ? 5 : 3.2}
                    fill="#f97316"
                    stroke="var(--m-surface-1)"
                    strokeWidth={1.6}
                  />
                )}
                {isFiniteNumber(d.low) && (
                  <circle
                    cx={x}
                    cy={yTemp(d.low)}
                    r={isActive ? 4.8 : 3}
                    fill="#38bdf8"
                    stroke="var(--m-surface-1)"
                    strokeWidth={1.6}
                  />
                )}
                <text
                  x={x}
                  y={height - 18}
                  textAnchor="middle"
                  className={`text-[11px] font-mono ${
                    isActive
                      ? 'fill-[var(--m-text-primary)] font-bold'
                      : 'fill-[var(--m-text-secondary)]'
                  }`}
                >
                  {d.day.slice(0, 3)}
                </text>
                <text
                  x={x}
                  y={height - 5}
                  textAnchor="middle"
                  className="fill-[var(--m-text-muted)] text-[9.5px] font-mono tabular-nums"
                >
                  {metric === 'rainProb'
                    ? isFiniteNumber(d.rainProb)
                      ? `${d.rainProb}%`
                      : '—'
                    : isFiniteNumber(d.precipMm)
                    ? `${d.precipMm.toFixed(1)}`
                    : '—'}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

function formatIstLocalTime(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.getTime())) return null;
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(parsed) + ' IST'
  );
}

const SVG_W = 720;
const SVG_H = 176;
const SVG_PAD = { top: 22, right: 24, bottom: 28, left: 46 };

const ClassicHourlyEvolutionSection: React.FC<{
  weatherBundle: WeatherDataBundle;
  selectedLocation: LocationRecord;
  isLoading: boolean;
  reduceMotion: boolean;
}> = ({ weatherBundle, selectedLocation, isLoading, reduceMotion }) => {
  const [secondaryView, setSecondaryView] = React.useState<'wind' | 'clouds' | null>(null);
  const prov = resolveBundleProvenance(weatherBundle, selectedLocation.timezone);
  const hours = React.useMemo(
    () => selectNext24Hours(weatherBundle.hourly, 24),
    [weatherBundle.hourly]
  );

  const chart = React.useMemo(
    () => buildTemperaturePathSegments(hours, SVG_W, SVG_H, SVG_PAD),
    [hours]
  );

  const hasTemp = chart.domain.validCount > 0;
  const hasRainProb = hours.some((h) => h.rainProbPct !== null);
  const hasWind = hours.some((h) => h.windSpeed !== null || h.windGusts !== null);
  const hasClouds = hours.some((h) => h.cloudCover !== null);

  React.useEffect(() => {
    if (secondaryView === 'wind' && !hasWind) setSecondaryView(hasClouds ? 'clouds' : null);
    if (secondaryView === 'clouds' && !hasClouds) setSecondaryView(hasWind ? 'wind' : null);
  }, [secondaryView, hasWind, hasClouds]);

  const activeSecondary = secondaryView ?? (hasWind ? 'wind' : hasClouds ? 'clouds' : null);

  const maxWind = React.useMemo(() => {
    const vals: number[] = [];
    for (const h of hours) {
      if (isFiniteNumber(h.windSpeed)) vals.push(h.windSpeed);
      if (isFiniteNumber(h.windGusts)) vals.push(h.windGusts);
    }
    return vals.length > 0 ? Math.max(...vals, 1) : 1;
  }, [hours]);

  const badgeTone = prov.isLoading
    ? 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/30'
    : prov.isUnavailable
    ? 'bg-[var(--m-danger-soft)] text-[var(--m-danger)] border-[var(--m-danger)]/35'
    : prov.isStale
    ? 'bg-[var(--m-watch-soft)] text-[var(--m-watch)] border-[var(--m-watch)]/35'
    : 'bg-[var(--m-ok-soft)] text-[var(--m-ok)] border-[var(--m-ok)]/30';

  const labelStep = hours.length > 16 ? 4 : hours.length > 10 ? 3 : hours.length > 6 ? 2 : 1;
  const srSummary = hasTemp
    ? `24-hour temperature outlook spans ${formatFiniteNumber(chart.domain.minTemp, 1)}°C to ${formatFiniteNumber(chart.domain.maxTemp, 1)}°C across ${chart.domain.validCount} reported hourly readings${chart.domain.hasGap ? ', with missing-data gaps preserved' : ''}.`
    : 'Hourly temperature readings are currently unavailable.';

  const yTicks = React.useMemo(() => {
    const { domainMin, domainMax } = chart.domain;
    if (domainMin === null || domainMax === null) return [];
    const mid = (domainMin + domainMax) / 2;
    return [
      { value: domainMax, y: SVG_PAD.top },
      { value: mid, y: SVG_PAD.top + (SVG_H - SVG_PAD.top - SVG_PAD.bottom) / 2 },
      { value: domainMin, y: SVG_H - SVG_PAD.bottom },
    ];
  }, [chart.domain]);

  return (
    <section
      aria-labelledby="classic-hourly-heading"
      data-testid="classic-hourly-evolution"
      className="mt-10 pt-8 border-t border-[var(--m-border)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
        <div>
          <p className="mausam-eyebrow">Short-Range Evolution</p>
          <h2
            id="classic-hourly-heading"
            className="text-xl font-bold tracking-tight text-[var(--m-text-primary)] mt-0.5"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Next 24 Hours — Atmospheric Evolution
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasTemp && (
            <span className="text-xs font-mono tabular-nums text-[var(--m-text-secondary)]">
              Range: {formatFiniteNumber(chart.domain.minTemp, 1)}°–
              {formatFiniteNumber(chart.domain.maxTemp, 1)}°C ({chart.domain.validCount}/{hours.length})
            </span>
          )}
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold uppercase tracking-wide whitespace-nowrap ${badgeTone}`}
          >
            {prov.statusLabel}
          </span>
        </div>
      </div>

      <p className="text-[11px] font-mono text-[var(--m-text-muted)] flex flex-wrap gap-x-3 gap-y-1 mb-4">
        <span>Source: {prov.sourceLabel}</span>
        <span>
          {prov.isModelData
            ? prov.validLabel
              ? `Model valid: ${prov.validLabel}`
              : 'Valid time unavailable'
            : prov.observedLabel
            ? `Observed: ${prov.observedLabel}`
            : 'Observation time unavailable'}
        </span>
        {prov.fetchedLabel && <span>Retrieved: {prov.fetchedLabel}</span>}
        {prov.isStale && (
          <span className="text-[var(--m-watch)] font-semibold">
            Cached forecast — not live
          </span>
        )}
      </p>

      {isLoading && hours.length === 0 ? (
        <div
          className="m-panel p-6 flex flex-col gap-3"
          aria-label="Loading 24-hour forecast"
        >
          <div className="h-4 w-48 rounded bg-[var(--m-surface-3)] animate-pulse" />
          <div className="h-36 w-full rounded bg-[var(--m-surface-2)] animate-pulse" />
        </div>
      ) : hours.length === 0 ? (
        <div className="m-panel-inset p-5 text-sm text-[var(--m-text-secondary)]">
          Hourly forecast unavailable from upstream source. No values have been interpolated or fabricated.
        </div>
      ) : (
        <div className="m-panel p-4 sm:p-5 space-y-5">
          {/* 1. Temperature Evolution SVG Chart */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--m-text-secondary)]">
                Air Temperature (°C)
              </h3>
              {chart.domain.hasGap && (
                <span className="text-[11px] font-mono text-[var(--m-watch)]">
                  Line breaks indicate missing upstream readings
                </span>
              )}
            </div>

            {!hasTemp ? (
              <div className="m-panel-inset p-4 text-xs text-[var(--m-text-muted)]">
                Hourly temperature unavailable from source.
              </div>
            ) : chart.domain.validCount === 1 ? (
              <div className="m-panel-inset p-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-mono text-[var(--m-text-muted)] block">
                    Single reported reading ({chart.markers[0].label})
                  </span>
                  <span className="text-2xl font-bold tabular-nums text-[var(--m-text-primary)]">
                    {formatFiniteNumber(chart.markers[0].temp, 1)}°C
                  </span>
                </div>
                <span className="text-xs text-[var(--m-text-muted)]">
                  Additional hourly points required to draw a trend line.
                </span>
              </div>
            ) : (
              <div className="w-full overflow-hidden">
                <p className="sr-only">{srSummary}</p>
                <svg
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  preserveAspectRatio="xMidYMid meet"
                  role="img"
                  aria-labelledby="classic-temp-chart-title classic-temp-chart-desc"
                  className="w-full h-auto max-w-full block"
                >
                  <title id="classic-temp-chart-title">Next 24 hours air temperature curve</title>
                  <desc id="classic-temp-chart-desc">{srSummary}</desc>

                  {yTicks.map((tick, idx) => (
                    <g key={idx}>
                      <line
                        x1={SVG_PAD.left}
                        x2={SVG_W - SVG_PAD.right}
                        y1={tick.y}
                        y2={tick.y}
                        stroke="var(--m-border)"
                        strokeWidth={1}
                        strokeDasharray={idx === 1 ? '4 4' : undefined}
                      />
                      <text
                        x={SVG_PAD.left - 8}
                        y={tick.y + 4}
                        textAnchor="end"
                        fontSize={10}
                        fontFamily="var(--font-mono, monospace)"
                        fill="var(--m-text-muted)"
                      >
                        {formatFiniteNumber(tick.value, 0)}°
                      </text>
                    </g>
                  ))}

                  {chart.segments.map((d, idx) => (
                    <path
                      key={`seg-${idx}`}
                      d={d}
                      fill="none"
                      stroke="var(--m-accent)"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      pathLength={100}
                      className={`classic-evo-path ${reduceMotion ? '' : 'classic-evo-path--animated'}`}
                    />
                  ))}

                  {chart.markers.map((pt, idx) => {
                    const showLabel = pt.isNow || idx === chart.markers.length - 1 || pt.index % labelStep === 0;
                    return (
                      <g key={`m-${pt.index}`}>
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={pt.isNow ? 4.5 : 2.75}
                          fill={pt.isNow ? 'var(--m-accent)' : 'var(--m-surface-1)'}
                          stroke="var(--m-accent)"
                          strokeWidth={1.75}
                        >
                          <title>{`${pt.label}: ${formatFiniteNumber(pt.temp, 1)}°C`}</title>
                        </circle>
                        {showLabel && (
                          <text
                            x={pt.x}
                            y={SVG_H - 8}
                            textAnchor={
                              pt.index === 0 ? 'start' : pt.index === hours.length - 1 ? 'end' : 'middle'
                            }
                            fontSize={10}
                            fontFamily="var(--font-mono, monospace)"
                            fill={pt.isNow ? 'var(--m-text-primary)' : 'var(--m-text-muted)'}
                          >
                            {pt.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>

          {/* 2. Hourly Precipitation Probability Bars */}
          <div className="pt-4 border-t border-[var(--m-border)]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--m-text-secondary)] inline-flex items-center gap-1.5">
                <Droplets className="w-3.5 h-3.5 text-[var(--m-accent)]" aria-hidden="true" />
                <span>Precipitation Probability (%)</span>
              </h3>
              <span className="text-[11px] font-mono text-[var(--m-text-muted)]">
                0% = dry forecast · N/A = not reported
              </span>
            </div>

            {!hasRainProb ? (
              <div className="m-panel-inset p-3 text-xs text-[var(--m-text-muted)]">
                Precipitation probability unavailable from source.
              </div>
            ) : (
              <div
                className="overflow-x-auto pb-1"
                role="region"
                aria-label="Hourly precipitation probability bars"
                tabIndex={0}
              >
                <div
                  className="grid gap-1 min-w-[520px] items-end"
                  style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}
                >
                  {hours.map((h) => {
                    const isMissing = h.rainProbPct === null;
                    const barHeightPct = isMissing ? 0 : Math.max(h.rainProbPct === 0 ? 4 : h.rainProbPct, 4);
                    const ariaText = isMissing
                      ? `${h.label}: precipitation probability unavailable`
                      : `${h.label}: ${h.rainProbPct} percent precipitation probability`;

                    return (
                      <div
                        key={`rp-${h.index}`}
                        aria-label={ariaText}
                        role="img"
                        title={ariaText}
                        className="flex flex-col items-center gap-1 min-w-0"
                      >
                        <span
                          className={`text-[9px] font-mono tabular-nums leading-none ${
                            isMissing ? 'text-[var(--m-text-muted)]' : 'text-[var(--m-text-secondary)]'
                          }`}
                        >
                          {isMissing ? 'N/A' : `${h.rainProbPct}%`}
                        </span>
                        <div className="w-full h-14 flex items-end justify-center rounded-sm bg-[var(--m-surface-2)]/60 p-0.5">
                          {isMissing ? (
                            <div
                              className="w-full h-4 border border-dashed border-[var(--m-border-strong)] rounded-xs"
                              aria-hidden="true"
                            />
                          ) : (
                            <div
                              className={`w-full rounded-xs ${
                                h.rainProbPct === 0
                                  ? 'bg-[var(--m-border-strong)]'
                                  : 'bg-[var(--m-accent)]'
                              }`}
                              style={{ height: `${barHeightPct}%` }}
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <span className="text-[9px] font-mono text-[var(--m-text-muted)] truncate w-full text-center">
                          {h.isNow ? 'Now' : h.index % labelStep === 0 ? h.label.replace(':00 ', '') : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 3. Optional Secondary Atmospheric Signals (only rendered when data exists) */}
          {(hasWind || hasClouds) && (
            <div className="pt-4 border-t border-[var(--m-border)]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--m-text-secondary)]">
                  Secondary Signals
                </span>
                <div className="inline-flex items-center gap-1.5" role="group" aria-label="Secondary hourly signal selector">
                  {hasWind && (
                    <button
                      type="button"
                      onClick={() => setSecondaryView('wind')}
                      aria-pressed={activeSecondary === 'wind'}
                      className={`px-2.5 min-h-[30px] rounded-md border text-[11px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer m-focus-ring ${
                        activeSecondary === 'wind'
                          ? 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/40'
                          : 'bg-[var(--m-surface-2)] text-[var(--m-text-secondary)] border-[var(--m-border)] hover:text-[var(--m-text-primary)]'
                      }`}
                    >
                      <Wind className="w-3 h-3" aria-hidden="true" />
                      <span>Wind &amp; Gusts</span>
                    </button>
                  )}
                  {hasClouds && (
                    <button
                      type="button"
                      onClick={() => setSecondaryView('clouds')}
                      aria-pressed={activeSecondary === 'clouds'}
                      className={`px-2.5 min-h-[30px] rounded-md border text-[11px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer m-focus-ring ${
                        activeSecondary === 'clouds'
                          ? 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/40'
                          : 'bg-[var(--m-surface-2)] text-[var(--m-text-secondary)] border-[var(--m-border)] hover:text-[var(--m-text-primary)]'
                      }`}
                    >
                      <Cloud className="w-3 h-3" aria-hidden="true" />
                      <span>Cloud Cover</span>
                    </button>
                  )}
                </div>
              </div>

              {activeSecondary === 'wind' && hasWind && (
                <div className="overflow-x-auto pb-1">
                  <div
                    className="grid gap-1 min-w-[520px] items-end"
                    style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}
                  >
                    {hours.map((h) => {
                      const spd = h.windSpeed;
                      const gust = h.windGusts;
                      const missing = spd === null && gust === null;
                      const spdPct = spd !== null ? Math.max(8, Math.round((spd / maxWind) * 100)) : 0;
                      const gustPct = gust !== null ? Math.max(8, Math.round((gust / maxWind) * 100)) : 0;
                      return (
                        <div
                          key={`w-${h.index}`}
                          className="flex flex-col items-center gap-1 min-w-0"
                          title={
                            missing
                              ? `${h.label}: wind unavailable`
                              : `${h.label}: ${spd !== null ? `${spd} km/h` : '—'}${gust !== null ? ` (gust ${gust} km/h)` : ''}`
                          }
                        >
                          <span className="text-[9px] font-mono tabular-nums text-[var(--m-text-secondary)] leading-none">
                            {spd !== null ? spd : '—'}
                          </span>
                          <div className="w-full h-10 flex items-end justify-center relative rounded-sm bg-[var(--m-surface-2)]/60 p-0.5">
                            {gust !== null && (
                              <div
                                className="absolute bottom-0.5 left-1 right-1 rounded-xs bg-[var(--m-watch)]/45"
                                style={{ height: `${gustPct}%` }}
                                aria-hidden="true"
                              />
                            )}
                            {spd !== null && (
                              <div
                                className="relative w-full rounded-xs bg-[var(--m-ok)]"
                                style={{ height: `${spdPct}%` }}
                                aria-hidden="true"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[10px] font-mono text-[var(--m-text-muted)]">
                    Solid: sustained 10m wind (km/h) · Shaded peak: gusts when reported
                  </p>
                </div>
              )}

              {activeSecondary === 'clouds' && hasClouds && (
                <div className="overflow-x-auto pb-1">
                  <div
                    className="grid gap-1 min-w-[520px] items-end"
                    style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}
                  >
                    {hours.map((h) => {
                      const cc = h.cloudCover;
                      return (
                        <div
                          key={`c-${h.index}`}
                          className="flex flex-col items-center gap-1 min-w-0"
                          title={cc === null ? `${h.label}: cloud cover unavailable` : `${h.label}: ${cc}% cloud cover`}
                        >
                          <span className="text-[9px] font-mono tabular-nums text-[var(--m-text-secondary)] leading-none">
                            {cc === null ? 'N/A' : `${cc}%`}
                          </span>
                          <div className="w-full h-10 flex items-end justify-center rounded-sm bg-[var(--m-surface-2)]/60 p-0.5">
                            {cc === null ? (
                              <div className="w-full h-3 border border-dashed border-[var(--m-border-strong)] rounded-xs" />
                            ) : (
                              <div
                                className="w-full rounded-xs bg-[var(--m-text-muted)]"
                                style={{ height: `${Math.max(cc === 0 ? 4 : cc, 4)}%` }}
                                aria-hidden="true"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[10px] font-mono text-[var(--m-text-muted)]">
                    Total sky cloud cover (%) · N/A indicates missing upstream reading
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export const ClassicWorkspace: React.FC<ClassicWorkspaceProps> = ({
  weatherBundle,
  selectedLocation,
  onNavigateToAnalyze,
  onDetectLocation,
  isLocating,
  onOpenLocationCenter,
}) => {
  const { setMode, setRendererMode, reducedMotion } = useExperience();
  const prefersReducedMotion = usePrefersReducedMotion();
  const reduceMotion = prefersReducedMotion || reducedMotion;
  const { state: sachetState } = useProvider('SACHET');
  const sachetAvailability = getAlertFeedAvailability(sachetState);

  const cur = weatherBundle.current;
  const isLoading = cur.observationStatus === 'LOADING';
  const isStale = cur.observationStatus === 'STALE';
  const hasError = cur.observationStatus === 'UNAVAILABLE';
  const isModelData = cur.provenance?.isModelData ?? true;
  const isStationObservation = cur.provenance?.isStationObservation ?? false;

  const sourceLabel = cur.provenance?.provider
    ? `${cur.provenance.provider} (${isModelData ? 'Model Grid' : 'Station Observation'})`
    : cur.source || 'Open-Meteo (Model Grid)';

  const validAtIso = cur.provenance?.validAt ?? cur.validAt ?? null;
  const observedAtIso = cur.provenance?.observedAt ?? cur.observedAt ?? null;
  const fetchedAtIso =
    cur.provenance?.fetchedAt ??
    cur.fetchedAt ??
    (weatherBundle.lastFetchedAt ? weatherBundle.lastFetchedAt.toISOString() : null);

  const modelValidFormatted = formatIstLocalTime(validAtIso);
  const stationObservedFormatted = formatIstLocalTime(observedAtIso);
  const retrievedFormatted = formatIstLocalTime(fetchedAtIso);

  const locationTitle = formatLocationTitle(selectedLocation);
  const coordString = formatCoordinates(selectedLocation.lat, selectedLocation.lng);

  const metricOpts = { isLoading, isStale, hasError };
  const tempState = getMetricStatus(cur.temp, metricOpts);
  const activeAlerts = Array.isArray(weatherBundle.alerts) ? weatherBundle.alerts : [];

  const feedStatusText = isLoading
    ? 'Fetching latest model snapshot'
    : isStale
    ? 'Cached model snapshot'
    : hasError
    ? cur.error || 'Upstream feed unreachable'
    : isModelData
    ? 'Model grid active'
    : 'Station telemetry active';

  const feedStatusTone = isLoading
    ? 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/30'
    : isStale
    ? 'bg-[var(--m-watch-soft)] text-[var(--m-watch)] border-[var(--m-watch)]/35'
    : hasError
    ? 'bg-[var(--m-danger-soft)] text-[var(--m-danger)] border-[var(--m-danger)]/35'
    : 'bg-[var(--m-ok-soft)] text-[var(--m-ok)] border-[var(--m-ok)]/30';

  return (
    <div
      id="mausam-classic-workspace"
      className="min-h-screen w-full bg-[var(--m-canvas)] text-[var(--m-text-primary)]"
    >
      <div id="mausam-main-page-container" className="classic-page">
        {/* 1. Classic Editorial Intro Header (Full 1480px Frame, 68ch Prose Measure) */}
        <header className="classic-page__intro">
          <div className="classic-page__intro-copy">
            <p className="mausam-eyebrow">
              Classic Accessible Edition · Low-GPU Linear Briefing
            </p>
            <MausamMaskHeadline as="h1" text={locationTitle} className="classic-page__title" />
            <p className="classic-page__description">
              Reduced-motion, text-first atmospheric briefing for{' '}
              {selectedLocation.district || selectedLocation.city} ({coordString}).
              No WebGL canvas or heavy background animations loaded.
            </p>

            <div className="classic-page__meta data-provenance">
              <span>Source: {sourceLabel}</span>
              {isModelData ? (
                modelValidFormatted ? (
                  <time dateTime={validAtIso ?? undefined}>
                    Model valid: {modelValidFormatted}
                  </time>
                ) : (
                  <span>Valid time unavailable</span>
                )
              ) : isStationObservation && stationObservedFormatted ? (
                <time dateTime={observedAtIso ?? undefined}>
                  Observed: {stationObservedFormatted}
                </time>
              ) : (
                <span>Valid time unavailable</span>
              )}
              {retrievedFormatted && (
                <time dateTime={fetchedAtIso ?? undefined}>
                  Retrieved: {retrievedFormatted}
                </time>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenLocationCenter}
              className="px-3.5 min-h-[40px] rounded-lg border border-[var(--m-border-strong)] bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] text-xs font-semibold text-[var(--m-text-primary)] inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5 text-[var(--m-accent)]" />
              <span>Change Location</span>
            </button>
            <button
              type="button"
              onClick={() => onDetectLocation(true)}
              disabled={isLocating}
              className="px-3.5 min-h-[40px] rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] text-xs font-semibold text-[var(--m-text-primary)] inline-flex items-center gap-1.5 cursor-pointer m-focus-ring disabled:opacity-60 whitespace-nowrap"
            >
              <Navigation
                className={`w-3.5 h-3.5 text-[var(--m-accent)] ${isLocating ? 'animate-spin' : ''}`}
              />
              <span>{isLocating ? 'Locating…' : 'Use GPS'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRendererMode('3d');
                setMode('explore');
              }}
              className="px-3.5 min-h-[40px] rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] text-xs font-semibold text-[var(--m-text-primary)] inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-[var(--m-accent)]" />
              <span>3D Explore</span>
            </button>
          </div>
        </header>

        {/* 2. Primary Conditions Split: Dominant Temperature + Secondary Grid | Hazard Posture */}
        <div className="classic-page__conditions">
          <section
            aria-labelledby="classic-current-heading"
            className="classic-current"
          >
            <div className="classic-current__heading">
              <div>
                <p className="mausam-eyebrow">Current surface conditions</p>
                <h2
                  id="classic-current-heading"
                  className="text-xl font-bold tracking-tight text-[var(--m-text-primary)] mt-0.5"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Atmospheric Snapshot
                </h2>
              </div>

              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-md border text-[11px] font-mono font-semibold ${feedStatusTone}`}
              >
                {feedStatusText}
              </span>
            </div>

            <div className="classic-current__layout">
              {/* Primary Metric: Air Temperature */}
              <article className="classic-current__temperature">
                <div>
                  <span className="mausam-eyebrow block">Air Temperature</span>
                  <div className="mt-3">
                    {tempState === 'loading' ? (
                      <span className="metric-value__skeleton h-12 w-28" aria-label="Fetching latest reading" />
                    ) : tempState === 'error' ? (
                      <span className="text-base font-semibold text-[var(--m-danger)]">
                        Unable to load reading
                      </span>
                    ) : cur.temp === null || cur.temp === undefined || !Number.isFinite(cur.temp) ? (
                      <span className="text-base font-semibold text-[var(--m-text-muted)]">
                        Not reported by source
                      </span>
                    ) : (
                      <div className="classic-current__temp-reading">
                        <AnimatedCounter value={cur.temp} decimals={1} />
                        <span className="text-[0.52em] font-medium text-[var(--m-text-muted)] ml-0.5">
                          °C
                        </span>
                      </div>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-[var(--m-text-secondary)] mt-2">
                    {cur.condition || 'Condition unavailable'}
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--m-border)] text-[11px] font-mono text-[var(--m-text-muted)] space-y-1">
                  {typeof cur.high === 'number' && typeof cur.low === 'number' && (
                    <div className="tabular-nums text-[var(--m-text-secondary)] font-medium">
                      Day range: {cur.high}°C / {cur.low}°C
                    </div>
                  )}
                  <div>
                    {isModelData
                      ? modelValidFormatted
                        ? `Model valid: ${modelValidFormatted}`
                        : 'Valid time unavailable'
                      : stationObservedFormatted
                      ? `Observed: ${stationObservedFormatted}`
                      : 'Observation time unavailable'}
                  </div>
                </div>
              </article>

              {/* Secondary Structured Metrics */}
              <div className="classic-current__metric-grid">
                <div className="classic-current__metric">
                  <MetricValue
                    label="Feels Like"
                    value={cur.feelsLike}
                    unit="°C"
                    decimals={1}
                    size="md"
                    state={getMetricStatus(cur.feelsLike, metricOpts)}
                    unavailableReason="Not reported by source"
                    source={sourceLabel}
                  />
                </div>
                <div className="classic-current__metric">
                  <MetricValue
                    label="Relative Humidity"
                    value={cur.humidity}
                    unit="%"
                    size="md"
                    state={getMetricStatus(cur.humidity, metricOpts)}
                    source={sourceLabel}
                  />
                </div>
                <div className="classic-current__metric">
                  <MetricValue
                    label="10m Wind Speed"
                    value={cur.windSpeed}
                    unit="km/h"
                    size="md"
                    state={getMetricStatus(cur.windSpeed, metricOpts)}
                    source={
                      cur.windDirection && cur.windDirection !== '—'
                        ? cur.windDirection
                        : sourceLabel
                    }
                  />
                </div>
                <div className="classic-current__metric">
                  <MetricValue
                    label="Sea-Level Pressure"
                    value={cur.pressure}
                    unit="hPa"
                    decimals={1}
                    size="md"
                    state={getMetricStatus(cur.pressure, metricOpts)}
                    source={sourceLabel}
                  />
                </div>
                <div className="classic-current__metric">
                  <MetricValue
                    label="Precipitation (1h)"
                    value={cur.precipitation}
                    unit="mm"
                    decimals={1}
                    size="md"
                    state={getMetricStatus(cur.precipitation, metricOpts)}
                    source={sourceLabel}
                  />
                </div>
                <div className="classic-current__metric">
                  <MetricValue
                    label="Surface Visibility"
                    value={cur.visibilityKm}
                    unit="km"
                    decimals={1}
                    size="md"
                    state={getMetricStatus(cur.visibilityKm, metricOpts)}
                    unavailableReason="Not reported by source"
                    source={sourceLabel}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Right Companion Panel: Truthful Official Hazard Posture */}
          <aside
            aria-labelledby="classic-alerts-heading"
            className="flex flex-col gap-4"
          >
            <div className="classic-current__heading">
              <div>
                <p className="mausam-eyebrow">SACHET / IMD CAP Feed</p>
                <h2
                  id="classic-alerts-heading"
                  className="text-xl font-bold tracking-tight text-[var(--m-text-primary)] mt-0.5"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Official Hazard Posture
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateToAnalyze('warnings')}
                className="text-xs font-semibold text-[var(--m-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer m-focus-ring rounded"
              >
                <span>Warnings Console</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="m-panel p-5 flex-1 flex flex-col justify-between gap-4">
              {sachetAvailability === 'UNAVAILABLE' ? (
                <div className="space-y-2">
                  <p className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--m-watch)]">
                    Feed Unavailable
                  </p>
                  <p className="text-sm text-[var(--m-text-primary)] leading-relaxed">
                    SACHET / IMD official CAP alert feed could not be reached right now. Absence of alerts cannot be confirmed until the feed reconnects.
                  </p>
                </div>
              ) : activeAlerts.length === 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--m-ok)]">
                    Verified Feed · 0 Active Alerts
                  </p>
                  <p className="text-sm text-[var(--m-text-secondary)] leading-relaxed">
                    No active severe weather alerts reported by SACHET/IMD for{' '}
                    <strong className="text-[var(--m-text-primary)]">{selectedLocation.state}</strong>
                    {retrievedFormatted ? (
                      <>
                        {' '}as of{' '}
                        <time
                          dateTime={fetchedAtIso ?? undefined}
                          className="font-mono text-[var(--m-text-primary)]"
                        >
                          {retrievedFormatted}
                        </time>
                      </>
                    ) : null}
                    .
                  </p>
                </div>
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {activeAlerts.slice(0, 4).map((alert) => {
                    const s = (alert.severity || '').toLowerCase();
                    const isSevere = s.includes('extreme') || s.includes('severe') || s.includes('red') || s.includes('danger');
                    const isAlert = s.includes('orange') || s.includes('warning') || s.includes('alert') || s.includes('high');
                    const isWatch = s.includes('yellow') || s.includes('watch') || s.includes('moderate') || s.includes('advisory');
                    const sevClass = isSevere
                      ? 'bg-[var(--mausam-danger-soft)] border-[var(--mausam-danger)]/40 text-[var(--mausam-danger)]'
                      : isAlert
                      ? 'bg-[var(--mausam-alert-soft)] border-[var(--mausam-alert)]/40 text-[var(--mausam-alert)]'
                      : isWatch
                      ? 'bg-[var(--mausam-warning-soft)] border-[var(--mausam-warning)]/40 text-[var(--mausam-warning)]'
                      : 'bg-[var(--mausam-accent-soft)] border-[var(--mausam-border-active)] text-[var(--mausam-accent)]';
                    const cardPriorityClass = isSevere
                      ? 'mausam-warning-card--severe'
                      : isAlert
                      ? 'mausam-warning-card--alert'
                      : isWatch
                      ? 'mausam-warning-card--watch'
                      : '';
                    const pulseDotClass = isSevere
                      ? 'mausam-warning-dot mausam-warning-dot--severe'
                      : isAlert
                      ? 'mausam-warning-dot mausam-warning-dot--alert'
                      : null;
                    const SevIcon = isSevere ? ShieldAlert : isAlert || isWatch ? AlertTriangle : Info;
                    return (
                      <li
                        key={alert.id}
                        className={`rounded-lg border border-[var(--m-border)] p-3 transition-colors ${cardPriorityClass}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[var(--m-text-primary)]">
                            {alert.title}
                          </span>
                          <span className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded border text-[10px] font-mono uppercase font-semibold ${sevClass}`}>
                            {pulseDotClass && <span className={pulseDotClass} aria-hidden="true" />}
                            <SevIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{alert.severity}</span>
                          </span>
                        </div>
                        <p className="text-xs text-[var(--m-text-secondary)] mt-1 leading-relaxed">
                          {alert.description}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="pt-3 border-t border-[var(--m-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--m-text-muted)]">
                <span className="min-w-0 break-words">Region: {selectedLocation.state || 'India'}</span>
                <button
                  type="button"
                  onClick={() => onNavigateToAnalyze('warnings')}
                  className="text-[var(--m-accent)] font-semibold hover:underline cursor-pointer whitespace-nowrap"
                >
                  Inspect district bulletins
                </button>
              </div>
            </div>
          </aside>
        </div>

        {/* 3. Next 24 Hours — Atmospheric Evolution */}
        <MausamReveal distance={14}>
          <ClassicHourlyEvolutionSection
            weatherBundle={weatherBundle}
            selectedLocation={selectedLocation}
            isLoading={isLoading}
            reduceMotion={reduceMotion}
          />
        </MausamReveal>

        {/* 4. Full-Width Linear 7-Day Forecast Table */}
        <MausamReveal distance={14}>
        <section
          aria-labelledby="classic-daily-heading"
          className="mt-10 pt-8 border-t border-[var(--m-border)]"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
            <div>
              <p className="mausam-eyebrow">Numerical Weather Guidance</p>
              <h2
                id="classic-daily-heading"
                className="text-xl font-bold tracking-tight text-[var(--m-text-primary)] mt-0.5"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                7-Day Model Outlook
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToAnalyze('forecast')}
              className="text-xs font-semibold text-[var(--m-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer m-focus-ring rounded"
            >
              <span>Full Forecast &amp; NWP</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {weatherBundle.daily.length === 0 ? (
            <div className="m-panel-inset p-4 text-xs text-[var(--m-text-muted)]">
              {isLoading
                ? 'Fetching latest 7-day model outlook…'
                : 'Daily outlook not reported by source.'}
            </div>
          ) : (
            <>
              <ClassicSevenDayTrendChart
                daily={weatherBundle.daily}
                reduceMotion={reduceMotion}
              />
              <div
                className="mausam-table-wrapper"
                data-scroll-region="table"
                role="region"
                aria-label="7-day weather forecast table"
                tabIndex={0}
              >
              <table className="mausam-table">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Condition</th>
                    <th>High / Low</th>
                    <th>Rain Chance</th>
                    <th>Precipitation</th>
                    <th>Wind</th>
                  </tr>
                </thead>
                <tbody>
                  {weatherBundle.daily.map((d, idx) => (
                    <tr key={`${d.day}-${idx}`}>
                      <td className="font-semibold">
                        {d.day}{' '}
                        <span className="text-[var(--m-text-muted)] font-normal ml-1">
                          {d.date}
                        </span>
                      </td>
                      <td>{d.condition}</td>
                      <td className="font-mono tabular-nums">
                        {d.high}°C / {d.low}°C
                      </td>
                      <td className="font-mono tabular-nums">
                        {d.rainProb !== null && d.rainProb !== undefined
                          ? `${d.rainProb}%`
                          : 'Not reported'}
                      </td>
                      <td className="font-mono tabular-nums">
                        {d.precipMm !== null && d.precipMm !== undefined
                          ? `${d.precipMm.toFixed(1)} mm`
                          : 'Not reported'}
                      </td>
                      <td className="font-mono tabular-nums">
                        {d.wind && d.wind !== '—' ? d.wind : 'Not reported'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </section>
        </MausamReveal>

        {/* 5. Data-Driven Weather Highlights & Conditional Sun / AQI / Sky Summary */}
        {(() => {
          const hourly24 = selectNext24Hours(weatherBundle.hourly, 24);
          const highlights = deriveWeatherHighlights(weatherBundle, hourly24);
          const sunItems: Array<{ label: string; value: string; note: string }> = [];
          if (cur.sunrise || cur.sunset) {
            sunItems.push({
              label: 'Sunrise / Sunset',
              value: `${cur.sunrise || '—'} / ${cur.sunset || '—'}`,
              note: cur.daylightDuration || 'Local solar ephemeris',
            });
          }
          const aqiNumeric = isFiniteNumber(cur.aqiIndex)
            ? cur.aqiIndex
            : isFiniteNumber(cur.aqi)
            ? cur.aqi
            : null;
          if (aqiNumeric !== null) {
            sunItems.push({
              label: 'Air Quality Index',
              value: `${Math.round(aqiNumeric)}`,
              note: cur.aqiStatus && cur.aqiStatus !== 'Unavailable' ? cur.aqiStatus : 'Check AQI tab for scale',
            });
          }
          if (isFiniteNumber(cur.uvIndex)) {
            sunItems.push({
              label: 'UV Index',
              value: formatFiniteNumber(cur.uvIndex, 1),
              note: cur.uvDescription || 'Reported by weather source',
            });
          }
          if (isFiniteNumber(cur.cloudCover)) {
            sunItems.push({
              label: 'Cloud Cover',
              value: `${Math.round(cur.cloudCover)}%`,
              note: 'Current total sky fraction',
            });
          }
          if (isFiniteNumber(cur.dewPoint)) {
            sunItems.push({
              label: 'Dew Point',
              value: `${formatFiniteNumber(cur.dewPoint, 1)}°C`,
              note: 'Surface moisture temperature',
            });
          }

          if (highlights.length === 0 && sunItems.length === 0) return null;

          return (
            <MausamReveal distance={14}>
              <section
                aria-labelledby="classic-highlights-heading"
                data-testid="classic-highlights-section"
                className="mt-10 pt-8 border-t border-[var(--m-border)] space-y-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div>
                    <p className="mausam-eyebrow">Data-Driven Briefing</p>
                    <h2
                      id="classic-highlights-heading"
                      className="text-xl font-bold tracking-tight text-[var(--m-text-primary)] mt-0.5 inline-flex items-center gap-2"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      <Sun className="w-4 h-4 text-[var(--m-accent)]" aria-hidden="true" />
                      <span>Weather Highlights &amp; Context</span>
                    </h2>
                  </div>
                </div>

                {highlights.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {highlights.map((h) => {
                      const toneBorder =
                        h.tone === 'danger'
                          ? 'border-[var(--m-danger)]/40'
                          : h.tone === 'watch'
                          ? 'border-[var(--m-watch)]/40'
                          : h.tone === 'ok'
                          ? 'border-[var(--m-ok)]/35'
                          : 'border-[var(--m-border)]';
                      return (
                        <article
                          key={h.id}
                          className={`m-panel p-4 border ${toneBorder} flex flex-col gap-1 min-w-0`}
                        >
                          <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--m-text-muted)]">
                            {h.label}
                          </span>
                          <span className="text-lg font-bold tabular-nums text-[var(--m-text-primary)]">
                            {h.value}
                          </span>
                          <span className="text-xs text-[var(--m-text-secondary)] leading-snug break-words">
                            {h.detail}
                          </span>
                        </article>
                      );
                    })}
                  </div>
                )}

                {sunItems.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {sunItems.map((item) => (
                      <div
                        key={item.label}
                        className="m-panel-inset px-3.5 py-3 flex flex-col gap-0.5 min-w-0"
                      >
                        <span className="text-[10.5px] font-mono uppercase tracking-wider text-[var(--m-text-muted)] truncate">
                          {item.label}
                        </span>
                        <span className="text-sm font-bold tabular-nums text-[var(--m-text-primary)] break-words">
                          {item.value}
                        </span>
                        <span className="text-[11px] text-[var(--m-text-muted)] leading-snug break-words">
                          {item.note}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </MausamReveal>
          );
        })()}

        {/* 6. Grouped Editorial Meteorological Directory (3 Columns on Desktop) */}
        <MausamReveal distance={14}>
        <section
          aria-labelledby="classic-directory-heading"
          className="classic-page__sections"
        >
          <div className="mb-6">
            <p className="mausam-eyebrow">Direct Domain Index</p>
            <h2
              id="classic-directory-heading"
              className="text-xl font-bold tracking-tight text-[var(--m-text-primary)] mt-0.5"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Meteorological Sections
            </h2>
          </div>

          <div className="classic-page__section-groups">
            {DOMAIN_SECTION_GROUPS.map((group) => (
              <div key={group.heading} className="classic-page__section-group">
                <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--m-text-muted)] pb-2 border-b border-[var(--m-border)]">
                  {group.heading}
                </h3>
                {group.items.map((item) => (
                  <FocusFrame key={item.tab} className="rounded-[10px]">
                    <button
                      type="button"
                      onClick={() => onNavigateToAnalyze(item.tab)}
                      className="classic-page__section-link w-full"
                    >
                      <div className="flex items-start justify-between gap-3 w-full">
                        <span className="text-sm font-bold text-[var(--m-text-primary)]">
                          {item.title}
                        </span>
                        <ArrowUpRight className="w-4 h-4 text-[var(--m-accent)] shrink-0 mt-0.5" />
                      </div>
                      <p className="text-xs text-[var(--m-text-secondary)] leading-relaxed m-0">
                        {item.summary}
                      </p>
                    </button>
                  </FocusFrame>
                ))}
              </div>
            ))}
          </div>
        </section>
        </MausamReveal>
      </div>
    </div>
  );
};
