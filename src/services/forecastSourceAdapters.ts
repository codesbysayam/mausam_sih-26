// ====================================================================
// MAUSAM — Distinct Per-Source Forecast Adapters & Runtime Calibrator Gate
// Enforces strict separation between:
// - google_weather_api (display/comparison only until API terms permit training)
// - open_meteo_best_match (composite/dynamic Open-Meteo selector)
// - open_meteo_ecmwf_ifs (Open-Meteo ecmwf_ifs025; NEVER falls back to GFS silently)
// - open_meteo_gfs (Open-Meteo gfs_seamless; NEVER falls back to ECMWF silently)
// - ecmwf_open_data_ifs (Direct ECMWF GRIB2 — NOT_INTEGRATED; never shares Open-Meteo)
// - noaa_gfs_native (Direct NOAA NOMADS GRIB2 — NOT_INTEGRATED; never shares Open-Meteo)
// ====================================================================

import type {
  AnyForecastSourceId,
  CalibratedForecast,
  CalibrationContext,
  CanonicalForecastSourceId,
  ForecastCalibrator,
  ForecastProvenance,
  ForecastRequest,
  ForecastSourceAdapter,
  FutureNativeSourceId,
  RawForecast,
  RawForecastRecord,
} from '../types/forecastAdapter';

const OPEN_METEO_FORECAST_BASE = 'https://api.open-meteo.com/v1/forecast';

function mapVariableToOpenMeteoField(variable: string): string {
  switch (variable) {
    case 'temperature_2m':
      return 'temperature_2m';
    case 'dewpoint_2m':
      return 'dew_point_2m';
    case 'relative_humidity_2m':
      return 'relative_humidity_2m';
    case 'msl_pressure':
      return 'pressure_msl';
    case 'wind_speed_10m':
      return 'wind_speed_10m';
    case 'wind_direction_10m':
      return 'wind_direction_10m';
    case 'precipitation':
      return 'precipitation';
    case 'cloud_cover':
      return 'cloud_cover';
    default:
      return variable;
  }
}

function buildOpenMeteoAdapter(config: {
  sourceId: Exclude<CanonicalForecastSourceId, 'google_weather_api'>;
  modelId: string;
  productId: string;
  isComposite: boolean;
  isProxyTransport: boolean;
  gridResolutionKm: number | null;
}): ForecastSourceAdapter {
  const buildRequestUrl = (input: ForecastRequest): string => {
    const field = mapVariableToOpenMeteoField(input.variable);
    const params = new URLSearchParams({
      latitude: input.latitude.toFixed(4),
      longitude: input.longitude.toFixed(4),
      models: config.modelId,
      hourly: field,
      timezone: 'UTC',
    });
    return `${OPEN_METEO_FORECAST_BASE}?${params.toString()}`;
  };

  return {
    sourceId: config.sourceId,
    integrationStatus: 'INTEGRATED',
    provider: 'Open-Meteo',
    modelId: config.modelId,
    productId: config.productId,
    isComposite: config.isComposite,
    isProxyTransport: config.isProxyTransport,
    trainingPermitted: true,
    trainingRestrictionReason: null,
    gridResolutionKm: config.gridResolutionKm,
    buildRequestUrl,
    async fetchForecast(input: ForecastRequest): Promise<RawForecast> {
      const nowIso = new Date().toISOString();
      const sourceUrl = buildRequestUrl(input);
      const field = mapVariableToOpenMeteoField(input.variable);
      const res = await fetch(sourceUrl, { headers: { Accept: 'application/json' } });
      if (!res.ok) {
        throw new Error(`[${config.sourceId}] upstream HTTP ${res.status}`);
      }
      const json: any = await res.json();
      const times: string[] = Array.isArray(json?.hourly?.time) ? json.hourly.time : [];
      const values: Array<number | null> = Array.isArray(json?.hourly?.[field]) ? json.hourly[field] : [];
      const validAt = input.validAt && times.includes(input.validAt) ? input.validAt : times[0] ?? nowIso;
      const idx = times.indexOf(validAt);
      const rawVal = idx >= 0 ? values[idx] : null;
      const value = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : null;
      const record: RawForecastRecord = {
        sourceId: config.sourceId,
        provider: 'Open-Meteo',
        modelId: config.modelId,
        productId: config.productId,
        modelRun: null,
        issuedAt: null,
        validAt,
        leadHours: input.leadHours ?? 0,
        latitude: input.latitude,
        longitude: input.longitude,
        elevationM:
          typeof json?.elevation === 'number' && Number.isFinite(json.elevation)
            ? json.elevation
            : input.elevationM ?? null,
        variable: input.variable,
        value,
        unit: input.unit,
        gridResolutionKm: config.gridResolutionKm,
        fetchedAt: nowIso,
        sourceUrl,
        qualityFlags: value === null ? ['MISSING_VALUE', 'MODEL_RUN_UNREPORTED'] : ['RAW_UPSTREAM', 'MODEL_RUN_UNREPORTED'],
      };
      return { record, isLive: value !== null, isStale: false, fetchedAt: nowIso };
    },
    getProvenance(raw: RawForecast, fallbackUsed = false, fallbackReason: string | null = null): ForecastProvenance {
      return {
        sourceId: config.sourceId,
        provider: 'Open-Meteo',
        modelId: config.modelId,
        productId: config.productId,
        modelRun: raw.record.modelRun,
        issuedAt: raw.record.issuedAt,
        validAt: raw.record.validAt,
        leadHours: raw.record.leadHours,
        gridResolutionKm: config.gridResolutionKm,
        sourceUrl: raw.record.sourceUrl,
        isComposite: config.isComposite,
        isProxyTransport: config.isProxyTransport,
        trainingPermitted: true,
        trainingRestrictionReason: null,
        calibrationStatus: 'NOT CALIBRATED',
        calibrationVersion: null,
        testSkillScore: null,
        fallbackUsed,
        fallbackReason,
      };
    },
  };
}

