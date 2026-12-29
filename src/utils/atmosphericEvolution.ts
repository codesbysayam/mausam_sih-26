// ====================================================================
// Shared Atmospheric Telemetry & Hourly Evolution Helpers
// Pure, zero-fabrication formatters and chart geometry utilities shared
// by AnalyzeWorkspace and ClassicWorkspace.
// ====================================================================

import type { HourlyForecastItem } from '../types';
import type { WeatherDataBundle } from '../services/weatherService';

export type ProbabilityUnit = 'percent' | 'fraction';

export type BundleFreshnessStatus = 'loading' | 'live' | 'recent' | 'stale' | 'unavailable';

export interface ResolvedBundleProvenance {
  status: BundleFreshnessStatus;
  statusLabel: string;
  isLoading: boolean;
  isStale: boolean;
  isUnavailable: boolean;
  isModelData: boolean;
  hasMixedSources: boolean;
  sourceLabel: string;
  observedAtIso: string | null;
  validAtIso: string | null;
  fetchedAtIso: string | null;
  observedLabel: string | null;
  validLabel: string | null;
  fetchedLabel: string | null;
}

export interface NormalizedHourlyPoint {
  index: number;
  label: string;
  validAt: string | null;
  isNow: boolean;
  temp: number | null;
  rainProbPct: number | null;
  precipMm: number | null;
  windSpeed: number | null;
  windGusts: number | null;
  windDirection: string | null;
  cloudCover: number | null;
  humidity: number | null;
}

export interface TemperatureDomain {
  minTemp: number | null;
  maxTemp: number | null;
  domainMin: number | null;
  domainMax: number | null;
  validCount: number;
  hasGap: boolean;
}

export interface TemperatureMarker {
  index: number;
  label: string;
  validAt: string | null;
  temp: number;
  x: number;
  y: number;
  isNow: boolean;
}

export interface TemperatureChartGeometry {
  domain: TemperatureDomain;
  segments: string[];
  markers: TemperatureMarker[];
  baselineY: number;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Formats a finite numeric reading with fixed precision.
 * Never fabricates fallback numbers and never outputs NaN / Infinity.
 */
export function formatFiniteNumber(value: unknown, digits = 0): string {
  if (!isFiniteNumber(value)) return '—';
  const safeDigits = Math.max(0, Math.min(4, Math.floor(digits)));
  return value.toFixed(safeDigits);
}

/**
 * Normalizes precipitation probability with an explicit unit contract.
 * Preserves null/undefined/non-finite inputs as null (never converts missing to 0).
 */
export function normalizePrecipitationProbability(
  value: unknown,
  unit: ProbabilityUnit
): number | null {
  if (!isFiniteNumber(value)) return null;
  const scaled = unit === 'fraction' ? value * 100 : value;
  if (!Number.isFinite(scaled)) return null;
  const clamped = Math.min(100, Math.max(0, scaled));
  return Math.round(clamped);
}

/**
 * Formats an ISO timestamp in the location's IANA timezone when valid,
 * falling back safely to Asia/Kolkata (IST) if the timezone is missing or invalid.
 * Returns null if the input timestamp is missing or unparseable.
 */
export function formatTimeInZone(
  iso?: string | null,
  timeZone?: string | null,
  options: { includeDate?: boolean; includeZone?: boolean } = {}
): string | null {
  if (!iso || typeof iso !== 'string') return null;
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.getTime())) return null;

  const { includeDate = false, includeZone = true } = options;
  const candidateZone =
    typeof timeZone === 'string' && timeZone.trim().length > 0
      ? timeZone.trim()
      : 'Asia/Kolkata';

  let activeZone = candidateZone;
  try {
    new Intl.DateTimeFormat('en-IN', { timeZone: activeZone });
  } catch {
    activeZone = 'Asia/Kolkata';
  }

  const fmtOptions: Intl.DateTimeFormatOptions = {
    timeZone: activeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  };
  if (includeDate) {
    fmtOptions.weekday = 'short';
    fmtOptions.day = 'numeric';
    fmtOptions.month = 'short';
    fmtOptions.year = 'numeric';
  }

  const formatted = new Intl.DateTimeFormat('en-IN', fmtOptions).format(parsed);
  if (!includeZone) return formatted;

  if (activeZone === 'Asia/Kolkata') {
    return `${formatted} IST`;
  }

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: activeZone,
      timeZoneName: 'short',
    }).formatToParts(parsed);
    const tzName = parts.find((p) => p.type === 'timeZoneName')?.value;
    return tzName ? `${formatted} ${tzName}` : formatted;
  } catch {
    return formatted;
  }
}

function normalizeProviderToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Resolves truthful status, source label, and distinct observation / valid /
 * retrieval timestamps from a WeatherDataBundle without inventing values.
 */
export function resolveBundleProvenance(
  bundle: WeatherDataBundle,
  timeZone?: string | null,
  options: { isLoadingOverride?: boolean } = {}
): ResolvedBundleProvenance {
  const cur = bundle.current;
  const curProv = cur.provenance;
  const bundleProv = bundle.provenance;

  const isLoading = Boolean(options.isLoadingOverride) || cur.observationStatus === 'LOADING';
  const isStale = cur.observationStatus === 'STALE' || (!isLoading && bundle.isLive === false && cur.observationStatus !== 'UNAVAILABLE');
  const isUnavailable = cur.observationStatus === 'UNAVAILABLE';
  const isModelData = curProv?.isModelData ?? bundleProv?.isModelData ?? true;
  const isStationObs = curProv?.isStationObservation ?? bundleProv?.isStationObservation ?? false;

  const curSourceRaw = (curProv?.provider || cur.source || '').trim();
  const bundleProviderRaw = (bundleProv?.provider || '').trim();

  let hasMixedSources = false;
  if (curSourceRaw && bundleProviderRaw) {
    const a = normalizeProviderToken(curSourceRaw);
    const b = normalizeProviderToken(bundleProviderRaw);
    if (a && b && !a.includes(b) && !b.includes(a)) {
      hasMixedSources = true;
    }
  }

  const baseProvider = curSourceRaw || bundleProviderRaw;
  const sourceLabel = hasMixedSources
    ? 'Sources vary by metric'
    : baseProvider
    ? curProv?.provider || !baseProvider.includes('(')
      ? `${baseProvider} (${isModelData ? 'Model Grid' : isStationObs ? 'Station Observation' : 'Forecast Feed'})`
      : baseProvider
    : 'Source unavailable';

  const observedAtIso = curProv?.observedAt ?? cur.observedAt ?? bundleProv?.observedAt ?? null;
  const validAtIso = curProv?.validAt ?? cur.validAt ?? bundleProv?.validAt ?? null;
  const fetchedAtIso =
    curProv?.fetchedAt ??
    cur.fetchedAt ??
    bundleProv?.fetchedAt ??
    (bundle.lastFetchedAt instanceof Date && Number.isFinite(bundle.lastFetchedAt.getTime())
      ? bundle.lastFetchedAt.toISOString()
      : null);

  const observedLabel = formatTimeInZone(observedAtIso, timeZone, { includeDate: true });
  const validLabel = formatTimeInZone(validAtIso, timeZone, { includeDate: true });
  const fetchedLabel = formatTimeInZone(fetchedAtIso, timeZone, { includeDate: true });

  let status: BundleFreshnessStatus;
  let statusLabel: string;
  if (isLoading) {
    status = 'loading';
    statusLabel = 'Updating…';
  } else if (isUnavailable) {
    status = 'unavailable';
    statusLabel = 'Unavailable';
  } else if (isStale) {
    status = 'stale';
    statusLabel = 'Stale / Cached';
  } else if (cur.observationStatus === 'RECENT') {
    status = 'recent';
    statusLabel = isModelData ? 'Recent Model Run' : 'Recent Observation';
  } else {
    status = 'live';
    statusLabel = isModelData ? 'Model Forecast' : 'Live Observation';
  }

  return {
    status,
    statusLabel,
    isLoading,
    isStale,
    isUnavailable,
    isModelData,
    hasMixedSources,
    sourceLabel,
    observedAtIso,
    validAtIso,
    fetchedAtIso,
    observedLabel,
    validLabel,
    fetchedLabel,
  };
}

