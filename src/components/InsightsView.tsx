import React from 'react';
import {
  summarizeEnvironmentalObservations,
  type EnvironmentalObservation,
} from '../utils/environmentalInsights';

export interface InsightsViewProps {
  observations?: EnvironmentalObservation[];
}

export const InsightsView: React.FC<InsightsViewProps> = ({ observations = [] }) => {
  const summary = summarizeEnvironmentalObservations(observations);

  return (
    <div className="space-y-6 pb-12 text-[var(--m-text-secondary)]">
      <div className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-5 space-y-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#93C5FD]">
          Environmental Insights · Live-Observation Gate
        </span>
        <h2 className="text-xl font-bold text-[var(--m-text-primary)] tracking-tight">
          Atmospheric &amp; Air Quality Summary
        </h2>
        <p className="text-xs sm:text-sm text-[var(--m-text-secondary)]">
          Hardcoded pollutant series, boundary-layer heights, ventilation indices, and correlation figures have been removed. Summaries are derived strictly from valid timestamped observations.
        </p>
      </div>

      {summary.status === 'UNAVAILABLE' ? (
        <div className="rounded-xl bg-[var(--m-surface-1)] border border-[#F59E0B]/35 p-5 space-y-1.5">
          <div className="font-mono text-xs font-semibold text-[#FBBF24] uppercase">
            Observations Unavailable
          </div>
          <p className="text-sm text-[var(--m-text-secondary)]">{summary.message}</p>
          <p className="text-xs font-mono text-[var(--m-text-muted)]">
            Valid samples: {summary.count}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-4 space-y-1">
            <span className="font-mono text-[10px] uppercase text-[var(--m-text-muted)]">
              Mean PM2.5
            </span>
            <p className="font-mono text-2xl font-bold text-[var(--m-text-primary)] tabular-nums">
              {summary.meanPm25} µg/m³
            </p>
          </div>
          <div className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-4 space-y-1">
            <span className="font-mono text-[10px] uppercase text-[var(--m-text-muted)]">
              Valid Samples
            </span>
            <p className="font-mono text-2xl font-bold text-[var(--m-text-primary)] tabular-nums">
              {summary.count}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-4 space-y-1">
            <span className="font-mono text-[10px] uppercase text-[var(--m-text-muted)]">
              Latest Source
            </span>
            <p className="font-mono text-xs text-[#93C5FD] truncate">
              {summary.latest.source || 'Unspecified'}
            </p>
            <p className="font-mono text-[10px] text-[var(--m-text-muted)]">
              {summary.latest.timestamp}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default InsightsView;
