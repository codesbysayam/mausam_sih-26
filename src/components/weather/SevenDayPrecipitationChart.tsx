import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { CloudRain, Droplets } from 'lucide-react';
import type { DailyForecastItem, LocationRecord } from '../../types';
import { DataPanel, SectionHeading, UnavailableState } from '../ui/ObservatoryPrimitives';
import { formatLocationShort } from '../../utils/locationFormatter';
import { SectionReveal, useMausamMotion } from '../../motion';
import {
  buildSevenDayPrecipitationModel,
  type PrecipitationBarPoint,
  type PrecipitationIntensityTier,
} from '../../utils/precipitationChart';

export interface SevenDayPrecipitationChartProps {
  daily: DailyForecastItem[];
  location?: LocationRecord;
  source?: string;
  lastUpdated?: string | null;
}

type ChartMode = 'daily' | 'cumulative';

const TIER_COLORS: Record<PrecipitationIntensityTier, string> = {
  unavailable: 'transparent',
  dry: '#2A2F3D',
  light: '#93C5FD',
  moderate: '#3B82F6',
  heavy: '#F97316',
  extreme: '#EF4444',
};

const TIER_LABELS: Record<PrecipitationIntensityTier, string> = {
  unavailable: 'Not reported',
  dry: 'Dry',
  light: 'Light',
  moderate: 'Moderate',
  heavy: 'Heavy',
  extreme: 'Extreme',
};

const CustomPrecipTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ payload: PrecipitationBarPoint }>;
  mode: ChartMode;
}> = ({ active, payload, mode }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-lg border border-[var(--m-border-strong)] bg-[var(--m-surface-1)] px-3 py-2.5 shadow-lg text-xs min-w-[190px]">
      <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[var(--m-border)]">
        <span className="font-semibold text-[var(--m-text-primary)]">{pt.day}</span>
        {pt.date && (
          <span className="font-mono text-[10px] text-[var(--m-text-muted)] tabular-nums">
            {pt.date}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-3">
          <span className="font-sans text-[var(--m-text-muted)]">Daily Total</span>
          <span
            className={`font-bold ${
              mode === 'daily' ? 'text-[var(--m-accent)]' : 'text-[var(--m-text-primary)]'
            }`}
          >
            {pt.precipMm !== null ? `${pt.precipMm.toFixed(1)} mm` : 'Not reported'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="font-sans text-[var(--m-text-muted)]">Cumulative</span>
          <span
            className={`font-semibold ${
              mode === 'cumulative' ? 'text-[var(--m-accent)]' : 'text-[var(--m-text-secondary)]'
            }`}
          >
            {pt.cumulativeMm !== null ? `${pt.cumulativeMm.toFixed(1)} mm` : 'Not reported'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="font-sans text-[var(--m-text-muted)]">Rain Prob</span>
          <span className="text-[var(--m-text-primary)]">
            {pt.rainProb !== null ? `${pt.rainProb}%` : '—'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="font-sans text-[var(--m-text-muted)]">Intensity</span>
          <span
            className="text-[11px] font-sans font-medium"
            style={{
              color:
                pt.tier === 'unavailable' || pt.tier === 'dry'
                  ? 'var(--m-text-secondary)'
                  : TIER_COLORS[pt.tier],
            }}
          >
            {TIER_LABELS[pt.tier]}
          </span>
        </div>
      </div>

      {pt.condition && pt.condition !== '—' && (
        <div className="mt-1.5 pt-1.5 border-t border-[var(--m-border)] text-[11px] font-sans text-[var(--m-text-secondary)]">
          {pt.condition}
        </div>
      )}
    </div>
  );
};

export const SevenDayPrecipitationChart: React.FC<SevenDayPrecipitationChartProps> = ({
  daily = [],
  location,
  source,
  lastUpdated,
}) => {
  const { reducedMotion } = useMausamMotion();
  const [mode, setMode] = useState<ChartMode>('daily');

  const model = useMemo(() => buildSevenDayPrecipitationModel(daily), [daily]);
  const locationLabel = location ? formatLocationShort(location) : 'Selected Location';

  if (!model.stats) {
    return (
      <DataPanel id="weather-seven-day-precipitation-chart">
        <UnavailableState
          title="7-Day Precipitation Accumulation Unavailable"
          reason="Verified daily rainfall accumulation totals (precipitation_sum) are not currently reported for this location."
          source={source || 'Open-Meteo Daily Model Grid'}
        />
      </DataPanel>
    );
  }

  const { stats, points } = model;
  const activeKey = mode === 'daily' ? 'precipMm' : 'cumulativeMm';
  const domainMax = mode === 'daily' ? stats.dailyDomainMax : stats.cumulativeDomainMax;
  const hasPartialMissing = stats.validDays < stats.totalDays;

  return (
    <SectionReveal>
      <DataPanel id="weather-seven-day-precipitation-chart" className="flex flex-col gap-4">
        <SectionHeading
          title="7-Day Precipitation Accumulation"
          subtitle={`Forecast daily rainfall totals and running accumulation for ${locationLabel} (mm)`}
          icon={<CloudRain className="w-4 h-4" />}
          action={
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
              <div className="flex items-center gap-1.5 text-[var(--m-text-secondary)] whitespace-nowrap">
                <Droplets className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
                <span className="text-[var(--m-text-muted)] font-sans">7-Day Total</span>
                <strong className="text-[var(--m-text-primary)]">
                  {stats.totalMm.toFixed(1)} mm
                </strong>
                <span aria-hidden="true" className="text-[var(--m-border-strong)] mx-0.5">
                  ·
                </span>
                <span className="text-[var(--m-text-muted)] font-sans">Peak</span>
                <strong className="text-[var(--m-text-primary)]">
                  {stats.maxDailyMm.toFixed(1)} mm
                </strong>
                <span className="text-[10px] text-[var(--m-text-muted)] hidden sm:inline">
                  ({stats.peakDay.day})
                </span>
                <span aria-hidden="true" className="text-[var(--m-border-strong)] mx-0.5 hidden md:inline">
                  ·
                </span>
                <span className="text-[var(--m-text-muted)] font-sans hidden md:inline">
                  Wet Days
                </span>
                <strong className="text-[var(--m-text-primary)] hidden md:inline">
                  {stats.wetDays}/{stats.validDays}
                </strong>
              </div>

              <div
                role="group"
                aria-label="Precipitation chart mode"
                className="inline-flex items-center bg-[var(--m-surface-inset)] border border-[var(--m-border)] rounded-md p-0.5 gap-0.5"
              >
                {(['daily', 'cumulative'] as const).map((option) => {
                  const active = mode === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setMode(option)}
                      aria-pressed={active}
                      className={`ms-kinetic-trigger px-2.5 py-1 rounded-[5px] text-[10px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap m-focus-ring ${
                        active
                          ? 'bg-[var(--m-accent)] text-[var(--m-on-accent)]'
                          : 'text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)]'
                      }`}
                    >
                      {option === 'daily' ? 'Daily' : 'Cumulative'}
                    </button>
                  );
                })}
              </div>
            </div>
          }
        />

        {/* Legend & Provenance Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--m-text-muted)]">
          {mode === 'daily' ? (
            <div className="flex flex-wrap items-center gap-3 text-[10.5px]">
              <span className="inline-flex items-center gap-1.5 text-[var(--m-text-secondary)]">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#2A2F3D] inline-block" />
                Dry 0
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--m-text-secondary)]">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#93C5FD] inline-block" />
                Light &lt;10
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--m-text-secondary)]">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#3B82F6] inline-block" />
                Mod 10+
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--m-text-secondary)]">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#F97316] inline-block" />
                Heavy 35+
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--m-text-secondary)]">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#EF4444] inline-block" />
                Extreme 65+ mm
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[10.5px] text-[var(--m-text-secondary)]">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--m-accent)] inline-block" />
              <span>Running 7-day cumulative accumulation (mm)</span>
            </div>
          )}

          <span className="font-mono text-[10px] tabular-nums">
            Source: {source || 'Open-Meteo'} · {stats.validDays}/{stats.totalDays} days reported
            {hasPartialMissing ? ' · gaps omitted' : ''}
            {lastUpdated ? ` · Synced ${lastUpdated}` : ''}
          </span>
        </div>

        {/* Responsive Recharts Bar Chart */}
        <div className="m-panel-inset p-3 sm:p-4">
          <div
            className="w-full h-[230px] sm:h-[260px]"
            role="img"
            aria-label={`7-day ${mode} precipitation accumulation bar chart for ${locationLabel}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={points}
                margin={{ top: 14, right: 16, left: -8, bottom: 4 }}
                barCategoryGap="22%"
              >
                <CartesianGrid
                  stroke="var(--m-border)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="axisLabel"
                  stroke="var(--m-text-muted)"
                  tick={{
                    fill: 'var(--m-text-muted)',
                    fontSize: 11,
                    fontFamily: 'var(--font-mono)',
                  }}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--m-border)' }}
                />
                <YAxis
                  stroke="var(--m-text-muted)"
                  tick={{
                    fill: 'var(--m-text-muted)',
                    fontSize: 11,
                    fontFamily: 'var(--font-mono)',
                  }}
                  tickLine={false}
                  axisLine={false}
                  domain={[0, domainMax]}
                  tickFormatter={(v: number) => `${v}`}
                  width={40}
                  label={{
                    value: 'mm',
                    position: 'insideTopLeft',
                    offset: -4,
                    fill: 'var(--m-text-muted)',
                    fontSize: 10,
                    fontFamily: 'var(--font-mono)',
                  }}
                />
                <Tooltip
                  content={<CustomPrecipTooltip mode={mode} />}
                  cursor={{ fill: 'rgba(59, 130, 246, 0.09)' }}
                />
                {mode === 'daily' && stats.maxDailyMm >= 35 && (
                  <ReferenceLine
                    y={35}
                    stroke="#F97316"
                    strokeOpacity={0.5}
                    strokeDasharray="4 4"
                  />
                )}
                <Bar
                  dataKey={activeKey}
                  name={mode === 'daily' ? 'Daily Rainfall (mm)' : 'Cumulative Rainfall (mm)'}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={48}
                  minPointSize={2}
                  isAnimationActive={!reducedMotion}
                  animationDuration={560}
                  animationEasing="ease-out"
                >
                  {points.map((entry, idx) => (
                    <Cell
                      key={`${entry.day}-${entry.date}-${idx}`}
                      fill={
                        mode === 'cumulative'
                          ? entry.cumulativeMm === null
                            ? 'transparent'
                            : 'var(--m-accent)'
                          : TIER_COLORS[entry.tier]
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </DataPanel>
    </SectionReveal>
  );
};

export default SevenDayPrecipitationChart;
