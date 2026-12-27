import { HourlyForecastItem, DailyForecastItem } from '../types';

export type NWPModelType = 'WRF' | 'GEFS' | 'ECMWF';

export interface NWPModelMetadata {
  id: NWPModelType;
  fullName: string;
  shortName: string;
  agency: string;
  gridResolution: string;
  verticalLevels: string;
  coreType: string;
  physicsSchemes: string;
  updateCycle: string;
  primaryApplication: string;
  /** Held-out verification score; null until evaluated against matched observations. */
  confidenceScore: number | null;
  evaluationStatus: 'NOT_EVALUATED' | 'VERIFIED_HOLDOUT';
  isExternalProxy: boolean;
  badgeColor: string;
  description: string;
  sourceProvider: string;
  sourceEndpoint: string;
  modelRunInitTime?: string;
  rawVariablesAvailable: string[];
}

export interface ModelComparisonMetric {
  parameter: string;
  unit: string;
  wrfValue: string | number;
  gefsValue: string | number;
  ecmwfValue: string | number;
  ensembleSpread: string;
  consensusStatus: 'High Agreement' | 'Moderate Spread' | 'High Divergence' | 'Unavailable';
}

export interface StructuredModelForecast {
  model: NWPModelType;
  location: { lat: number; lon: number; city?: string; state?: string };
  issuedAt: string | null;
  fetchedAt: string;
  validFrom: string | null;
  validUntil: string | null;
  hourly: HourlyForecastItem[];
  daily: DailyForecastItem[];
  metadata: NWPModelMetadata & {
    totalQpf24h: number | null;
    maxTemp24h: number | null;
    minTemp24h: number | null;
    maxWindGust24h: number | null;
    convectiveRisk: string;
    isModelSpecificLive: boolean;
    dataStatus: 'MODEL_LIVE' | 'PARTIAL' | 'FALLBACK' | 'UNAVAILABLE';
  };
}

export const NWP_TIMEZONE = 'Asia/Kolkata';

export const NWP_MODELS: Record<NWPModelType, NWPModelMetadata> = {
  WRF: {
    id: 'WRF',
    fullName: 'WRF-ARW Profile (Open-Meteo best_match Proxy)',
    shortName: 'WRF Proxy',
    agency: 'External NWP via Open-Meteo (IMD/NCMRWF institutional feed not directly connected)',
    gridResolution: 'Provider-selected best_match grid (not direct IMD 3 km WRF)',
    verticalLevels: 'Reference spec: 61 Sigma Levels (direct output unavailable)',
    coreType: 'External NWP proxy stream (not run or trained by MAUSAM)',
    physicsSchemes: 'Provider-managed operational physics',
    updateCycle: 'Upstream Open-Meteo cycle',
    primaryApplication: 'Short-range surface & convective guidance reference',
    confidenceScore: null,
    evaluationStatus: 'NOT_EVALUATED',
    isExternalProxy: true,
    badgeColor: '#3B82F6',
    description:
      'Served from Open-Meteo best_match as an accessible regional proxy. Direct authenticated IMD HPC 3 km WRF-ARW output is not connected in this deployment.',
    sourceProvider: 'Open-Meteo Multi-Model API (external proxy)',
    sourceEndpoint: 'Open-Meteo best_match Forecast Stream (regional proxy)',
    rawVariablesAvailable: [
      '2m Temperature',
      '10m Wind Speed & Gusts',
      'Surface QPF Rain',
      'Boundary Layer RH',
      'MSLP',
    ],
  },
  GEFS: {
    id: 'GEFS',
    fullName: 'GFS/GEFS Family Guidance (Open-Meteo gfs_seamless Proxy)',
    shortName: 'GFS Seamless',
    agency: 'NOAA/NCEP via Open-Meteo (31-member ensemble spread not ingested)',
    gridResolution: 'Open-Meteo gfs_seamless grid (deterministic blend)',
    verticalLevels: 'Reference spec: 64 Hybrid Levels (direct ensemble unavailable)',
    coreType: 'External NWP proxy stream (not run or trained by MAUSAM)',
    physicsSchemes: 'Provider-managed operational physics',
    updateCycle: '00Z, 06Z, 12Z, 18Z upstream cycles',
    primaryApplication: 'Medium-range global synoptic reference guidance',
    confidenceScore: null,
    evaluationStatus: 'NOT_EVALUATED',
    isExternalProxy: true,
    badgeColor: '#3B82F6',
    description:
      'Served from Open-Meteo gfs_seamless. Individual 31-member GEFS perturbations and calibrated ensemble spread are not directly ingested.',
    sourceProvider: 'Open-Meteo / NOAA NCEP GFS Seamless (external proxy)',
    sourceEndpoint: 'Open-Meteo gfs_seamless Forecast Stream',
    rawVariablesAvailable: [
      'Temperature',
      'Rain Probability',
      '10m Wind Fields',
      'Total Precip',
      'Cloud Cover',
    ],
  },
  ECMWF: {
    id: 'ECMWF',
    fullName: 'ECMWF IFS Open Data (Open-Meteo ecmwf_ifs025)',
    shortName: 'ECMWF 0.25°',
    agency: 'ECMWF Open Data via Open-Meteo',
    gridResolution: '0.25° (~25 km) Open Data Subset (native 9 km HRES not ingested)',
    verticalLevels: 'Surface & standard open-data levels',
    coreType: 'External NWP open-data stream (not run or trained by MAUSAM)',
    physicsSchemes: 'Provider-managed IFS operational physics',
    updateCycle: '00Z & 12Z upstream cycles',
    primaryApplication: 'Medium-range planetary wave & synoptic pressure reference',
    confidenceScore: null,
    evaluationStatus: 'NOT_EVALUATED',
    isExternalProxy: true,
    badgeColor: '#E67E22',
    description:
      'Served from Open-Meteo ecmwf_ifs025 open data. Accuracy has not yet been evaluated by MAUSAM against independent held-out station observations.',
    sourceProvider: 'ECMWF Open Data via Open-Meteo',
    sourceEndpoint: 'Open-Meteo ecmwf_ifs025 Forecast Stream',
    rawVariablesAvailable: [
      '2m Temperature',
      'Surface Pressure',
      '10m Wind Vector',
      'Total Precipitation Sum',
      'Cloud Cover',
    ],
  },
};

