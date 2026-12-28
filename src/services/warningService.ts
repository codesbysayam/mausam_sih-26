import {
  WarningRecord,
  WarningFilterState,
  WarningStats,
  AlertSeverity,
  StateWarningSummary,
  EmergencyHelpline,
  IndiaMetRegion,
} from '../types/warningTypes';
import {
  NATIONAL_WARNINGS_DATABASE,
  STATE_ALERT_SEVERITIES,
  EMERGENCY_HELPLINES,
  STATE_DISASTER_NUMBERS,
} from '../data/nationalWarningsData';
import { LocationRecord } from '../types';
import { formatIndianDateTime } from '../utils/dateUtils';
import { INDIA_STATES_UTS } from '../data/indiaRegions';

class WarningService {
  /**
   * Filter the warnings database based on user selections
   */
  filterWarnings(
    warnings: WarningRecord[],
    filter: WarningFilterState
  ): WarningRecord[] {
    return warnings.filter((warn) => {
      // Region filter
      if (filter.region !== 'all' && warn.region !== filter.region) {
        return false;
      }

      // State filter
      if (filter.state && filter.state !== 'all') {
        const target = filter.state.toLowerCase();
        const warnState = warn.state.toLowerCase();
        const warnCode = warn.stateCode.toLowerCase();
        if (warnState !== target && warnCode !== target && !warnState.includes(target)) {
          return false;
        }
      }

      // Hazard Category filter
      if (filter.hazard !== 'all' && warn.hazardCategory !== filter.hazard) {
        return false;
      }

      // Severity filter
      if (filter.severity !== 'all' && warn.severity !== filter.severity) {
        return false;
      }

      // Validity filter
      if (filter.validity !== 'all') {
        const now = Date.now();
        if (filter.validity === 'active_now') {
          if (warn.validityTimestamp && warn.validityTimestamp < now) {
            return false;
          }
        }
      }

      // Search query filter (matches title, state, district, hazard, description, bulletin)
      if (filter.searchQuery.trim()) {
        const query = filter.searchQuery.toLowerCase().trim();
        const matchTitle = warn.title.toLowerCase().includes(query);
        const matchState = warn.state.toLowerCase().includes(query);
        const matchSubdiv = warn.subdivision.toLowerCase().includes(query);
        const matchHazard = warn.hazardLabel.toLowerCase().includes(query);
        const matchDistricts = warn.affectedDistricts.some((d) =>
          d.toLowerCase().includes(query)
        );
        const matchBulletin = warn.bulletinNo.toLowerCase().includes(query);
        const matchDesc = warn.description.toLowerCase().includes(query);

        if (
          !matchTitle &&
          !matchState &&
          !matchSubdiv &&
          !matchHazard &&
          !matchDistricts &&
          !matchBulletin &&
          !matchDesc
        ) {
          return false;
        }
      }

      return true;
    });
  }

  /**
   * Calculate real-time stats across national bulletins
   */
  calculateStats(warnings: WarningRecord[], isUnavailable = false): WarningStats {
    let severeRed = 0;
    let moderateOrange = 0;
    let advisoryYellow = 0;
    let infoPurple = 0;
    const statesSet = new Set<string>();

    warnings.forEach((w) => {
      if (w.severity === 'red') severeRed++;
      else if (w.severity === 'orange') moderateOrange++;
      else if (w.severity === 'yellow') advisoryYellow++;
      else if (w.severity === 'purple') infoPurple++;

      if (w.severity !== 'green') {
        statesSet.add(w.stateCode);
      }
    });

    const now = new Date();
    const lastUpdatedIst = formatIndianDateTime(now);

    return {
      totalActive: severeRed + moderateOrange + advisoryYellow + infoPurple,
      statesAffected: statesSet.size,
      severeRed,
      moderateOrange,
      advisoryYellow,
      infoPurple,
      greenNormalStates: isUnavailable ? 0 : Math.max(0, INDIA_STATES_UTS.length - statesSet.size),
      lastUpdatedIst,
    };
  }

