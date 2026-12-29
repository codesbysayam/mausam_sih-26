// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// RSMC Tropical Cyclone Intelligence & Synoptic Tracker
// ====================================================================

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Compass,
  RefreshCw,
  ShieldCheck,
  Orbit,
  Ship,
  Info,
  ExternalLink,
} from 'lucide-react';
import {
  CycloneGatewayHealthResponse,
  CyclonePayload,
  WeatherSystemEvent,
} from '../types/cyclone';
import {
  cycloneLiveDataService,
  MarineWarningInfo,
  SystemStatusSummary,
} from '../services/CycloneLiveDataService';
import { CycloneHeader } from '../components/cyclone/CycloneHeader';
import { CycloneSystemOverview } from '../components/cyclone/CycloneSystemOverview';
import { CycloneThreatMatrix } from '../components/cyclone/CycloneThreatMatrix';
import { CycloneTrackMap } from '../components/cyclone/CycloneTrackMap';
import { CycloneStateMatrix } from '../components/cyclone/CycloneStateMatrix';
import { CycloneGuidancePanel } from '../components/cyclone/CycloneGuidancePanel';
import {
  DataPanel,
  SectionHeading,
  SeverityBanner,
  SourceStatus,
} from '../components/ui/ObservatoryPrimitives';

function formatRetryCountdown(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return 'soon';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  return secs > 0 && mins < 10 ? `${mins}m ${secs}s` : `${Math.ceil(seconds / 60)}m`;
}