function buildNotIntegratedNativeAdapter(config: {
  sourceId: FutureNativeSourceId;
  provider: string;
  modelId: string;
  productId: string;
  baseUrl: string;
  gridResolutionKm: number;
  reason: string;
}): ForecastSourceAdapter {
  const buildRequestUrl = (input: ForecastRequest): string => {
    const params = new URLSearchParams({
      lat: input.latitude.toFixed(4),
      lon: input.longitude.toFixed(4),
      variable: input.variable,
    });
    return `${config.baseUrl}?${params.toString()}`;
  };

  return {
    sourceId: config.sourceId,
    integrationStatus: 'NOT_INTEGRATED',
    provider: config.provider,
    modelId: config.modelId,
    productId: config.productId,
    isComposite: false,
    isProxyTransport: false,
    trainingPermitted: false,
    trainingRestrictionReason: config.reason,
    gridResolutionKm: config.gridResolutionKm,
    buildRequestUrl,
    async fetchForecast(): Promise<RawForecast> {
      throw new Error(`[${config.sourceId}] NOT_INTEGRATED: ${config.reason}`);
    },
    getProvenance(raw: RawForecast, fallbackUsed = false, fallbackReason: string | null = config.reason): ForecastProvenance {
      return {
        sourceId: config.sourceId,
        provider: config.provider,
        modelId: config.modelId,
        productId: config.productId,
        modelRun: raw.record.modelRun,
        issuedAt: raw.record.issuedAt,
        validAt: raw.record.validAt,
        leadHours: raw.record.leadHours,
        gridResolutionKm: config.gridResolutionKm,
        sourceUrl: raw.record.sourceUrl,
        isComposite: false,
        isProxyTransport: false,
        trainingPermitted: false,
        trainingRestrictionReason: config.reason,
        calibrationStatus: 'NOT CALIBRATED',
        calibrationVersion: null,
        testSkillScore: null,
        fallbackUsed,
        fallbackReason,
      };
    },
  };
}