  /**
   * Get overall highest national alert status
   */
  getNationalOverallStatus(warnings: WarningRecord[]): {
    severity: AlertSeverity;
    badgeLabel: string;
    headline: string;
    description: string;
    statusColor: string;
  } {
    const hasRed = warnings.some((w) => w.severity === 'red');
    const hasOrange = warnings.some((w) => w.severity === 'orange');
    const hasYellow = warnings.some((w) => w.severity === 'yellow');

    const affectedRegions = (severity: AlertSeverity) =>
      [...new Set(
        warnings
          .filter((warning) => warning.severity === severity && warning.state)
          .map((warning) => warning.state.trim())
      )].slice(0, 6).join(', ') || 'the reporting regions';

    if (hasRed) {
      const redCount = warnings.filter((w) => w.severity === 'red').length;
      return {
        severity: 'red',
        badgeLabel: 'RED ALERT — ACTIVE SEVERE WEATHER',
        headline: 'NATIONAL WEATHER WARNING: SEVERE ADVISORIES ACTIVE',
        description: `Official red warnings are active across ${redCount} reporting subdivision(s): ${affectedRegions('red')}. Follow the latest district-level instructions from the issuing authority.`,
        statusColor: '#FF0000',
      };
    }

    if (hasOrange) {
      return {
        severity: 'orange',
        badgeLabel: 'ORANGE ALERT — BE PREPARED',
        headline: 'NATIONAL WEATHER STATUS: MODERATE WARNINGS IN EFFECT',
        description:
          'Official orange warnings are active across the following reporting regions: ' + affectedRegions('orange') + '. Follow the latest district-level instructions from the issuing authority.',
        statusColor: '#FFA500',
      };
    }

    if (hasYellow) {
      return {
        severity: 'yellow',
        badgeLabel: 'YELLOW WATCH — BE UPDATED',
        headline: 'NATIONAL WEATHER STATUS: SCATTERED ADVISORIES ISSUED',
        description:
          'Official yellow watches are active across the following reporting regions: ' + affectedRegions('yellow') + '. Monitor updates from the issuing authority.',
        statusColor: '#FFFF00',
      };
    }

    return {
      severity: 'green',
      badgeLabel: 'GREEN — NORMAL / NO SEVERE WEATHER',
      headline: 'NATIONAL WEATHER STATUS: SYNOPTIC ATMOSPHERE STABLE',
      description:
        'No widespread severe meteorological warnings are currently active across India. Diurnal seasonal conditions observed.',
      statusColor: '#008000',
    };
  }