const CARDINALS = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
] as const;

const modelForecastCache: Map<string, { forecast: StructuredModelForecast; timestamp: number }> = new Map();
const NWP_CACHE_TTL = 3 * 60 * 1000;

export function clearNwpModelCache(): void {
  modelForecastCache.clear();
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function degreesToCardinal(deg: number | null): string {
  if (deg === null) return '—';
  const normalized = ((deg % 360) + 360) % 360;
  return CARDINALS[Math.round(normalized / 22.5) % 16];
}

/**
 * Extracts the wall-clock hour (0..23) directly from an ISO local timestamp
 * string returned by Open-Meteo (e.g. "2026-12-25T14:00") without letting
 * the host runtime's local timezone shift the hour.
 */
export function parseWallClockHour(isoLocalTime: string): number | null {
  if (typeof isoLocalTime !== 'string') return null;
  const match = isoLocalTime.match(/T(\d{2}):(\d{2})/);
  if (!match) return null;
  const hour = Number.parseInt(match[1], 10);
  return Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : null;
}

/**
 * Formats a wall-clock ISO local timestamp string (e.g. "2026-12-25T14:00")
 * into a 12-hour label ("2 PM") independent of host timezone.
 */
export function formatWallClockHourLabel(isoLocalTime: string): string {
  const hour24 = parseWallClockHour(isoLocalTime);
  if (hour24 === null) return '—';
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12} ${suffix}`;
}

/**
 * Returns the current date string ("YYYY-MM-DD") and hour (0..23) in the
 * requested IANA timezone regardless of whether the server runs in UTC.
 */
export function getNowPartsInTimeZone(
  timeZone: string = NWP_TIMEZONE,
  now: Date = new Date()
): { dateKey: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const lookup = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '';
  const year = lookup('year');
  const month = lookup('month');
  const day = lookup('day');
  const rawHour = Number.parseInt(lookup('hour'), 10);
  return {
    dateKey: `${year}-${month}-${day}`,
    hour: Number.isFinite(rawHour) ? rawHour % 24 : 0,
  };
}

/**
 * Finds the starting forecast index matching the current date+hour in the
 * requested timezone, falling back to matching the current hour or index 0.
 */
export function findForecastStartIndex(
  times: string[],
  timeZone: string = NWP_TIMEZONE,
  now: Date = new Date()
): number {
  if (!Array.isArray(times) || times.length === 0) return 0;
  const { dateKey, hour } = getNowPartsInTimeZone(timeZone, now);

  const exactIdx = times.findIndex((t) => {
    if (typeof t !== 'string') return false;
    return t.startsWith(dateKey) && parseWallClockHour(t) === hour;
  });
  if (exactIdx !== -1) return exactIdx;

  const nextFutureIdx = times.findIndex((t) => {
    if (typeof t !== 'string') return false;
    const tDate = t.slice(0, 10);
    const tHour = parseWallClockHour(t);
    if (tHour === null) return false;
    return tDate > dateKey || (tDate === dateKey && tHour >= hour);
  });
  return nextFutureIdx !== -1 ? nextFutureIdx : 0;
}

/**
 * Maps a WMO weather code strictly. Missing or non-numeric codes NEVER
 * default to 0 / Clear Sky.
 */
export function mapWmoConditionStrict(
  rawCode: unknown,
  variant: 'hourly' | 'daily' = 'hourly'
): { condition: string; icon: string } {
  const wmo = finiteOrNull(rawCode);
  if (wmo === null) {
    return { condition: 'Condition Unavailable', icon: 'cloudy' };
  }
  if (wmo >= 95) {
    return {
      condition: variant === 'daily' ? 'Thunderstorms' : 'Thunderstorm & Lightning',
      icon: 'thunderstorm',
    };
  }
  if (wmo >= 80) {
    return {
      condition: variant === 'daily' ? 'Passing Showers' : 'Rain Showers',
      icon: 'rain',
    };
  }
  if (wmo >= 61) {
    return {
      condition: variant === 'daily' ? 'Rain' : 'Moderate Rain',
      icon: 'rain',
    };
  }
  if (wmo >= 51) {
    return {
      condition: variant === 'daily' ? 'Scattered Drizzle' : 'Light Drizzle',
      icon: 'rain',
    };
  }
  if (wmo >= 45) {
    return {
      condition: 'Fog / Mist',
      icon: 'fog',
    };
  }
  if (wmo >= 3) {
    return {
      condition: variant === 'daily' ? 'Cloudy' : 'Overcast',
      icon: 'cloudy',
    };
  }
  if (wmo >= 1) {
    return {
      condition: 'Partly Cloudy',
      icon: 'cloudy',
    };
  }
  if (wmo === 0) {
    return {
      condition: variant === 'daily' ? 'Mostly Sunny' : 'Clear Sky',
      icon: 'sunny',
    };
  }
  return { condition: 'Condition Unavailable', icon: 'cloudy' };
}

function getOpenMeteoModelParam(modelType: NWPModelType): string {
  switch (modelType) {
    case 'WRF':
      return 'best_match';
    case 'GEFS':
      return 'gfs_seamless';
    case 'ECMWF':
      return 'ecmwf_ifs025';
  }
}

function parseDailyDateLabels(
  dateStr: string,
  index: number
): { day: string; date: string } {
  const parsed = new Date(`${dateStr}T12:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) {
    return { day: index === 0 ? 'Today' : dateStr, date: dateStr };
  }
  return {
    day:
      index === 0
        ? 'Today'
        : parsed.toLocaleDateString('en-US', { weekday: 'short', timeZone: NWP_TIMEZONE }),
    date: parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: NWP_TIMEZONE }),
  };
}

