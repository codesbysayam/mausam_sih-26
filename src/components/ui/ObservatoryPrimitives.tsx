import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { MausamMaskHeadline, MausamReveal } from '../../motion/MausamReveal';

export type ProvenanceStatus =
  | 'LIVE'
  | 'DEGRADED'
  | 'RECENT'
  | 'STALE'
  | 'UNAVAILABLE'
  | 'LOADING'
  | 'ALL_CLEAR'
  | 'REFERENCE'
  | 'OBSERVED'
  | 'FORECAST'
  | 'MODEL_DERIVED'
  | 'MODELLED'
  | 'ESTIMATED'
  | 'DERIVED';

const STATUS_META: Record<
  ProvenanceStatus,
  {
    label: string;
    containerClass: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  LIVE: {
    label: 'LIVE FEED',
    containerClass: 'bg-[var(--m-ok-soft)] text-[var(--m-ok)] border-[var(--m-ok)]/30',
    Icon: CheckCircle2,
  },
  DEGRADED: {
    label: 'DEGRADED',
    containerClass: 'bg-[var(--m-watch-soft)] text-[var(--m-watch)] border-[var(--m-watch)]/35',
    Icon: AlertTriangle,
  },
  OBSERVED: {
    label: 'OBSERVED',
    containerClass: 'bg-[var(--m-ok-soft)] text-[var(--m-ok)] border-[var(--m-ok)]/30',
    Icon: CheckCircle2,
  },
  RECENT: {
    label: 'RECENT',
    containerClass: 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/30',
    Icon: Clock,
  },
  FORECAST: {
    label: 'FORECAST',
    containerClass: 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/30',
    Icon: Clock,
  },
  MODEL_DERIVED: {
    label: 'MODEL-DERIVED',
    containerClass: 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/30',
    Icon: Info,
  },
  MODELLED: {
    label: 'MODELLED',
    containerClass: 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/30',
    Icon: Info,
  },
  ESTIMATED: {
    label: 'ESTIMATED',
    containerClass: 'bg-[var(--m-watch-soft)] text-[var(--m-watch)] border-[var(--m-watch)]/30',
    Icon: Info,
  },
  DERIVED: {
    label: 'DERIVED',
    containerClass: 'bg-[var(--m-watch-soft)] text-[var(--m-watch)] border-[var(--m-watch)]/30',
    Icon: Info,
  },
  STALE: {
    label: 'CACHED / STALE',
    containerClass: 'bg-[var(--m-watch-soft)] text-[var(--m-watch)] border-[var(--m-watch)]/35',
    Icon: Clock,
  },
  UNAVAILABLE: {
    label: 'NOT AVAILABLE',
    containerClass: 'bg-[var(--m-danger-soft)] text-[var(--m-danger)] border-[var(--m-danger)]/30',
    Icon: WifiOff,
  },
  LOADING: {
    label: 'SYNCING',
    containerClass: 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/30',
    Icon: Loader2,
  },
  ALL_CLEAR: {
    label: 'NO ACTIVE ALERTS',
    containerClass: 'bg-[var(--m-ok-soft)] text-[var(--m-ok)] border-[var(--m-ok)]/30',
    Icon: CheckCircle2,
  },
  REFERENCE: {
    label: 'REFERENCE BASELINE',
    containerClass: 'bg-[var(--m-surface-2)] text-[var(--m-text-secondary)] border-[var(--m-border-strong)]',
    Icon: Info,
  },
};

export interface SourceStatusProps {
  status: ProvenanceStatus;
  source?: string;
  updatedAt?: string | null;
  retrievedAt?: string | null;
  className?: string;
  labelOverride?: string;
}