  /**
   * Reconcile the live warning feed into one consistent national/state view.
   * Only provider-supplied records are counted; unmapped bulletins remain visible
   * in diagnostics rather than being silently assigned to a state.
   */
  reconcileNationalWarnings(
    warnings: WarningRecord[],
    options: { isUnavailable?: boolean } = {}
  ) {
    const now = Date.now();
    const isUnavailable = options.isUnavailable ?? false;
    const activeWarnings = warnings.filter(
      (warning) => warning.validityTimestamp === undefined || warning.validityTimestamp >= now
    );
    const stateSummaries: Record<string, StateWarningSummary> = {};
    const stateByName = new Map<string, (typeof INDIA_STATES_UTS)[number]>();
    const stateByCode = new Map<string, (typeof INDIA_STATES_UTS)[number]>();

    for (const region of INDIA_STATES_UTS) {
      stateByName.set(region.name.toLowerCase(), region);
      stateByCode.set(region.code.toLowerCase(), region);
      for (const alias of region.aliases) {
        stateByName.set(alias.toLowerCase(), region);
      }

      const code = region.code.toLowerCase();
      stateSummaries[code] = {
        stateCode: `in-${code}`,
        stateName: region.name,
        capital: region.capital,
        highestSeverity: 'green',
        activeCount: 0,
        primaryHazard: 'agromet_advisory',
        primaryHazardLabel: 'No active official warning',
        representativeStation: region.representativeCity,
        bulletinHeadline: 'No active official warnings',
        validityRange: 'Current synoptic cycle',
      };
    }

    const unmappedOrNationalBulletins: WarningRecord[] = [];
    const severityRank: Record<AlertSeverity, number> = {
      green: 0,
      purple: 1,
      yellow: 2,
      orange: 3,
      red: 4,
    };

    for (const warning of activeWarnings) {
      const normalizedCode = (warning.stateCode || '').toLowerCase().replace(/^in-/, '');
      const normalizedName = (warning.state || '').trim().toLowerCase();
      const region =
        stateByCode.get(normalizedCode) ||
        stateByName.get(normalizedName) ||
        INDIA_STATES_UTS.find((candidate) =>
          candidate.aliases.some((alias) => alias.toLowerCase() === normalizedName)
        );

      if (!region) {
        unmappedOrNationalBulletins.push(warning);
        continue;
      }

      const summary = stateSummaries[region.code.toLowerCase()];
      summary.activeCount += 1;
      if (severityRank[warning.severity] > severityRank[summary.highestSeverity]) {
        summary.highestSeverity = warning.severity;
        summary.primaryHazard = warning.hazardCategory;
        summary.primaryHazardLabel = warning.hazardLabel;
        summary.bulletinHeadline = warning.title;
        summary.validityRange = warning.validUntil || 'Validity not provided';
      }
    }

    const stateSummariesList = Object.values(stateSummaries).sort((a, b) => {
      const severityDifference = severityRank[b.highestSeverity] - severityRank[a.highestSeverity];
      return severityDifference || b.activeCount - a.activeCount || a.stateName.localeCompare(b.stateName);
    });

    const affected = stateSummariesList.filter(
      (summary) => summary.activeCount > 0 && summary.highestSeverity !== 'green'
    );
    const latestIssued = activeWarnings
      .map((warning) => ({
        value: warning.issuedAt,
        timestamp: Date.parse((warning.issuedAt || '').replace(/\s+IST$/i, '')),
      }))
      .filter((item) => Number.isFinite(item.timestamp))
      .sort((a, b) => b.timestamp - a.timestamp)[0]?.value ?? null;

    return {
      activeWarnings,
      totalBulletins: activeWarnings.length,
      stateSummaries,
      stateSummariesList,
      redStates: affected.filter((summary) => summary.highestSeverity === 'red').length,
      orangeStates: affected.filter((summary) => summary.highestSeverity === 'orange').length,
      yellowStates: affected.filter((summary) => summary.highestSeverity === 'yellow').length,
      affectedStateCount: affected.length,
      normalStateCount: isUnavailable ? 0 : INDIA_STATES_UTS.length - affected.length,
      totalStatesAndUTs: INDIA_STATES_UTS.length,
      unmappedOrNationalBulletins,
      latestIssuedAt: latestIssued,
    };
  }

  /**
   * Match warnings specifically for a selected location record
   */
  getWarningsForLocation(
    warnings: WarningRecord[],
    location?: LocationRecord
  ): WarningRecord[] {
    if (!location) return [];

    const locState = (location.state || '').toLowerCase();
    const locDistrict = (location.district || '').toLowerCase();
    const locCity = (location.city || '').toLowerCase();

    return warnings.filter((w) => {
      const wState = w.state.toLowerCase();
      const stateMatch =
        wState === locState ||
        wState.includes(locState) ||
        locState.includes(wState);

      if (!stateMatch) return false;

      // Check if location district or city matches affected districts
      const districtMatch = w.affectedDistricts.some((d) => {
        const dl = d.toLowerCase();
        return (
          dl === locDistrict ||
          dl === locCity ||
          locDistrict.includes(dl) ||
          locCity.includes(dl)
        );
      });

      return stateMatch || districtMatch;
    });
  }

  /**
   * Get all live state summaries for map rendering
   */
  getAllStateSummaries(): Record<string, StateWarningSummary> {
    return STATE_ALERT_SEVERITIES;
  }

