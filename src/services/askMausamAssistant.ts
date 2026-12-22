// ====================================================================
// MAUSAM — Grounded Ask MAUSAM Assistant Helpers & Formatter
// Single source of truth for telemetry context, zero raw asterisk
// sanitization, EN / HI localized inquiries, and truthful replies.
// ====================================================================

import type { CurrentWeather, LocationRecord, WeatherStation } from '../types';
import type { WeatherDataBundle } from './weatherService';

export interface AskMausamTelemetryContext {
  locationName: string;
  regionLabel: string;
  country?: string;
  lat: number;
  lon: number;
  tempC: number | null;
  feelsLikeC?: number | null;
  skyCondition: string;
  humidityPct: number | null;
  windKmh: number | null;
  windDirection?: string;
  pressureHpa?: number | null;
  rainProbPct?: number | null;
  uvIndex?: number | null;
  visibilityKm?: number | null;
  aqi: number | null;
  aqiCategory?: string | null;
  pm25?: number | null;
  pm10?: number | null;
  warningSummary: string;
  alertCount: number;
  dataSource: string;
  observedAt?: string | null;
  isLive?: boolean;
  language: 'EN' | 'HI';
}

export interface CapabilityItem {
  title: string;
  hint: string;
}

const DOUBLE_ASTERISK_RE = new RegExp('\\x2a{2,}', 'g');
const LEADING_SINGLE_STAR_RE = /(^|\s)\*(?=[^\s])/g;
const TRAILING_SINGLE_STAR_RE = /([^\s])\*(?=$|\s|[.,:;!?])/g;

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function stripRawAsterisks(text: string): string {
  if (!text) return '';
  return text
    .replace(DOUBLE_ASTERISK_RE, '')
    .replace(LEADING_SINGLE_STAR_RE, '$1')
    .replace(TRAILING_SINGLE_STAR_RE, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function cleanLocationPlaceName(raw: {
  locality?: string;
  city?: string;
  district?: string;
  name?: string;
  state?: string;
  country?: string;
}): { locationName: string; regionLabel: string } {
  const pick = (v?: string) => (typeof v === 'string' ? v.trim() : '');
  const state = pick(raw.state);
  const country = pick(raw.country);

  const candidates = [pick(raw.city), pick(raw.locality), pick(raw.district)];
  let locationName = candidates.find((c) => c.length > 0 && c.toLowerCase() !== 'north zone') || '';

  if (!locationName && pick(raw.name)) {
    const validPart = pick(raw.name)
      .split(',')
      .map((part) => part.trim())
      .find((part) => part.length > 0 && part.toLowerCase() !== 'north zone');
    if (validPart) {
      locationName = validPart;
    }
  }

  if (!locationName) {
    locationName = pick(raw.city) || pick(raw.locality) || pick(raw.name) || 'Active Location';
  }

  const regionParts: string[] = [];
  if (state && state.toLowerCase() !== locationName.toLowerCase()) {
    regionParts.push(state);
  }
  if (country && !regionParts.some((p) => p.toLowerCase() === country.toLowerCase())) {
    regionParts.push(country);
  }
  const regionLabel = regionParts.join(', ') || 'Global Observatory';

  return { locationName, regionLabel };
}

export function buildTelemetryContextFromBundle(params: {
  selectedLocation?: LocationRecord;
  currentStation?: WeatherStation;
  weatherBundle?: WeatherDataBundle;
  weather?: CurrentWeather;
  language?: 'EN' | 'HI';
}): AskMausamTelemetryContext {
  const { selectedLocation, currentStation, weatherBundle, weather, language = 'EN' } = params;
  const cur = weatherBundle?.current ?? weather;
  const alerts = Array.isArray(weatherBundle?.alerts) ? weatherBundle!.alerts : [];

  const resolvedCountry =
    selectedLocation?.country && selectedLocation.country.trim().length > 0
      ? selectedLocation.country.trim()
      : undefined;

  const { locationName, regionLabel } = cleanLocationPlaceName({
    locality: selectedLocation?.locality,
    city: selectedLocation?.city || currentStation?.district,
    district: selectedLocation?.district,
    name: selectedLocation?.displayName || selectedLocation?.name || currentStation?.name,
    state: selectedLocation?.state || currentStation?.state,
    country: resolvedCountry,
  });

  const lat = isFiniteNum(selectedLocation?.lat)
    ? selectedLocation!.lat
    : isFiniteNum(currentStation?.lat)
    ? currentStation!.lat
    : 20.2961;
  const lon = isFiniteNum(selectedLocation?.lng)
    ? selectedLocation!.lng
    : isFiniteNum(currentStation?.lng)
    ? currentStation!.lng
    : 85.8245;

  const rawAqi = isFiniteNum(cur?.aqiIndex)
    ? cur!.aqiIndex
    : isFiniteNum(cur?.aqi)
    ? cur!.aqi
    : isFiniteNum(weather?.aqiIndex)
    ? weather!.aqiIndex
    : isFiniteNum(weather?.aqi)
    ? weather!.aqi
    : null;

  const aqiCategory =
    cur?.aqiStatus && cur.aqiStatus !== 'Unavailable'
      ? cur.aqiStatus
      : weather?.aqiStatus && weather.aqiStatus !== 'Unavailable'
      ? weather.aqiStatus
      : null;

  const tempC = isFiniteNum(cur?.temp) ? cur!.temp : isFiniteNum(weather?.temp) ? weather!.temp : null;
  const feelsLikeC = isFiniteNum(cur?.feelsLike)
    ? cur!.feelsLike
    : isFiniteNum(weather?.feelsLike)
    ? weather!.feelsLike
    : null;
  const humidityPct = isFiniteNum(cur?.humidity)
    ? cur!.humidity
    : isFiniteNum(weather?.humidity)
    ? weather!.humidity
    : null;
  const windKmh = isFiniteNum(cur?.windSpeed)
    ? cur!.windSpeed
    : isFiniteNum(weather?.windSpeed)
    ? weather!.windSpeed
    : null;
  const pressureHpa = isFiniteNum(cur?.pressure)
    ? cur!.pressure
    : isFiniteNum(weather?.pressure)
    ? weather!.pressure
    : null;
  const rainProbPct = isFiniteNum(cur?.precipitationProbability)
    ? cur!.precipitationProbability
    : isFiniteNum(weather?.precipitationProbability)
    ? weather!.precipitationProbability
    : null;
  const uvIndex = isFiniteNum(cur?.uvIndex)
    ? cur!.uvIndex
    : isFiniteNum(weather?.uvIndex)
    ? weather!.uvIndex
    : null;
  const visibilityKm = isFiniteNum(cur?.visibilityKm)
    ? cur!.visibilityKm
    : isFiniteNum(cur?.visibility)
    ? cur!.visibility
    : null;
  const pm25 = isFiniteNum(cur?.aqiPm25) ? cur!.aqiPm25 : null;
  const pm10 = isFiniteNum(cur?.aqiPm10) ? cur!.aqiPm10 : null;

  const skyCondition =
    typeof cur?.condition === 'string' && cur.condition.trim().length > 0
      ? cur.condition.trim()
      : typeof weather?.condition === 'string' && weather.condition.trim().length > 0
      ? weather.condition.trim()
      : 'Monitoring';

  const warningSummary =
    alerts.length > 0 ? alerts[0].title || `${alerts.length} Active Alert` : 'None';

  const dataSource =
    (typeof cur?.source === 'string' && cur.source.trim()) ||
    (typeof cur?.observationSource === 'string' && cur.observationSource.trim()) ||
    weatherBundle?.provenance?.provider ||
    'Open-Meteo Model Grid';

  const observedAt =
    cur?.observedAt || cur?.lastUpdated || weatherBundle?.lastFetchedAt?.toISOString() || null;

  const isLive = Boolean(weatherBundle?.isLive ?? cur?.isLive ?? (tempC !== null));

  return {
    locationName,
    regionLabel,
    country: resolvedCountry,
    lat,
    lon,
    tempC,
    feelsLikeC,
    skyCondition,
    humidityPct,
    windKmh,
    windDirection: cur?.windDirection || weather?.windDirection || undefined,
    pressureHpa,
    rainProbPct,
    uvIndex,
    visibilityKm,
    aqi: rawAqi,
    aqiCategory,
    pm25,
    pm10,
    warningSummary,
    alertCount: alerts.length,
    dataSource,
    observedAt,
    isLive,
    language,
  };
}

export function buildAskMausamSystemPrompt(ctx: AskMausamTelemetryContext): string {
  const tempText = isFiniteNum(ctx.tempC) ? `${ctx.tempC.toFixed(1)} C` : 'Unavailable';
  const feelsText = isFiniteNum(ctx.feelsLikeC) ? ` (feels like ${ctx.feelsLikeC.toFixed(1)} C)` : '';
  const humText = isFiniteNum(ctx.humidityPct) ? `${Math.round(ctx.humidityPct)}%` : 'Unavailable';
  const windText = isFiniteNum(ctx.windKmh)
    ? `${Math.round(ctx.windKmh)} km/h${ctx.windDirection ? ` ${ctx.windDirection}` : ''}`
    : 'Unavailable';
  const pressureText = isFiniteNum(ctx.pressureHpa) ? `, Pressure ${Math.round(ctx.pressureHpa)} hPa` : '';
  const rainText = isFiniteNum(ctx.rainProbPct) ? `, Rain chance ${Math.round(ctx.rainProbPct)}%` : '';
  const aqiText = isFiniteNum(ctx.aqi)
    ? `${Math.round(ctx.aqi)}${ctx.aqiCategory ? ` (${ctx.aqiCategory})` : ''}`
    : 'Monitoring';

  return stripRawAsterisks(
    `You are Ask MAUSAM, the atmospheric intelligence assistant for MAUSAM.
Active Location: ${ctx.locationName}, ${ctx.regionLabel} (${ctx.lat.toFixed(4)} N, ${ctx.lon.toFixed(4)} E)
Live Telemetry: Temperature ${tempText}${feelsText}, Sky ${ctx.skyCondition}, Humidity ${humText}, Wind ${windText}${pressureText}${rainText}, AQI ${aqiText}, Alerts: ${ctx.warningSummary}
Source: ${ctx.dataSource} (${ctx.isLive ? 'Live' : 'Syncing'})
Output Language: ${ctx.language === 'HI' ? 'Hindi (clear, natural Hinglish/Hindi where helpful)' : 'English'}

Rules:
1. Only state weather, AQI, forecast, or alert facts present in the provided telemetry or verified sources. If a metric is unavailable or monitoring, say so plainly.
2. Never use raw markdown asterisks in your output. Use clean headings, short paragraphs, and simple bullet points.
3. Keep explanations accurate, direct, and easy to read on any screen size.`
  );
}

export function getSuggestedInquiries(placeName: string, language: 'EN' | 'HI'): string[] {
  const label = placeName.trim() || 'your active location';
  if (language === 'HI') {
    return [
      `${label} ka abhi ka mausam aur temperature kya hai?`,
      `${label} mein AQI aur hawa ki raftaar kaisi hai?`,
      `${label} ke liye koi weather warning ya alert hai?`,
      `Agle kuch ghanton ka forecast batao`,
    ];
  }

  return [
    `Current weather and temperature in ${label}`,
    `Air quality (AQI) and wind conditions in ${label}`,
    `Any active weather warnings for ${label}?`,
    `Short-term forecast for ${label}`,
  ];
}

export function getCapabilityItems(
  locationName: string,
  regionLabel: string,
  language: 'EN' | 'HI'
): CapabilityItem[] {
  const place = locationName.trim() || 'Active Location';
  const scope = regionLabel.trim() ? `${place}, ${regionLabel}` : place;

  if (language === 'HI') {
    return [
      {
        title: 'Active Weather Warnings',
        hint: `${scope} ke liye live alerts aur advisories check karein`,
      },
      {
        title: 'Current Temperature & Sky',
        hint: `${place} ka live temperature, humidity aur sky condition dekhein`,
      },
      {
        title: 'Forecasts',
        hint: `${place} ke agle kuch ghanton aur hafte ka rain aur wind trend`,
      },
      {
        title: 'Air Quality (AQI)',
        hint: `${place} ka live AQI status aur hawa ki clarity`,
      },
      {
        title: 'Radar & Overlays',
        hint: `Surface, wind vectors, radar aur cloud satellite layers`,
      },
    ];
  }

  return [
    {
      title: 'Active Weather Warnings',
      hint: `check live advisories for ${scope}`,
    },
    {
      title: 'Current Temperature & Sky',
      hint: `live readings for ${place}`,
    },
    {
      title: 'Forecasts',
      hint: `short-term rain, wind, and temperature trends`,
    },
    {
      title: 'Air Quality (AQI)',
      hint: `current air quality index and atmospheric clarity`,
    },
    {
      title: 'Radar & Overlays',
      hint: `surface, wind vectors, radar, and cloud satellite layers`,
    },
  ];
}

export function buildGroundedTelemetryReply(
  query: string,
  ctx: AskMausamTelemetryContext
): string {
  const q = query.toLowerCase();
  const isHi = ctx.language === 'HI';
  const place = ctx.regionLabel ? `${ctx.locationName}, ${ctx.regionLabel}` : ctx.locationName;

  const tempLine = isFiniteNum(ctx.tempC)
    ? `${ctx.tempC.toFixed(1)}°C${
        isFiniteNum(ctx.feelsLikeC) ? ` (feels like ${ctx.feelsLikeC.toFixed(1)}°C)` : ''
      }`
    : isHi
    ? 'Abhi uplabdh nahi hai'
    : 'Unavailable right now';
  const humLine = isFiniteNum(ctx.humidityPct)
    ? `${Math.round(ctx.humidityPct)}%`
    : isHi
    ? 'Abhi uplabdh nahi hai'
    : 'Unavailable';
  const windLine = isFiniteNum(ctx.windKmh)
    ? `${Math.round(ctx.windKmh)} km/h${ctx.windDirection ? ` ${ctx.windDirection}` : ''}`
    : isHi
    ? 'Abhi uplabdh nahi hai'
    : 'Unavailable';
  const pressureLine = isFiniteNum(ctx.pressureHpa) ? `${Math.round(ctx.pressureHpa)} hPa` : null;
  const rainLine = isFiniteNum(ctx.rainProbPct) ? `${Math.round(ctx.rainProbPct)}%` : null;
  const aqiLine = isFiniteNum(ctx.aqi)
    ? `${Math.round(ctx.aqi)}${ctx.aqiCategory ? ` (${ctx.aqiCategory})` : ''}`
    : isHi
    ? 'Monitoring (live AQI feed sync ho raha hai)'
    : 'Monitoring (live AQI reading not reported yet)';

  if (q.includes('warning') || q.includes('alert') || q.includes('advisory') || q.includes('khatra')) {
    if (ctx.alertCount > 0) {
      return isHi
        ? `${place} ke liye ${ctx.alertCount} active warning hai: ${ctx.warningSummary}. Kripya official advisories follow karein.`
        : `${place} currently has ${ctx.alertCount} active advisory: ${ctx.warningSummary}.`;
    }
    return isHi
      ? `${place} ke liye abhi koi active severe weather warning report nahi hui hai. (Status: ${ctx.warningSummary})`
      : `No active weather warnings are currently reported for ${place}. Status: ${ctx.warningSummary}.`;
  }

  if (q.includes('aqi') || q.includes('air quality') || q.includes('pollution') || q.includes('hawa')) {
    const pmLines: string[] = [];
    if (isFiniteNum(ctx.pm25)) pmLines.push(`- PM2.5: ${ctx.pm25.toFixed(1)} µg/m³`);
    if (isFiniteNum(ctx.pm10)) pmLines.push(`- PM10: ${ctx.pm10.toFixed(1)} µg/m³`);
    return isHi
      ? `${place} — Air Quality & Wind Update\n- AQI: ${aqiLine}\n${pmLines.length ? pmLines.join('\n') + '\n' : ''}- Wind Speed: ${windLine}\n- Humidity: ${humLine}\n- Sky: ${ctx.skyCondition}\nSource: ${ctx.dataSource}`
      : `${place} — Air Quality & Wind\n- AQI: ${aqiLine}\n${pmLines.length ? pmLines.join('\n') + '\n' : ''}- Wind Speed: ${windLine}\n- Humidity: ${humLine}\n- Sky: ${ctx.skyCondition}\nSource: ${ctx.dataSource}`;
  }

  const extras: string[] = [];
  if (pressureLine) extras.push(`- Pressure: ${pressureLine}`);
  if (rainLine) extras.push(`- Rain Probability: ${rainLine}`);

  return isHi
    ? `${place} — Live Mausam Update\n- Temperature: ${tempLine}\n- Sky: ${ctx.skyCondition}\n- Humidity: ${humLine}\n- Wind: ${windLine}\n${extras.length ? extras.join('\n') + '\n' : ''}- AQI: ${aqiLine}\n- Alerts: ${ctx.warningSummary}\nSource: ${ctx.dataSource}`
    : `${place} — Live Telemetry\n- Temperature: ${tempLine}\n- Sky: ${ctx.skyCondition}\n- Humidity: ${humLine}\n- Wind: ${windLine}\n${extras.length ? extras.join('\n') + '\n' : ''}- AQI: ${aqiLine}\n- Alerts: ${ctx.warningSummary}\nSource: ${ctx.dataSource}`;
}