/**
 * Selects up to `maxCount` chronological hourly forecast records starting at
 * the `isNow` marker when present. Never fabricates or interpolates missing fields.
 */
export function selectNext24Hours(
  hourly: readonly HourlyForecastItem[] | null | undefined,
  maxCount = 24
): NormalizedHourlyPoint[] {
  if (!Array.isArray(hourly) || hourly.length === 0 || maxCount <= 0) {
    return [];
  }

  const nowIdx = hourly.findIndex((item) => item?.isNow === true);
  const startIdx = nowIdx >= 0 ? nowIdx : 0;
  const sliced = hourly.slice(startIdx, startIdx + maxCount);

  const allHaveValidIso =
    sliced.length > 1 &&
    sliced.every((item) => {
      if (!item?.validAt || typeof item.validAt !== 'string') return false;
      return Number.isFinite(new Date(item.validAt).getTime());
    });

  const ordered = allHaveValidIso
    ? [...sliced].sort((a, b) => new Date(a.validAt as string).getTime() - new Date(b.validAt as string).getTime())
    : sliced;

  return ordered.map((item, index) => {
    const rawProb =
      item?.precipitationProbability !== undefined
        ? item.precipitationProbability
        : item?.rainProb;
    const rawDir = typeof item?.windDirection === 'string' ? item.windDirection.trim() : '';

    return {
      index,
      label: typeof item?.time === 'string' && item.time.trim().length > 0 ? item.time.trim() : '—',
      validAt: typeof item?.validAt === 'string' && Number.isFinite(new Date(item.validAt).getTime())
        ? item.validAt
        : null,
      isNow: Boolean(item?.isNow),
      temp: isFiniteNumber(item?.temp) ? item.temp : null,
      rainProbPct: normalizePrecipitationProbability(rawProb, 'percent'),
      precipMm: isFiniteNumber(item?.precipitation) && item.precipitation >= 0 ? item.precipitation : null,
      windSpeed: isFiniteNumber(item?.windSpeed) && item.windSpeed >= 0 ? item.windSpeed : null,
      windGusts: isFiniteNumber(item?.windGusts) && item.windGusts >= 0 ? item.windGusts : null,
      windDirection: rawDir && rawDir !== '—' ? rawDir : null,
      cloudCover:
        isFiniteNumber(item?.cloudCover) && item.cloudCover >= 0 && item.cloudCover <= 100
          ? Math.round(item.cloudCover)
          : null,
      humidity:
        isFiniteNumber(item?.humidity) && item.humidity >= 0 && item.humidity <= 100
          ? Math.round(item.humidity)
          : null,
    };
  });
}

/**
 * Computes actual temperature extrema and padded visual domain.
 * Applies +/-1°C visual padding when minTemp === maxTemp without altering real readings.
 */
export function computeTemperatureDomain(
  points: readonly NormalizedHourlyPoint[]
): TemperatureDomain {
  const validTemps: number[] = [];
  let firstValidIdx = -1;
  let lastValidIdx = -1;

  for (let i = 0; i < points.length; i++) {
    const t = points[i]?.temp;
    if (isFiniteNumber(t)) {
      validTemps.push(t);
      if (firstValidIdx === -1) firstValidIdx = i;
      lastValidIdx = i;
    }
  }

  if (validTemps.length === 0) {
    return {
      minTemp: null,
      maxTemp: null,
      domainMin: null,
      domainMax: null,
      validCount: 0,
      hasGap: points.length > 0,
    };
  }

  const minTemp = Math.min(...validTemps);
  const maxTemp = Math.max(...validTemps);
  const pad = minTemp === maxTemp ? 1 : Math.max(0.5, (maxTemp - minTemp) * 0.14);

  let hasGap = false;
  for (let i = firstValidIdx; i <= lastValidIdx; i++) {
    if (!isFiniteNumber(points[i]?.temp)) {
      hasGap = true;
      break;
    }
  }

  return {
    minTemp,
    maxTemp,
    domainMin: minTemp - pad,
    domainMax: maxTemp + pad,
    validCount: validTemps.length,
    hasGap,
  };
}