/**
 * Pure parser for an Open-Meteo model payload. Preserves missing values as
 * null, validates required fields before marking the payload operational, and
 * uses explicit Asia/Kolkata wall-clock timestamps.
 */
export function parseOpenMeteoModelPayload(
  data: any,
  modelType: NWPModelType,
  now: Date = new Date()
): {
  hourly: HourlyForecastItem[];
  daily: DailyForecastItem[];
  isModelSpecificLive: boolean;
  dataStatus: 'MODEL_LIVE' | 'PARTIAL' | 'UNAVAILABLE';
  validFrom: string | null;
  validUntil: string | null;
  modelRunInitTime?: string;
} {
  const rawHourly = data?.hourly && typeof data.hourly === 'object' ? data.hourly : {};
  const rawDaily = data?.daily && typeof data.daily === 'object' ? data.daily : {};

  const times: unknown[] = Array.isArray(rawHourly.time) ? rawHourly.time : [];
  const temps: unknown[] = Array.isArray(rawHourly.temperature_2m) ? rawHourly.temperature_2m : [];
  const humidity: unknown[] = Array.isArray(rawHourly.relative_humidity_2m) ? rawHourly.relative_humidity_2m : [];
  const rainProb: unknown[] = Array.isArray(rawHourly.precipitation_probability) ? rawHourly.precipitation_probability : [];
  const precip: unknown[] = Array.isArray(rawHourly.precipitation) ? rawHourly.precipitation : [];
  const windSpeed: unknown[] = Array.isArray(rawHourly.wind_speed_10m) ? rawHourly.wind_speed_10m : [];
  const windDir: unknown[] = Array.isArray(rawHourly.wind_direction_10m) ? rawHourly.wind_direction_10m : [];
  const cloudCover: unknown[] = Array.isArray(rawHourly.cloud_cover) ? rawHourly.cloud_cover : [];
  const uv: unknown[] = Array.isArray(rawHourly.uv_index) ? rawHourly.uv_index : [];
  const codes: unknown[] = Array.isArray(rawHourly.weather_code) ? rawHourly.weather_code : [];

  const stringTimes = times.map((t) => (typeof t === 'string' ? t : ''));
  const startIndex = findForecastStartIndex(stringTimes, NWP_TIMEZONE, now);

  const hourly: HourlyForecastItem[] = [];
  let hasWindOrHumidity = false;

  for (let i = startIndex; i < Math.min(startIndex + 24, stringTimes.length); i++) {
    const timeStr = stringTimes[i];
    const tempVal = finiteOrNull(temps[i]);
    if (!timeStr || tempVal === null) continue;

    const hourNum = parseWallClockHour(timeStr);
    const hourLabel = formatWallClockHourLabel(timeStr);
    const rProbVal = finiteOrNull(rainProb[i]);
    const wSpeedVal = finiteOrNull(windSpeed[i]);
    const humVal = finiteOrNull(humidity[i]);
    const cCoverVal = finiteOrNull(cloudCover[i]);
    const uvVal = finiteOrNull(uv[i]);
    const wDirDeg = finiteOrNull(windDir[i]);
    const precipVal = finiteOrNull(precip[i]);
    const { condition, icon } = mapWmoConditionStrict(codes[i], 'hourly');

    if (wSpeedVal !== null || humVal !== null) {
      hasWindOrHumidity = true;
    }

    hourly.push({
      time: hourLabel,
      hourNumber: hourNum ?? 0,
      temp: Math.round(tempVal * 10) / 10,
      condition,
      icon,
      aqi: null,
      rainProb: rProbVal !== null ? Math.round(rProbVal) : null,
      precipitationProbability: rProbVal !== null ? Math.round(rProbVal) : null,
      windSpeed: wSpeedVal !== null ? Math.round(wSpeedVal) : null,
      windDirection: degreesToCardinal(wDirDeg),
      uv: uvVal !== null ? Math.round(uvVal * 10) / 10 : null,
      humidity: humVal !== null ? Math.round(humVal) : null,
      cloudCover: cCoverVal !== null ? Math.round(cCoverVal) : null,
      qpf: precipVal !== null ? Math.round(precipVal * 10) / 10 : undefined,
      isNow: i === startIndex,
    });
  }

  const daily: DailyForecastItem[] = [];
  const dTimes: unknown[] = Array.isArray(rawDaily.time) ? rawDaily.time : [];
  const dMaxTemps: unknown[] = Array.isArray(rawDaily.temperature_2m_max) ? rawDaily.temperature_2m_max : [];
  const dMinTemps: unknown[] = Array.isArray(rawDaily.temperature_2m_min) ? rawDaily.temperature_2m_min : [];
  const dRainProbs: unknown[] = Array.isArray(rawDaily.precipitation_probability_max)
    ? rawDaily.precipitation_probability_max
    : [];
  const dPrecipSums: unknown[] = Array.isArray(rawDaily.precipitation_sum) ? rawDaily.precipitation_sum : [];
  const dCodes: unknown[] = Array.isArray(rawDaily.weather_code) ? rawDaily.weather_code : [];
  const dUVs: unknown[] = Array.isArray(rawDaily.uv_index_max) ? rawDaily.uv_index_max : [];
  const dWindMax: unknown[] = Array.isArray(rawDaily.wind_speed_10m_max) ? rawDaily.wind_speed_10m_max : [];
  const dWindDir: unknown[] = Array.isArray(rawDaily.wind_direction_10m_dominant)
    ? rawDaily.wind_direction_10m_dominant
    : [];

  for (let d = 0; d < dTimes.length; d++) {
    const dateStr = typeof dTimes[d] === 'string' ? (dTimes[d] as string) : '';
    const highRaw = finiteOrNull(dMaxTemps[d]);
    const lowRaw = finiteOrNull(dMinTemps[d]);
    if (!dateStr || highRaw === null || lowRaw === null) continue;

    const highVal = Math.round(highRaw);
    const lowVal = Math.round(lowRaw);
    const rProb = finiteOrNull(dRainProbs[d]);
    const precipMm = finiteOrNull(dPrecipSums[d]);
    const uvMax = finiteOrNull(dUVs[d]);
    const windMax = finiteOrNull(dWindMax[d]);
    const windDomDeg = finiteOrNull(dWindDir[d]);
    const { day, date } = parseDailyDateLabels(dateStr, d);
    const { condition, icon } = mapWmoConditionStrict(dCodes[d], 'daily');

    const windLabel =
      windMax !== null
        ? windDomDeg !== null
          ? `${Math.round(windMax)} km/h ${degreesToCardinal(windDomDeg)}`
          : `${Math.round(windMax)} km/h`
        : '—';

    daily.push({
      day,
      date,
      condition,
      icon,
      high: highVal,
      low: lowVal,
      rainProb: rProb !== null ? Math.round(rProb) : null,
      precipMm: precipMm !== null ? Math.round(precipMm * 10) / 10 : null,
      uv: uvMax !== null ? Math.round(uvMax * 10) / 10 : null,
      aqi: null,
      humidity: null,
      wind: windLabel,
      barProgress: {
        startPercent: Math.max(10, Math.min(80, (lowVal - 15) * 3.5)),
        widthPercent: Math.max(15, Math.min(80, (highVal - lowVal) * 6)),
        color: highVal > 35 ? '#EF5350' : highVal > 30 ? '#FFC857' : '#3B82F6',
      },
    });
  }

  // Only treat model feed as live when validated temperature + companion fields exist
  const hasHourly = hourly.length > 0;
  const isModelSpecificLive = hasHourly && hasWindOrHumidity;
  const dataStatus: 'MODEL_LIVE' | 'PARTIAL' | 'UNAVAILABLE' = isModelSpecificLive
    ? 'MODEL_LIVE'
    : hasHourly || daily.length > 0
    ? 'PARTIAL'
    : 'UNAVAILABLE';

  // Preserve upstream model run timestamp only if actually provided by the API
  const upstreamInit =
    typeof data?.current?.time === 'string' && data.current.time.trim()
      ? data.current.time.trim()
      : undefined;

  const validFrom = stringTimes[startIndex] || (typeof dTimes[0] === 'string' ? (dTimes[0] as string) : null);
  const lastDaily = dTimes[dTimes.length - 1];
  const validUntil =
    typeof lastDaily === 'string'
      ? lastDaily
      : stringTimes[Math.min(startIndex + 23, stringTimes.length - 1)] || null;

  return {
    hourly,
    daily,
    isModelSpecificLive,
    dataStatus,
    validFrom,
    validUntil,
    modelRunInitTime: upstreamInit,
  };
}

