// ====================================================================
// MAUSAM — Source-Specific Forecast Adapter & Calibrator Contracts
// Preserves immutable raw provider records and independent observation
// records. Never claims external Google / ECMWF / NOAA models are
// trained by MAUSAM.
// ====================================================================

export type CanonicalForecastSourceId =
  | 'google_weather_api'
  | 'open_meteo_best_match'
  | 'open_meteo_ecmwf_ifs'
  | 'open_meteo_gfs';

export type FutureNativeSourceId = 'ecmwf_open_data_ifs' | 'noaa_gfs_native';

export type AnyForecastSourceId = CanonicalForecastSourceId | FutureNativeSourceId;

export type SourceIntegrationStatus = 'INTEGRATED' | 'NOT_INTEGRATED';

export type ForecastCalibrationStatus =
  | 'CALIBRATED'
  | 'NOT CALIBRATED'
  | 'NOT ENOUGH DATA';

export type ObservationType =
  | 'AWS'
  | 'ARG'
  | 'SYNOP'
  | 'METAR'
  | 'GAUGE'
  | 'SATELLITE'
  | 'OTHER';

export interface RawForecastRecord {
  sourceId: AnyForecastSourceId;
  provider: string;
  modelId: string;
  productId: string;
  modelRun: string | null;
  issuedAt: string | null;
  validAt: string;
  leadHours: number;
  latitude: number;
  longitude: number;
  elevationM: number | null;
  variable: string;
  value: number | null;
  unit: string;
  gridResolutionKm: number | null;
  fetchedAt: string;
  sourceUrl: string;
  qualityFlags: string[];
}

export interface ImmutableRawForecastRecord extends RawForecastRecord {
  readonly schemaVersion: '1.0.0';
  readonly recordId: string;
  readonly checksum: string;
  readonly isImmutable: true;
  readonly preCalibration: true;
}

export interface ObservationRecord {
  stationId: string;
  stationLat: number;
  stationLon: number;
  stationElevationM: number | null;
  observedAt: string;
  variable: string;
  value: number | null;
  unit: string;
  observationType: ObservationType;
  source: string;
  qcFlags: string[];
}

export interface ForecastRequest {
  latitude: number;
  longitude: number;
  variable: string;
  unit: string;
  validAt?: string;
  leadHours?: number;
  elevationM?: number | null;
}

export interface ForecastProvenance {
  sourceId: AnyForecastSourceId;
  provider: string;
  modelId: string;
  productId: string;
  modelRun: string | null;
  issuedAt: string | null;
  validAt: string;
  leadHours: number;
  gridResolutionKm: number | null;
  sourceUrl: string;
  isComposite: boolean;
  isProxyTransport: boolean;
  trainingPermitted: boolean;
  trainingRestrictionReason: string | null;
  calibrationStatus: ForecastCalibrationStatus;
  calibrationVersion: string | null;
  testSkillScore: number | null;
  fallbackUsed: boolean;
  fallbackReason: string | null;
}

export interface RawForecast {
  record: RawForecastRecord;
  isLive: boolean;
  isStale: boolean;
  fetchedAt: string;
}

export interface CalibrationContext {
  region: string;
  leadHours: number;
  stationElevationM?: number | null;
}

export interface CalibratedForecast {
  sourceId: AnyForecastSourceId;
  rawRecord: RawForecastRecord;
  servedValue: number | null;
  rawValue: number | null;
  calibratedValue: number | null;
  calibrationStatus: ForecastCalibrationStatus;
  calibrationVersion: string | null;
  testSkillScore: number | null;
  servedAsFallback: boolean;
  isLiveData: boolean;
  label: string;
}

export interface ForecastObservationPairs {
  sourceId: AnyForecastSourceId;
  variable: string;
  records: Array<{
    forecast: RawForecastRecord;
    observation: ObservationRecord;
  }>;
}

export interface ForecastSourceAdapter {
  readonly sourceId: AnyForecastSourceId;
  readonly integrationStatus: SourceIntegrationStatus;
  readonly provider: string;
  readonly modelId: string;
  readonly productId: string;
  readonly isComposite: boolean;
  readonly isProxyTransport: boolean;
  readonly trainingPermitted: boolean;
  readonly trainingRestrictionReason: string | null;
  readonly gridResolutionKm: number | null;
  buildRequestUrl(input: ForecastRequest): string;
  fetchForecast(input: ForecastRequest): Promise<RawForecast>;
  getProvenance(raw: RawForecast, fallbackUsed?: boolean, fallbackReason?: string | null): ForecastProvenance;
}

export interface ForecastCalibrator {
  readonly sourceId: CanonicalForecastSourceId;
  readonly modelVersion: string;
  readonly region: string;
  readonly minLeadHours: number;
  readonly maxLeadHours: number;
  readonly approved: boolean;
  readonly testSkillScore: number | null;
  supports(variable: string, leadHours: number, region: string): boolean;
  predict(raw: RawForecast, context: CalibrationContext): CalibratedForecast;
}