export const SourceStatus: React.FC<SourceStatusProps> = ({
  status,
  source,
  updatedAt,
  retrievedAt,
  className = '',
  labelOverride,
}) => {
  const meta = STATUS_META[status] || STATUS_META.UNAVAILABLE;
  const Icon = meta.Icon;

  return (
    <div className={`inline-flex flex-wrap items-center gap-2 text-xs ${className}`}>
      <span
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border font-mono text-[10px] font-semibold uppercase tracking-wider ${meta.containerClass}`}
      >
        <Icon className={`w-3 h-3 shrink-0 ${status === 'LOADING' ? 'animate-spin' : ''}`} />
        <span>{labelOverride || meta.label}</span>
      </span>
      {source && (
        <span
          className="text-[var(--m-text-secondary)] font-medium truncate max-w-[280px]"
          title={source}
        >
          {source}
        </span>
      )}
      {updatedAt && (
        <span className="text-[var(--m-text-muted)] font-mono text-[11px] tabular-nums">
          · {status === 'OBSERVED' ? 'Observed' : status === 'MODEL_DERIVED' || status === 'FORECAST' ? 'Model valid' : 'Valid'} {updatedAt}
        </span>
      )}
      {retrievedAt && (
        <span className="text-[var(--m-text-muted)] font-mono text-[11px] tabular-nums">
          · Retrieved {retrievedAt}
        </span>
      )}
    </div>
  );
};

export interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  status?: ProvenanceStatus;
  statusLabel?: string;
  source?: string;
  updatedAt?: string | null;
  retrievedAt?: string | null;
  coordinates?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  id?: string;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  eyebrow,
  status,
  statusLabel,
  source,
  updatedAt,
  retrievedAt,
  coordinates,
  actions,
  children,
  id,
  className = '',
}) => {
  return (
    <section
      id={id}
      className={`m-panel relative z-10 min-w-0 px-5 py-5 sm:px-6 sm:py-6 flex flex-col gap-3.5 ${className}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0 flex-1 flex flex-col gap-1.5">
          {eyebrow && (
            <MausamReveal immediate direction="down" distance={8} delay={0}>
              <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-[var(--m-accent)] break-words">
                {eyebrow}
              </span>
            </MausamReveal>
          )}
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
            <MausamMaskHeadline
              key={title}
              as="h1"
              text={title}
              delay={0.04}
              className="text-2xl sm:text-3xl lg:text-4xl font-bold text-[var(--m-text-primary)] tracking-[-0.03em] leading-[1.08] [overflow-wrap:anywhere]"
              style={{ fontFamily: 'var(--font-display)' }}
            />
            {coordinates && (
              <MausamReveal immediate direction="up" distance={8} delay={0.1}>
                <span className="text-xs font-mono text-[var(--m-text-muted)] tabular-nums whitespace-nowrap">
                  · {coordinates}
                </span>
              </MausamReveal>
            )}
          </div>
          {description && (
            <MausamReveal immediate direction="up" distance={10} delay={0.12}>
              <p className="text-xs sm:text-sm text-[var(--m-text-secondary)] leading-relaxed max-w-3xl [overflow-wrap:anywhere]">
                {description}
              </p>
            </MausamReveal>
          )}
        </div>

        {actions && (
          <MausamReveal
            immediate
            direction="up"
            distance={10}
            delay={0.14}
            className="flex flex-wrap items-center gap-2.5 shrink-0"
          >
            {actions}
          </MausamReveal>
        )}
      </div>

      {(status || source || updatedAt || children) && (
        <MausamReveal
          immediate
          direction="up"
          distance={8}
          delay={0.18}
          className="pt-3 border-t border-[var(--m-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
        >
          {status ? (
            <SourceStatus
              status={status}
              labelOverride={statusLabel}
              source={source}
              updatedAt={updatedAt}
              retrievedAt={retrievedAt}
            />
          ) : (
            <div />
          )}
          {children}
        </MausamReveal>
      )}
    </section>
  );
};

export interface SectionHeadingProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}

