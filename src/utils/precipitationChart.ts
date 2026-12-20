// ====================================================================
// MAUSAM 7-Day Precipitation Accumulation Series Helper
// Pure zero-React helper strictly preserving null for missing telemetry.
// ====================================================================

import type { DailyForecastItem } from '../types';

export type PrecipitationIntensityTier =
  | 'unavailable'
  | 'dry'
  | 'light'
  | 'moderate'
  | 'heavy'
  | 'extreme';

export interface PrecipitationBarPoint {
  day: string;
  date: string;
  axisLabel: string;
  precipMm: number | null;
  cumulativeMm: number | null;
  rainProb: number | null;
  condition: string;
  tier: PrecipitationIntensityTier;
}

export interface PrecipitationSummaryStats {
  totalMm: number;
  maxDailyMm: number;
  maxCumulativeMm: number;
  peakDay: PrecipitationBarPoint;
  wetDays: number;
  validDays: number;
  totalDays: number;
  dailyDomainMax: number;
  cumulativeDomainMax: number;
}

export interface PrecipitationChartModel {
  points: PrecipitationBarPoint[];
  stats: PrecipitationSummaryStats | null;
}

const isFiniteNum = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * Classifies daily precipitation accumulation (mm) into an objective intensity band.
 */
export function classifyPrecipitationIntensity(
  precipMm: number | null
): PrecipitationIntensityTier {
  if (precipMm === null) return 'unavailable';
  if (precipMm < 0.1) return 'dry';
  if (precipMm < 10) return 'light';
  if (precipMm < 35) return 'moderate';
  if (precipMm < 65) return 'heavy';
  return 'extreme';
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function computeNiceAxisMax(maxValue: number): number {
  if (maxValue <= 0) return 5;
  if (maxValue <= 4) return Math.ceil(maxValue + 1);
  if (maxValue <= 15) return Math.ceil(maxValue / 5) * 5;
  if (maxValue <= 60) return Math.ceil(maxValue / 10) * 10;
  return Math.ceil(maxValue / 20) * 20;
}

/**
 * Builds the 7-day precipitation accumulation bar chart model.
 * Preserves null for missing precipMm values — never fabricates zeros or estimates.
 */
export function buildSevenDayPrecipitationModel(
  daily: readonly DailyForecastItem[] | null | undefined
): PrecipitationChartModel {
  const sliced = Array.isArray(daily) ? daily.slice(0, 7) : [];
  let runningTotal = 0;
  let validDays = 0;
  let wetDays = 0;
  let peakDay: PrecipitationBarPoint | null = null;

  const points: PrecipitationBarPoint[] = sliced.map((item, idx) => {
    const rawPrecip = isFiniteNum(item.precipMm)
      ? Math.max(0, roundToOneDecimal(item.precipMm))
      : null;

    let cumulativeMm: number | null = null;
    if (rawPrecip !== null) {
      runningTotal = roundToOneDecimal(runningTotal + rawPrecip);
      cumulativeMm = runningTotal;
      validDays += 1;
      if (rawPrecip >= 0.1) {
        wetDays += 1;
      }
    }

    const rainProb = isFiniteNum(item.rainProb)
      ? Math.max(0, Math.min(100, Math.round(item.rainProb)))
      : null;

    const dayLabel =
      typeof item.day === 'string' && item.day.trim().length > 0
        ? item.day.trim()
        : `Day ${idx + 1}`;
    const dateLabel =
      typeof item.date === 'string' && item.date.trim().length > 0
        ? item.date.trim()
        : '';

    const point: PrecipitationBarPoint = {
      day: dayLabel,
      date: dateLabel,
      axisLabel: dayLabel,
      precipMm: rawPrecip,
      cumulativeMm,
      rainProb,
      condition:
        typeof item.condition === 'string' && item.condition.trim().length > 0
          ? item.condition.trim()
          : '—',
      tier: classifyPrecipitationIntensity(rawPrecip),
    };

    if (
      rawPrecip !== null &&
      (peakDay === null || (peakDay.precipMm !== null && rawPrecip > peakDay.precipMm))
    ) {
      peakDay = point;
    }

    return point;
  });

  if (validDays === 0 || peakDay === null) {
    return { points, stats: null };
  }

  const maxDailyMm = peakDay.precipMm ?? 0;
  const maxCumulativeMm = runningTotal;

  return {
    points,
    stats: {
      totalMm: runningTotal,
      maxDailyMm,
      maxCumulativeMm,
      peakDay,
      wetDays,
      validDays,
      totalDays: points.length,
      dailyDomainMax: computeNiceAxisMax(maxDailyMm),
      cumulativeDomainMax: computeNiceAxisMax(maxCumulativeMm),
    },
  };
}
