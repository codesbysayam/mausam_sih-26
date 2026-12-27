// ====================================================================
// MAUSAM Atmospheric Intelligence Platform
// CycloneLiveDataService - Canonical Grounded Cyclone Tracker Service
//
// Rules enforced:
// 1. Single authoritative client-side data service for Cyclone Tracker.
// 2. Real-time synchronization with same-origin server gateway (/api/cyclone).
// 3. Truthful meteorological reporting: Never invent a cyclone or all-clear.
// 4. Five-minute cache TTL, five-minute failure cooldown, zero 60s polling.
// 5. Explicit data provenance: LIVE | CACHED | UNAVAILABLE | ERROR.
// ====================================================================

import {
  CyclonePayload,
  CycloneFeedState,
  CycloneGatewayHealthResponse,
  WeatherSystemEvent,
  RegionalWarningStatus,
  CycloneProviderHealth,
  WeatherSystemForecastPoint,
  ThreatLevel,
} from '../types/cyclone';

export interface MarineWarningInfo {
  status: 'NO_STORM_WARNING' | 'WARNING_ACTIVE' | 'DATA_UNAVAILABLE';
  title: string;
  bulletinText: string;
  issuedAt: string;
  seaAreas: {
    bayOfBengal: string;
    arabianSea: string;
  };
  fishermenAdvisory: string;
}

export interface SystemStatusSummary {
  hasActiveMarineCyclone: boolean;
  activeCycloneCount: number;
  monitoredDisturbancesCount: number;
  stageProtocolNumber: number;
  stageProtocolLabel: string;
  headline: string;
  subHeadline: string;
  statusBadge: 'NORMAL' | 'WATCH' | 'ALERT' | 'WARNING' | 'UNAVAILABLE';
  dataStatus?: CycloneFeedState;
  lastSync?: string;
}

export interface RainfallThreatSummary {
  maxThreatLevel: ThreatLevel;
  affectedStates: string[];
  rainfallAdvisory: string;
}

export interface WindThreatSummary {
  maxSpeedKmph: string;
  squallAreas: string[];
  windAdvisory: string;
}

export type CycloneDataListener = (payload: CyclonePayload) => void;

export class CycloneLiveDataService {
  private static instance: CycloneLiveDataService;

  private cachedPayload: CyclonePayload | null = null;
  private lastFetchTime = 0;

  private readonly CACHE_TTL_MS = 5 * 60 * 1000;
  private readonly FAILURE_COOLDOWN_MS = 5 * 60 * 1000;
  private readonly MAX_BACKOFF_MS = 15 * 60 * 1000;
  private readonly REQUEST_TIMEOUT_MS = 15000;

  private inFlightPromise: Promise<CyclonePayload> | null = null;
  private abortController: AbortController | null = null;
  private cancelReason: 'none' | 'timeout' | 'manual-destroy' = 'none';

  private lastFailureTime = 0;
  private cooldownUntil = 0;
  private lastFailureState: 'UNAVAILABLE' | 'ERROR' = 'UNAVAILABLE';
  private lastFailureMessage = '';
  private lastWarningTime = 0;
  private lastResponseDiagnostics: { requestId: string | null; serverTiming: string | null } = {
    requestId: null,
    serverTiming: null,
  };

  private listeners: Set<CycloneDataListener> = new Set();

  private onlineHandler: (() => void) | null = null;

  private constructor() {
    if (typeof window === 'undefined') return;

    this.onlineHandler = () => {
      if (this.isFailureCooldownOver()) {
        void this.fetchCycloneData(false);
      }
    };

    window.addEventListener('online', this.onlineHandler);

    // Deliberately no setInterval and no visibilitychange auto-fetches.
    // Refresh is strictly state-driven (explicit demand, online recovery after cooldown, or manual retry).
  }

  public static getInstance(): CycloneLiveDataService {
    if (!CycloneLiveDataService.instance) {
      CycloneLiveDataService.instance = new CycloneLiveDataService();
    }
    return CycloneLiveDataService.instance;
  }

  private resolveTargetUrl(forceRefresh: boolean, mode: 'bundle' | 'health' = 'bundle'): string {
    const configured =
      typeof import.meta !== 'undefined' && import.meta.env
        ? import.meta.env.VITE_MAUSAM_CYCLONE_API_URL?.trim()
        : undefined;

    const base = configured || '/api/cyclone';
    const separator = base.includes('?') ? '&' : '?';
    if (mode === 'health') {
      const cleaned = base.replace(/([?&])mode=[^&]*&?/i, '$1').replace(/[?&]$/, '');
      const sep = cleaned.includes('?') ? '&' : '?';
      return `${cleaned}${sep}mode=health`;
    }
    const hasMode = /(?:[?&])mode=/i.test(base);
    let url = hasMode ? base : `${base}${separator}mode=bundle`;
    if (forceRefresh) {
      url += '&force=1';
    }
    return url;
  }