export const SectionHeading: React.FC<SectionHeadingProps> = ({
  title,
  subtitle,
  eyebrow,
  action,
  icon,
  badge,
  className = '',
}) => (
  <div
    className={`flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 pb-3.5 border-b border-[var(--m-border)] ${className}`}
  >
    <div className="flex items-start sm:items-center gap-3 min-w-0">
      {icon && (
        <div className="w-8 h-8 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] flex items-center justify-center text-[var(--m-accent)] shrink-0">
          {icon}
        </div>
      )}
      <div className="min-w-0">
        {eyebrow && (
          <span className="block text-[10px] font-mono font-semibold uppercase tracking-[0.08em] text-[var(--m-text-muted)] mb-0.5">
            {eyebrow}
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <h2
            className="text-base sm:text-lg font-bold text-[var(--m-text-primary)] tracking-[-0.02em]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {title}
          </h2>
          {badge}
        </div>
        {subtitle && (
          <p className="text-xs text-[var(--m-text-muted)] mt-0.5 leading-snug">
            {subtitle}
          </p>
        )}
      </div>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export interface MetricValueProps {
  label: string;
  value: number | string | null | undefined;
  unit?: string;
  precision?: number;
  hint?: string;
  unavailableLabel?: string;
  valueClassName?: string;
  className?: string;
}

export const MetricValue: React.FC<MetricValueProps> = ({
  label,
  value,
  unit,
  precision = 0,
  hint,
  unavailableLabel = 'Not available',
  valueClassName = 'text-xl sm:text-2xl font-bold text-[var(--m-text-primary)]',
  className = '',
}) => {
  const isAvailable =
    value !== null &&
    value !== undefined &&
    value !== '' &&
    value !== '—' &&
    value !== '_____' &&
    (typeof value !== 'number' || !Number.isNaN(value));

  const formatted =
    typeof value === 'number' && !Number.isNaN(value)
      ? precision > 0
        ? value.toFixed(precision)
        : Math.round(value).toString()
      : isAvailable
      ? String(value)
      : unavailableLabel;

  return (
    <div className={`flex flex-col gap-0.5 min-w-0 ${className}`}>
      <span className="text-[11px] font-mono font-medium text-[var(--m-text-muted)] uppercase tracking-[0.06em] truncate">
        {label}
      </span>
      <div className="flex items-baseline gap-1 font-mono tabular-nums">
        <span
          className={
            isAvailable
              ? valueClassName
              : 'text-sm font-mono font-medium text-[var(--m-text-muted)]'
          }
        >
          {formatted}
        </span>
        {isAvailable && unit && (
          <span className="text-xs text-[var(--m-text-secondary)] font-sans">{unit}</span>
        )}
      </div>
      <span className="text-[11px] text-[var(--m-text-muted)] truncate">
        {isAvailable ? hint || '\u00A0' : 'Feed value unavailable'}
      </span>
    </div>
  );
};

export interface DataPanelProps {
  children: React.ReactNode;
  variant?: 'surface-1' | 'surface-2' | 'inset';
  className?: string;
  id?: string;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}

export const DataPanel: React.FC<DataPanelProps> = ({
  children,
  variant = 'surface-1',
  className = '',
  id,
  onClick,
}) => {
  const variantClass =
    variant === 'surface-2'
      ? 'm-panel-elevated'
      : variant === 'inset'
      ? 'm-panel-inset'
      : 'm-panel';

  return (
    <div id={id} onClick={onClick} className={`${variantClass} p-4 sm:p-6 ${className}`}>
      {children}
    </div>
  );
};

export interface UnavailableStateProps {
  title: string;
  reason?: string;
  source?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export const UnavailableState: React.FC<UnavailableStateProps> = ({
  title,
  reason = 'Live station or upstream model data is currently unavailable.',
  source,
  onRetry,
  retryLabel = 'Retry Sync',
  className = '',
}) => (
  <div
    className={`m-panel-inset p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
    role="status"
  >
    <div className="flex items-start gap-3 min-w-0">
      <div className="w-8 h-8 rounded-lg bg-[var(--m-danger-soft)] border border-[var(--m-danger)]/30 flex items-center justify-center text-[var(--m-danger)] shrink-0">
        <XCircle className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-[var(--m-text-primary)]">{title}</span>
          <span className="text-[10px] font-mono font-semibold uppercase px-1.5 py-0.5 rounded bg-[var(--m-danger-soft)] text-[var(--m-danger)] border border-[var(--m-danger)]/30">
            Not available
          </span>
        </div>
        <p className="text-xs text-[var(--m-text-secondary)] mt-1 leading-relaxed">{reason}</p>
        {source && (
          <p className="text-[11px] font-mono text-[var(--m-text-muted)] mt-1">
            Upstream: {source}
          </p>
        )}
      </div>
    </div>

    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border-strong)] text-xs font-semibold text-[var(--m-text-primary)] transition-colors shrink-0 cursor-pointer m-focus-ring"
      >
        {retryLabel}
      </button>
    )}
  </div>
);

export interface SeverityBannerProps {
  state: 'UNAVAILABLE' | 'ALL_CLEAR' | 'WATCH' | 'ALERT' | 'SEVERE';
  title: string;
  description: string;
  source?: string;
  action?: React.ReactNode;
  className?: string;
}

export const SeverityBanner: React.FC<SeverityBannerProps> = ({
  state,
  title,
  description,
  source,
  action,
  className = '',
}) => {
  const styles: Record<
    SeverityBannerProps['state'],
    { wrap: string; badge: string; label: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    UNAVAILABLE: {
      wrap: 'bg-[var(--m-surface-2)] border-[var(--m-watch)]/40 text-[var(--m-watch)]',
      badge: 'bg-[var(--m-watch-soft)] text-[var(--m-watch)] border-[var(--m-watch)]/30',
      label: 'FEED UNAVAILABLE',
      Icon: WifiOff,
    },
    ALL_CLEAR: {
      wrap: 'bg-[var(--m-surface-1)] border-[var(--m-ok)]/35 text-[var(--m-ok)]',
      badge: 'bg-[var(--m-ok-soft)] text-[var(--m-ok)] border-[var(--m-ok)]/30',
      label: 'NO ACTIVE ALERTS',
      Icon: CheckCircle2,
    },
    WATCH: {
      wrap: 'bg-[var(--m-watch-soft)] border-[var(--m-watch)]/40 text-[var(--m-watch)]',
      badge: 'bg-[var(--m-surface-1)] text-[var(--m-watch)] border-[var(--m-watch)]/35',
      label: 'YELLOW WATCH',
      Icon: AlertTriangle,
    },
    ALERT: {
      wrap: 'bg-[var(--m-alert-soft)] border-[var(--m-alert)]/45 text-[var(--m-alert)]',
      badge: 'bg-[var(--m-surface-1)] text-[var(--m-alert)] border-[var(--m-alert)]/35',
      label: 'ORANGE ALERT',
      Icon: AlertTriangle,
    },
    SEVERE: {
      wrap: 'bg-[var(--m-danger-soft)] border-[var(--m-danger)]/50 text-[var(--m-danger)]',
      badge: 'bg-[var(--m-surface-1)] text-[var(--m-danger)] border-[var(--m-danger)]/35',
      label: 'RED WARNING',
      Icon: AlertTriangle,
    },
  };

  const current = styles[state];
  const Icon = current.Icon;
  const priorityCardClass =
    state === 'SEVERE'
      ? 'mausam-warning-card--severe'
      : state === 'ALERT'
      ? 'mausam-warning-card--alert'
      : state === 'WATCH'
      ? 'mausam-warning-card--watch'
      : '';
  const pulseDotClass =
    state === 'SEVERE'
      ? 'mausam-warning-dot mausam-warning-dot--severe'
      : state === 'ALERT'
      ? 'mausam-warning-dot mausam-warning-dot--alert'
      : null;

  return (
    <div
      className={`rounded-xl border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${current.wrap} ${priorityCardClass} ${className}`}
      role="region"
      aria-label={title}
    >
      <div className="flex items-start gap-3 min-w-0">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${current.badge}`}>
              {pulseDotClass && <span className={pulseDotClass} aria-hidden="true" />}
              <span>{current.label}</span>
            </span>
            <span className="text-xs sm:text-sm font-semibold text-[var(--m-text-primary)]">
              {title}
            </span>
          </div>
          <p className="text-xs text-[var(--m-text-secondary)] mt-1 leading-snug">{description}</p>
          {source && (
            <span className="text-[10px] font-mono text-[var(--m-text-muted)] block mt-1">
              {source}
            </span>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};