  /**
   * Resolve official state disaster contact number
   */
  getStateDisasterContact(stateCodeOrName: string) {
    const code = stateCodeOrName.toLowerCase();
    for (const [k, v] of Object.entries(STATE_DISASTER_NUMBERS)) {
      if (
        k === code ||
        v.stateName.toLowerCase() === code ||
        v.stateName.toLowerCase().includes(code) ||
        code.includes(v.stateName.toLowerCase())
      ) {
        return v;
      }
    }
    return {
      stateName: 'State Disaster Management',
      number: '1070 (Toll-Free All-State Helpline)',
      directTel: '1070',
      agency: 'State Emergency Operations Centre',
    };
  }

  /**
   * Get visual styles for a given severity
   */
  getSeverityTheme(severity: AlertSeverity): {
    color: string;
    borderClass: string;
    bgBadgeClass: string;
    textBadgeClass: string;
    icon: string;
    label: string;
  } {
    switch (severity) {
      case 'red':
        return {
          color: '#FF0000',
          borderClass: 'border-[#FF0000]',
          bgBadgeClass: 'bg-[#FF0000]/20 border border-[#FF0000]/60',
          textBadgeClass: 'text-[#FF4D4D]',
          icon: 'warning',
          label: 'RED ALERT — TAKE ACTION',
        };
      case 'orange':
        return {
          color: '#FFA500',
          borderClass: 'border-[#FFA500]',
          bgBadgeClass: 'bg-[#FFA500]/20 border border-[#FFA500]/60',
          textBadgeClass: 'text-[#FFA500]',
          icon: 'priority_high',
          label: 'ORANGE ALERT — BE PREPARED',
        };
      case 'yellow':
        return {
          color: '#FFFF00',
          borderClass: 'border-[#FFFF00]',
          bgBadgeClass: 'bg-[#FFFF00]/20 border border-[#FFFF00]/60',
          textBadgeClass: 'text-[#FFFF00]',
          icon: 'lightbulb',
          label: 'YELLOW WATCH — BE UPDATED',
        };
      case 'purple':
        return {
          color: '#C5A46D',
          borderClass: 'border-[var(--m-accent)]',
          bgBadgeClass: 'bg-[var(--m-accent-soft)] border border-[var(--m-accent)]/60',
          textBadgeClass: 'text-[var(--m-text-primary)]',
          icon: 'info',
          label: 'ADVISORY BULLETIN',
        };
      case 'green':
      default:
        return {
          color: '#008000',
          borderClass: 'border-[#008000]',
          bgBadgeClass: 'bg-[#008000]/20 border border-[#008000]/60',
          textBadgeClass: 'text-[#008000]',
          icon: 'verified',
          label: 'GREEN CODE — NO WARNING',
        };
    }
  }

