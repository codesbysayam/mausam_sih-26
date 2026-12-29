// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Canonical Cyclone & Tropical Disturbance Types & Contract
// Defined strictly to official IMD / RSMC New Delhi / SACHET specifications.
// ====================================================================

export type CycloneClassification =
  | 'Low Pressure Area'
  | 'Well Marked Low Pressure Area'
  | 'Depression'
  | 'Deep Depression'
  | 'Cyclonic Storm'
  | 'Severe Cyclonic Storm'
  | 'Very Severe Cyclonic Storm'
  | 'Extremely Severe Cyclonic Storm'
  | 'Super Cyclonic Storm'
  | string;

export type WarningLevel =
  | 'NO_WARNING'
  | 'WATCH'
  | 'YELLOW'
  | 'ORANGE'
  | 'RED'
  | 'UNKNOWN';

export type RegionalWarningState =
  | 'ACTIVE_WARNING'
  | 'NO_ACTIVE_WARNING'
  | 'DATA_UNAVAILABLE';

export type ThreatLevel =
  | 'NO_WARNING'
  | 'WATCH'
  | 'YELLOW'
  | 'ORANGE'
  | 'RED'
  | 'NOT_AVAILABLE';

export type SourceStatus =
  | 'LIVE'
  | 'RECENT'
  | 'STALE'
  | 'UNAVAILABLE'
  | 'ERROR'
  | 'UNKNOWN';

export type ProviderTransportState = 'LIVE' | 'ERROR' | 'UNAVAILABLE';
export type FeedDocumentState = 'VALID' | 'EMPTY' | 'MALFORMED' | 'HTML' | 'STALE';
export type AlertFeedState = 'LIVE' | 'EMPTY' | 'STALE' | 'UNAVAILABLE';
export type CycloneSynopticState = 'LIVE' | 'NO_SYSTEM_VERIFIED' | 'STALE' | 'UNAVAILABLE';

export interface WeatherSystemForecastPoint {
  time: string;
  latitude: number;
  longitude: number;
  expectedClassification: string;
  windSpeed?: string;
  centralPressure?: string;
  locationName?: string;
}

export interface WeatherSystemTimelineEvent {
  timestamp: string;
  event: string;
  source: string;
}

/**
 * Requirement 2: Canonical Cyclone / Disturbance Object
 */
export interface WeatherSystemEvent {
  id: string;
  name: string;
  classification: CycloneClassification;
  basin: string;
  source: string;
  sourceUrl: string;

  latitude: number;
  longitude: number;

  pressure: number | string;
  maxSustainedWind: number | string;
  windGust: number | string;
  movementDirection: string;
  movementSpeed: number | string;

  currentLocation: string;
  forecastTrack: WeatherSystemForecastPoint[];
  historicalTrack?: WeatherSystemForecastPoint[];
  expectedLandfall: string;
  expectedLandfallWindow: string;

  issuedAt: string;
  updatedAt: string;
  nextBulletinAt: string;

  status: 'ACTIVE' | 'WEAKENED' | 'DISSIPATED';
  affectedStates: string[];
  affectedDistricts: string[];

  rainfallThreat: ThreatLevel;
  windThreat: ThreatLevel;
  stormSurgeThreat: ThreatLevel;
  thunderstormThreat: ThreatLevel;
  coastalConditionsThreat?: ThreatLevel;

  sourceStatus: SourceStatus;
  fetchedAt: string;

  bulletinNumber?: string;
  advisoryText?: string;
  damagePotential?: string[];
  suggestedActions?: string[];
  conePolygon?: Array<[number, number]>;
}

/**
 * Requirement 5: State + UT Warning Engine (All 36 Regions)
 */
export interface RegionalWarningStatus {
  regionCode: string;
  regionName: string;
  regionType: 'STATE' | 'UNION_TERRITORY';
  warningLevel: WarningLevel;
  hazards: string[];
  affectedDistricts: string[];
  sourceWarnings: any[];
  validFrom: string;
  validUntil: string;
  lastUpdated: string;
  status: RegionalWarningState;
}

export interface OfficialBulletinRecord {
  provider: 'IMD';
  bulletinType: 'NATIONAL' | 'RSMC' | 'TROPICAL_OUTLOOK';
  title: string;
  issuedAt: string;
  documentUrl: string;
  fetchedAt: string;
  extractedText: string;
}