/**
 * Fetches model-specific forecast from Open-Meteo for the requested coordinates.
 * Never fabricates missing observations or marks empty arrays LIVE.
 */
export async function fetchStructuredModelForecast(
  modelType: NWPModelType,
  location: { lat: number; lon: number; city?: string; state?: string },
  fallbackHourly: HourlyForecastItem[] = [],
  fallbackDaily: DailyForecastItem[] = []
): Promise<StructuredModelForecast> {
  const cacheKey = `${modelType}_${location.lat.toFixed(3)}_${location.lon.toFixed(3)}`;
  const nowMs = Date.now();
  const fetchedAt = new Date(nowMs).toISOString();

  const cached = modelForecastCache.get(cacheKey);
  if (cached && nowMs - cached.timestamp < NWP_CACHE_TTL) {
    return cached.forecast;
  }

  const modelMeta = NWP_MODELS[modelType];
  const modelQueryParam = getOpenMeteoModelParam(modelType);

  let hourlyItems: HourlyForecastItem[] = [];
  let dailyItems: DailyForecastItem[] = [];
  let isLive = false;
  let dataStatus: 'MODEL_LIVE' | 'PARTIAL' | 'FALLBACK' | 'UNAVAILABLE' = 'UNAVAILABLE';
  let validFrom: string | null = null;
  let validUntil: string | null = null;
  let modelRunInitTime: string | undefined;

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${location.lat}&longitude=${location.lon}` +
      `&models=${modelQueryParam}` +
      `&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m,cloud_cover,uv_index` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant` +
      `&timezone=${encodeURIComponent(NWP_TIMEZONE)}&forecast_days=7`;

    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      const parsed = parseOpenMeteoModelPayload(data, modelType, new Date(nowMs));
      hourlyItems = parsed.hourly;
      dailyItems = parsed.daily;
      isLive = parsed.isModelSpecificLive;
      dataStatus = parsed.dataStatus;
      validFrom = parsed.validFrom;
      validUntil = parsed.validUntil;
      modelRunInitTime = parsed.modelRunInitTime;
    }
  } catch (err) {
    console.warn(`[nwpModelService] Live fetch failed for model ${modelType}:`, err);
  }

  if (hourlyItems.length === 0 && fallbackHourly.length > 0) {
    hourlyItems = getModelHourlyForecast(fallbackHourly, modelType);
    if (dataStatus === 'UNAVAILABLE') dataStatus = 'FALLBACK';
  }
  if (dailyItems.length === 0 && fallbackDaily.length > 0) {
    dailyItems = getModelDailyForecast(fallbackDaily, modelType);
    if (dataStatus === 'UNAVAILABLE') dataStatus = 'FALLBACK';
  }

  const qpfValues = hourlyItems.map((h) => finiteOrNull(h.qpf)).filter((v): v is number => v !== null);
  const totalQpf24h =
    qpfValues.length > 0 ? Math.round(qpfValues.reduce((acc, v) => acc + v, 0) * 10) / 10 : null;

  const tempValues = hourlyItems.map((h) => finiteOrNull(h.temp)).filter((v): v is number => v !== null);
  const maxTemp24h = tempValues.length > 0 ? Math.max(...tempValues) : null;
  const minTemp24h = tempValues.length > 0 ? Math.min(...tempValues) : null;

  const windValues = hourlyItems.map((h) => finiteOrNull(h.windSpeed)).filter((v): v is number => v !== null);
  const maxWindGust24h = windValues.length > 0 ? Math.round(Math.max(...windValues) * 1.35) : null;

  const rainProbValues = hourlyItems
    .map((h) => finiteOrNull(h.rainProb))
    .filter((v): v is number => v !== null);
  const maxRainProb = rainProbValues.length > 0 ? Math.max(...rainProbValues) : null;

  const convectiveRisk =
    maxRainProb === null && totalQpf24h === null
      ? 'Unavailable'
      : (maxRainProb !== null && maxRainProb >= 70) || (totalQpf24h !== null && totalQpf24h > 15)
      ? 'High Convective Updraft Risk (Squalls & Heavy Downpours)'
      : (maxRainProb !== null && maxRainProb >= 40) || (totalQpf24h !== null && totalQpf24h > 5)
      ? 'Moderate Convective Activity (Scattered Afternoon Cells)'
      : 'Low / Stable Atmospheric Boundary Layer';

  const structuredForecast: StructuredModelForecast = {
    model: modelType,
    location: {
      lat: location.lat,
      lon: location.lon,
      city: location.city,
      state: location.state,
    },
    issuedAt: modelRunInitTime ?? null,
    fetchedAt,
    validFrom,
    validUntil,
    hourly: hourlyItems,
    daily: dailyItems,
    metadata: {
      ...modelMeta,
      modelRunInitTime,
      totalQpf24h,
      maxTemp24h,
      minTemp24h,
      maxWindGust24h,
      convectiveRisk,
      isModelSpecificLive: isLive,
      dataStatus,
    },
  };

  if (isLive) {
    modelForecastCache.set(cacheKey, { forecast: structuredForecast, timestamp: nowMs });
  }
  return structuredForecast;
}