  private generateRequestId(): string {
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    return `ms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  private classifyClientError(error: unknown, isTimeout: boolean, isAbort: boolean): string {
    if (isTimeout) {
      return 'MAUSAM API gateway (/api/cyclone) did not respond within 15 seconds. Check the matching request ID in backend logs.';
    }
    if (isAbort) {
      return 'Cyclone request was cancelled.';
    }
    if (error instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(error.message)) {
      return 'Unable to reach the MAUSAM cyclone API gateway (/api/cyclone). This indicates a network, offline, routing, or TLS issue between the browser and the app server — not proof of an upstream outage.';
    }
    return error instanceof Error ? error.message : 'Unknown cyclone gateway error';
  }

  private summarizeUpstreamErrors(payload: CyclonePayload): string {
    const details: string[] = [];
    if (payload.providerHealth.imdCyclone?.error) {
      details.push(`RSMC: ${payload.providerHealth.imdCyclone.error}`);
    }
    if (payload.providerHealth.imdWarnings?.error) {
      details.push(`IMD CAP: ${payload.providerHealth.imdWarnings.error}`);
    }
    if (payload.providerHealth.sachet?.error) {
      details.push(`SACHET: ${payload.providerHealth.sachet.error}`);
    }
    if (payload.providerHealth.imdArchive?.error) {
      details.push(`IMD Archive: ${payload.providerHealth.imdArchive.error}`);
    }
    if (details.length > 0) {
      return `Upstream provider outage — ${details.join(' · ')}`;
    }
    return 'Upstream provider outage — RSMC / IMD / SACHET feeds could not be verified.';
  }

  private isFailureCooldownOver(): boolean {
    if (!this.lastFailureTime && !this.cooldownUntil) return true;
    const now = Date.now();
    const targetUntil = Math.max(
      this.cooldownUntil,
      this.lastFailureTime + this.FAILURE_COOLDOWN_MS
    );
    return now >= targetUntil;
  }

  public isCacheStale(): boolean {
    if (!this.cachedPayload) return true;
    return Date.now() - this.lastFetchTime > this.CACHE_TTL_MS;
  }

  public getCachedPayload(): CyclonePayload | null {
    if (!this.cachedPayload) return null;
    return {
      ...this.cachedPayload,
      dataStatus: 'CACHED',
      dataState: 'CACHED',
    };
  }

  public getLastResponseDiagnostics(): { requestId: string | null; serverTiming: string | null } {
    return { ...this.lastResponseDiagnostics };
  }

  private isValidPayload(value: unknown): value is CyclonePayload {
    if (!value || typeof value !== 'object') return false;
    const data = value as Partial<CyclonePayload>;

    return (
      Array.isArray(data.systems) &&
      Array.isArray(data.regionalWarnings) &&
      typeof data.lastSync === 'string' &&
      data.lastSync.trim().length > 0 &&
      typeof data.activeCount === 'number' &&
      Number.isFinite(data.activeCount) &&
      !!data.providerHealth &&
      typeof data.providerHealth === 'object'
    );
  }

  private isPayloadVerified(payload: CyclonePayload | null): boolean {
    if (!payload) return false;
    const status = payload.dataStatus || payload.dataState;
    if (status === 'UNAVAILABLE' || status === 'ERROR') {
      return false;
    }
    const ph = payload.providerHealth;
    if (!ph) return false;
    return [
      ph.imdCyclone?.status,
      ph.imdWarnings?.status,
      ph.sachet?.status,
      ph.imdArchive?.status,
    ].some((s) => s === 'LIVE' || s === 'RECENT');
  }

  private hasVerifiedCycloneBulletin(payload: CyclonePayload | null): boolean {
    if (!payload) return false;
    if (!this.isPayloadVerified(payload)) return false;
    if (payload.verifiedCycloneStatus !== undefined) {
      return payload.verifiedCycloneStatus === 'LIVE';
    }
    if (payload.cycloneSynopticState !== undefined) {
      return (
        payload.cycloneSynopticState === 'LIVE' ||
        payload.cycloneSynopticState === 'NO_SYSTEM_VERIFIED'
      );
    }
    return true;
  }

  private getFallbackPayload(
    state: 'UNAVAILABLE' | 'ERROR',
    message: string
  ): CyclonePayload {
    if (this.cachedPayload) {
      // Preserve original verified lastSync timestamp and mark explicitly as CACHED.
      return {
        ...this.cachedPayload,
        dataStatus: 'CACHED',
        dataState: 'CACHED',
      };
    }

    const fallback = this.buildTruthfulDefaultPayload(message, state);
    return {
      ...fallback,
      dataStatus: state,
      dataState: state,
    };
  }

  private logFailureOnce(message: string, requestId?: string): void {
    const now = Date.now();
    if (this.lastWarningTime && now - this.lastWarningTime < this.FAILURE_COOLDOWN_MS) {
      return;
    }

    this.lastWarningTime = now;
    const suffix = requestId ? ` [requestId=${requestId}]` : '';
    console.warn(
      `[MAUSAM] Cyclone live feed unavailable. Verified live data is not currently available. Using cached data if available.${suffix}`,
      message
    );
  }

  private parseRetryAfterMs(headerValue: string | null): number {
    if (!headerValue) return this.FAILURE_COOLDOWN_MS;
    const seconds = Number(headerValue);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(this.MAX_BACKOFF_MS, Math.max(this.FAILURE_COOLDOWN_MS, seconds * 1000));
    }
    const dateMs = Date.parse(headerValue);
    if (!Number.isNaN(dateMs)) {
      const delta = dateMs - Date.now();
      if (delta > 0) {
        return Math.min(this.MAX_BACKOFF_MS, Math.max(this.FAILURE_COOLDOWN_MS, delta));
      }
    }
    return this.FAILURE_COOLDOWN_MS;
  }

  /**
   * Primary fetch for canonical cyclone & synoptic disturbances payload
   */
  public async fetchCycloneData(forceRefresh = false): Promise<CyclonePayload> {
    if (!forceRefresh && this.cachedPayload && !this.isCacheStale()) {
      return {
        ...this.cachedPayload,
        dataStatus: 'CACHED',
        dataState: 'CACHED',
      };
    }

    // Deduplicate concurrent requests.
    if (this.inFlightPromise) {
      return this.inFlightPromise;
    }

    // Do not repeatedly hit an unavailable endpoint inside cooldown.
    if (!forceRefresh && !this.isFailureCooldownOver()) {
      return this.getFallbackPayload(this.lastFailureState, this.lastFailureMessage);
    }

    const controller = new AbortController();
    this.abortController = controller;
    this.cancelReason = 'none';

    this.inFlightPromise = (async () => {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      let failureState: 'UNAVAILABLE' | 'ERROR' = 'UNAVAILABLE';
      let backoffMs = this.FAILURE_COOLDOWN_MS;
      const requestId = this.generateRequestId();

      try {
        const targetUrl = this.resolveTargetUrl(forceRefresh);

        timeoutId = setTimeout(() => {
          this.cancelReason = 'timeout';
          controller.abort();
        }, this.REQUEST_TIMEOUT_MS);

        const response = await fetch(targetUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-MAUSAM-Request-ID': requestId,
          },
          cache: 'no-store',
          signal: controller.signal,
        });

        this.lastResponseDiagnostics = {
          requestId: response.headers.get('x-mausam-request-id') || requestId,
          serverTiming: response.headers.get('server-timing'),
        };

        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            failureState = 'ERROR';
            throw new Error(`Cyclone API gateway access denied (HTTP ${response.status}).`);
          } else if (response.status === 429) {
            failureState = 'UNAVAILABLE';
            backoffMs = this.parseRetryAfterMs(response.headers.get('retry-after'));
            throw new Error(
              `Cyclone API gateway rate limited (HTTP 429). Retrying after cooldown.`
            );
          } else if (response.status === 502 || response.status === 503 || response.status === 504) {
            failureState = 'UNAVAILABLE';
            throw new Error(
              response.status === 504
                ? `Cyclone API gateway timed out (HTTP 504 serverless function/gateway timeout).`
                : `Cyclone API gateway unavailable (HTTP ${response.status} serverless gateway error).`
            );
          } else if (response.status >= 500) {
            failureState = 'UNAVAILABLE';
            throw new Error(
              `Cyclone API gateway returned a temporary server error (HTTP ${response.status}).`
            );
          } else {
            failureState = 'UNAVAILABLE';
            throw new Error(`Cyclone API HTTP ${response.status}`);
          }
        }

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.toLowerCase().includes('application/json')) {
          failureState = 'ERROR';
          throw new Error(
            'Cyclone API gateway returned non-JSON content (possible routing or HTML error page).'
          );
        }

        let raw: unknown;
        try {
          raw = await response.json();
        } catch {
          failureState = 'ERROR';
          throw new Error('Cyclone API gateway returned invalid JSON.');
        }

        if (!this.isValidPayload(raw)) {
          failureState = 'ERROR';
          throw new Error('Cyclone API gateway returned an invalid payload shape.');
        }

        // Distinguish gateway reachability (HTTP 200 JSON) from upstream provider verification.
        if (!this.isPayloadVerified(raw)) {
          const upstreamError = this.summarizeUpstreamErrors(raw);
          const now = Date.now();
          this.lastFailureTime = now;
          this.cooldownUntil = now + this.FAILURE_COOLDOWN_MS;
          this.lastFailureState = 'UNAVAILABLE';
          this.lastFailureMessage = upstreamError;
          this.logFailureOnce(upstreamError, requestId);

          if (this.cachedPayload) {
            return {
              ...this.cachedPayload,
              dataStatus: 'CACHED',
              dataState: 'CACHED',
            };
          }

          return {
            ...raw,
            dataStatus: 'UNAVAILABLE',
            dataState: 'UNAVAILABLE',
          };
        }

        const verifiedPayload: CyclonePayload = {
          ...raw,
          dataStatus: 'LIVE',
          dataState: 'LIVE',
        };

        this.cachedPayload = verifiedPayload;
        this.lastFetchTime = Date.now();
        this.lastFailureTime = 0;
        this.cooldownUntil = 0;
        this.lastFailureState = 'UNAVAILABLE';
        this.lastFailureMessage = '';
        this.lastWarningTime = 0;

        this.notifyListeners(verifiedPayload);
        return verifiedPayload;
      } catch (error) {
        const isAbort =
          (error instanceof DOMException && error.name === 'AbortError') ||
          (error instanceof Error && error.name === 'AbortError');

        // Explicit destroy/cancellation must NOT be recorded as a real provider failure.
        if (isAbort && this.cancelReason === 'manual-destroy') {
          return this.getFallbackPayload(
            'UNAVAILABLE',
            'Cyclone request cancelled during service teardown.'
          );
        }

        this.lastFailureMessage = this.classifyClientError(
          error,
          isAbort && this.cancelReason === 'timeout',
          isAbort
        );

        const now = Date.now();
        this.lastFailureTime = now;
        this.cooldownUntil = now + backoffMs;
        this.lastFailureState = failureState;

        this.logFailureOnce(this.lastFailureMessage, requestId);

        return this.getFallbackPayload(failureState, this.lastFailureMessage);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (this.abortController === controller) {
          this.abortController = null;
        }
        this.cancelReason = 'none';
        this.inFlightPromise = null;
      }
    })();

    return this.inFlightPromise;
  }

  /**
   * On-demand diagnostic call to same-origin /api/cyclone?mode=health.
   * Never throws and never leaks secrets or triggers retry loops.
   */
  public async fetchGatewayHealth(): Promise<CycloneGatewayHealthResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const checkedAt = new Date().toISOString();
    const requestId = this.generateRequestId();

    try {
      const response = await fetch(this.resolveTargetUrl(false, 'health'), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-MAUSAM-Request-ID': requestId,
        },
        cache: 'no-store',
        signal: controller.signal,
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!response.ok) {
        return {
          apiGatewayReachable: true,
          status: response.status >= 500 ? 'ERROR' : 'UNAVAILABLE',
          lastVerifiedSync: this.cachedPayload?.lastSync ?? null,
          staleCacheAvailable: Boolean(this.cachedPayload),
          checkedAt,
          providers: this.getProviderHealth(),
          error: `Health endpoint returned HTTP ${response.status}.`,
        };
      }

      if (!contentType.includes('application/json')) {
        return {
          apiGatewayReachable: false,
          status: 'ERROR',
          lastVerifiedSync: this.cachedPayload?.lastSync ?? null,
          staleCacheAvailable: Boolean(this.cachedPayload),
          checkedAt,
          providers: this.getProviderHealth(),
          error: 'Health endpoint returned non-JSON content instead of diagnostics.',
        };
      }

      const data = (await response.json()) as Partial<CycloneGatewayHealthResponse> & {
        imdCyclone?: CycloneProviderHealth;
        imdWarnings?: CycloneProviderHealth;
        sachet?: CycloneProviderHealth;
        imdArchive?: CycloneProviderHealth;
      };
      const providers =
        data.providers ||
        (data.imdCyclone && data.imdWarnings && data.sachet
          ? {
              imdCyclone: data.imdCyclone,
              imdWarnings: data.imdWarnings,
              sachet: data.sachet,
              imdArchive: data.imdArchive,
            }
          : this.getProviderHealth());

      return {
        apiGatewayReachable: Boolean(data.apiGatewayReachable ?? true),
        gatewayStatus:
          data.gatewayStatus ||
          data.gateway?.status ||
          (data.apiGatewayReachable === false ? 'ERROR' : 'LIVE'),
        gateway: data.gateway || {
          status: data.gatewayStatus || 'LIVE',
          checkedAt: data.checkedAt || checkedAt,
          requestId: data.requestId || requestId,
        },
        ingestion: data.ingestion,
        cache: data.cache || {
          available: Boolean(data.cacheAvailable ?? data.staleCacheAvailable ?? this.cachedPayload),
          lastVerifiedAt:
            data.cacheLastVerifiedAt ?? data.lastVerifiedSync ?? this.cachedPayload?.lastSync ?? null,
        },
        status: data.status || 'UNAVAILABLE',
        verifiedCycloneStatus: data.verifiedCycloneStatus,
        verifiedAlertStatus: data.verifiedAlertStatus,
        alertState: data.alertState,
        cycloneSynopticState: data.cycloneSynopticState,
        verifiedNoActiveCyclone: Boolean(data.verifiedNoActiveCyclone),
        cacheAvailable: Boolean(data.cacheAvailable ?? data.staleCacheAvailable ?? this.cachedPayload),
        cacheLastVerifiedAt:
          data.cacheLastVerifiedAt ?? data.lastVerifiedSync ?? this.cachedPayload?.lastSync ?? null,
        lastVerifiedSync: data.lastVerifiedSync ?? this.cachedPayload?.lastSync ?? null,
        staleCacheAvailable: Boolean(data.staleCacheAvailable ?? this.cachedPayload),
        checkedAt: data.checkedAt || checkedAt,
        providers,
        imdCyclone: providers.imdCyclone,
        imdWarnings: providers.imdWarnings,
        sachet: providers.sachet,
        imdArchive: providers.imdArchive,
        requestId: response.headers.get('x-mausam-request-id') || data.requestId || requestId,
        serverTiming: response.headers.get('server-timing'),
        error: data.error ?? null,
      };
    } catch (error) {
      const isTimeout =
        (error instanceof DOMException && error.name === 'AbortError') ||
        (error instanceof Error && error.name === 'AbortError');
      return {
        apiGatewayReachable: false,
        gatewayStatus: 'ERROR',
        status: 'UNAVAILABLE',
        verifiedCycloneStatus: 'UNAVAILABLE',
        verifiedAlertStatus: 'UNAVAILABLE',
        alertState: 'UNAVAILABLE',
        cycloneSynopticState: 'UNAVAILABLE',
        verifiedNoActiveCyclone: false,
        cacheAvailable: Boolean(this.cachedPayload),
        cacheLastVerifiedAt: this.cachedPayload?.lastSync ?? null,
        lastVerifiedSync: this.cachedPayload?.lastSync ?? null,
        staleCacheAvailable: Boolean(this.cachedPayload),
        checkedAt,
        providers: this.getProviderHealth(),
        error: this.classifyClientError(error, isTimeout, false),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public destroy(): void {
    if (this.abortController) {
      this.cancelReason = 'manual-destroy';
      this.abortController.abort();
      this.abortController = null;
    }

    if (typeof window !== 'undefined' && this.onlineHandler) {
      window.removeEventListener('online', this.onlineHandler);
      this.onlineHandler = null;
    }

    this.listeners.clear();
  }

  // ==========================================
  // Canonical Spec Methods
  // ==========================================

  /**
   * 1. fetchActiveSystems()
   * Returns active marine cyclones / depressions currently tracked
   */
  public async fetchActiveSystems(): Promise<WeatherSystemEvent[]> {
    const payload = await this.fetchCycloneData();
    return (payload.systems || []).filter((s) => s.status === 'ACTIVE');
  }

  /**
   * 2. fetchLatestBulletin()
   * Returns latest official IMD/RSMC synoptic bulletin
   */
  public async fetchLatestBulletin(systemId?: string): Promise<{
    bulletinNumber: string;
    headline: string;
    issuedAt: string;
    text: string;
    source: string;
  }> {
    const payload = await this.fetchCycloneData();
    const feedStatus = payload.dataStatus || payload.dataState;
    const system = systemId
      ? payload.systems.find((s) => s.id === systemId)
      : payload.systems[0];

    if (system) {
      return {
        bulletinNumber: system.bulletinNumber || 'National Synoptic Bulletin',
        headline: `${system.classification} - ${system.name}`,
        issuedAt: system.issuedAt,
        text: system.advisoryText || 'Active synoptic surveillance by IMD.',
        source:
          feedStatus === 'CACHED'
            ? `${system.source || 'IMD / RSMC New Delhi'} (Cached)`
            : system.source || 'IMD / RSMC New Delhi',
      };
    }

    if (
      feedStatus === 'UNAVAILABLE' ||
      feedStatus === 'ERROR' ||
      !this.hasVerifiedCycloneBulletin(payload)
    ) {
      return {
        bulletinNumber: 'DATA UNAVAILABLE',
        headline: 'CYCLONE BULLETIN UNAVAILABLE — LIVE FEED UNVERIFIED',
        issuedAt: payload.lastSync,
        text: 'MAUSAM could not verify a current official IMD/RSMC cyclone outlook. This is not an all-clear.',
        source: 'MAUSAM Gateway Diagnostics (Unverified)',
      };
    }

    if (feedStatus === 'CACHED') {
      return {
        bulletinNumber: 'RSMC Sea Area Bulletin (Cached)',
        headline: 'CACHED / STALE SYNOPTIC BULLETIN — NO ACTIVE SYSTEM AT LAST SYNC',
        issuedAt: payload.lastSync,
        text: `Showing previously verified RSMC New Delhi bulletin from ${payload.lastSync}. Refresh when connectivity recovers for latest status.`,
        source: 'IMD / RSMC New Delhi (Cached)',
      };
    }

    return {
      bulletinNumber: 'RSMC Sea Area Bulletin',
      headline: 'NO STORM WARNING FOR INDIAN COASTS',
      issuedAt: payload.lastSync,
      text: 'No active cyclonic storm or depression currently tracked over Bay of Bengal, Arabian Sea, or inland India in live bulletins.',
      source: 'IMD / RSMC New Delhi',
    };
  }

  /**
   * 3. fetchObservedTrack()
   * Returns observed/historical track points for a system
   */
  public async fetchObservedTrack(systemId?: string): Promise<WeatherSystemForecastPoint[]> {
    const payload = await this.fetchCycloneData();
    const system = systemId
      ? payload.systems.find((s) => s.id === systemId)
      : payload.systems[0];
    return system?.historicalTrack || [];
  }

  /**
   * 4. fetchForecastTrack()
   * Returns forecast track points for a system
   */
  public async fetchForecastTrack(systemId?: string): Promise<WeatherSystemForecastPoint[]> {
    const payload = await this.fetchCycloneData();
    const system = systemId
      ? payload.systems.find((s) => s.id === systemId)
      : payload.systems[0];
    return system?.forecastTrack || [];
  }

  /**
   * 5. fetchWarnings()
   * Returns all 36 state & UT warning statuses (never fabricating NO_ACTIVE_WARNING on unavailable feeds)
   */
  public async fetchWarnings(): Promise<RegionalWarningStatus[]> {
    const payload = await this.fetchCycloneData();
    const feedStatus = payload.dataStatus || payload.dataState;
    if (
      (feedStatus === 'UNAVAILABLE' || feedStatus === 'ERROR' || !this.isPayloadVerified(payload)) &&
      (!payload.regionalWarnings || payload.regionalWarnings.length === 0)
    ) {
      return [];
    }
    return payload.regionalWarnings || [];
  }

  /**
   * 6. fetchMarineWarning()
   * Returns official IMD Sea Area & Fishermen warning (never returns NO_STORM_WARNING when unverified)
   */
  public async fetchMarineWarning(): Promise<MarineWarningInfo> {
    const payload = await this.fetchCycloneData();
    const feedStatus = payload.dataStatus || payload.dataState;

    if (
      feedStatus === 'UNAVAILABLE' ||
      feedStatus === 'ERROR' ||
      !this.hasVerifiedCycloneBulletin(payload)
    ) {
      return {
        status: 'DATA_UNAVAILABLE',
        title: 'Live cyclone bulletin unavailable',
        bulletinText:
          'MAUSAM could not verify a current official IMD/RSMC cyclone outlook. This is not an all-clear.',
        issuedAt: payload.lastSync,
        seaAreas: {
          bayOfBengal: 'Data Unavailable — live RSMC bulletin unverified',
          arabianSea: 'Data Unavailable — live RSMC bulletin unverified',
        },
        fishermenAdvisory:
          'Consult official IMD / RSMC New Delhi or local coastal port authorities before venturing into deep sea waters.',
      };
    }

    const hasCyclone = (payload.systems || []).some(
      (s) => s.status === 'ACTIVE' && s.basin !== 'Inland Central India'
    );

    if (hasCyclone) {
      const active = payload.systems[0];
      return {
        status: 'WARNING_ACTIVE',
        title: `Marine Warning - ${active.classification}`,
        bulletinText: active.advisoryText || 'Rough to very rough sea conditions.',
        issuedAt: active.issuedAt,
        seaAreas: {
          bayOfBengal: active.basin === 'Bay of Bengal' ? 'Rough to very rough' : 'Moderate',
          arabianSea: active.basin === 'Arabian Sea' ? 'Rough to very rough' : 'Moderate',
        },
        fishermenAdvisory: 'Fishermen are strictly advised not to venture into deep sea areas.',
      };
    }

    if (feedStatus === 'CACHED') {
      return {
        status: 'NO_STORM_WARNING',
        title: 'IMD RSMC Sea Area Bulletin (Cached / Stale): No Active Storm At Last Sync',
        bulletinText: `Previously verified RSMC New Delhi bulletin (synced ${payload.lastSync}) reported no storm warning. Live refresh is currently unavailable.`,
        issuedAt: payload.lastSync,
        seaAreas: {
          bayOfBengal: 'Cached — no active cyclonic storm at last verified sync',
          arabianSea: 'Cached — no active cyclonic storm at last verified sync',
        },
        fishermenAdvisory:
          'Cached synoptic report shown. Confirm latest local port signals before deep sea departure.',
      };
    }

    return {
      status: 'NO_STORM_WARNING',
      title: 'IMD RSMC Sea Area Bulletin: NO STORM WARNING',
      bulletinText:
        'There is NO STORM WARNING for Indian coasts. Routine marine surveillance active across Bay of Bengal and Arabian Sea.',
      issuedAt: payload.lastSync,
      seaAreas: {
        bayOfBengal: 'No active cyclonic storm alert reported',
        arabianSea: 'No active cyclonic storm alert reported',
      },
      fishermenAdvisory:
        'No cyclonic storm warnings currently active for coastal waters. Follow routine local port signals.',
    };
  }

  /**
   * 7. fetchRainfallThreat()
   * Returns evaluated rainfall threat across states
   */
  public async fetchRainfallThreat(): Promise<RainfallThreatSummary> {
    const payload = await this.fetchCycloneData();
    const feedStatus = payload.dataStatus || payload.dataState;

    if (
      feedStatus === 'UNAVAILABLE' ||
      feedStatus === 'ERROR' ||
      !this.isPayloadVerified(payload)
    ) {
      return {
        maxThreatLevel: 'NOT_AVAILABLE',
        affectedStates: [],
        rainfallAdvisory:
          'Live cyclone rainfall threat unavailable — upstream RSMC / IMD feed could not be verified.',
      };
    }

    const active = payload.systems.find((s) => s.status === 'ACTIVE');
    if (active) {
      return {
        maxThreatLevel: active.rainfallThreat,
        affectedStates: active.affectedStates,
        rainfallAdvisory: `Heavy to very heavy rainfall expected across ${active.affectedStates.join(', ')}.`,
      };
    }

    return {
      maxThreatLevel: 'NO_WARNING',
      affectedStates: [],
      rainfallAdvisory:
        feedStatus === 'CACHED'
          ? `Cached status (${payload.lastSync}): No cyclone-induced rainfall threat reported at last sync.`
          : 'No cyclone-induced rainfall threat currently active.',
    };
  }

  /**
   * 8. fetchWindThreat()
   * Returns evaluated wind threat
   */
  public async fetchWindThreat(): Promise<WindThreatSummary> {
    const payload = await this.fetchCycloneData();
    const feedStatus = payload.dataStatus || payload.dataState;

    if (
      feedStatus === 'UNAVAILABLE' ||
      feedStatus === 'ERROR' ||
      !this.isPayloadVerified(payload)
    ) {
      return {
        maxSpeedKmph: 'Unavailable',
        squallAreas: [],
        windAdvisory:
          'Live cyclonic wind threat unavailable — upstream RSMC / IMD feed could not be verified.',
      };
    }

    const active = payload.systems.find((s) => s.status === 'ACTIVE');
    if (active) {
      return {
        maxSpeedKmph: String(active.maxSustainedWind || 'Unavailable'),
        squallAreas: active.affectedStates,
        windAdvisory: `Squally wind speed reaching ${active.maxSustainedWind} with gusts to ${active.windGust || 'Unavailable'}.`,
      };
    }

    return {
      maxSpeedKmph: 'Routine Coastal Regime',
      squallAreas: [],
      windAdvisory:
        feedStatus === 'CACHED'
          ? `Cached status (${payload.lastSync}): No cyclonic squall warning reported at last sync.`
          : 'No cyclonic squall warning active across Indian coastal waters.',
    };
  }

  /**
   * 9. normalizeSystem()
   * Ensures raw API system object complies with canonical contract
   */
  public normalizeSystem(raw: any): WeatherSystemEvent {
    return {
      id: raw.id || 'SYS-DEFAULT',
      name: raw.name || 'Synoptic Weather Disturbance',
      classification: raw.classification || 'Low Pressure Area',
      basin: raw.basin || 'Bay of Bengal',
      source: raw.source || 'IMD / RSMC New Delhi',
      sourceUrl: raw.sourceUrl || 'https://rsmcnewdelhi.imd.gov.in',
      latitude:
        typeof raw.latitude === 'number' && Number.isFinite(raw.latitude)
          ? raw.latitude
          : Number.isFinite(Number(raw.latitude)) && String(raw.latitude ?? '').trim() !== ''
          ? Number(raw.latitude)
          : 0,
      longitude:
        typeof raw.longitude === 'number' && Number.isFinite(raw.longitude)
          ? raw.longitude
          : Number.isFinite(Number(raw.longitude)) && String(raw.longitude ?? '').trim() !== ''
          ? Number(raw.longitude)
          : 0,
      pressure: raw.pressure || 'Unavailable',
      maxSustainedWind: raw.maxSustainedWind || 'Unavailable',
      windGust: raw.windGust || 'Unavailable',
      movementDirection: raw.movementDirection || '—',
      movementSpeed: raw.movementSpeed || '—',
      currentLocation: raw.currentLocation || 'Position Unavailable',
      forecastTrack: Array.isArray(raw.forecastTrack) ? raw.forecastTrack : [],
      historicalTrack: Array.isArray(raw.historicalTrack) ? raw.historicalTrack : [],
      expectedLandfall: raw.expectedLandfall || 'No landfall forecasted',
      expectedLandfallWindow: raw.expectedLandfallWindow || 'Unavailable',
      issuedAt: raw.issuedAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || new Date().toISOString(),
      nextBulletinAt: raw.nextBulletinAt || '',
      status: raw.status || 'ACTIVE',
      affectedStates: Array.isArray(raw.affectedStates) ? raw.affectedStates : [],
      affectedDistricts: Array.isArray(raw.affectedDistricts) ? raw.affectedDistricts : [],
      rainfallThreat: raw.rainfallThreat || 'WATCH',
      windThreat: raw.windThreat || 'WATCH',
      stormSurgeThreat: raw.stormSurgeThreat || 'NO_WARNING',
      thunderstormThreat: raw.thunderstormThreat || 'WATCH',
      sourceStatus: raw.sourceStatus || 'LIVE',
      fetchedAt: raw.fetchedAt || new Date().toISOString(),
      bulletinNumber: raw.bulletinNumber,
      advisoryText: raw.advisoryText,
      damagePotential: raw.damagePotential,
      suggestedActions: raw.suggestedActions,
      conePolygon: raw.conePolygon,
    };
  }

  /**
   * 10. normalizeBulletin()
   */
  public normalizeBulletin(raw: any) {
    return {
      bulletinNumber: raw.bulletinNumber || 'National Bulletin',
      issuedAt: raw.issuedAt || new Date().toISOString(),
      title: raw.title || 'Official IMD Weather Report',
      content: raw.content || raw.text || '',
    };
  }

  /**
   * 11. normalizeTrack()
   */
  public normalizeTrack(points: any[]): WeatherSystemForecastPoint[] {
    if (!Array.isArray(points)) return [];
    return points.map((p) => ({
      time: p.time || new Date().toISOString(),
      latitude: Number(p.latitude) || 0,
      longitude: Number(p.longitude) || 0,
      expectedClassification: p.expectedClassification || 'System',
      windSpeed: p.windSpeed,
      centralPressure: p.centralPressure,
      locationName: p.locationName,
    }));
  }

  /**
   * 12. getSystemStatus()
   * Returns high-level operational status of Indian Seas & Coasts.
   * Never converts an unavailable/unverified feed into an official all-clear.
   */
  public getSystemStatus(payloadOverride?: CyclonePayload | null): SystemStatusSummary {
    const payload = payloadOverride !== undefined ? payloadOverride : this.cachedPayload;
    const feedStatus = payload?.dataStatus || payload?.dataState;

    if (
      !payload ||
      feedStatus === 'UNAVAILABLE' ||
      feedStatus === 'ERROR' ||
      !this.hasVerifiedCycloneBulletin(payload)
    ) {
      return {
        hasActiveMarineCyclone: false,
        activeCycloneCount: 0,
        monitoredDisturbancesCount: 0,
        stageProtocolNumber: 0,
        stageProtocolLabel: 'DATA UNAVAILABLE',
        headline: 'LIVE CYCLONE BULLETIN UNAVAILABLE',
        subHeadline:
          'MAUSAM could not verify a current official IMD/RSMC cyclone outlook. This is not an all-clear.',
        statusBadge: 'UNAVAILABLE',
        dataStatus: feedStatus === 'ERROR' ? 'ERROR' : 'UNAVAILABLE',
        lastSync: payload?.lastSync,
      };
    }

    const isCached = feedStatus === 'CACHED' || this.isCacheStale();

    const marineCyclone = (payload.systems || []).find(
      (s) =>
        s.status === 'ACTIVE' &&
        (/cyclon/i.test(s.classification) || s.classification === 'Deep Depression') &&
        s.basin !== 'Inland Central India'
    );

    if (marineCyclone) {
      return {
        hasActiveMarineCyclone: true,
        activeCycloneCount: 1,
        monitoredDisturbancesCount: payload.systems.length,
        stageProtocolNumber: 3,
        stageProtocolLabel: isCached
          ? 'STAGE 3: CYCLONE WARNING (CACHED / STALE)'
          : 'STAGE 3: CYCLONE WARNING (ORANGE)',
        headline: `${marineCyclone.classification.toUpperCase()} IN PROGRESS`,
        subHeadline: isCached
          ? `${marineCyclone.currentLocation} (Cached from ${payload.lastSync})`
          : `${marineCyclone.currentLocation}`,
        statusBadge: 'ALERT',
        dataStatus: isCached ? 'CACHED' : 'LIVE',
        lastSync: payload.lastSync,
      };
    }

    const monitoredCount = (payload.systems || []).filter((s) => s.status === 'ACTIVE').length;

    if (isCached) {
      return {
        hasActiveMarineCyclone: false,
        activeCycloneCount: 0,
        monitoredDisturbancesCount: monitoredCount,
        stageProtocolNumber: 0,
        stageProtocolLabel: 'CACHED / STALE — LAST VERIFIED NO CYCLONE ALERT',
        headline: 'CACHED SYNOPTIC STATUS (REFRESH REQUIRED)',
        subHeadline: `Last verified IMD RSMC Sea Area Bulletin (${payload.lastSync}) reported no active cyclonic disturbance.`,
        statusBadge: 'WATCH',
        dataStatus: 'CACHED',
        lastSync: payload.lastSync,
      };
    }

    return {
      hasActiveMarineCyclone: false,
      activeCycloneCount: 0,
      monitoredDisturbancesCount: monitoredCount,
      stageProtocolNumber: 0,
      stageProtocolLabel: 'STAGE 0: NO CYCLONE ALERT (ALL CLEAR)',
      headline: 'NO ACTIVE CYCLONIC DISTURBANCE IN INDIAN SEAS',
      subHeadline:
        'Official IMD RSMC Sea Area Bulletin: No Storm Warning. Indian coasts are clear of cyclonic threats.',
      statusBadge: 'NORMAL',
      dataStatus: 'LIVE',
      lastSync: payload.lastSync,
    };
  }

  /**
   * 13. getProviderHealth()
   */
  public getProviderHealth(): {
    imdCyclone: CycloneProviderHealth;
    imdWarnings: CycloneProviderHealth;
    sachet: CycloneProviderHealth;
    imdArchive?: CycloneProviderHealth;
  } {
    return (
      this.cachedPayload?.providerHealth || {
        imdCyclone: { name: 'RSMC', status: 'UNAVAILABLE', latencyMs: null, lastFetch: null },
        imdWarnings: { name: 'IMD CAP', status: 'UNAVAILABLE', latencyMs: null, lastFetch: null },
        sachet: { name: 'SACHET', status: 'UNAVAILABLE', latencyMs: null, lastFetch: null },
        imdArchive: { name: 'IMD Archive', status: 'UNAVAILABLE', latencyMs: null, lastFetch: null },
      }
    );
  }

  // ==========================================
  // Subscription & Fallback State
  // ==========================================

  public subscribe(listener: CycloneDataListener): () => void {
    this.listeners.add(listener);
    if (this.cachedPayload) {
      listener(this.cachedPayload);
    }
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(payload: CyclonePayload): void {
    for (const listener of this.listeners) {
      try {
        listener(payload);
      } catch (e) {
        console.error('[CycloneLiveDataService] Listener error:', e);
      }
    }
  }

  /**
   * Builds honest unavailable/error state when cyclone API gateway cannot be reached
   */
  private buildTruthfulDefaultPayload(
    errorMsg?: string,
    dataStatus: Extract<CycloneFeedState, 'UNAVAILABLE' | 'ERROR'> = 'UNAVAILABLE'
  ): CyclonePayload {
    const now = new Date().toISOString();
    const providerStatus = dataStatus === 'ERROR' ? 'ERROR' : 'UNAVAILABLE';

    return {
      systems: [],
      activeCount: 0,
      selectedSystemId: null,
      regionalWarnings: [],
      stateCount: 28,
      utCount: 8,
      totalRegions: 36,
      lastSync: now,
      dataStatus,
      dataState: dataStatus,
      providerHealth: {
        imdCyclone: {
          status: providerStatus,
          latencyMs: null,
          lastFetch: null,
          error: errorMsg || 'Gateway unreachable',
        },
        imdWarnings: {
          status: providerStatus,
          latencyMs: null,
          lastFetch: null,
          error: errorMsg || 'Gateway unreachable',
        },
        sachet: {
          status: providerStatus,
          latencyMs: null,
          lastFetch: null,
          error: errorMsg || 'Gateway unreachable',
        },
      },
    };
  }
}

export const cycloneLiveDataService = CycloneLiveDataService.getInstance();