  private broadcastChannel: BroadcastChannel | null = null;
  private memoryCache: Map<string, { data: StandardizedWarningResponse; timestamp: number }> = new Map();
  private nationalCache: { data: any; timestamp: number } | null = null;
  private readonly CACHE_TTL_MS = 60 * 1000; // 60s cache

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.broadcastChannel = new BroadcastChannel('mausam-data');
        this.broadcastChannel.onmessage = (event) => {
          if (event.data?.type === 'WARNING_DATA' && event.data.cacheKey && event.data.data) {
            this.memoryCache.set(event.data.cacheKey, {
              data: event.data.data,
              timestamp: event.data.timestamp || Date.now(),
            });
          }
        };
      } catch (err) {
        console.warn('[WarningService] BroadcastChannel init error:', err);
      }
    }
  }

  /**
   * Fetch verified real-time warning data for a specific location from /api/warnings or /api/warnings/current
   */
  async fetchLocationWarning(
    location?: LocationRecord,
    forceRefresh = false
  ): Promise<StandardizedWarningResponse> {
    const cacheKey = `${location?.city || ''}|${location?.district || ''}|${location?.state || ''}|${location?.coordinates?.lat || ''}|${location?.coordinates?.lng || ''}`.toLowerCase();
    const now = Date.now();

    // Check cross-tab / in-memory cache
    if (!forceRefresh) {
      const cached = this.memoryCache.get(cacheKey);
      if (cached && now - cached.timestamp < this.CACHE_TTL_MS) {
        return cached.data;
      }
    }

    try {
      const query = new URLSearchParams();
      if (location?.city) query.set('city', location.city);
      if (location?.district) query.set('district', location.district);
      if (location?.state) query.set('state', location.state);
      if (location?.country) query.set('country', location.country);
      if (location?.coordinates?.lat) query.set('lat', String(location.coordinates.lat));
      if (location?.coordinates?.lng) query.set('lng', String(location.coordinates.lng));
      if (forceRefresh) query.set('refresh', 'true');

      query.set('mode', 'current');
      const res = await fetch(`/api/warnings?${query.toString()}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data: StandardizedWarningResponse = await res.json();

      // Store in cache
      this.memoryCache.set(cacheKey, { data, timestamp: now });

      // Broadcast to other tabs
      try {
        this.broadcastChannel?.postMessage({
          type: 'WARNING_DATA',
          cacheKey,
          data,
          timestamp: now,
        });
      } catch {
        // ignore broadcast errors
      }

      return data;
    } catch (err: any) {
      return {
        state: 'DATA_UNAVAILABLE',
        severity: 'neutral',
        severityLabel: 'DATA UNAVAILABLE',
        hazardHeadline: 'WARNING DATA TEMPORARILY UNAVAILABLE',
        affectedAreasHeadline: location?.city || location?.district || 'Selected Location',
        affectedDistricts: [],
        description: 'Official real-time warning feed is currently unreachable. Surface telemetry and NWP forecasts remain active.',
        validUntil: 'Unavailable',
        issuedAt: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }),
        source: 'NDMA/SACHET',
        updatedAt: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }),
        status: 'UNAVAILABLE',
        isLocal: false,
      };
    }
  }

  /**
   * Fetch nationwide warning summary across all 28 states and 8 UTs
   */
  async fetchNationalWarnings(forceRefresh = false): Promise<any> {
    const now = Date.now();
    if (!forceRefresh && this.nationalCache && now - this.nationalCache.timestamp < this.CACHE_TTL_MS) {
      return this.nationalCache.data;
    }
    try {
      const res = await fetch('/api/warnings?mode=national');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      this.nationalCache = { data, timestamp: now };
      return data;
    } catch (err: any) {
      return {
        status: 'UNAVAILABLE',
        timestamp: new Date().toISOString(),
        regions: [],
        error: err.message,
      };
    }
  }
}

export interface StandardizedWarningResponse {
  state:
    | 'NO_ACTIVE_WARNING'
    | 'WATCH_ADVISORY'
    | 'ORANGE_ALERT'
    | 'RED_ALERT'
    | 'DATA_UNAVAILABLE'
    | 'NOT_APPLICABLE';
  severity: 'green' | 'yellow' | 'orange' | 'red' | 'neutral';
  severityLabel: string;
  hazardHeadline: string;
  hazardCode?: number;
  hazardLabel?: string;
  affectedAreasHeadline: string;
  affectedDistricts: string[];
  description: string;
  validUntil: string;
  issuedAt: string;
  source: 'IMD' | 'NDMA/SACHET' | 'None';
  updatedAt: string;
  status: 'LIVE' | 'RECENT' | 'STALE' | 'UNAVAILABLE' | 'Routine';
  isLocal: boolean;
  recommendedActions?: string[];
  emergencyContact?: {
    title: string;
    number: string;
  };
  additionalActiveCount?: number;
  metadata?: {
    lat?: number;
    lng?: number;
    resolvedDistrict?: string;
    resolvedState?: string;
    subdivision?: string;
    isInternational?: boolean;
  };
}

export const warningService = new WarningService();