/**
 * Builds SVG path segments for contiguous runs of valid finite temperatures.
 * Breaks paths across missing values so gaps are never interpolated.
 * Single isolated points produce marker coordinates without misleading line segments.
 */
export function buildTemperaturePathSegments(
  points: readonly NormalizedHourlyPoint[],
  width = 720,
  height = 176,
  padding: { top: number; right: number; bottom: number; left: number } = {
    top: 20,
    right: 22,
    bottom: 26,
    left: 42,
  }
): TemperatureChartGeometry {
  const domain = computeTemperatureDomain(points);
  const baselineY = height - padding.bottom;

  if (
    points.length === 0 ||
    domain.domainMin === null ||
    domain.domainMax === null ||
    domain.validCount === 0
  ) {
    return { domain, segments: [], markers: [], baselineY };
  }

  const plotW = Math.max(1, width - padding.left - padding.right);
  const plotH = Math.max(1, height - padding.top - padding.bottom);
  const range = Math.max(0.001, domain.domainMax - domain.domainMin);

  const getX = (idx: number) =>
    points.length === 1
      ? padding.left + plotW / 2
      : padding.left + (idx / (points.length - 1)) * plotW;

  const getY = (temp: number) =>
    padding.top + ((domain.domainMax as number) - temp) / range * plotH;

  const segments: string[] = [];
  const markers: TemperatureMarker[] = [];
  let activeRun: Array<{ x: number; y: number }> = [];

  const flushRun = () => {
    if (activeRun.length >= 2) {
      const d = activeRun
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
        .join(' ');
      segments.push(d);
    }
    activeRun = [];
  };

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!isFiniteNumber(pt.temp)) {
      flushRun();
      continue;
    }
    const x = getX(i);
    const y = getY(pt.temp);
    activeRun.push({ x, y });
    markers.push({
      index: pt.index,
      label: pt.label,
      validAt: pt.validAt,
      temp: pt.temp,
      x,
      y,
      isNow: pt.isNow,
    });
  }
  flushRun();

  return { domain, segments, markers, baselineY };
}

export interface WeatherHighlight {
  id: string;
  label: string;
  value: string;
  detail: string;
  tone: 'accent' | 'ok' | 'watch' | 'danger';
}

/**
 * Derives concise weather highlights strictly from actual finite telemetry in the
 * weather bundle. Never invents filler highlights or fabricates missing fields.
 */