export const CycloneTrackerPage: React.FC = () => {
  const [payload, setPayload] = useState<CyclonePayload | null>(() =>
    cycloneLiveDataService.getCachedPayload()
  );
  const [isLoading, setIsLoading] = useState<boolean>(!payload);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [selectedSystemId, setSelectedSystemId] = useState<string | null>(null);
  const [marineWarning, setMarineWarning] = useState<MarineWarningInfo | null>(null);
  const [gatewayHealth, setGatewayHealth] = useState<CycloneGatewayHealthResponse | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(false);
  const [cooldown, setCooldown] = useState(() => cycloneLiveDataService.getCooldownInfo());

  const handleCheckHealth = useCallback(async () => {
    setIsCheckingHealth(true);
    try {
      const health = await cycloneLiveDataService.fetchGatewayHealth();
      setGatewayHealth(health);
    } finally {
      setIsCheckingHealth(false);
    }
  }, []);

  const loadData = useCallback(async (force = false) => {
    const currentCooldown = cycloneLiveDataService.getCooldownInfo();
    if (force && currentCooldown.isRateLimited) {
      setCooldown(currentCooldown);
      return;
    }
    if (force) setIsRefreshing(true);
    try {
      const data = await cycloneLiveDataService.fetchCycloneData(force);
      setPayload(data);
      setCooldown(cycloneLiveDataService.getCooldownInfo());
      const marine = await cycloneLiveDataService.fetchMarineWarning();
      setMarineWarning(marine);

      setSelectedSystemId((prev) => {
        if (prev && (prev === 'ALL_CLEAR_SURVEILLANCE' || data.systems.some((s) => s.id === prev))) {
          return prev;
        }
        const active = data.systems.find((s) => s.status === 'ACTIVE');
        return active ? active.id : data.systems.length > 0 ? data.systems[0].id : null;
      });
    } catch (err) {
      console.error('[CycloneTracker] Load error:', err);
      setCooldown(cycloneLiveDataService.getCooldownInfo());
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);

    const unsubscribe = cycloneLiveDataService.subscribe((data) => {
      setPayload(data);
      setCooldown(cycloneLiveDataService.getCooldownInfo());
      setSelectedSystemId((prev) => {
        if (prev && (prev === 'ALL_CLEAR_SURVEILLANCE' || data.systems.some((s) => s.id === prev))) {
          return prev;
        }
        const active = data.systems.find((s) => s.status === 'ACTIVE');
        return active ? active.id : data.systems.length > 0 ? data.systems[0].id : null;
      });
    });

    return () => {
      unsubscribe();
    };
  }, [loadData]);

  // Run 1s countdown timer strictly while a cooldown is active.
  useEffect(() => {
    if (!cooldown.active || cooldown.cooldownUntilMs <= Date.now()) {
      return;
    }
    const timer = window.setInterval(() => {
      const next = cycloneLiveDataService.getCooldownInfo();
      setCooldown(next);
      if (!next.active) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [cooldown.active, cooldown.cooldownUntilMs]);

  const systemStatus: SystemStatusSummary = useMemo(() => {
    return cycloneLiveDataService.getSystemStatus(payload);
  }, [payload]);

  const providerHealth = payload?.providerHealth || cycloneLiveDataService.getProviderHealth();
  const feedStatus = payload?.dataStatus || payload?.dataState;
  const archiveHealth = gatewayHealth?.providers?.imdArchive || providerHealth.imdArchive;
  const allProvidersUnavailable =
    feedStatus === 'UNAVAILABLE' ||
    feedStatus === 'ERROR' ||
    ((providerHealth.imdCyclone.status === 'UNAVAILABLE' || providerHealth.imdCyclone.status === 'ERROR') &&
      (providerHealth.imdWarnings.status === 'UNAVAILABLE' || providerHealth.imdWarnings.status === 'ERROR') &&
      (providerHealth.sachet.status === 'UNAVAILABLE' || providerHealth.sachet.status === 'ERROR') &&
      (!archiveHealth || archiveHealth.status === 'UNAVAILABLE' || archiveHealth.status === 'ERROR'));
  const isCachedFeed = feedStatus === 'CACHED' && !allProvidersUnavailable;
  const cycloneBulletinVerified =
    payload?.verifiedCycloneStatus === 'LIVE' ||
    providerHealth.imdCyclone.status === 'LIVE' ||
    archiveHealth?.status === 'LIVE';

  const lastVerifiedTimestamp =
    gatewayHealth?.cacheLastVerifiedAt ||
    gatewayHealth?.lastVerifiedSync ||
    (isCachedFeed ? payload?.lastSync : null) ||
    null;

  const formattedLastVerified = useMemo(() => {
    if (!lastVerifiedTimestamp) return null;
    const parsed = new Date(lastVerifiedTimestamp);
    if (Number.isNaN(parsed.getTime())) return lastVerifiedTimestamp;
    return `${parsed.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    })} IST`;
  }, [lastVerifiedTimestamp]);

  const isRateLimited =
    cooldown.isRateLimited ||
    payload?.staleReason === 'rate_limited' ||
    payload?.lastError?.code === 'RATE_LIMITED';
  const effectiveRetrySeconds = cooldown.active
    ? cooldown.retryAfterSeconds
    : payload?.retryAfterSeconds ?? null;
  const retryBlocked =
    isRefreshing ||
    (isRateLimited && typeof effectiveRetrySeconds === 'number' && effectiveRetrySeconds > 0);
  const retryCountdownText =
    effectiveRetrySeconds && effectiveRetrySeconds > 0
      ? `Try again in ${formatRetryCountdown(effectiveRetrySeconds)}`
      : null;

  const unavailableSummary = useMemo(() => {
    const errors = [
      providerHealth.imdCyclone.error,
      providerHealth.imdWarnings.error,
      providerHealth.sachet.error,
      archiveHealth?.error,
    ].filter((e): e is string => typeof e === 'string' && e.trim().length > 0);
    const primary = errors[0] || '';
    const isGatewayFailure = /api gateway|unable to reach|non-json|invalid json|rate limited|timed out/i.test(
      primary
    );
    const rateLimitClause = isRateLimited
      ? `Live refresh is temporarily rate-limited${retryCountdownText ? ` (${retryCountdownText})` : ''}. `
      : '';
    return {
      isGatewayFailure,
      description: formattedLastVerified
        ? `${rateLimitClause}MAUSAM could not verify a current official IMD/RSMC cyclone outlook. This is not an all-clear. Last verified bulletin: ${formattedLastVerified}.`
        : `${rateLimitClause}MAUSAM could not verify a current official IMD/RSMC cyclone outlook. This is not an all-clear.`,
    };
  }, [providerHealth, archiveHealth?.error, formattedLastVerified, isRateLimited, retryCountdownText]);

  const activeSystem: WeatherSystemEvent | null = useMemo(() => {
    if (!payload || payload.systems.length === 0) return null;
    if (selectedSystemId === 'ALL_CLEAR_SURVEILLANCE') return null;
    if (!selectedSystemId) return payload.systems[0];
    return payload.systems.find((s) => s.id === selectedSystemId) || payload.systems[0];
  }, [payload, selectedSystemId]);

  const systems = payload?.systems || [];
  const activeSystemsSummary = useMemo(() => {
    const activeList = systems.filter((s) => s.status === 'ACTIVE');
    if (activeList.length === 0) {
      return 'Official IMD and RSMC New Delhi bulletins report normal sea conditions with no active cyclonic disturbance across Indian basins.';
    }
    return `Monitored disturbances (${activeList.length}): ${activeList.map((s) => s.name).join(' · ')}.`;
  }, [systems]);

  const diagnosticRows = useMemo(() => {
    const p = gatewayHealth?.providers || providerHealth;
    return [
      { label: 'RSMC', health: p.imdCyclone },
      { label: 'IMD CAP', health: p.imdWarnings },
      { label: 'SACHET', health: p.sachet },
      {
        label: 'IMD Archive',
        health: p.imdArchive || {
          name: 'IMD Archive',
          status: 'UNAVAILABLE' as const,
          latencyMs: null,
          lastFetch: null,
          httpStatus: null,
          contentType: null,
          finalUrl: null,
          ageHours: null,
          error: 'Not checked yet.',
        },
      },
    ];
  }, [gatewayHealth?.providers, providerHealth]);

  return (
    <div className="w-full text-[var(--m-text-primary)] pb-14 flex flex-col gap-5 max-w-7xl mx-auto">
      {/* 1. Official Header & Live Provider Diagnostics */}
      <CycloneHeader
        activeSystem={activeSystem}
        hasActiveMarineCyclone={systemStatus.hasActiveMarineCyclone}
        providerHealth={providerHealth}
        dataStatus={feedStatus}
        lastSync={payload?.lastSync}
        isRefreshing={isRefreshing}
        onRefresh={() => loadData(true)}
        cooldownActive={cooldown.active}
        isRateLimited={isRateLimited}
        retryAfterSeconds={effectiveRetrySeconds}
        staleReason={payload?.staleReason ?? (cooldown.isRateLimited ? 'rate_limited' : null)}
      />

      {/* 2. Synoptic Status Hero Banner */}
      {allProvidersUnavailable ? (
        <div className="flex flex-col gap-2">
          <SeverityBanner
            state="UNAVAILABLE"
            title={
              isRateLimited
                ? 'Live cyclone feed temporarily rate-limited'
                : 'Live cyclone bulletin unavailable'
            }
            description={unavailableSummary.description}
            source={unavailableSummary.isGatewayFailure ? 'MAUSAM API Gateway (/api/cyclone)' : 'Official IMD / NDMA Feeds'}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadData(true)}
                  disabled={retryBlocked}
                  className="px-3 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border-strong)] text-xs font-semibold text-[var(--m-text-primary)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed m-focus-ring"
                >
                  {isRefreshing
                    ? 'Retrying…'
                    : retryBlocked && retryCountdownText
                    ? retryCountdownText
                    : 'Retry'}
                </button>
                <a
                  href="https://mausam.imd.gov.in/responsive/cycloneinformation.php"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] text-xs font-medium text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors inline-flex items-center gap-1.5 m-focus-ring"
                >
                  <span>Open latest IMD cyclone information</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href="https://sachet.ndma.gov.in/CapFeed"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] text-xs font-medium text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors inline-flex items-center gap-1.5 m-focus-ring"
                >
                  <span>Open NDMA SACHET feed setup</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            }
          />
        </div>
      ) : isCachedFeed && !systemStatus.hasActiveMarineCyclone ? (
        <SeverityBanner
          state="WATCH"
          title={
            isRateLimited
              ? 'Cached · Live refresh rate-limited'
              : `Cached · Last verified ${formattedLastVerified || 'earlier sync'}`
          }
          description={
            isRateLimited
              ? `Previously verified official bulletin${formattedLastVerified ? ` (${formattedLastVerified})` : ''} remains visible. Live refresh is paused due to upstream rate limiting${retryCountdownText ? ` (${retryCountdownText})` : ''}; verify with official IMD/SACHET sources for breaking updates.`
              : `Previously verified official bulletin${formattedLastVerified ? ` (${formattedLastVerified})` : ''} reported no active marine cyclone. Live refresh is pending; verify with official IMD/SACHET sources for breaking updates.`
          }
          source="IMD RSMC New Delhi / SACHET (Cached)"
          action={
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={retryBlocked}
              className="px-3 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border-strong)] text-xs font-semibold text-[var(--m-text-primary)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed m-focus-ring"
            >
              {isRefreshing
                ? 'Retrying…'
                : retryBlocked && retryCountdownText
                ? retryCountdownText
                : 'Retry'}
            </button>
          }
        />
      ) : !systemStatus.hasActiveMarineCyclone && !cycloneBulletinVerified ? (
        <SeverityBanner
          state="UNAVAILABLE"
          title={
            isRateLimited
              ? 'Live cyclone feed temporarily rate-limited'
              : 'Live cyclone bulletin unavailable'
          }
          description={unavailableSummary.description}
          source="Official Cyclone Bulletin Unverified"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => loadData(true)}
                disabled={retryBlocked}
                className="px-3 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border-strong)] text-xs font-semibold text-[var(--m-text-primary)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed m-focus-ring"
              >
                {isRefreshing
                  ? 'Retrying…'
                  : retryBlocked && retryCountdownText
                  ? retryCountdownText
                  : 'Retry'}
              </button>
              <a
                href="https://mausam.imd.gov.in/responsive/cycloneinformation.php"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] text-xs font-medium text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors inline-flex items-center gap-1.5 m-focus-ring"
              >
                <span>Open latest IMD cyclone information</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href="https://sachet.ndma.gov.in/CapFeed"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 min-h-[40px] rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] text-xs font-medium text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors inline-flex items-center gap-1.5 m-focus-ring"
              >
                <span>Open NDMA SACHET feed setup</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          }
        />
      ) : !systemStatus.hasActiveMarineCyclone ? (
        <SeverityBanner
          state="ALL_CLEAR"
          title="No active cyclone"
          description={activeSystemsSummary}
          source="Verified live official bulletin (IMD)"
        />
      ) : (
        <div className="flex flex-col gap-2">
          <SeverityBanner
            state="SEVERE"
            title={`${activeSystem?.classification.toUpperCase() || 'CYCLONE'}: ${activeSystem?.name || 'Active Marine Disturbance'}`}
            description={activeSystem?.advisoryText || 'Severe cyclonic warning in effect for Indian coastal sectors.'}
            source={
              isCachedFeed && formattedLastVerified
                ? `${activeSystem?.bulletinNumber || 'IMD Cyclone Warning Division'} · Verified ${formattedLastVerified}`
                : activeSystem?.bulletinNumber || 'IMD Cyclone Warning Division'
            }
          />
          {isCachedFeed && isRateLimited && (
            <div
              className="rounded-lg border border-[var(--m-watch)]/40 bg-[var(--m-watch-soft)] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--m-text-secondary)]"
              role="status"
            >
              <span>
                <strong className="text-[var(--m-watch)]">Cached · Live refresh rate-limited</strong>
                {formattedLastVerified ? ` · Last verified ${formattedLastVerified}` : ''}
                {retryCountdownText ? ` · ${retryCountdownText}` : ''}
              </span>
              <button
                type="button"
                onClick={() => loadData(true)}
                disabled={retryBlocked}
                className="px-2.5 py-1 rounded-md bg-[var(--m-surface-1)] border border-[var(--m-border-strong)] text-[11px] font-semibold text-[var(--m-text-primary)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer m-focus-ring"
              >
                {retryBlocked && retryCountdownText ? retryCountdownText : 'Retry'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Collapsible per-provider diagnostics */}
      <details
        className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] px-4 py-2.5 text-xs"
        onToggle={(e) => {
          if ((e.currentTarget as HTMLDetailsElement).open && !gatewayHealth && !isCheckingHealth) {
            void handleCheckHealth();
          }
        }}
      >
        <summary className="cursor-pointer select-none font-mono font-semibold text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] flex items-center justify-between gap-2 m-focus-ring rounded">
          <span>Data source diagnostics</span>
          <span className="text-[11px] font-normal text-[var(--m-text-muted)]">
            {gatewayHealth
              ? gatewayHealth.apiGatewayReachable
                ? `Synoptic: ${gatewayHealth.cycloneSynopticState || gatewayHealth.verifiedCycloneStatus || 'UNAVAILABLE'} · Alerts: ${gatewayHealth.alertState || gatewayHealth.verifiedAlertStatus || 'UNAVAILABLE'}`
                : 'API gateway unreachable'
              : 'Expand for provider diagnostics'}
          </span>
        </summary>
        <div className="pt-3 mt-2.5 border-t border-[var(--m-border)] flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--m-text-secondary)]">
            <span>
              Gateway:{' '}
              <strong className="text-[var(--m-text-primary)]">
                {gatewayHealth
                  ? gatewayHealth.gatewayStatus || (gatewayHealth.apiGatewayReachable ? 'LIVE' : 'ERROR')
                  : 'Not checked'}
              </strong>
              {gatewayHealth?.cacheLastVerifiedAt
                ? ` · Last verified ${gatewayHealth.cacheLastVerifiedAt}`
                : ''}
              {gatewayHealth?.requestId ? ` · ID: ${gatewayHealth.requestId}` : ''}
              {gatewayHealth?.serverTiming ? ` · ${gatewayHealth.serverTiming}` : ''}
            </span>
            <button
              type="button"
              onClick={() => void handleCheckHealth()}
              disabled={isCheckingHealth}
              className="px-2.5 py-1 rounded-md bg-[var(--m-surface-2)] hover:bg-[var(--m-surface-3)] border border-[var(--m-border)] text-[var(--m-text-primary)] cursor-pointer disabled:opacity-50 m-focus-ring"
            >
              {isCheckingHealth ? 'Checking…' : 'Check API health'}
            </button>
          </div>
          {gatewayHealth?.error && (
            <p className="text-[11px] text-[var(--m-warn)] font-mono break-words">
              {gatewayHealth.error}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {diagnosticRows.map(({ label, health }) => (
              <div key={label} className="m-panel-inset p-3 flex flex-col gap-1 font-mono text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--m-text-primary)]">{label}</span>
                  <span className="text-[10px] text-[var(--m-text-muted)]">{health.status}</span>
                </div>
                <span className="text-[10px] text-[var(--m-text-muted)]">
                  Transport: {health.providerTransport || '—'} · Doc: {health.documentState || '—'}
                  {health.alertState ? ` · Alerts: ${health.alertState}` : ''}
                </span>
                <span className="text-[10px] text-[var(--m-text-muted)]">
                  HTTP: {health.httpStatus ?? '—'}
                  {health.notModified ? ' (304 cache)' : ''} · Age:{' '}
                  {health.ageHours !== null && health.ageHours !== undefined
                    ? `${health.ageHours}h`
                    : '—'}
                  {health.itemCount !== undefined ? ` · Items: ${health.itemCount}` : ''}
                  {health.retryCount ? ` · Retries: ${health.retryCount}` : ''}
                </span>
                <span className="text-[10px] text-[var(--m-text-muted)] truncate" title={health.contentType || ''}>
                  Type: {health.contentType || '—'}
                </span>
                {health.channelPubDate && (
                  <span className="text-[10px] text-[var(--m-text-muted)] truncate" title={health.channelPubDate}>
                    Channel date: {health.channelPubDate}
                  </span>
                )}
                {health.finalUrl && (
                  <span className="text-[10px] text-[var(--m-text-muted)] break-all">
                    URL: {health.finalUrl}
                  </span>
                )}
                {health.bodyPrefix && (
                  <span
                    className="text-[10px] text-[var(--m-text-muted)] break-words line-clamp-2"
                    title={health.bodyPrefix}
                  >
                    Prefix: {health.bodyPrefix}
                  </span>
                )}
                {health.error && (
                  <span className="text-[10px] text-[var(--m-text-secondary)] break-words">
                    {health.error}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </details>

      {/* 3. Multi-Disturbance Surveillance Selector Tabs */}
      <DataPanel className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--m-text-secondary)] flex items-center gap-2">
            <Compass className="w-4 h-4 text-[var(--m-accent)]" />
            <span>Monitored Synoptic Disturbances &amp; Archives</span>
          </span>
          <span className="text-[11px] font-mono text-[var(--m-text-muted)]">
            Select basin or disturbance to inspect synoptic track parameters
          </span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedSystemId('ALL_CLEAR_SURVEILLANCE')}
            className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer flex items-center gap-2 shrink-0 border m-focus-ring ${
              selectedSystemId === 'ALL_CLEAR_SURVEILLANCE'
                ? 'bg-[var(--m-accent)] text-[var(--m-on-accent)] border-[var(--m-accent)]'
                : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:border-[var(--m-border-strong)]'
            }`}
          >
            <ShieldCheck className={`w-4 h-4 ${selectedSystemId === 'ALL_CLEAR_SURVEILLANCE' ? 'text-white' : 'text-[var(--m-ok)]'}`} />
            <span>North Indian Ocean (Basin)</span>
          </button>

          {systems.map((s) => {
            const isSelected = activeSystem?.id === s.id && selectedSystemId !== 'ALL_CLEAR_SURVEILLANCE';
            const isHistorical = s.status === 'DISSIPATED';
            const isInland = s.basin === 'Inland Central India';

            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedSystemId(s.id)}
                className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer flex items-center gap-2 shrink-0 border m-focus-ring ${
                  isSelected
                    ? isHistorical
                      ? 'bg-[var(--m-surface-3)] border-[var(--m-border-strong)] text-[var(--m-text-primary)]'
                      : 'bg-[var(--m-accent)] border-[var(--m-accent)] text-[var(--m-on-accent)]'
                    : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:border-[var(--m-border-strong)]'
                }`}
              >
                <Orbit className={`w-3.5 h-3.5 shrink-0 ${isSelected && !isHistorical ? 'text-white' : isHistorical ? 'text-[var(--m-text-muted)]' : 'text-[var(--m-accent)]'}`} />
                <span>
                  {isInland ? 'Inland ' : ''}
                  {s.classification}
                </span>
                {isHistorical && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--m-surface-1)] border border-[var(--m-border)] text-[10px] text-[var(--m-text-muted)] font-normal">
                    Archived
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </DataPanel>

      {/* Loading State */}
      {isLoading && !payload && (
        <DataPanel className="py-16 flex flex-col items-center justify-center gap-3">
          <RefreshCw className="w-7 h-7 text-[var(--m-accent)] animate-spin" />
          <span className="text-xs font-mono text-[var(--m-text-secondary)]">
            Fetching synoptic bulletins from RSMC New Delhi and IMD…
          </span>
        </DataPanel>
      )}

      {/* 4. Active System Overview or Basin Surveillance Details */}
      {activeSystem ? (
        <>
          <CycloneSystemOverview
            activeSystem={activeSystem}
            hasActiveMarineCyclone={systemStatus.hasActiveMarineCyclone}
          />
          <div data-theme="dark-workspace" className="rounded-xl overflow-hidden">
            <CycloneTrackMap activeSystem={activeSystem} />
          </div>
          <CycloneThreatMatrix activeSystem={activeSystem} />
        </>
      ) : (
        <>
          <div data-theme="dark-workspace" className="rounded-xl overflow-hidden">
            <CycloneTrackMap activeSystem={null} />
          </div>

          {marineWarning && (
            <DataPanel className="flex flex-col gap-4">
              <SectionHeading
                title={marineWarning.title}
                subtitle="IMD RSMC New Delhi Coastal & Offshore Maritime Surveillance"
                icon={<Ship className="w-4 h-4" />}
                badge={
                  <SourceStatus
                    status={
                      allProvidersUnavailable || marineWarning.status === 'DATA_UNAVAILABLE'
                        ? 'UNAVAILABLE'
                        : isCachedFeed
                        ? 'STALE'
                        : marineWarning.status === 'WARNING_ACTIVE'
                        ? 'LIVE'
                        : 'ALL_CLEAR'
                    }
                    labelOverride={
                      allProvidersUnavailable || marineWarning.status === 'DATA_UNAVAILABLE'
                        ? 'DATA UNAVAILABLE'
                        : isCachedFeed
                        ? 'CACHED / STALE'
                        : marineWarning.status === 'WARNING_ACTIVE'
                        ? 'WARNING ACTIVE'
                        : 'NO ACTIVE MARINE THREAT'
                    }
                  />
                }
              />

              <p className="text-xs sm:text-sm text-[var(--m-text-secondary)] leading-relaxed">
                {marineWarning.bulletinText}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="m-panel-inset p-3.5 text-xs font-mono">
                  <span className="text-[var(--m-text-muted)] block text-[10px] uppercase tracking-wider mb-1">
                    Bay of Bengal Sector
                  </span>
                  <strong className="text-[var(--m-text-primary)]">{marineWarning.seaAreas.bayOfBengal}</strong>
                </div>
                <div className="m-panel-inset p-3.5 text-xs font-mono">
                  <span className="text-[var(--m-text-muted)] block text-[10px] uppercase tracking-wider mb-1">
                    Arabian Sea Sector
                  </span>
                  <strong className="text-[var(--m-text-primary)]">{marineWarning.seaAreas.arabianSea}</strong>
                </div>
              </div>

              <div className="rounded-xl bg-[var(--m-surface-2)] border border-[var(--m-border)] px-3.5 py-3 text-xs text-[var(--m-text-secondary)] flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[var(--m-accent)] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[var(--m-text-primary)]">Fishermen Advisory:</strong>{' '}
                  {marineWarning.fishermenAdvisory}
                </span>
              </div>
            </DataPanel>
          )}
        </>
      )}

      {/* 5. Warning Readout Service & Emergency Helplines */}
      <CycloneGuidancePanel
        activeSystem={activeSystem}
        marineBulletinText={marineWarning?.bulletinText}
      />

      {/* 6. State & UT Warning Engine */}
      <CycloneStateMatrix
        regionalWarnings={payload?.regionalWarnings || []}
      />
    </div>
  );
};

export default CycloneTrackerPage;