/**
 * Transforms baseline hourly forecasts for model comparison views without
 * fabricating missing wind, cloud cover, rain probability, or QPF values.
 */
export function getModelHourlyForecast(
  baseHourly: HourlyForecastItem[],
  modelType: NWPModelType
): HourlyForecastItem[] {
  if (!baseHourly || baseHourly.length === 0) return [];

  return baseHourly.map((item, idx) => {
    let temp = item.temp;
    let rainProb = finiteOrNull(item.precipitationProbability ?? item.rainProb);
    let windSpeed = finiteOrNull(item.windSpeed);
    let cloudCover = finiteOrNull(item.cloudCover);
    let condition = item.condition;
    let qpf = finiteOrNull(item.qpf);

    const parsedHour = Number.isFinite(item.hourNumber)
      ? item.hourNumber
      : parseInt(item.time.split(':')[0] || '', 10);
    const hasHour = Number.isFinite(parsedHour);

    if (modelType === 'WRF') {
      const isAfternoon = hasHour && parsedHour >= 12 && parsedHour <= 17;
      const isNight = hasHour && (parsedHour >= 22 || parsedHour <= 5);

      if (isAfternoon) {
        temp = temp + 0.8;
        if (rainProb !== null && rainProb > 25) {
          rainProb = Math.min(100, Math.round(rainProb * 1.25));
          condition = rainProb > 60 ? 'Thunderstorm & Convective Downpour' : condition;
          if (qpf !== null) qpf = Math.round((qpf * 1.3 + 1.2) * 10) / 10;
        }
        if (windSpeed !== null) windSpeed = Math.round(windSpeed * 1.18);
      } else if (isNight) {
        temp = temp - 0.7;
      }
      if (cloudCover !== null) cloudCover = Math.min(100, Math.round(cloudCover * 1.1));
    } else if (modelType === 'GEFS') {
      temp = Math.round((temp + (idx % 2 === 0 ? 0.2 : -0.2)) * 10) / 10;
      if (rainProb !== null) rainProb = Math.min(100, Math.round(rainProb * 0.95 + 5));
      if (windSpeed !== null) windSpeed = Math.max(0, Math.round(windSpeed * 0.92));
      if (cloudCover !== null) cloudCover = Math.round(cloudCover * 0.96);
      if (qpf !== null) qpf = Math.round(qpf * 0.9 * 10) / 10;
    } else if (modelType === 'ECMWF') {
      const isAfternoon = hasHour && parsedHour >= 13 && parsedHour <= 16;
      temp = isAfternoon ? temp + 0.3 : temp - 0.2;
      temp = Math.round(temp * 10) / 10;
      if (rainProb !== null && rainProb > 40) {
        rainProb = Math.min(100, Math.round(rainProb * 1.1));
        if (qpf !== null) qpf = Math.round(qpf * 1.15 * 10) / 10;
      }
      if (windSpeed !== null) windSpeed = Math.round(windSpeed * 1.05);
    }

    const clampedRainProb = rainProb !== null ? Math.min(100, Math.max(0, rainProb)) : null;

    return {
      ...item,
      temp: Math.round(temp * 10) / 10,
      precipitationProbability: clampedRainProb,
      rainProb: clampedRainProb,
      windSpeed: windSpeed !== null ? Math.max(0, windSpeed) : null,
      cloudCover: cloudCover !== null ? Math.min(100, Math.max(0, cloudCover)) : null,
      condition,
      qpf: qpf !== null ? Math.max(0, qpf) : undefined,
    };
  });
}