export function deriveWeatherHighlights(
  bundle: WeatherDataBundle,
  hours: readonly NormalizedHourlyPoint[]
): WeatherHighlight[] {
  const highlights: WeatherHighlight[] = [];
  const cur = bundle.current;
  const alerts = Array.isArray(bundle.alerts) ? bundle.alerts : [];

  if (alerts.length > 0) {
    highlights.push({
      id: 'active-alerts',
      label: 'Official Warnings',
      value: `${alerts.length} Active`,
      detail: alerts[0]?.title || 'Review SACHET / IMD alert posture',
      tone: 'danger',
    });
  }

  const tempPoints = hours.filter((h): h is NormalizedHourlyPoint & { temp: number } => isFiniteNumber(h.temp));
  if (tempPoints.length >= 2) {
    let warmest = tempPoints[0];
    let coolest = tempPoints[0];
    for (const pt of tempPoints) {
      if (pt.temp > warmest.temp) warmest = pt;
      if (pt.temp < coolest.temp) coolest = pt;
    }
    const swing = warmest.temp - coolest.temp;
    highlights.push({
      id: 'temp-peak',
      label: '24h High / Low',
      value: `${formatFiniteNumber(warmest.temp, 0)}° / ${formatFiniteNumber(coolest.temp, 0)}°C`,
      detail: `Peak near ${warmest.label} · Low near ${coolest.label}`,
      tone: swing >= 8 ? 'watch' : 'accent',
    });
    if (swing >= 6) {
      highlights.push({
        id: 'temp-swing',
        label: 'Temperature Swing',
        value: `${formatFiniteNumber(swing, 0)}°C`,
        detail: `Diurnal range over next ${hours.length} hours`,
        tone: 'watch',
      });
    }
  }

  const rainPoints = hours.filter(
    (h): h is NormalizedHourlyPoint & { rainProbPct: number } => h.rainProbPct !== null
  );
  if (rainPoints.length > 0) {
    let peakRain = rainPoints[0];
    for (const pt of rainPoints) {
      if (pt.rainProbPct > peakRain.rainProbPct) peakRain = pt;
    }
    if (peakRain.rainProbPct > 0) {
      highlights.push({
        id: 'rain-peak',
        label: 'Peak Rain Chance',
        value: `${peakRain.rainProbPct}%`,
        detail: `Highest probability near ${peakRain.label}`,
        tone: peakRain.rainProbPct >= 60 ? 'watch' : 'accent',
      });
    }
  }

  const windPoints = hours.filter(
    (h): h is NormalizedHourlyPoint & { windSpeed: number } => isFiniteNumber(h.windSpeed)
  );
  if (windPoints.length > 0) {
    let strongest = windPoints[0];
    for (const pt of windPoints) {
      const ptPeak = isFiniteNumber(pt.windGusts) ? Math.max(pt.windSpeed, pt.windGusts) : pt.windSpeed;
      const curPeak = isFiniteNumber(strongest.windGusts)
        ? Math.max(strongest.windSpeed, strongest.windGusts)
        : strongest.windSpeed;
      if (ptPeak > curPeak) strongest = pt;
    }
    const gustNote = isFiniteNumber(strongest.windGusts)
      ? ` (gusts ${formatFiniteNumber(strongest.windGusts, 0)} km/h)`
      : '';
    if (strongest.windSpeed > 0 || isFiniteNumber(strongest.windGusts)) {
      highlights.push({
        id: 'wind-peak',
        label: 'Strongest Wind',
        value: `${formatFiniteNumber(strongest.windSpeed, 0)} km/h`,
        detail: `Expected near ${strongest.label}${gustNote}`,
        tone: (strongest.windGusts ?? strongest.windSpeed) >= 35 ? 'watch' : 'ok',
      });
    }
  }

  if (isFiniteNumber(cur.uvIndex) && cur.uvIndex >= 6) {
    highlights.push({
      id: 'uv-high',
      label: 'Elevated UV Index',
      value: formatFiniteNumber(cur.uvIndex, 1),
      detail: cur.uvDescription || 'High UV exposure reported by source',
      tone: cur.uvIndex >= 8 ? 'danger' : 'watch',
    });
  }

  const aqiVal = isFiniteNumber(cur.aqiIndex) ? cur.aqiIndex : isFiniteNumber(cur.aqi) ? cur.aqi : null;
  if (aqiVal !== null && aqiVal >= 100) {
    highlights.push({
      id: 'aqi-alert',
      label: 'Air Quality',
      value: `AQI ${Math.round(aqiVal)}`,
      detail: cur.aqiStatus !== 'Unavailable' ? cur.aqiStatus : 'Check Air Quality tab for scale details',
      tone: aqiVal >= 200 ? 'danger' : 'watch',
    });
  }

  return highlights;
}

