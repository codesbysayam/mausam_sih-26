import React from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  HelpCircle,
  Radio,
  Sparkles,
} from 'lucide-react';
import type { MapDataStatus } from '../../maps/core/mapTypes';

export interface MapStatusBadgeProps {
  status: MapDataStatus;
  label?: string;
  className?: string;
  compact?: boolean;
}

const STATUS_META: Record<
  MapDataStatus,
  {
    defaultLabel: string;
    classes: string;
    Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  }
> = {
  live: {
    defaultLabel: 'Live',
    classes: 'bg-[#1D4ED8]/20 text-[#93C5FD] border-[#3B82F6]/45',
    Icon: Radio,
  },
  modelled: {
    defaultLabel: 'Modelled',
    classes: 'bg-[#1E3A8A]/25 text-[#BFDBFE] border-[#60A5FA]/35',
    Icon: Cpu,
  },
  forecast: {
    defaultLabel: 'Forecast',
    classes: 'bg-[#F97316]/15 text-[#FDBA74] border-[#F97316]/40',
    Icon: Sparkles,
  },
  delayed: {
    defaultLabel: 'Delayed',
    classes: 'bg-[#FBBF24]/15 text-[#FDE68A] border-[#FBBF24]/40',
    Icon: Clock,
  },
  stale: {
    defaultLabel: 'Stale',
    classes: 'bg-[#F97316]/15 text-[#FED7AA] border-[#FB923C]/40',
    Icon: Clock,
  },
  unavailable: {
    defaultLabel: 'Unavailable',
    classes: 'bg-[#1E293B]/80 text-[#94A3B8] border-[#475569]/60',
    Icon: HelpCircle,
  },
  error: {
    defaultLabel: 'Error',
    classes: 'bg-[#EF4444]/15 text-[#FCA5A5] border-[#EF4444]/45',
    Icon: AlertTriangle,
  },
};

/**
 * Honest semantic data-status badge using icon + text + non-green Observatory palette.
 */
export const MapStatusBadge: React.FC<MapStatusBadgeProps> = ({
  status,
  label,
  className = '',
  compact = false,
}) => {
  const meta = STATUS_META[status] ?? {
    defaultLabel: 'Unknown',
    classes: 'bg-[#1E293B]/80 text-[#94A3B8] border-[#475569]/60',
    Icon: Activity,
  };
  const Icon = meta.Icon;

  return (
    <span
      data-map-status={status}
      className={`inline-flex items-center gap-1 rounded-full border font-semibold uppercase tracking-[0.06em] whitespace-nowrap mausam-map-mono ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[10px]'
      } ${meta.classes} ${className}`.trim()}
    >
      <Icon className="w-2.5 h-2.5 shrink-0" aria-hidden={true} />
      <span>{label ?? meta.defaultLabel}</span>
    </span>
  );
};