/**
 * Transforms baseline daily forecasts without substituting missing humidity
 * or rain probabilities with hardcoded defaults.
 */
export function getModelDailyForecast(
  baseDaily: DailyForecastItem[],
  modelType: NWPModelType
): DailyForecastItem[] {
  if (!baseDaily || baseDaily.length === 0) return [];

  return baseDaily.map((item, idx) => {
    let high = item.high;
    let low = item.low;
    let rainProb = finiteOrNull(item.rainProb);
    let humidity = finiteOrNull(item.humidity);
    const condition = item.condition;

    if (modelType === 'WRF') {
      const factor = idx < 3 ? 1.0 : 0.9;
      high = Math.round((high + 0.6 * factor) * 10) / 10;
      low = Math.round((low - 0.4 * factor) * 10) / 10;
      if (rainProb !== null) rainProb = Math.min(100, Math.round(rainProb * (idx < 2 ? 1.2 : 1.05)));
      if (humidity !== null) humidity = Math.min(100, Math.round(humidity * 1.03));
    } else if (modelType === 'GEFS') {
      high = Math.round((high + (idx * 0.15 - 0.3)) * 10) / 10;
      low = Math.round((low + 0.2) * 10) / 10;
      if (rainProb !== null) rainProb = Math.min(100, Math.round(rainProb * 0.92 + 8));
    } else if (modelType === 'ECMWF') {
      high = Math.round((high + 0.2) * 10) / 10;
      low = Math.round((low - 0.1) * 10) / 10;
      if (rainProb !== null) rainProb = Math.min(100, Math.round(rainProb * 1.08));
    }

    return {
      ...item,
      high,
      low,
      rainProb,
      humidity,
      condition,
    };
  });
}