export interface CycloneProviderHealth {
  name?: string;
  status: SourceStatus;
  latencyMs: number | null;
  lastFetch: string | null;
  lastCheckedAt?: string | null;
  httpStatus?: number | null;
  endpoint?: string;
  finalUrl?: string | null;
  error?: string | null;
  contentType?: string | null;
  freshnessStatus?: 'LIVE' | 'STALE' | 'EMPTY' | 'UNAVAILABLE';
  providerTransport?: ProviderTransportState;
  documentState?: FeedDocumentState;
  alertState?: AlertFeedState;
  feedState?: 'EMPTY' | 'POPULATED' | 'UNAVAILABLE';
  verifiedTimestamp?: string | null;
  newestItemAt?: string | null;
  issuedAt?: string | null;
  ageHours?: number | null;
  freshnessLimitHours?: number;
  lastSuccessfulFetch?: string | null;
  documentUrl?: string | null;
  bulletinType?: 'NATIONAL' | 'RSMC' | 'TROPICAL_OUTLOOK' | null;
  bodyPrefix?: string | null;
  channelPubDate?: string | null;
  itemCount?: number;
  etag?: string | null;
  notModified?: boolean;
  retryCount?: number;
  retryAfterSeconds?: number | null;
  cooldownUntil?: string | null;
  errorCode?: CycloneErrorCode | null;
}

export type CycloneStaleReason =
  | 'rate_limited'
  | 'timeout'
  | 'provider_unavailable'
  | 'network_error'
  | 'parse_error'
  | 'cache_ttl';

export type CycloneErrorCode =
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'UPSTREAM_5XX'
  | 'AUTH_ERROR'
  | 'INVALID_CONTENT_TYPE'
  | 'PARSE_ERROR'
  | 'STALE_BULLETIN'
  | 'EMPTY_FEED'
  | 'CACHE_ONLY'
  | 'UNAVAILABLE';

export type CycloneFeedState = 'LIVE' | 'CACHED' | 'UNAVAILABLE' | 'ERROR';
export type CycloneDataState = CycloneFeedState;
export type VerificationStatus = 'LIVE' | 'STALE' | 'UNAVAILABLE' | 'ERROR';

export interface CycloneProviderHealthMap {
  imdCyclone: CycloneProviderHealth;
  imdWarnings: CycloneProviderHealth;
  sachet: CycloneProviderHealth;
  imdArchive?: CycloneProviderHealth;
}

export interface CycloneGatewayHealthResponse {
  apiGatewayReachable: boolean;
  status: CycloneFeedState;
  gatewayStatus?: 'LIVE' | 'ERROR';
  gateway?: {
    status: 'LIVE' | 'ERROR';
    checkedAt: string;
    requestId?: string;
  };
  ingestion?: {
    status: 'IDLE' | 'RUNNING' | 'COMPLETE' | 'FAILED';
    lastDurationMs: number;
  };
  cache?: {
    available: boolean;
    lastVerifiedAt: string | null;
  };
  verifiedCycloneStatus?: VerificationStatus;
  verifiedAlertStatus?: VerificationStatus;
  alertState?: AlertFeedState;
  cycloneSynopticState?: CycloneSynopticState;
  verifiedNoActiveCyclone?: boolean;
  cacheAvailable?: boolean;
  cacheLastVerifiedAt?: string | null;
  lastVerifiedSync: string | null;
  staleCacheAvailable: boolean;
  checkedAt: string;
  providers: CycloneProviderHealthMap;
  imdCyclone?: CycloneProviderHealth;
  imdWarnings?: CycloneProviderHealth;
  sachet?: CycloneProviderHealth;
  imdArchive?: CycloneProviderHealth;
  requestId?: string;
  serverTiming?: string | null;
  error?: string | null;
}

export interface CyclonePayload {
  systems: WeatherSystemEvent[];
  activeCount: number;
  selectedSystemId: string | null;
  regionalWarnings: RegionalWarningStatus[];
  stateCount: number;
  utCount: number;
  totalRegions: number;
  lastSync: string;
  dataStatus?: CycloneFeedState;
  dataState?: CycloneDataState;
  verifiedCycloneStatus?: VerificationStatus;
  verifiedAlertStatus?: VerificationStatus;
  alertState?: AlertFeedState;
  cycloneSynopticState?: CycloneSynopticState;
  verifiedNoActiveCyclone?: boolean;
  providerHealth: CycloneProviderHealthMap;
  /** True when serving retained verified data after cache expiry or upstream failure. */
  stale?: boolean;
  /** Structured reason why cached or unavailable data is being served. */
  staleReason?: CycloneStaleReason | null;
  /** Original successful fetch timestamp (never overwritten when serving cached payloads). */
  fetchedAt?: string | null;
  /** Source bulletin publication timestamp when supplied by upstream. */
  publishedAt?: string | null;
  /** Seconds remaining until next upstream retry is allowed. */
  retryAfterSeconds?: number | null;
  /** ISO timestamp when the active cooldown expires. */
  cooldownUntil?: string | null;
  /** Structured error metadata from the latest failed refresh attempt. */
  lastError?: {
    code: CycloneErrorCode;
    httpStatus?: number | null;
    message?: string;
  } | null;
}