const googleWeatherAdapter: ForecastSourceAdapter = {
  sourceId: 'google_weather_api',
  integrationStatus: 'INTEGRATED',
  provider: 'Google Weather API',
  modelId: 'google_weather_internal',
  productId: 'weather_api_v1',
  isComposite: true,
  isProxyTransport: false,
  trainingPermitted: false,
  trainingRestrictionReason:
    'Review Google Weather API terms & retention rules before archiving or training post-processing models.',
  gridResolutionKm: null,
  buildRequestUrl(input: ForecastRequest): string {
    const params = new URLSearchParams({
      lat: input.latitude.toFixed(4),
      lon: input.longitude.toFixed(4),
      mode: 'current',
    });
    return `/api/weather/google?${params.toString()}`;
  },
  async fetchForecast(input: ForecastRequest): Promise<RawForecast> {
    const nowIso = new Date().toISOString();
    const sourceUrl = this.buildRequestUrl(input);
    const res = await fetch(sourceUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new Error(`[google_weather_api] gateway HTTP ${res.status}`);
    }
    const json: any = await res.json();
    // /api/weather/google returns { source, lat, lon, current, hourly, daily, fetchedAt }
    const current = json?.current ?? json;
    const rawVal =
      input.variable === 'temperature_2m'
        ? current?.temperature?.degrees
        : input.variable === 'relative_humidity_2m'
        ? current?.relativeHumidity
        : input.variable === 'wind_speed_10m'
        ? current?.wind?.speed?.value
        : input.variable === 'msl_pressure'
        ? current?.airPressure?.meanSeaLevelMillibars
        : input.variable === 'cloud_cover'
        ? current?.cloudCover
        : null;
    const value = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : null;
    const validAt = typeof current?.currentTime === 'string' ? current.currentTime : nowIso;
    const record: RawForecastRecord = {
      sourceId: 'google_weather_api',
      provider: 'Google Weather API',
      modelId: 'google_weather_internal',
      productId: 'weather_api_v1',
      modelRun: null,
      issuedAt: typeof current?.currentTime === 'string' ? current.currentTime : null,
      validAt,
      leadHours: 0,
      latitude: input.latitude,
      longitude: input.longitude,
      elevationM: input.elevationM ?? null,
      variable: input.variable,
      value,
      unit: input.unit,
      gridResolutionKm: null,
      fetchedAt: typeof json?.fetchedAt === 'string' ? json.fetchedAt : nowIso,
      sourceUrl,
      qualityFlags:
        value === null
          ? ['MISSING_VALUE', 'TERMS_REVIEW_REQUIRED', 'MODEL_RUN_UNREPORTED']
          : ['RAW_UPSTREAM', 'TERMS_REVIEW_REQUIRED', 'MODEL_RUN_UNREPORTED'],
    };
    return { record, isLive: value !== null, isStale: false, fetchedAt: record.fetchedAt };
  },
  getProvenance(raw: RawForecast, fallbackUsed = false, fallbackReason: string | null = null): ForecastProvenance {
    return {
      sourceId: 'google_weather_api',
      provider: 'Google Weather API',
      modelId: 'google_weather_internal',
      productId: 'weather_api_v1',
      modelRun: raw.record.modelRun,
      issuedAt: raw.record.issuedAt,
      validAt: raw.record.validAt,
      leadHours: raw.record.leadHours,
      gridResolutionKm: null,
      sourceUrl: raw.record.sourceUrl,
      isComposite: true,
      isProxyTransport: false,
      trainingPermitted: false,
      trainingRestrictionReason: this.trainingRestrictionReason,
      calibrationStatus: 'NOT CALIBRATED',
      calibrationVersion: null,
      testSkillScore: null,
      fallbackUsed,
      fallbackReason,
    };
  },
};

