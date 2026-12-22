import React from 'react';
import { FORECASTING_TOOLS } from '../data/forecastingToolsData';

export const ForecastingToolsView: React.FC = () => {
  return (
    <div className="space-y-6 pb-12 text-[var(--m-text-secondary)]">
      <div className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-5 space-y-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#93C5FD]">
          Educational Reference · Non-Live Specifications
        </span>
        <h2 className="text-xl font-bold text-[var(--m-text-primary)] tracking-tight">
          Observation Instruments Reference
        </h2>
        <p className="text-xs sm:text-sm text-[var(--m-text-secondary)]">
          Factual overview of meteorological instruments. Simulated live readings have been removed so reference material is never mistaken for station telemetry.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {FORECASTING_TOOLS.map((tool) => (
          <div
            key={tool.id}
            className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-4 flex flex-col gap-2"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--m-text-primary)]">{tool.name}</h3>
              <span
                className={`shrink-0 font-mono text-[10px] px-2 py-0.5 rounded border ${
                  tool.liveFeedConnected
                    ? 'bg-[#2563EB]/16 text-[#93C5FD] border-[#3B82F6]/35'
                    : 'bg-[var(--m-surface-inset)] text-[var(--m-text-muted)] border-[var(--m-border)]'
                }`}
              >
                {tool.liveFeedConnected ? 'Layer Available' : 'Reference Only'}
              </span>
            </div>
            <p className="text-xs text-[var(--m-text-secondary)]">{tool.measures}</p>
            <div className="grid grid-cols-1 gap-1 pt-2 border-t border-[var(--m-border)] text-[11px]">
              <div>
                <span className="font-mono text-[var(--m-text-muted)]">Units: </span>
                <span className="font-mono text-[var(--m-text-primary)]">{tool.unit}</span>
              </div>
              <div>
                <span className="font-mono text-[var(--m-text-muted)]">Method: </span>
                <span>{tool.method}</span>
              </div>
              <div>
                <span className="font-mono text-[var(--m-text-muted)]">Forecast Role: </span>
                <span>{tool.forecastingRole}</span>
              </div>
              <div>
                <span className="font-mono text-[var(--m-text-muted)]">Documentation: </span>
                <span className="text-[#93C5FD]">{tool.officialSource}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default ForecastingToolsView;
