// ====================================================================
// MAUSAM - Climate Anomalies Reference Page (AnalyzeWorkspace Tab)
// Displays verified, source-backed multi-decadal records when present.
// When verified IMD / IITM Pune records are not connected, displays an
// honest unavailable state instead of synthetic or interpolated curves.
// ====================================================================

import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Database, Globe2, MapPin } from 'lucide-react';
import type { LocationRecord } from '../types';
import {
  HISTORICAL_CLIMATE_VALIDATION_ERRORS,
  NATIONAL_CLIMATE_DATASET,
  STATE_CLIMATE_DATASETS,
  resolveClimateStateDataset,
} from '../data/climateAnomaliesData';
import {
  DataPanel,
  PageHeader,
  SectionHeading,
} from '../components/ui/ObservatoryPrimitives';

export interface ClimateAnomaliesPageProps {
  selectedLocation: LocationRecord;
}

type TrendScope = 'national' | 'state';

export const ClimateAnomaliesPage: React.FC<ClimateAnomaliesPageProps> = ({
  selectedLocation,
}) => {
  const [scope, setScope] = useState<TrendScope>('national');
  const [selectedStateId, setSelectedStateId] = useState<string>(() =>
    resolveClimateStateDataset(selectedLocation?.state).id
  );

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

  const isVerifiedAvailable =
    activeDataset.verified &&
    activeDataset.dataStatus === 'VERIFIED' &&
    activeDataset.records.length > 0;

  return (
    <div id="mausam-climate-anomalies" className="w-full min-w-0 flex flex-col gap-6 pb-12">
      <PageHeader
        eyebrow="HISTORICAL CLIMATOLOGY · PROVENANCE-GATED"
        title="Climate Anomalies Reference"
        description="Multi-decadal temperature anomaly and rainfall departure records are only plotted from independently verified IMD / IITM Pune datasets."
        status={isVerifiedAvailable ? 'OBSERVED' : 'UNAVAILABLE'}
        source={activeDataset.provenance.provider}
        updatedAt={activeDataset.provenance.retrievalDate || null}
      />

      {/* Scope Selector */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setScope('national')}
          className={`inline-flex items-center gap-2 px-3.5 min-h-[40px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
            scope === 'national'
              ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)]'
              : 'bg-[var(--m-surface-1)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
          }`}
        >
          <Globe2 className="w-3.5 h-3.5" />
          <span>All-India Benchmark</span>
        </button>

        <button
          type="button"
          onClick={() => setScope('state')}
          className={`inline-flex items-center gap-2 px-3.5 min-h-[40px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
            scope === 'state'
              ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)]'
              : 'bg-[var(--m-surface-1)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)]'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>State-Level Records</span>
        </button>

        {scope === 'state' && (
          <select
            value={selectedStateId}
            onChange={(e) => setSelectedStateId(e.target.value)}
            aria-label="Select state climate reference"
            className="min-h-[40px] px-3 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-xs text-[var(--m-text-primary)] outline-none focus:border-[var(--m-accent)]"
          >
            {STATE_CLIMATE_DATASETS.map((state) => (
              <option key={state.id} value={state.id}>
                {state.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Provenance-Gated Unavailable State */}
      <DataPanel className="p-6 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/35 flex items-center justify-center shrink-0">
            <AlertCircle className="w-5 h-5 text-[#FBBF24]" />
          </div>
          <div className="space-y-1.5 min-w-0">
            <h2 className="text-base font-semibold text-[var(--m-text-primary)] tracking-tight">
              Verified Historical Dataset Not Connected — {activeDataset.name}
            </h2>
            <p className="text-sm text-[var(--m-text-secondary)] leading-relaxed">
              {activeDataset.notes}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[var(--m-border)] text-xs">
          <div className="p-3 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--m-text-muted)]">
              Dataset Status
            </span>
            <p className="font-mono font-semibold text-[#FBBF24]">UNAVAILABLE (PROVENANCE GATE)</p>
          </div>
          <div className="p-3 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--m-text-muted)]">
              Required Baseline
            </span>
            <p className="font-mono text-[var(--m-text-primary)]">1961–1990 WMO / IMD LPA</p>
          </div>
          <div className="p-3 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--m-text-muted)]">
              Verified Records Loaded
            </span>
            <p className="font-mono text-[var(--m-text-primary)] tabular-nums">
              {activeDataset.records.length}
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--m-text-muted)]">
            <Database className="w-3.5 h-3.5 text-[var(--m-accent)]" />
            <span>Active Validation Checks</span>
          </div>
          <ul className="list-disc pl-5 text-xs text-[var(--m-text-secondary)] space-y-1">
            {(HISTORICAL_CLIMATE_VALIDATION_ERRORS.length > 0
              ? HISTORICAL_CLIMATE_VALIDATION_ERRORS
              : ['No verified dataset attached.']
            ).map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      </DataPanel>

      <DataPanel className="p-5 space-y-2">
        <SectionHeading
          title="Publication Standards"
          subtitle="What is required before annual or state-level anomaly charts are displayed"
        />
        <ul className="list-disc pl-5 text-xs text-[var(--m-text-secondary)] space-y-1.5 leading-relaxed">
          <li>Each record must carry a verified year, value, unit, dataset identifier, source URL, and verification flag.</li>
          <li>Missing historical years are left blank and are never filled with mathematical curves or interpolation.</li>
          <li>State-level records must come from verified regional station series, never scaled from national averages.</li>
        </ul>
      </DataPanel>
    </div>
  );
};

export default ClimateAnomaliesPage;
