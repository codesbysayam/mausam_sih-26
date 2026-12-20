// ====================================================================
// MAUSAM - Climate Anomalies Page (AnalyzeWorkspace Tab)
// Multi-decadal temperature (°C) and rainfall (% LPA) departure charts
// built with Recharts, featuring National vs. State-Level toggles,
// decade range filtering, OLS warming trend telemetry, and decadal breakdown.
// ====================================================================

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CloudRain, Globe2, MapPin, ThermometerSun, TrendingUp } from 'lucide-react';
import type { LocationRecord } from '../types';
import {
  NATIONAL_CLIMATE_DATASET,
  STATE_CLIMATE_DATASETS,
  computeClimateSummary,
  resolveClimateStateDataset,
  type AnnualClimateRecord,
} from '../data/climateAnomaliesData';
import {
  DataPanel,
  PageHeader,
  SectionHeading,
} from '../components/ui/ObservatoryPrimitives';
import { MAUSAM_MOTION, MausamReveal } from '../motion';

export interface ClimateAnomaliesPageProps {
  selectedLocation: LocationRecord;
}

type TrendScope = 'national' | 'state';
type WindowRange = '75y' | '50y' | '30y';
type RainSeriesMode = 'annual' | 'monsoon';

interface DecadalRow {
  decade: string;
  meanTempC: number;
  meanRainPct: number;
  peakWarmYear: number;
  peakWarmC: number;
  regime: string;
}