export const FORECAST_SOURCE_ADAPTERS: Record<AnyForecastSourceId, ForecastSourceAdapter> = {
  google_weather_api: googleWeatherAdapter,
  open_meteo_best_match: buildOpenMeteoAdapter({
    sourceId: 'open_meteo_best_match',
    modelId: 'best_match',
    productId: 'open_meteo_composite_forecast',
    isComposite: true,
    isProxyTransport: false,
    gridResolutionKm: null,
  }),
  open_meteo_ecmwf_ifs: buildOpenMeteoAdapter({
    sourceId: 'open_meteo_ecmwf_ifs',
    modelId: 'ecmwf_ifs025',
    productId: 'open_meteo_ifs_open_data',
    isComposite: false,
    isProxyTransport: true,
    gridResolutionKm: 25,
  }),
  open_meteo_gfs: buildOpenMeteoAdapter({
    sourceId: 'open_meteo_gfs',
    modelId: 'gfs_seamless',
    productId: 'open_meteo_gfs_seamless',
    isComposite: false,
    isProxyTransport: true,
    gridResolutionKm: 25,
  }),
  ecmwf_open_data_ifs: buildNotIntegratedNativeAdapter({
    sourceId: 'ecmwf_open_data_ifs',
    provider: 'ECMWF Open Data (Direct)',
    modelId: 'ifs_0p25_grib2',
    productId: 'ecmwf_open_data_native_grib2',
    baseUrl: 'https://data.ecmwf.int/forecasts/',
    gridResolutionKm: 25,
    reason: 'Direct ECMWF GRIB2 Open Data adapter is not implemented in this deployment; use open_meteo_ecmwf_ifs for proxy access.',
  }),
  noaa_gfs_native: buildNotIntegratedNativeAdapter({
    sourceId: 'noaa_gfs_native',
    provider: 'NOAA / NCEP NOMADS (Direct)',
    modelId: 'gfs_0p25_grib2',
    productId: 'noaa_gfs_native_grib2',
    baseUrl: 'https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl',
    gridResolutionKm: 25,
    reason: 'Direct NOAA NOMADS GRIB2 adapter is not implemented in this deployment; use open_meteo_gfs for proxy access.',
  }),
};

export function resolveForecastSourceAdapter(
  dropdownOrSourceId: string
): ForecastSourceAdapter {
  switch (dropdownOrSourceId) {
    case 'google':
    case 'google_weather_api':
      return FORECAST_SOURCE_ADAPTERS.google_weather_api;
    case 'ecmwf':
    case 'open_meteo_ecmwf_ifs':
      return FORECAST_SOURCE_ADAPTERS.open_meteo_ecmwf_ifs;
    case 'gfs':
    case 'open_meteo_gfs':
      return FORECAST_SOURCE_ADAPTERS.open_meteo_gfs;
    case 'ecmwf_open_data_ifs':
      return FORECAST_SOURCE_ADAPTERS.ecmwf_open_data_ifs;
    case 'noaa_gfs_native':
      return FORECAST_SOURCE_ADAPTERS.noaa_gfs_native;
    case 'open-meteo':
    case 'open_meteo_best_match':
    default:
      return FORECAST_SOURCE_ADAPTERS.open_meteo_best_match;
  }
}

/**
 * Applies a source-specific calibrator ONLY if:
 * 1) raw forecast is live & non-stale (provider failure never serves stale calibration as LIVE),
 * 2) calibrator sourceId strictly matches raw.record.sourceId,
 * 3) calibrator supports the exact variable, leadHours, and region,
 * 4) calibrator is approved (beat raw baseline on held-out test set).
 */
export function applyRuntimeCalibrator(
  raw: RawForecast,
  context: CalibrationContext,
  calibrator: ForecastCalibrator | null
): CalibratedForecast {
  if (!raw.isLive || raw.isStale || raw.record.value === null) {
    return {
      sourceId: raw.record.sourceId,
      rawRecord: raw.record,
      servedValue: raw.record.value,
      rawValue: raw.record.value,
      calibratedValue: null,
      calibrationStatus: 'NOT CALIBRATED',
      calibrationVersion: null,
      testSkillScore: null,
      servedAsFallback: true,
      isLiveData: false,
      label: 'UNAVAILABLE / RAW ONLY (never serving stale calibration as LIVE)',
    };
  }

  if (
    !calibrator ||
    !calibrator.approved ||
    calibrator.sourceId !== raw.record.sourceId ||
    !calibrator.supports(raw.record.variable, context.leadHours, context.region)
  ) {
    return {
      sourceId: raw.record.sourceId,
      rawRecord: raw.record,
      servedValue: raw.record.value,
      rawValue: raw.record.value,
      calibratedValue: null,
      calibrationStatus: 'NOT CALIBRATED',
      calibrationVersion: null,
      testSkillScore: null,
      servedAsFallback: false,
      isLiveData: raw.isLive,
      label: 'NOT CALIBRATED',
    };
  }

  return calibrator.predict(raw, context);
}