/**
 * Calculates comparative metrics strictly from provided hourly/daily series.
 * Reports "Unavailable" instead of fabricating temperatures, gusts, CAPE, or RH.
 */
export function calculateModelComparison(
  baseHourly: HourlyForecastItem[],
  baseDaily: DailyForecastItem[]
): {
  metrics: ModelComparisonMetric[];
  consensusAgreementPercent: number | null;
  synopticVerdict: string;
} {
  const highVals = baseDaily.map((d) => finiteOrNull(d.high)).filter((v): v is number => v !== null);
  const lowVals = baseDaily.map((d) => finiteOrNull(d.low)).filter((v): v is number => v !== null);
  const qpfVals = baseHourly.map((h) => finiteOrNull(h.qpf)).filter((v): v is number => v !== null);
  const windVals = baseHourly.map((h) => finiteOrNull(h.windSpeed)).filter((v): v is number => v !== null);
  const rhVals = baseHourly.map((h) => finiteOrNull(h.humidity)).filter((v): v is number => v !== null);

  const hasMax = highVals.length > 0;
  const hasMin = lowVals.length > 0;
  const hasQpf = qpfVals.length > 0;
  const hasWind = windVals.length > 0;
  const hasRh = rhVals.length > 0;

  const maxTemp = hasMax ? Math.max(...highVals) : null;
  const minTemp = hasMin ? Math.min(...lowVals) : null;
  const totalQpf = hasQpf ? qpfVals.reduce((a, b) => a + b, 0) : null;
  const maxWind = hasWind ? Math.max(...windVals) : null;
  const meanRh = hasRh ? rhVals.reduce((a, b) => a + b, 0) / rhVals.length : null;

  const metrics: ModelComparisonMetric[] = [
    {
      parameter: '24h Quantitative Precip (QPF)',
      unit: 'mm',
      wrfValue: 'Unavailable',
      gefsValue: 'Unavailable',
      ecmwfValue: totalQpf !== null ? `${totalQpf.toFixed(1)} mm` : 'Unavailable',
      ensembleSpread: '—',
      consensusStatus: 'Unavailable',
    },
    {
      parameter: 'Peak Daytime Maximum Temp',
      unit: '°C',
      wrfValue: 'Unavailable',
      gefsValue: 'Unavailable',
      ecmwfValue: maxTemp !== null ? `${maxTemp.toFixed(1)}°C` : 'Unavailable',
      ensembleSpread: '—',
      consensusStatus: 'Unavailable',
    },
    {
      parameter: 'Nocturnal Minimum Temperature',
      unit: '°C',
      wrfValue: 'Unavailable',
      gefsValue: 'Unavailable',
      ecmwfValue: minTemp !== null ? `${minTemp.toFixed(1)}°C` : 'Unavailable',
      ensembleSpread: '—',
      consensusStatus: 'Unavailable',
    },
    {
      parameter: 'Max Surface Wind Speed',
      unit: 'km/h',
      wrfValue: 'Unavailable',
      gefsValue: 'Unavailable',
      ecmwfValue: maxWind !== null ? `${Math.round(maxWind)} km/h` : 'Unavailable',
      ensembleSpread: '—',
      consensusStatus: 'Unavailable',
    },
    {
      parameter: 'Convective Instability (CAPE)',
      unit: 'J/kg',
      wrfValue: 'Unavailable',
      gefsValue: 'Unavailable',
      ecmwfValue: 'Unavailable',
      ensembleSpread: '—',
      consensusStatus: 'Unavailable',
    },
    {
      parameter: 'Mean Boundary Layer RH',
      unit: '%',
      wrfValue: 'Unavailable',
      gefsValue: 'Unavailable',
      ecmwfValue: meanRh !== null ? `${Math.round(meanRh)}%` : 'Unavailable',
      ensembleSpread: '—',
      consensusStatus: 'Unavailable',
    },
  ];

  const availableCount = [hasMax, hasMin, hasQpf, hasWind, hasRh].filter(Boolean).length;
  return {
    metrics,
    consensusAgreementPercent: null,
    synopticVerdict:
      availableCount === 0
        ? 'Insufficient verified forecast series available to compute model comparison.'
        : 'Baseline summary shown from a single active forecast series. Independent WRF, GEFS, CAPE, and ensemble spread require separate live upstream model feeds.',
  };
}
