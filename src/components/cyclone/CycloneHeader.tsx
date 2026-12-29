import React from 'react';
import { Clock, RefreshCw } from 'lucide-react';
import {
  WeatherSystemEvent,
  CycloneProviderHealth,
  CycloneFeedState,
  CycloneStaleReason,
} from '../../types/cyclone';
import { PageHeader, ProvenanceStatus, SourceStatus } from '../ui/ObservatoryPrimitives';

interface CycloneHeaderProps {
  activeSystem: WeatherSystemEvent | null;
  hasActiveMarineCyclone: boolean;
  providerHealth: {
    imdCyclone: CycloneProviderHealth;
    imdWarnings: CycloneProviderHealth;
    sachet: CycloneProviderHealth;
  };
  dataStatus?: CycloneFeedState;
  lastSync?: string;
  isRefreshing: boolean;
  onRefresh: () => void;
  cooldownActive?: boolean;
  isRateLimited?: boolean;
  retryAfterSeconds?: number | null;
  staleReason?: CycloneStaleReason | null;
}

function formatRetryCountdown(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return 'soon';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  return secs > 0 && mins < 10 ? `${mins}m ${secs}s` : `${Math.ceil(seconds / 60)}m`;
}

function mapProviderToProvenance(status: CycloneProviderHealth['status']): ProvenanceStatus {
  if (status === 'LIVE') return 'LIVE';
  if (status === 'RECENT') return 'RECENT';
  if (status === 'STALE') return 'STALE';
  return 'UNAVAILABLE';
}

export const CycloneHeader: React.FC<CycloneHeaderProps> = ({
  activeSystem,
  hasActiveMarineCyclone,
  providerHealth,
  dataStatus,
  lastSync,
  isRefreshing,
  onRefresh,
  cooldownActive = false,
  isRateLimited = false,
  retryAfterSeconds = null,
  staleReason = null,
}) => {
  const anyLive =
    providerHealth.imdCyclone.status === 'LIVE' ||
    providerHealth.imdWarnings.status === 'LIVE' ||
    providerHealth.sachet.status === 'LIVE';
  const anyStale =
    dataStatus === 'CACHED' ||
    providerHealth.imdCyclone.status === 'STALE' ||
    providerHealth.imdWarnings.status === 'STALE' ||
    providerHealth.sachet.status === 'STALE';
  const isFeedUnavailable = dataStatus === 'UNAVAILABLE' || dataStatus === 'ERROR';

  const overallStatus: ProvenanceStatus = isRefreshing && !anyLive
    ? 'LOADING'
    : isFeedUnavailable
    ? 'UNAVAILABLE'
    : anyStale
    ? 'STALE'
    : anyLive
    ? hasActiveMarineCyclone
      ? 'LIVE'
      : 'ALL_CLEAR'
    : 'UNAVAILABLE';

  const latestFetch =
    lastSync ||
    providerHealth.imdCyclone.lastFetch ||
    providerHealth.imdWarnings.lastFetch ||
    providerHealth.sachet.lastFetch ||
    null;

  const formattedUpdated =
    !isFeedUnavailable && latestFetch
      ? new Date(latestFetch).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'Asia/Kolkata',
        }) + ' IST'
      : 'Unverified';

  const renderProviderChip = (health: CycloneProviderHealth, label: string) => {
    const prov = mapProviderToProvenance(health.status);
    const suffix =
      health.latencyMs !== null && health.latencyMs !== undefined
        ? `${health.latencyMs}ms`
        : undefined;
    return (
      <div
        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[11px]"
        title={`${label}: ${health.status}${suffix ? ` (${suffix})` : ''}`}
      >
        <SourceStatus status={prov} labelOverride={`${label}: ${prov}`} />
        {suffix && (
          <span className="font-mono text-[10px] text-[var(--m-text-muted)] tabular-nums">{suffix}</span>
        )}
      </div>
    );
  };

  const effectiveRateLimited = isRateLimited || staleReason === 'rate_limited';
  const refreshBlocked =
    isRefreshing || (effectiveRateLimited && typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0);
  const retryLabel =
    retryAfterSeconds && retryAfterSeconds > 0
      ? `Try again in ${formatRetryCountdown(retryAfterSeconds)}`
      : null;

  return (
    <PageHeader
      eyebrow="RSMC NEW DELHI · IMD · NDMA SACHET"
      title="RSMC Tropical Cyclone Intelligence & Synoptic Tracker"
      description="24x7 basin surveillance grounded in RSMC New Delhi Sea Area Bulletins, IMD Cyclone Warning Division advisories, and SACHET civil alerts."
      coordinates={activeSystem?.basin || 'North Indian Ocean'}
      status={overallStatus}
      statusLabel={
        hasActiveMarineCyclone
          ? effectiveRateLimited && overallStatus === 'STALE'
            ? `${activeSystem?.classification.toUpperCase() || 'CYCLONE'} · CACHED`
            : activeSystem?.classification.toUpperCase() || 'CYCLONE ALERT'
          : overallStatus === 'UNAVAILABLE'
          ? effectiveRateLimited
            ? 'RATE-LIMITED'
            : 'DATA UNAVAILABLE'
          : overallStatus === 'STALE'
          ? effectiveRateLimited
            ? 'CACHED · RATE-LIMITED'
            : 'CACHED / STALE'
          : 'ALL CLEAR · NO ACTIVE CYCLONE'
      }
      source={activeSystem?.bulletinNumber || 'RSMC Sea Area Bulletin'}
      updatedAt={formattedUpdated}
      actions={
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-xs font-mono text-[var(--m-text-secondary)]">
            <Clock className="w-3.5 h-3.5 text-[var(--m-accent)]" />
            <span>
              {effectiveRateLimited && retryLabel
                ? retryLabel
                : cooldownActive && retryLabel
                ? `Cooldown · ${retryLabel}`
                : overallStatus === 'UNAVAILABLE'
                ? '10m cooldown'
                : overallStatus === 'STALE'
                ? 'Cached snapshot'
                : '10m cache TTL'}
            </span>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshBlocked}
            className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[var(--m-accent)] hover:bg-[var(--m-accent-hover)] disabled:opacity-50 text-[var(--m-on-accent)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed m-focus-ring"
            title={
              refreshBlocked && retryLabel
                ? `Live refresh paused due to rate limit. ${retryLabel}.`
                : 'Force ingest latest synoptic bulletins'
            }
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>
              {isRefreshing
                ? 'Syncing'
                : refreshBlocked && retryLabel
                ? retryLabel
                : 'Refresh'}
            </span>
          </button>
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        {renderProviderChip(providerHealth.imdCyclone, 'IMD RSMC')}
        {renderProviderChip(providerHealth.imdWarnings, 'IMD CAP')}
        {renderProviderChip(providerHealth.sachet, 'SACHET')}
      </div>
    </PageHeader>
  );
};
