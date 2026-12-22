// ====================================================================
// MAUSAM — Grounded Ask MAUSAM Assistant Helpers & Formatter
// Single source of truth for telemetry context, zero raw asterisk
// sanitization, EN / HI localized inquiries, and truthful replies.
// ====================================================================

export interface AskMausamTelemetryContext {
  locationName: string;
  regionLabel: string;
  lat: number;
  lon: number;
  tempC: number | null;
  skyCondition: string;
  humidityPct: number | null;
  windKmh: number | null;
  aqi: number | null;
  warningSummary: string;
  alertCount: number;
  dataSource: string;
  language: 'EN' | 'HI';
}

export interface CapabilityItem {
  title: string;
  hint: string;
}

const DOUBLE_ASTERISK_RE = new RegExp('\\x2a{2,}', 'g');
const LEADING_SINGLE_STAR_RE = /(^|\s)\*(?=[^\s])/g;
const TRAILING_SINGLE_STAR_RE = /([^\s])\*(?=$|\s|[.,:;!?])/g;

export function stripRawAsterisks(text: string): string {
  if (!text) return '';
  return text
    .replace(DOUBLE_ASTERISK_RE, '')
    .replace(LEADING_SINGLE_STAR_RE, '$1')
    .replace(TRAILING_SINGLE_STAR_RE, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function buildAskMausamSystemPrompt(ctx: AskMausamTelemetryContext): string {
  const tempText =
    ctx.tempC !== null && Number.isFinite(ctx.tempC) ? `${ctx.tempC.toFixed(1)} C` : 'Unavailable';
  const humText =
    ctx.humidityPct !== null && Number.isFinite(ctx.humidityPct)
      ? `${Math.round(ctx.humidityPct)}%`
      : 'Unavailable';
  const windText =
    ctx.windKmh !== null && Number.isFinite(ctx.windKmh)
      ? `${Math.round(ctx.windKmh)} km/h`
      : 'Unavailable';
  const aqiText =
    ctx.aqi !== null && Number.isFinite(ctx.aqi) ? `${Math.round(ctx.aqi)}` : 'Monitoring';

  return stripRawAsterisks(
    `You are Ask MAUSAM, the atmospheric intelligence assistant for MAUSAM.
Active Location: ${ctx.locationName}, ${ctx.regionLabel} (${ctx.lat.toFixed(4)} N, ${ctx.lon.toFixed(4)} E)
Live Telemetry: Temperature ${tempText}, Sky ${ctx.skyCondition}, Humidity ${humText}, Wind ${windText}, AQI ${aqiText}, Alerts: ${ctx.warningSummary}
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

  const tempLine =
    ctx.tempC !== null && Number.isFinite(ctx.tempC)
      ? `${ctx.tempC.toFixed(1)}°C`
      : isHi
      ? 'Abhi uplabdh nahi hai'
      : 'Unavailable right now';
  const humLine =
    ctx.humidityPct !== null && Number.isFinite(ctx.humidityPct)
      ? `${Math.round(ctx.humidityPct)}%`
      : isHi
      ? 'Abhi uplabdh nahi hai'
      : 'Unavailable';
  const windLine =
    ctx.windKmh !== null && Number.isFinite(ctx.windKmh)
      ? `${Math.round(ctx.windKmh)} km/h`
      : isHi
      ? 'Abhi uplabdh nahi hai'
      : 'Unavailable';
  const aqiLine =
    ctx.aqi !== null && Number.isFinite(ctx.aqi)
      ? `${Math.round(ctx.aqi)}`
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
    return isHi
      ? `${place} — Air Quality & Wind Update\n- AQI: ${aqiLine}\n- Wind Speed: ${windLine}\n- Humidity: ${humLine}\n- Sky: ${ctx.skyCondition}\nSource: ${ctx.dataSource}`
      : `${place} — Air Quality & Wind\n- AQI: ${aqiLine}\n- Wind Speed: ${windLine}\n- Humidity: ${humLine}\n- Sky: ${ctx.skyCondition}\nSource: ${ctx.dataSource}`;
  }

  return isHi
    ? `${place} — Live Mausam Update\n- Temperature: ${tempLine}\n- Sky: ${ctx.skyCondition}\n- Humidity: ${humLine}\n- Wind: ${windLine}\n- AQI: ${aqiLine}\n- Alerts: ${ctx.warningSummary}\nSource: ${ctx.dataSource}`
    : `${place} — Live Telemetry\n- Temperature: ${tempLine}\n- Sky: ${ctx.skyCondition}\n- Humidity: ${humLine}\n- Wind: ${windLine}\n- AQI: ${aqiLine}\n- Alerts: ${ctx.warningSummary}\nSource: ${ctx.dataSource}`;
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