export const ClimateAnomaliesPage: React.FC<ClimateAnomaliesPageProps> = ({
  selectedLocation,
}) => {
  const [scope, setScope] = useState<TrendScope>('national');
  const [selectedStateId, setSelectedStateId] = useState<string>(() =>
    resolveClimateStateDataset(selectedLocation?.state).id
  );
  const [windowRange, setWindowRange] = useState<WindowRange>('75y');
  const [rainMode, setRainMode] = useState<RainSeriesMode>('annual');

  useEffect(() => {
    if (!selectedLocation?.state) return;
    const resolved = resolveClimateStateDataset(selectedLocation.state);
    setSelectedStateId(resolved.id);
  }, [selectedLocation?.state]);

  const activeDataset = useMemo(() => {
    if (scope === 'national') return NATIONAL_CLIMATE_DATASET;
    return (
      STATE_CLIMATE_DATASETS.find((s) => s.id === selectedStateId) ||
      STATE_CLIMATE_DATASETS[0]
    );
  }, [scope, selectedStateId]);

  const filteredRecords = useMemo<AnnualClimateRecord[]>(() => {
    const minYear = windowRange === '30y' ? 1996 : windowRange === '50y' ? 1976 : 1951;
    return activeDataset.records.filter((r) => r.year >= minYear);
  }, [activeDataset, windowRange]);

  const summary = useMemo(
    () => computeClimateSummary(filteredRecords),
    [filteredRecords]
  );

  const decadalBreakdown = useMemo<DecadalRow[]>(() => {
    const groups = new Map<string, AnnualClimateRecord[]>();
    for (const r of filteredRecords) {
      const start = Math.floor(r.year / 10) * 10;
      const label = start === 2020 ? '2020–2025' : `${start}–${start + 9}`;
      const list = groups.get(label) || [];
      list.push(r);
      groups.set(label, list);
    }

    return Array.from(groups.entries()).map(([decade, items]) => {
      const meanTempC =
        Math.round(
          (items.reduce((acc, i) => acc + i.tempAnomalyC, 0) / items.length) * 100
        ) / 100;
      const meanRainPct =
        Math.round(
          (items.reduce(
            (acc, i) =>
              acc +
              (rainMode === 'monsoon' ? i.monsoonDeparturePct : i.rainfallDeparturePct),
            0
          ) /
            items.length) *
            10
        ) / 10;
      const warmest = items.reduce(
        (best, cur) => (cur.tempAnomalyC > best.tempAnomalyC ? cur : best),
        items[0]
      );
      const regime =
        meanTempC >= 0.5
          ? 'Strong Warming'
          : meanTempC >= 0.15
          ? 'Warming Shift'
          : meanTempC <= -0.15
          ? 'Cool Baseline'
          : 'Near Normal';

      return {
        decade,
        meanTempC,
        meanRainPct,
        peakWarmYear: warmest.year,
        peakWarmC: warmest.tempAnomalyC,
        regime,
      };
    });
  }, [filteredRecords, rainMode]);

  const rainFieldKey =
    rainMode === 'monsoon' ? 'monsoonDeparturePct' : 'rainfallDeparturePct';

  const kpiCards = [
    {
      label: 'Warming Trend Rate',
      value: `${summary.decadalTempTrendC >= 0 ? '+' : ''}${summary.decadalTempTrendC.toFixed(2)}°C`,
      sub: `per decade (${summary.startYear}–${summary.endYear} OLS)`,
      tone: 'text-[#E27B55]',
    },
    {
      label: 'Warmest Year on Record',
      value: `${summary.warmestYear.tempAnomalyC >= 0 ? '+' : ''}${summary.warmestYear.tempAnomalyC.toFixed(2)}°C`,
      sub: `Recorded in ${summary.warmestYear.year} vs 1961–1990`,
      tone: 'text-[var(--m-danger)]',
    },
    {
      label: 'Wettest / Driest Departure',
      value: `+${summary.wettestYear.rainfallDeparturePct.toFixed(1)}% / ${summary.driestYear.rainfallDeparturePct.toFixed(1)}%`,
      sub: `${summary.wettestYear.year} surplus · ${summary.driestYear.year} deficit`,
      tone: 'text-[#93C5FD]',
    },
    {
      label: 'Monsoon Extremes Count',
      value: `${summary.deficitYearsCount} Deficit · ${summary.excessYearsCount} Excess`,
      sub: `Years exceeding ±10% LPA (${activeDataset.lpaRainfallMm} mm)`,
      tone: 'text-[var(--m-accent)]',
    },
  ];

  return (
    <div id="climate-anomalies-page" className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Long-Term Climatology & Departure Archive"
        title="Climate Anomalies"
        description="Multi-decadal surface air temperature departures (°C from 1961–1990 WMO baseline) and rainfall percentage departures from Long Period Average (LPA) across All-India and regional state records."
        status="REFERENCE"
        statusLabel="CLIMATOLOGY ARCHIVE"
        source="IMD / IITM Pune Multi-Decadal Reference Series (1951–2025)"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* National vs State Segmented Toggle */}
            <div
              role="group"
              aria-label="Climate trend geographic scope"
              className="inline-flex items-center p-1 rounded-xl bg-[var(--m-surface-2)] border border-[var(--m-border)]"
            >
              <button
                type="button"
                id="climate-scope-national"
                onClick={() => setScope('national')}
                aria-pressed={scope === 'national'}
                className={`px-3 min-h-[36px] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap m-focus-ring ${
                  scope === 'national'
                    ? 'bg-[var(--m-accent)] text-[#090A0F]'
                    : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
                }`}
              >
                <Globe2 className="w-3.5 h-3.5" />
                <span>National (All-India)</span>
              </button>
              <button
                type="button"
                id="climate-scope-state"
                onClick={() => setScope('state')}
                aria-pressed={scope === 'state'}
                className={`px-3 min-h-[36px] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap m-focus-ring ${
                  scope === 'state'
                    ? 'bg-[var(--m-accent)] text-[#090A0F]'
                    : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>State-Level</span>
              </button>
            </div>

            {scope === 'state' && (
              <select
                id="climate-state-selector"
                aria-label="Select state for multi-decadal climate anomaly trend"
                value={selectedStateId}
                onChange={(e) => setSelectedStateId(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl bg-[var(--m-surface-2)] border border-[var(--m-border-strong)] text-xs font-semibold text-[var(--m-text-primary)] cursor-pointer focus:outline-none focus:border-[var(--m-accent)]"
              >
                {STATE_CLIMATE_DATASETS.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name} (LPA {st.lpaRainfallMm} mm)
                  </option>
                ))}
              </select>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono text-[var(--m-text-muted)]">Window:</span>
          {(
            [
              { id: '75y', label: '1951–2025 (75 yr)' },
              { id: '50y', label: '1976–2025 (50 yr)' },
              { id: '30y', label: '1996–2025 (30 yr)' },
            ] as Array<{ id: WindowRange; label: string }>
          ).map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setWindowRange(w.id)}
              aria-pressed={windowRange === w.id}
              className={`px-2.5 min-h-[32px] rounded-lg text-[11px] font-mono border cursor-pointer transition-colors whitespace-nowrap ${
                windowRange === w.id
                  ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                  : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </PageHeader>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {kpiCards.map((card, idx) => (
          <MausamReveal
            key={card.label}
            immediate
            direction="up"
            distance={14}
            delay={0.06 + idx * MAUSAM_MOTION.stagger.tight}
          >
            <DataPanel className="h-full p-4 flex flex-col justify-between gap-2">
              <span className="text-[11px] font-mono text-[var(--m-text-muted)]">
                {card.label}
              </span>
              <div className={`text-xl sm:text-2xl font-bold font-mono tabular-nums ${card.tone}`}>
                {card.value}
              </div>
              <span className="text-xs text-[var(--m-text-secondary)]">{card.sub}</span>
            </DataPanel>
          </MausamReveal>
        ))}
      </div>

      {/* Chart 1: Multi-Decadal Surface Temperature Departure (°C) */}
      <MausamReveal direction="up" distance={16} delay={0.08}>
        <DataPanel className="flex flex-col gap-4">
          <SectionHeading
            icon={<ThermometerSun className="w-4 h-4" />}
            eyebrow={`${activeDataset.name} · Baseline Mean ${activeDataset.baselineTempC.toFixed(1)}°C`}
            title="Multi-Decadal Surface Temperature Anomaly (°C)"
            subtitle="Annual mean temperature departure relative to the 1961–1990 climatological normal, overlaid with a 10-year rolling moving average."
          />

          <div className="w-full h-[320px] sm:h-[360px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={filteredRecords}
                margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(166,176,185,0.14)" vertical={false} />
                <XAxis
                  dataKey="year"
                  tick={{ fill: '#A6B0B9', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                  tickLine={false}
                  minTickGap={22}
                />
                <YAxis
                  unit="°C"
                  tick={{ fill: '#A6B0B9', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                  tickLine={false}
                  width={48}
                  domain={['auto', 'auto']}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#12171D',
                    border: '1px solid rgba(59, 130, 246, 0.35)',
                    borderRadius: 10,
                    fontSize: 12,
                    color: '#F3F2ED',
                  }}
                  formatter={(value: unknown, name: string) => {
                    const num = typeof value === 'number' ? value : Number(value);
                    const formatted = Number.isFinite(num)
                      ? `${num >= 0 ? '+' : ''}${num.toFixed(2)}°C`
                      : '—';
                    return [formatted, name];
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                <ReferenceLine y={0} stroke="rgba(243,242,237,0.45)" strokeWidth={1.2} />
                <Bar
                  dataKey="tempAnomalyC"
                  name="Annual Departure (°C)"
                  radius={[2, 2, 0, 0]}
                  maxBarSize={14}
                >
                  {filteredRecords.map((entry) => (
                    <Cell
                      key={`temp-${entry.year}`}
                      fill={entry.tempAnomalyC >= 0 ? '#E27B55' : '#65B9E8'}
                      fillOpacity={0.82}
                    />
                  ))}
                </Bar>
                <Line
                  type="monotone"
                  dataKey="tempRolling10C"
                  name="10-Year Moving Average"
                  stroke="#E6B96B"
                  strokeWidth={2.4}
                  dot={false}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </DataPanel>
      </MausamReveal>

      {/* Chart 2: Multi-Decadal Rainfall Departure (% LPA) */}
      <MausamReveal direction="up" distance={16} delay={0.1}>
        <DataPanel className="flex flex-col gap-4">
          <SectionHeading
            icon={<CloudRain className="w-4 h-4" />}
            eyebrow={`${activeDataset.name} · Long Period Average ${activeDataset.lpaRainfallMm} mm`}
            title="Multi-Decadal Rainfall Departure (% from LPA)"
            subtitle="Percentage departure from Long Period Average showing excess (> +10%) and deficit (< -10%) rainfall years with the ±10% normal monsoon corridor shaded."
            action={
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--m-surface-2)] border border-[var(--m-border)]">
                <button
                  type="button"
                  onClick={() => setRainMode('annual')}
                  aria-pressed={rainMode === 'annual'}
                  className={`px-2.5 min-h-[30px] rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                    rainMode === 'annual'
                      ? 'bg-[var(--m-accent)] text-[#090A0F]'
                      : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
                  }`}
                >
                  Annual Total
                </button>
                <button
                  type="button"
                  onClick={() => setRainMode('monsoon')}
                  aria-pressed={rainMode === 'monsoon'}
                  className={`px-2.5 min-h-[30px] rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                    rainMode === 'monsoon'
                      ? 'bg-[var(--m-accent)] text-[#090A0F]'
                      : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
                  }`}
                >
                  SW Monsoon (JJAS)
                </button>
              </div>
            }
          />

          <div className="w-full h-[320px] sm:h-[360px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={filteredRecords}
                margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(166,176,185,0.14)" vertical={false} />
                <XAxis
                  dataKey="year"
                  tick={{ fill: '#A6B0B9', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                  tickLine={false}
                  minTickGap={22}
                />
                <YAxis
                  unit="%"
                  tick={{ fill: '#A6B0B9', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                  tickLine={false}
                  width={48}
                  domain={[-35, 35]}
                />
                <ReferenceArea
                  y1={-10}
                  y2={10}
                  fill="rgba(59, 130, 246, 0.08)"
                  strokeOpacity={0}
                />
                <ReferenceLine y={10} stroke="rgba(96, 165, 250, 0.45)" strokeDasharray="4 4" />
                <ReferenceLine y={0} stroke="rgba(243,242,237,0.45)" strokeWidth={1.2} />
                <ReferenceLine y={-10} stroke="rgba(234,163,108,0.45)" strokeDasharray="4 4" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#12171D',
                    border: '1px solid rgba(59, 130, 246, 0.35)',
                    borderRadius: 10,
                    fontSize: 12,
                    color: '#F3F2ED',
                  }}
                  formatter={(value: unknown, name: string) => {
                    const num = typeof value === 'number' ? value : Number(value);
                    const formatted = Number.isFinite(num)
                      ? `${num >= 0 ? '+' : ''}${num.toFixed(1)}%`
                      : '—';
                    return [formatted, name];
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                <Bar
                  dataKey={rainFieldKey}
                  name={rainMode === 'monsoon' ? 'SW Monsoon Departure (%)' : 'Annual Rainfall Departure (%)'}
                  radius={[2, 2, 0, 0]}
                  maxBarSize={14}
                >
                  {filteredRecords.map((entry) => {
                    const v =
                      rainMode === 'monsoon'
                        ? entry.monsoonDeparturePct
                        : entry.rainfallDeparturePct;
                    return (
                      <Cell
                        key={`rain-${entry.year}`}
                        fill={v >= 0 ? '#93C5FD' : '#EAA36C'}
                        fillOpacity={0.85}
                      />
                    );
                  })}
                </Bar>
                <Line
                  type="monotone"
                  dataKey="rainfallRolling10Pct"
                  name="10-Year Moving Average"
                  stroke="#F3F2ED"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-[var(--m-text-secondary)] leading-relaxed">
            {activeDataset.notes}
          </p>
        </DataPanel>
      </MausamReveal>

      {/* Decadal Climatology Table */}
      <MausamReveal direction="up" distance={14} delay={0.12}>
        <DataPanel className="flex flex-col gap-4">
          <SectionHeading
            icon={<TrendingUp className="w-4 h-4" />}
            title="Decadal Departure Summary"
            subtitle={`Decade-by-decade temperature and rainfall departure comparison for ${activeDataset.name}`}
          />

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--m-border)] text-[var(--m-text-muted)] font-mono">
                  <th className="py-2.5 pr-4 font-semibold">Decade</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Mean Temp Anomaly</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Mean Rain Departure</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Warmest Year</th>
                  <th className="py-2.5 pl-4 font-semibold">Thermal Regime</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--m-border)]/60">
                {decadalBreakdown.map((row) => (
                  <tr key={row.decade} className="hover:bg-[var(--m-surface-2)]/40 transition-colors">
                    <td className="py-2.5 pr-4 font-mono font-semibold text-[var(--m-text-primary)] tabular-nums">
                      {row.decade}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono font-semibold text-right tabular-nums ${
                        row.meanTempC >= 0 ? 'text-[#E27B55]' : 'text-[#65B9E8]'
                      }`}
                    >
                      {row.meanTempC >= 0 ? '+' : ''}
                      {row.meanTempC.toFixed(2)}°C
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono font-semibold text-right tabular-nums ${
                        row.meanRainPct >= 0 ? 'text-[#93C5FD]' : 'text-[#EAA36C]'
                      }`}
                    >
                      {row.meanRainPct >= 0 ? '+' : ''}
                      {row.meanRainPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-[var(--m-text-secondary)] tabular-nums">
                      {row.peakWarmYear} ({row.peakWarmC >= 0 ? '+' : ''}
                      {row.peakWarmC.toFixed(2)}°C)
                    </td>
                    <td className="py-2.5 pl-4 text-[var(--m-text-secondary)]">{row.regime}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DataPanel>
      </MausamReveal>
    </div>
  );
};

export default ClimateAnomaliesPage;
