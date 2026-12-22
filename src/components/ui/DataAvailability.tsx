import React from 'react';

export type AvailabilityStatus = 'live' | 'delayed' | 'stale' | 'unavailable' | 'error';

export interface DataAvailabilityProps {
  title: string;
  status: AvailabilityStatus;
  source?: string;
  observedAt?: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

const STATUS_META: Record<
  AvailabilityStatus,
  {
    label: string;
    containerClass: string;
    dotClass: string;
    defaultDescription: string;
  }
> = {
  live: {
    label: 'Live',
    containerClass: 'border-[#3B82F6]/35 bg-[#3B82F6]/10 text-[#93C5FD]',
    dotClass: 'bg-[#3B82F6]',
    defaultDescription: 'Connected to an active telemetry feed.',
  },
  delayed: {
    label: 'Delayed',
    containerClass: 'border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FCD34D]',
    dotClass: 'bg-[#F59E0B]',
    defaultDescription: 'Observation arrived behind its nominal update cycle.',
  },
  stale: {
    label: 'Stale',
    containerClass: 'border-[#F97316]/35 bg-[#F97316]/10 text-[#FDBA74]',
    dotClass: 'bg-[#F97316]',
    defaultDescription: 'Showing previously fetched data while a fresh feed is pending.',
  },
  unavailable: {
    label: 'Unavailable',
    containerClass: 'border-[#64748B]/35 bg-[#64748B]/12 text-[#CBD5E1]',
    dotClass: 'bg-[#64748B]',
    defaultDescription: 'No verified feed is currently supplying this measurement.',
  },
  error: {
    label: 'Error',
    containerClass: 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#FCA5A5]',
    dotClass: 'bg-[#EF4444]',
    defaultDescription: 'The upstream provider request failed before returning valid data.',
  },
};

export const DataAvailability: React.FC<DataAvailabilityProps> = ({
  title,
  status,
  source,
  observedAt,
  description,
  action,
  className = '',
}) => {
  const meta = STATUS_META[status];

  return (
    <div
      className={`rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-1)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="min-w-0 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-[var(--m-text-primary)] tracking-tight">
            {title}
          </h4>
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${meta.containerClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
            {meta.label}
          </span>
        </div>
        <p className="text-xs text-[var(--m-text-secondary)] leading-relaxed">
          {description || meta.defaultDescription}
        </p>
        {(source || observedAt) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-[var(--m-text-muted)] tabular-nums">
            {source && <span>Source: {source}</span>}
            {observedAt && <span>Observed: {observedAt}</span>}
          </div>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

export default DataAvailability;
