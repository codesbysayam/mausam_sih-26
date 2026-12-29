// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Consolidated Cyclone & Disturbance Gateway (/api/cyclone)
// Multiplexed via mode query parameter: active | track | regions | health | bundle
// Authoritative ingestion: IMD Cyclone Bulletins + RSMC New Delhi + IMD CAP + SACHET
// Zero fabricated cyclones or hardcoded historical alerts.
// ====================================================================

import * as cheerio from 'cheerio';
import type {
  WeatherSystemEvent,
  RegionalWarningStatus,
  CyclonePayload,
  CycloneFeedState,
  CycloneGatewayHealthResponse,
  CycloneProviderHealth,
  OfficialBulletinRecord,
  VerificationStatus,
  WarningLevel,
  RegionalWarningState,
  ThreatLevel,
  ProviderTransportState,
  FeedDocumentState,
  AlertFeedState,
  CycloneSynopticState,
} from '../src/types/cyclone.js';
import {
  imdApiProvider,
  imdPublicProvider,
  imdProvider,
  isImdApiConfigured,
  type CycloneProvider,
} from '../src/services/cyclone/providers/index.js';

export const CYCLONE_ENGINE_VERSION = '3.0.0-realtime-canonical';

interface CanonicalRegionMeta {
  code: string;
  name: string;
  type: 'STATE' | 'UNION_TERRITORY';
  capital: string;
  lat: number;
  lng: number;
  aliases: string[];
}

export const ALL_36_INDIA_REGIONS: CanonicalRegionMeta[] = [
  // 28 STATES
  { code: 'AP', name: 'Andhra Pradesh', type: 'STATE', capital: 'Amaravati', lat: 15.9129, lng: 79.74, aliases: ['andhra', 'visakhapatnam', 'vizag', 'kalingapatnam', 'srikakulam'] },
  { code: 'AR', name: 'Arunachal Pradesh', type: 'STATE', capital: 'Itanagar', lat: 28.218, lng: 94.7278, aliases: ['arunachal'] },
  { code: 'AS', name: 'Assam', type: 'STATE', capital: 'Dispur', lat: 26.2006, lng: 92.9376, aliases: ['asom', 'guwahati', 'bongaigaon', 'chirang', 'goalpara', 'dhubri'] },
  { code: 'BR', name: 'Bihar', type: 'STATE', capital: 'Patna', lat: 25.5941, lng: 85.1376, aliases: ['bihar', 'patna'] },
  { code: 'CG', name: 'Chhattisgarh', type: 'STATE', capital: 'Raipur', lat: 21.2514, lng: 81.6296, aliases: ['chhattisgarh', 'chattisgarh', 'raipur', 'bastar', 'dantewada', 'sukma'] },
  { code: 'GA', name: 'Goa', type: 'STATE', capital: 'Panaji', lat: 15.4909, lng: 73.8278, aliases: ['goa', 'panaji'] },
  { code: 'GJ', name: 'Gujarat', type: 'STATE', capital: 'Gandhinagar', lat: 22.2587, lng: 71.1924, aliases: ['gujarat', 'saurashtra', 'kutch'] },
  { code: 'HR', name: 'Haryana', type: 'STATE', capital: 'Chandigarh', lat: 29.0588, lng: 76.0856, aliases: ['haryana'] },
  { code: 'HP', name: 'Himachal Pradesh', type: 'STATE', capital: 'Shimla', lat: 31.1048, lng: 77.1734, aliases: ['himachal', 'shimla'] },
  { code: 'JH', name: 'Jharkhand', type: 'STATE', capital: 'Ranchi', lat: 23.6102, lng: 85.2799, aliases: ['jharkhand', 'ranchi'] },
  { code: 'KA', name: 'Karnataka', type: 'STATE', capital: 'Bengaluru', lat: 15.3173, lng: 75.7139, aliases: ['karnataka', 'bengaluru', 'bangalore'] },
  { code: 'KL', name: 'Kerala', type: 'STATE', capital: 'Thiruvananthapuram', lat: 10.8505, lng: 76.2711, aliases: ['kerala', 'kochi'] },
  { code: 'MP', name: 'Madhya Pradesh', type: 'STATE', capital: 'Bhopal', lat: 22.9734, lng: 78.6569, aliases: ['madhya pradesh', 'bhopal', 'rewa', 'sidhi', 'satna'] },
  { code: 'MH', name: 'Maharashtra', type: 'STATE', capital: 'Mumbai', lat: 19.7515, lng: 75.7139, aliases: ['maharashtra', 'mumbai', 'pune'] },
  { code: 'MN', name: 'Manipur', type: 'STATE', capital: 'Imphal', lat: 24.6637, lng: 93.9063, aliases: ['manipur', 'imphal'] },
  { code: 'ML', name: 'Meghalaya', type: 'STATE', capital: 'Shillong', lat: 25.467, lng: 91.3662, aliases: ['meghalaya', 'shillong'] },
  { code: 'MZ', name: 'Mizoram', type: 'STATE', capital: 'Aizawl', lat: 23.1645, lng: 92.9376, aliases: ['mizoram', 'aizawl'] },
  { code: 'NL', name: 'Nagaland', type: 'STATE', capital: 'Kohima', lat: 26.1584, lng: 94.5624, aliases: ['nagaland', 'kohima'] },
  { code: 'OD', name: 'Odisha', type: 'STATE', capital: 'Bhubaneswar', lat: 20.9517, lng: 85.0985, aliases: ['odisha', 'orissa', 'bhubaneswar', 'gopalpur', 'puri', 'ganjam', 'gajapati', 'rayagada', 'koraput', 'malkangiri'] },
  { code: 'PB', name: 'Punjab', type: 'STATE', capital: 'Chandigarh', lat: 31.1471, lng: 75.3412, aliases: ['punjab', 'amritsar'] },
  { code: 'RJ', name: 'Rajasthan', type: 'STATE', capital: 'Jaipur', lat: 27.0238, lng: 74.2179, aliases: ['rajasthan', 'jaipur'] },
  { code: 'SK', name: 'Sikkim', type: 'STATE', capital: 'Gangtok', lat: 27.533, lng: 88.5122, aliases: ['sikkim', 'gangtok'] },
  { code: 'TN', name: 'Tamil Nadu', type: 'STATE', capital: 'Chennai', lat: 11.1271, lng: 78.6569, aliases: ['tamil nadu', 'chennai', 'kancheepuram', 'coimbatore', 'tirunelveli'] },
  { code: 'TG', name: 'Telangana', type: 'STATE', capital: 'Hyderabad', lat: 18.1124, lng: 79.0193, aliases: ['telangana', 'hyderabad'] },
  { code: 'TR', name: 'Tripura', type: 'STATE', capital: 'Agartala', lat: 23.9408, lng: 91.9882, aliases: ['tripura', 'agartala'] },
  { code: 'UP', name: 'Uttar Pradesh', type: 'STATE', capital: 'Lucknow', lat: 26.8467, lng: 80.9462, aliases: ['uttar pradesh', 'lucknow', 'kanpur', 'prayagraj', 'mirzapur'] },
  { code: 'UK', name: 'Uttarakhand', type: 'STATE', capital: 'Dehradun', lat: 30.0668, lng: 79.0193, aliases: ['uttarakhand', 'dehradun'] },
  { code: 'WB', name: 'West Bengal', type: 'STATE', capital: 'Kolkata', lat: 22.9868, lng: 87.855, aliases: ['west bengal', 'kolkata', 'hooghly', 'howrah'] },

  // 8 UNION TERRITORIES
  { code: 'AN', name: 'Andaman and Nicobar Islands', type: 'UNION_TERRITORY', capital: 'Port Blair', lat: 11.7401, lng: 92.6586, aliases: ['andaman', 'nicobar', 'port blair'] },
  { code: 'CH', name: 'Chandigarh', type: 'UNION_TERRITORY', capital: 'Chandigarh', lat: 30.7333, lng: 76.7794, aliases: ['chandigarh'] },
  { code: 'DNHDD', name: 'Dadra and Nagar Haveli and Daman and Diu', type: 'UNION_TERRITORY', capital: 'Daman', lat: 20.4283, lng: 72.8397, aliases: ['daman', 'diu', 'dadra', 'nagar haveli'] },
  { code: 'DL', name: 'Delhi', type: 'UNION_TERRITORY', capital: 'New Delhi', lat: 28.7041, lng: 77.1025, aliases: ['delhi', 'new delhi'] },
  { code: 'JK', name: 'Jammu and Kashmir', type: 'UNION_TERRITORY', capital: 'Srinagar', lat: 33.7782, lng: 76.5762, aliases: ['jammu', 'kashmir', 'srinagar'] },
  { code: 'LA', name: 'Ladakh', type: 'UNION_TERRITORY', capital: 'Leh', lat: 34.1526, lng: 77.5771, aliases: ['ladakh', 'leh', 'kargil'] },
  { code: 'LD', name: 'Lakshadweep', type: 'UNION_TERRITORY', capital: 'Kavaratti', lat: 10.5667, lng: 72.6417, aliases: ['lakshadweep', 'kavaratti'] },
  { code: 'PY', name: 'Puducherry', type: 'UNION_TERRITORY', capital: 'Puducherry', lat: 11.9416, lng: 79.8083, aliases: ['puducherry', 'pondicherry'] },
];

function sendJson(res: any, status: number, data: any, customHeaders: Record<string, string> = {}) {
  const payload = JSON.stringify(data);
  const defaultHeaders: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload, 'utf8').toString(),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, X-MAUSAM-Request-ID',
    'X-Cyclone-Engine-Version': CYCLONE_ENGINE_VERSION,
    ...customHeaders,
  };

  if (typeof res.setHeader === 'function') {
    for (const [key, value] of Object.entries(defaultHeaders)) {
      res.setHeader(key, value);
    }
    if (typeof res.status === 'function') {
      res.status(status);
    } else {
      res.statusCode = status;
    }
    if (typeof res.end === 'function') {
      res.end(payload);
    } else if (typeof res.send === 'function') {
      res.send(payload);
    }
  } else if (typeof res.json === 'function') {
    if (typeof res.status === 'function') res.status(status);
    res.json(data);
  }
}

function parseQuery(req: any): Record<string, any> {
  if (req.query && Object.keys(req.query).length > 0) {
    return req.query;
  }
  try {
    const urlStr = req.url || '';
    const queryIndex = urlStr.indexOf('?');
    if (queryIndex === -1) return {};
    const searchParams = new URLSearchParams(urlStr.slice(queryIndex));
    const result: Record<string, any> = {};
    for (const [key, value] of searchParams.entries()) {
      result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

function decodeXmlText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract official IMD cyclone classification while strictly respecting weakening language.
 * Example: "Cyclone Akvan had weakened into a Deep Depression (remnant of Severe Cyclonic Storm Akvan)"
 * MUST resolve to "Deep Depression", NOT "Severe Cyclonic Storm".
 */
export function extractOfficialClassification(text: string): string | null {
  const lower = text.toLowerCase();

  // First check explicit weakening / current-stage phrasing ("weakened into a ...", "lay centered as a ...")
  const currentStageMatch = lower.match(
    /(?:weakened into|intensified into|concentrated into|lay\s+(?:centered|centred)\s+as|currently\s+(?:a|an)?|now\s+(?:a|an)?|remnant\s+is\s+(?:a|an)?)\s+(?:a\s+|an\s+)?(super cyclonic storm|extremely severe cyclonic storm|very severe cyclonic storm|severe cyclonic storm|cyclonic storm|deep depression|depression|well[\s-]*marked low pressure area|low pressure area)/i
  );
  if (currentStageMatch) {
    return normalizeClassificationLabel(currentStageMatch[1]);
  }

  // Next check if text mentions "deep depression" explicitly as the lead subject before any "(remnant of ...)" clause
  const withoutRemnant = lower.replace(/\(?\s*remnant of[^)]*\)?/gi, ' ');
  const orderedStages: Array<[RegExp, string]> = [
    [/\bdeep depression\b/i, 'Deep Depression'],
    [/\bsuper cyclonic storm\b/i, 'Super Cyclonic Storm'],
    [/\bextremely severe cyclonic storm\b/i, 'Extremely Severe Cyclonic Storm'],
    [/\bvery severe cyclonic storm\b/i, 'Very Severe Cyclonic Storm'],
    [/\bsevere cyclonic storm\b/i, 'Severe Cyclonic Storm'],
    [/\bcyclonic storm\b/i, 'Cyclonic Storm'],
    [/\bwell[\s-]*marked low pressure area\b/i, 'Well Marked Low Pressure Area'],
    [/\bdepression\b/i, 'Depression'],
    [/\blow pressure area\b/i, 'Low Pressure Area'],
  ];

  // If "deep depression" appears alongside "remnant", Deep Depression takes precedence
  if (/\bdeep depression\b/i.test(withoutRemnant)) return 'Deep Depression';

  for (const [regex, label] of orderedStages) {
    if (regex.test(withoutRemnant)) return label;
  }

  if (/\bcyclone\b/i.test(withoutRemnant)) return 'Cyclonic Storm';
  return null;
}

function normalizeClassificationLabel(raw: string): string {
  const s = raw.toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.includes('super cyclonic')) return 'Super Cyclonic Storm';
  if (s.includes('extremely severe')) return 'Extremely Severe Cyclonic Storm';
  if (s.includes('very severe')) return 'Very Severe Cyclonic Storm';
  if (s.includes('severe cyclonic')) return 'Severe Cyclonic Storm';
  if (s.includes('cyclonic storm')) return 'Cyclonic Storm';
  if (s.includes('deep depression')) return 'Deep Depression';
  if (s.includes('well marked low')) return 'Well Marked Low Pressure Area';
  if (s.includes('low pressure area')) return 'Low Pressure Area';
  if (s.includes('depression')) return 'Depression';
  return raw;
}

/**
 * Pure, unit-testable parser for an official IMD / SACHET cyclone or depression bulletin.
 * Never fabricates forecastTrack points, central pressure, or landfall times when not present in the bulletin.
 */
export function parseCycloneBulletinText(
  text: string,
  meta: {
    id?: string;
    title?: string;
    source?: string;
    sourceUrl?: string;
    issuedAt?: string;
    fetchedAt?: string;
  } = {}
): WeatherSystemEvent | null {
  const combined = `${meta.title || ''} ${text || ''}`.trim();
  if (!combined) return null;

  const classification = extractOfficialClassification(combined);
  if (!classification) return null;

  const fetchedAt = meta.fetchedAt || new Date().toISOString();
  const issuedAt = meta.issuedAt || fetchedAt;

  // Extract storm name (e.g., "Cyclone Akvan", "Cyclonic Storm Dana", "Storm Remal")
  let systemName = classification;
  const nameMatch =
    combined.match(/(?:[Cc]yclone|[Cc]yclonic\s+[Ss]torm|[Ss]torm)\s+[“"']?([A-Z][a-zA-Z]{2,18})[”"']?/) ||
    combined.match(/(?:named|called)\s+[“"']?([A-Z][a-zA-Z]{2,18})[”"']?/i);
  if (nameMatch && !/^(Warning|Alert|Watch|Track|Bulletin|Update|Over|Near|Into|From|Area|Surge|Threat)$/i.test(nameMatch[1])) {
    const stormName = nameMatch[1].trim();
    systemName =
      classification === 'Deep Depression' || classification === 'Depression'
        ? `${classification} (Remnant of ${stormName})`
        : `${classification} ${stormName}`;
  }

  // Extract coordinates: supports "20.0°N, 84.9°E", "20.0N / 84.9E", "latitude 18.3N and longitude 84.8E"
  let latitude: number | null = null;
  let longitude: number | null = null;
  const coordPair =
    combined.match(/(\d{1,2}(?:\.\d+)?)\s*°?\s*N\b[^0-9]{1,28}(\d{2,3}(?:\.\d+)?)\s*°?\s*E\b/i) ||
    combined.match(/latitude\s*(\d{1,2}(?:\.\d+)?)\s*°?\s*N?[^0-9]{1,28}longitude\s*(\d{2,3}(?:\.\d+)?)\s*°?\s*E?/i);
  if (coordPair) {
    const lat = Number(coordPair[1]);
    const lng = Number(coordPair[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= 0 && lat <= 40 && lng >= 50 && lng <= 105) {
      latitude = lat;
      longitude = lng;
    }
  }

  // Extract movement direction & speed
  const moveSpeedMatch = combined.match(/moving[^.]{0,80}?(\d{1,2}(?:\.\d+)?)\s*(?:kmph|km\/h|knots)/i);
  const moveDirMatch = combined.match(
    /moving\s+(?:nearly\s+|slowly\s+)?(north-northeast|north-northwest|south-southeast|south-southwest|east-northeast|east-southeast|west-northwest|west-southwest|northeast|northwest|southeast|southwest|northwards|southwards|eastwards|westwards|north|south|east|west)/i
  );

  // Extract sustained winds & gusts
  const windMatch = combined.match(/(\d{2,3}\s*[-–to]+\s*\d{2,3}\s*(?:kmph|km\/h)|(?:\d{2,3})\s*(?:kmph|km\/h))/i);
  const gustMatch = combined.match(/gusting\s+to\s+(\d{2,3}\s*(?:kmph|km\/h))/i);
  const pressureMatch = combined.match(/(\d{3,4}(?:\.\d+)?)\s*hPa/i);

  // Resolve affected Indian states from canonical registry
  const lower = combined.toLowerCase();
  const matchedRegions = ALL_36_INDIA_REGIONS.filter(
    (r) => lower.includes(r.name.toLowerCase()) || r.aliases.some((a) => lower.includes(a))
  );
  const affectedStates = matchedRegions.map((r) => r.name);

  // If coordinates weren't explicitly stated in RSS snippet, anchor to first matched state's representative point (and note approximate)
  const hasExactCoords = latitude !== null && longitude !== null;
  if (!hasExactCoords && matchedRegions.length > 0) {
    latitude = matchedRegions[0].lat;
    longitude = matchedRegions[0].lng;
  }
  if (latitude === null || longitude === null) {
    latitude = 16.5;
    longitude = 85.5;
  }

  // Determine basin
  let basin = 'North Indian Ocean';
  if (/bay of bengal/i.test(combined)) basin = 'Bay of Bengal';
  else if (/arabian sea/i.test(combined)) basin = 'Arabian Sea';
  else if (/(coastal odisha|interior odisha|over .*odisha|over .*andhra|over .*bengal|inland)/i.test(combined)) {
    basin = 'Coastal / Inland India';
  }

  // Determine threat levels conservatively from severity & classification
  const isRed = /(red alert|red warning|extremely heavy|severe cyclonic|very severe|extremely severe|super cyclonic)/i.test(lower);
  const isOrange = /(orange alert|orange warning|deep depression|cyclonic storm|very heavy)/i.test(lower);
  const threat: ThreatLevel = isRed ? 'RED' : isOrange ? 'ORANGE' : 'YELLOW';

  const isWeakened = /(weakened into|remnant|dissipated)/i.test(lower);
  const status: 'ACTIVE' | 'WEAKENED' | 'DISSIPATED' = /dissipated|less marked/i.test(lower)
    ? 'DISSIPATED'
    : isWeakened
    ? 'WEAKENED'
    : 'ACTIVE';

  const locationSummaryMatch = combined.match(/(?:over|near|centred\s+(?:over|near)|centered\s+(?:over|near))\s+([^.,;]{5,80})/i);
  const currentLocation = locationSummaryMatch
    ? `${locationSummaryMatch[1].trim()}${hasExactCoords ? ` (${latitude.toFixed(1)}°N, ${longitude.toFixed(1)}°E)` : ''}`
    : hasExactCoords
    ? `${latitude.toFixed(1)}°N, ${longitude.toFixed(1)}°E`
    : affectedStates.length > 0
    ? `Near ${affectedStates[0]} (Approximate bulletin sector)`
    : 'North Indian Ocean';

  const idSlug = (meta.id || systemName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

  return {
    id: idSlug || `imd-sys-${Date.now()}`,
    name: systemName,
    classification,
    basin,
    source: meta.source || 'IMD / NDMA SACHET CAP Feed',
    sourceUrl: meta.sourceUrl || 'https://rsmcnewdelhi.imd.gov.in/',
    latitude,
    longitude,
    pressure: pressureMatch ? `${pressureMatch[1]} hPa` : 'Unavailable in feed',
    maxSustainedWind: windMatch ? windMatch[1].replace(/kmph/i, 'km/h') : 'Refer to official IMD bulletin',
    windGust: gustMatch ? gustMatch[1].replace(/kmph/i, 'km/h') : 'Unavailable in feed',
    movementDirection: moveDirMatch ? moveDirMatch[1] : 'Unavailable in feed',
    movementSpeed: moveSpeedMatch ? `${moveSpeedMatch[1]} km/h` : 'Unavailable in feed',
    currentLocation,
    forecastTrack: [], // Strictly empty unless official forecast coordinates are explicitly parsed
    historicalTrack: [],
    expectedLandfall: /over .*odisha|inland|remnant/i.test(lower)
      ? 'System currently inland / weakened — refer to latest IMD bulletin'
      : 'Not specified in CAP summary (see RSMC New Delhi)',
    expectedLandfallWindow: 'See official IMD RSMC bulletin',
    issuedAt,
    updatedAt: issuedAt,
    nextBulletinAt: 'Next scheduled IMD synoptic cycle',
    status,
    affectedStates,
    affectedDistricts: [],
    rainfallThreat: threat,
    windThreat: threat,
    stormSurgeThreat: basin === 'Coastal / Inland India' ? 'NOT_AVAILABLE' : isRed ? 'ORANGE' : 'YELLOW',
    thunderstormThreat: threat,
    coastalConditionsThreat: threat,
    sourceStatus: 'LIVE',
    fetchedAt,
    advisoryText: text.slice(0, 600),
  };
}

interface ParsedCapRssItem {
  title: string;
  description: string;
  link: string;
  pubDate: string;
  sourceName: string;
}

function parseRssItems(xml: string, sourceName: string): ParsedCapRssItem[] {
  if (!xml || !xml.includes('<item')) return [];
  const items: ParsedCapRssItem[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;

  const getTag = (block: string, tag: string) => {
    const match = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return match ? decodeXmlText(match[1]) : '';
  };

  while ((m = itemRegex.exec(xml)) !== null) {
    const block = m[1];
    const title = getTag(block, 'title');
    if (!title) continue;
    items.push({
      title,
      description: getTag(block, 'description') || title,
      link: getTag(block, 'link') || 'https://sachet.ndma.gov.in/',
      pubDate: getTag(block, 'pubDate') || '',
      sourceName,
    });
  }
  return items;
}

const WARNING_LEVEL_RANK: Record<WarningLevel, number> = {
  RED: 4,
  ORANGE: 3,
  YELLOW: 2,
  WATCH: 1,
  NO_WARNING: 0,
  UNKNOWN: -1,
};

function deriveRegionalWarningsFromCapItems(
  items: ParsedCapRssItem[],
  fetchTimestamp: string
): RegionalWarningStatus[] {
  const byRegion = new Map<
    string,
    { level: WarningLevel; hazards: Set<string>; warnings: any[]; latestTime: string }
  >();

  for (const item of items) {
    const combined = `${item.title} ${item.description}`;
    const lower = combined.toLowerCase();

    let level: WarningLevel = 'YELLOW';
    if (/(red\s*(alert|warning)|extreme|severe cyclonic|super cyclonic)/i.test(lower)) {
      level = 'RED';
    } else if (/(orange\s*(alert|warning)|deep depression|cyclone warning|very heavy)/i.test(lower)) {
      level = 'ORANGE';
    } else if (/(watch|advisory|yellow)/i.test(lower)) {
      level = 'YELLOW';
    }

    const hazardLabel = /cyclone|depression/i.test(lower)
      ? 'Cyclonic Disturbance'
      : /thunderstorm|lightning/i.test(lower)
      ? 'Thunderstorm & Lightning'
      : /rain|flood/i.test(lower)
      ? 'Heavy Rainfall'
      : /wind|squall|gale/i.test(lower)
      ? 'Strong Winds'
      : /heat/i.test(lower)
      ? 'Heatwave'
      : 'Weather Advisory';

    for (const region of ALL_36_INDIA_REGIONS) {
      const matched =
        lower.includes(region.name.toLowerCase()) ||
        region.aliases.some((a) => a.length > 3 && lower.includes(a));
      if (!matched) continue;

      const entry = byRegion.get(region.code) || {
        level: 'NO_WARNING',
        hazards: new Set<string>(),
        warnings: [],
        latestTime: fetchTimestamp,
      };
      if (WARNING_LEVEL_RANK[level] > WARNING_LEVEL_RANK[entry.level]) {
        entry.level = level;
      }
      entry.hazards.add(hazardLabel);
      entry.warnings.push({
        title: item.title,
        source: item.sourceName,
        issuedAt: item.pubDate || fetchTimestamp,
        link: item.link,
      });
      if (item.pubDate) entry.latestTime = item.pubDate;
      byRegion.set(region.code, entry);
    }
  }

  return ALL_36_INDIA_REGIONS.map((region) => {
    const match = byRegion.get(region.code);
    if (!match || match.warnings.length === 0) {
      return {
        regionCode: region.code,
        regionName: region.name,
        regionType: region.type,
        warningLevel: 'NO_WARNING' as WarningLevel,
        hazards: [],
        affectedDistricts: [],
        sourceWarnings: [],
        validFrom: fetchTimestamp,
        validUntil: 'Routine Synoptic Surveillance',
        lastUpdated: fetchTimestamp,
        status: 'NO_ACTIVE_WARNING' as RegionalWarningState,
      };
    }

    return {
      regionCode: region.code,
      regionName: region.name,
      regionType: region.type,
      warningLevel: match.level,
      hazards: Array.from(match.hazards),
      affectedDistricts: [],
      sourceWarnings: match.warnings.slice(0, 5),
      validFrom: match.latestTime,
      validUntil: 'Active per official CAP bulletin',
      lastUpdated: fetchTimestamp,
      status: 'ACTIVE_WARNING' as RegionalWarningState,
    };
  });
}

export interface RssValidationOptions {
  contentType?: string | null;
  maxAgeHours?: number;
  nowMs?: number;
  provider?: 'SACHET' | 'IMD_CAP' | 'GENERIC';
}

export interface RssValidationResult {
  valid: boolean;
  fresh: boolean;
  status: 'LIVE' | 'EMPTY' | 'STALE' | 'UNAVAILABLE';
  latestTimestamp: string | null;
  newestItemAt: string | null;
  channelPubDate: string | null;
  itemCount: number;
  ageHours: number | null;
  freshnessLimitHours: number;
  isHtml?: boolean;
  error: string | null;
}

export interface UpstreamFetchResult {
  ok: boolean;
  status: number;
  body: string;
  latencyMs: number | null;
  error: string | null;
  contentType: string | null;
  finalUrl?: string | null;
  etag?: string | null;
  lastModified?: string | null;
  bodyPrefix?: string | null;
  notModified?: boolean;
  retryCount?: number;
  retryAfterMs?: number | null;
  cooldownUntilMs?: number | null;
  errorCode?: string | null;
}

export interface UpstreamBinaryFetchResult {
  ok: boolean;
  status: number;
  data: Uint8Array | null;
  latencyMs: number | null;
  error: string | null;
  contentType: string | null;
  finalUrl?: string | null;
}

export interface ParsedImdArchiveCandidate {
  title: string;
  documentUrl: string;
  issuedAt: string;
  bulletinType: 'NATIONAL' | 'RSMC' | 'TROPICAL_OUTLOOK';
}

export interface ImdArchiveEvaluation {
  record: OfficialBulletinRecord | null;
  health: CycloneProviderHealth;
  system: WeatherSystemEvent | null;
  verifiedNoActiveCyclone: boolean;
}

const DEFAULT_RSS_MAX_AGE_HOURS = 24;
const FUTURE_CLOCK_SKEW_MS = 60 * 60 * 1000;
const MAX_PDF_BYTES = 5 * 1024 * 1024;
const ARCHIVE_TIMEOUT_MS = 15000;
const ARCHIVE_CACHE_TTL_MS = 30 * 60 * 1000; // 30m — official IMD archive bulletins update infrequently
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 10 * 60 * 1000; // 10m fallback when upstream sends 429 without Retry-After
const MAX_RATE_LIMIT_COOLDOWN_MS = 60 * 60 * 1000; // 60m hard cap
const RATE_LIMIT_JITTER_MAX_MS = 30 * 1000; // up to 30s bounded jitter when no explicit Retry-After header

export function parseUpstreamRetryAfterMs(
  headerValue: string | null | undefined,
  consecutive429s = 1,
  nowMs = Date.now(),
  jitterMs = 0
): number {
  const exponent = Math.max(0, Math.min(4, consecutive429s - 1));
  const fallbackMs = Math.min(
    MAX_RATE_LIMIT_COOLDOWN_MS,
    DEFAULT_RATE_LIMIT_COOLDOWN_MS * Math.pow(2, exponent) + Math.max(0, Math.min(RATE_LIMIT_JITTER_MAX_MS, jitterMs))
  );

  if (!headerValue || !headerValue.trim()) {
    return fallbackMs;
  }

  const trimmed = headerValue.trim();
  const numericSeconds = Number(trimmed);
  if (Number.isFinite(numericSeconds) && numericSeconds > 0) {
    // Honor a valid provider Retry-After (never shorten it below requested seconds, capped at 60m)
    return Math.min(MAX_RATE_LIMIT_COOLDOWN_MS, Math.round(numericSeconds * 1000));
  }

  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const deltaMs = dateMs - nowMs;
    if (deltaMs > 0) {
      return Math.min(MAX_RATE_LIMIT_COOLDOWN_MS, Math.round(deltaMs));
    }
  }

  return fallbackMs;
}

interface SourceCooldownEntry {
  cooldownUntilMs: number;
  consecutive429s: number;
  lastLoggedAtMs: number;
  lastHttpStatus: number;
  retryAfterMs: number;
}
const CAP_XML_FETCH_LIMIT = 3;
const CAP_XML_TIMEOUT_MS = 5000;
export const SACHET_NOT_CONFIGURED_ERROR =
  'SACHET All India subscription URL is not configured. Copy the actual Subscribe link from the official /CapFeed page.';
export const SACHET_HTML_ERROR =
  'SACHET returned HTML, not CAP XML. Verify the All India Subscribe URL and identifier.';
const SACHET_304_NO_CACHE_ERROR =
  'SACHET returned HTTP 304 without a cached validated feed body.';
const SACHET_USER_AGENT = 'MAUSAM-Atmospheric-Intelligence/1.0';
const IMD_CYCLONE_INFO_URL = 'https://mausam.imd.gov.in/responsive/cycloneinformation.php';
const ALLOWED_IMD_HOSTS = new Set(['mausam.imd.gov.in', 'rsmcnewdelhi.imd.gov.in']);
const ALLOWED_CAP_XML_HOSTS = new Set([
  'cap-sources.s3.amazonaws.com',
  'sachet.ndma.gov.in',
  'mausam.imd.gov.in',
  'rsmcnewdelhi.imd.gov.in',
]);

export function sanitizeBodyPrefix(body: string | null | undefined, maxLen = 200): string | null {
  if (!body || typeof body !== 'string') return null;
  const cleaned = body
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/([?&](?:api[_-]?key|token|key|secret|password|auth|sig|signature|access_token|identifier)=)[^&\s"'<>]+/gi, '$1[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function isAllowedCapXmlUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return ALLOWED_CAP_XML_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function validateSachetFeedUrl(rawUrl?: string | null): {
  url: string | null;
  reason: string | null;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { url: null, reason: SACHET_NOT_CONFIGURED_ERROR };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { url: null, reason: SACHET_NOT_CONFIGURED_ERROR };
  }
  if (parsed.protocol !== 'https:') {
    return { url: null, reason: SACHET_NOT_CONFIGURED_ERROR };
  }
  if (parsed.username || parsed.password) {
    return { url: null, reason: SACHET_NOT_CONFIGURED_ERROR };
  }
  if (parsed.hostname.toLowerCase() !== 'sachet.ndma.gov.in') {
    return { url: null, reason: SACHET_NOT_CONFIGURED_ERROR };
  }
  if (parsed.pathname !== '/cap_public_website/FetchXMLFile') {
    return { url: null, reason: SACHET_NOT_CONFIGURED_ERROR };
  }
  const identifier = (parsed.searchParams.get('identifier') || '').trim();
  if (
    !identifier ||
    /^X+$/i.test(identifier) ||
    /^(your[_-]?identifier|placeholder|replace[_-]?me|example|changeme)$/i.test(identifier)
  ) {
    return { url: null, reason: SACHET_NOT_CONFIGURED_ERROR };
  }
  return { url: parsed.toString(), reason: null };
}

export interface ParsedCapGeocode {
  valueName: string;
  value: string;
}

export interface ParsedCapArea {
  areaDesc: string;
  geocodes: ParsedCapGeocode[];
  polygons: string[];
}

export interface ParsedCapInfo {
  event: string;
  headline: string;
  description: string;
  severity: string;
  urgency: string;
  certainty: string;
  effective: string;
  expires: string;
  areas: ParsedCapArea[];
}

export interface ParsedCapAlert {
  identifier: string;
  sent: string;
  status: string;
  msgType: string;
  scope: string;
  references: string[];
  referencedIdentifiers: string[];
  infos: ParsedCapInfo[];
}

export interface CapAlertDocumentResult {
  valid: boolean;
  isHtml: boolean;
  documentState: FeedDocumentState;
  alertState: AlertFeedState;
  totalAlertCount: number;
  activeAlerts: ParsedCapAlert[];
  allActualAlerts: ParsedCapAlert[];
  newestSentAt: string | null;
  ageHours: number | null;
  freshnessLimitHours: number;
  error: string | null;
}

function getDirectChildText(el: cheerio.Cheerio<any>, localName: string): string {
  const target = localName.toLowerCase();
  const child = el.children().filter((_, node) => {
    const rawName = ((node as any).tagName || (node as any).name || '').toLowerCase();
    const shortName = rawName.includes(':') ? rawName.split(':').pop() || rawName : rawName;
    return shortName === target;
  }).first();
  return child.length > 0 ? decodeXmlText(child.text()) : '';
}

function getDirectChildren(el: cheerio.Cheerio<any>, localName: string): cheerio.Cheerio<any> {
  const target = localName.toLowerCase();
  return el.children().filter((_, node) => {
    const rawName = ((node as any).tagName || (node as any).name || '').toLowerCase();
    const shortName = rawName.includes(':') ? rawName.split(':').pop() || rawName : rawName;
    return shortName === target;
  });
}

function parseCapReferenceIds(referencesRaw: string): { rawTokens: string[]; ids: string[] } {
  const cleaned = referencesRaw.trim();
  if (!cleaned) return { rawTokens: [], ids: [] };
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const ids: string[] = [];
  for (const token of rawTokens) {
    const parts = token.split(',');
    const refId = (parts.length >= 2 ? parts[1] : parts[0]).trim();
    if (refId) ids.push(refId);
  }
  return { rawTokens, ids };
}

/**
 * Parses a CAP XML <alert> document (single alert or wrapper with multiple <alert> elements).
 * Enforces Actual + Public filtering (rejects Test/Exercise/Draft/non-Public),
 * deduplicates by <identifier>, and applies Update/Cancel via <references>.
 */
export function parseCapAlertDocument(
  xml: string,
  options: {
    contentType?: string | null;
    nowMs?: number;
    maxAgeHours?: number;
    previousAlerts?: ParsedCapAlert[];
  } = {}
): CapAlertDocumentResult {
  const contentType = (options.contentType || '').toLowerCase().trim();
  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const maxAgeHours =
    typeof options.maxAgeHours === 'number' && Number.isFinite(options.maxAgeHours) && options.maxAgeHours > 0
      ? options.maxAgeHours
      : DEFAULT_RSS_MAX_AGE_HOURS;

  const fail = (
    documentState: FeedDocumentState,
    error: string,
    isHtml = false
  ): CapAlertDocumentResult => ({
    valid: false,
    isHtml,
    documentState,
    alertState: 'UNAVAILABLE',
    totalAlertCount: 0,
    activeAlerts: [],
    allActualAlerts: [],
    newestSentAt: null,
    ageHours: null,
    freshnessLimitHours: maxAgeHours,
    error,
  });

  if (!xml || !xml.trim()) {
    return fail('MALFORMED', 'SACHET CAP feed returned an empty response body.');
  }

  const trimmed = xml.trim();
  const lower = trimmed.toLowerCase();
  const hasAlertTag = /<(?:[a-z0-9_-]+:)?alert\b/i.test(trimmed);
  const looksLikeHtmlContentType = contentType.includes('text/html');
  const looksLikeHtmlBody =
    (lower.startsWith('<!doctype html') || lower.startsWith('<html') || lower.includes('<body')) &&
    !hasAlertTag;

  if ((looksLikeHtmlContentType && !hasAlertTag) || looksLikeHtmlBody) {
    return fail('HTML', SACHET_HTML_ERROR, true);
  }

  if (!hasAlertTag) {
    return fail('MALFORMED', 'SACHET response is missing a CAP <alert> element.');
  }

  const openAlerts = (trimmed.match(/<(?:[a-z0-9_-]+:)?alert\b[^>]*>/gi) || []).length;
  const closeAlerts = (trimmed.match(/<\/(?:[a-z0-9_-]+:)?alert\s*>/gi) || []).length;
  if (openAlerts !== closeAlerts) {
    return fail('MALFORMED', 'Malformed CAP XML document (unbalanced <alert> elements).');
  }

  const $ = cheerio.load(trimmed, { xmlMode: true });
  const alertNodes = $('*').filter((_, node) => {
    const rawName = ((node as any).tagName || (node as any).name || '').toLowerCase();
    const shortName = rawName.includes(':') ? rawName.split(':').pop() || rawName : rawName;
    return shortName === 'alert';
  });

  if (alertNodes.length === 0) {
    return fail('MALFORMED', 'CAP XML document contained no parseable <alert> nodes.');
  }

  const activeMap = new Map<string, ParsedCapAlert>();
  for (const prev of options.previousAlerts || []) {
    if (prev.identifier) activeMap.set(prev.identifier, prev);
  }

  const actualAlerts: ParsedCapAlert[] = [];
  let newestMs: number | null = null;
  let newestSentAt: string | null = null;
  let sawFuture = false;

  alertNodes.each((_, node) => {
    const alertEl = $(node);
    const identifier = getDirectChildText(alertEl, 'identifier');
    const sentRaw = getDirectChildText(alertEl, 'sent');
    const status = getDirectChildText(alertEl, 'status');
    const msgType = getDirectChildText(alertEl, 'msgType') || 'Alert';
    const scope = getDirectChildText(alertEl, 'scope');
    const referencesRaw = getDirectChildText(alertEl, 'references');

    // Accept only actual public alerts; strictly exclude Test, Exercise, Draft, System, Restricted, Private.
    if (status.toLowerCase() !== 'actual') return;
    if (scope.toLowerCase() !== 'public') return;
    if (!identifier) return;

    const sentMs = sentRaw ? Date.parse(sentRaw) : NaN;
    if (Number.isNaN(sentMs)) return;
    if (sentMs > nowMs + FUTURE_CLOCK_SKEW_MS) {
      sawFuture = true;
      return;
    }
    const sentIso = new Date(sentMs).toISOString();
    const { rawTokens, ids: referencedIdentifiers } = parseCapReferenceIds(referencesRaw);

    const infos: ParsedCapInfo[] = [];
    getDirectChildren(alertEl, 'info').each((__, infoNode) => {
      const infoEl = $(infoNode);
      const areas: ParsedCapArea[] = [];
      getDirectChildren(infoEl, 'area').each((___, areaNode) => {
        const areaEl = $(areaNode);
        const geocodes: ParsedCapGeocode[] = [];
        getDirectChildren(areaEl, 'geocode').each((____, geoNode) => {
          const geoEl = $(geoNode);
          const valueName = getDirectChildText(geoEl, 'valueName');
          const value = getDirectChildText(geoEl, 'value');
          if (valueName || value) geocodes.push({ valueName, value });
        });
        const polygons: string[] = [];
        getDirectChildren(areaEl, 'polygon').each((____, polyNode) => {
          const poly = decodeXmlText($(polyNode).text());
          if (poly) polygons.push(poly);
        });
        areas.push({
          areaDesc: getDirectChildText(areaEl, 'areaDesc'),
          geocodes,
          polygons,
        });
      });

      infos.push({
        event: getDirectChildText(infoEl, 'event'),
        headline: getDirectChildText(infoEl, 'headline'),
        description: getDirectChildText(infoEl, 'description'),
        severity: getDirectChildText(infoEl, 'severity'),
        urgency: getDirectChildText(infoEl, 'urgency'),
        certainty: getDirectChildText(infoEl, 'certainty'),
        effective: getDirectChildText(infoEl, 'effective'),
        expires: getDirectChildText(infoEl, 'expires'),
        areas,
      });
    });

    const parsed: ParsedCapAlert = {
      identifier,
      sent: sentIso,
      status,
      msgType,
      scope,
      references: rawTokens,
      referencedIdentifiers,
      infos,
    };

    actualAlerts.push(parsed);
    if (newestMs === null || sentMs > newestMs) {
      newestMs = sentMs;
      newestSentAt = sentIso;
    }

    const msgTypeLower = msgType.toLowerCase();
    if (msgTypeLower === 'cancel') {
      for (const refId of referencedIdentifiers) {
        activeMap.delete(refId);
      }
      activeMap.delete(identifier);
    } else if (msgTypeLower === 'update') {
      for (const refId of referencedIdentifiers) {
        activeMap.delete(refId);
      }
      activeMap.set(identifier, parsed);
    } else {
      activeMap.set(identifier, parsed);
    }
  });

  if (actualAlerts.length === 0) {
    if (sawFuture) {
      return fail('MALFORMED', 'CAP <sent> timestamp is in the future and was rejected as invalid.');
    }
    return {
      valid: true,
      isHtml: false,
      documentState: 'EMPTY',
      alertState: 'EMPTY',
      totalAlertCount: 0,
      activeAlerts: Array.from(activeMap.values()),
      allActualAlerts: [],
      newestSentAt: null,
      ageHours: null,
      freshnessLimitHours: maxAgeHours,
      error: null,
    };
  }

  const ageHours =
    newestMs !== null
      ? Math.max(0, Number(((nowMs - newestMs) / (1000 * 60 * 60)).toFixed(1)))
      : null;
  const isFresh = ageHours !== null && ageHours <= maxAgeHours;

  return {
    valid: true,
    isHtml: false,
    documentState: isFresh ? 'VALID' : 'STALE',
    alertState: isFresh ? 'LIVE' : 'STALE',
    totalAlertCount: actualAlerts.length,
    activeAlerts: Array.from(activeMap.values()),
    allActualAlerts: actualAlerts,
    newestSentAt,
    ageHours,
    freshnessLimitHours: maxAgeHours,
    error: isFresh
      ? null
      : `Newest CAP <sent> timestamp is stale (${Math.round(ageHours ?? 0)}h old; max ${maxAgeHours}h).`,
  };
}

export function extractCapSentTimestamp(capXml: string, nowMs = Date.now()): string | null {
  if (!capXml || !capXml.trim()) return null;
  const match = capXml.match(/<(?:[a-z0-9_-]+:)?sent\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?sent>/i);
  if (!match) return null;
  const raw = decodeXmlText(match[1]);
  if (!raw) return null;
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return null;
  if (parsed > nowMs + FUTURE_CLOCK_SKEW_MS) return null;
  return new Date(parsed).toISOString();
}

export function sanitizeUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.username = '';
    parsed.password = '';
    parsed.hash = '';
    const sensitiveParams = /^(?:api[_-]?key|token|key|secret|password|auth|sig|signature|access_token|identifier)$/i;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (sensitiveParams.test(key)) {
        parsed.searchParams.set(key, '[redacted]');
      }
    }
    return parsed.toString();
  } catch {
    return trimmed
      .replace(/([?&](?:api[_-]?key|token|key|secret|password|auth|sig|signature|access_token|identifier)=)[^&\s#]+/gi, '$1[redacted]')
      .replace(/#.*$/, '');
  }
}

export function isAllowedOfficialImdUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_IMD_HOSTS.has(host);
  } catch {
    return false;
  }
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

/**
 * Normalizes official IMD / IST archive timestamps while rejecting malformed,
 * ambiguous, or future-dated timestamps (beyond small clock-skew allowance).
 */
export function normalizeOfficialIstDate(
  raw: string,
  nowMs = Date.now()
): { iso: string | null; rejectedReason?: string } {
  const cleaned = (raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { iso: null, rejectedReason: 'Missing bulletin issue timestamp.' };
  }

  let parsedMs: number | null = null;

  // 1. ISO-8601 with explicit timezone or date-only
  const isoMatch = cleaned.match(
    /\b(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2}|\s*IST|\s*UTC|\s*GMT)?)?\b/i
  );
  if (isoMatch) {
    const [, y, m, d, hh, mm, ss, tzRaw] = isoMatch;
    const tz = (tzRaw || '').trim().toUpperCase();
    if (hh && mm) {
      const timePart = `${hh}:${mm}:${ss || '00'}`;
      if (tz === 'Z' || tz === 'UTC' || tz === 'GMT') {
        parsedMs = Date.parse(`${y}-${m}-${d}T${timePart}Z`);
      } else if (tz === 'IST') {
        parsedMs = Date.parse(`${y}-${m}-${d}T${timePart}+05:30`);
      } else if (/^[+-]\d{2}:?\d{2}$/.test(tz)) {
        const normTz = tz.includes(':') ? tz : `${tz.slice(0, 3)}:${tz.slice(3)}`;
        parsedMs = Date.parse(`${y}-${m}-${d}T${timePart}${normTz}`);
      } else {
        // Explicit IMD archive timestamps without tz default to IST (+05:30)
        parsedMs = Date.parse(`${y}-${m}-${d}T${timePart}+05:30`);
      }
    } else {
      parsedMs = Date.parse(`${y}-${m}-${d}T00:00:00+05:30`);
    }
  }

  // 2. DD-MM-YYYY or DD/MM/YYYY with optional HH:MM / HHMM and IST/UTC/GMT
  if (parsedMs === null || Number.isNaN(parsedMs)) {
    const dmyMatch = cleaned.match(
      /\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(?:at\s+)?(\d{1,2}):?(\d{2})\s*(?:hrs?|hours?)?\s*(IST|UTC|GMT)?)?/i
    );
    if (dmyMatch) {
      const day = Number(dmyMatch[1]);
      const month = Number(dmyMatch[2]);
      const year = Number(dmyMatch[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
        const hh = dmyMatch[4] ? Number(dmyMatch[4]) : 0;
        const mm = dmyMatch[5] ? Number(dmyMatch[5]) : 0;
        const tz = (dmyMatch[6] || 'IST').toUpperCase();
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
          const pad = (n: number) => String(n).padStart(2, '0');
          const offset = tz === 'UTC' || tz === 'GMT' ? 'Z' : '+05:30';
          const candidate = Date.parse(`${year}-${pad(month)}-${pad(day)}T${pad(hh)}:${pad(mm)}:00${offset}`);
          const check = new Date(candidate + (offset === '+05:30' ? 5.5 * 3600 * 1000 : 0));
          if (!Number.isNaN(candidate) && check.getUTCDate() === day && check.getUTCMonth() === month - 1) {
            parsedMs = candidate;
          }
        }
      }
    }
  }

  // 3. DD Mon YYYY (e.g. "26 Dec 2026 08:30 IST" or "26th December 2026")
  if (parsedMs === null || Number.isNaN(parsedMs)) {
    const textMatch = cleaned.match(
      /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})(?:\s+(?:at\s+)?(\d{1,2}):?(\d{2})\s*(?:hrs?|hours?)?\s*(IST|UTC|GMT)?)?/i
    );
    if (textMatch) {
      const day = Number(textMatch[1]);
      const monthIdx = MONTH_INDEX[textMatch[2].toLowerCase()];
      const year = Number(textMatch[3]);
      if (monthIdx !== undefined && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
        const hh = textMatch[4] ? Number(textMatch[4]) : 0;
        const mm = textMatch[5] ? Number(textMatch[5]) : 0;
        const tz = (textMatch[6] || 'IST').toUpperCase();
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
          const pad = (n: number) => String(n).padStart(2, '0');
          const offset = tz === 'UTC' || tz === 'GMT' ? 'Z' : '+05:30';
          const candidate = Date.parse(`${year}-${pad(monthIdx + 1)}-${pad(day)}T${pad(hh)}:${pad(mm)}:00${offset}`);
          if (!Number.isNaN(candidate)) {
            parsedMs = candidate;
          }
        }
      }
    }
  }

  if (parsedMs === null || Number.isNaN(parsedMs)) {
    return { iso: null, rejectedReason: `Malformed or ambiguous bulletin timestamp: "${cleaned.slice(0, 60)}".` };
  }

  if (parsedMs > nowMs + FUTURE_CLOCK_SKEW_MS) {
    return {
      iso: null,
      rejectedReason: `Future-dated bulletin timestamp rejected (${new Date(parsedMs).toISOString()}).`,
    };
  }

  return { iso: new Date(parsedMs).toISOString() };
}

function classifyBulletinType(label: string): 'NATIONAL' | 'RSMC' | 'TROPICAL_OUTLOOK' {
  const lower = label.toLowerCase();
  if (lower.includes('outlook') || lower.includes('two')) return 'TROPICAL_OUTLOOK';
  if (lower.includes('rsmc') || lower.includes('advisory')) return 'RSMC';
  return 'NATIONAL';
}

/**
 * Parses IMD cyclone bulletin archive HTML using cheerio (real DOM parser).
 * Enforces HTTPS allowlist for official IMD hosts to prevent SSRF.
 */
export function parseImdArchiveHtml(
  html: string,
  baseUrl = 'https://mausam.imd.gov.in/',
  nowMs = Date.now()
): { candidate: ParsedImdArchiveCandidate | null; rejectedReason?: string } {
  if (!html || !html.trim()) {
    return { candidate: null, rejectedReason: 'IMD bulletin archive returned an empty response.' };
  }

  const $ = cheerio.load(html);
  const candidates: Array<ParsedImdArchiveCandidate & { ms: number }> = [];
  let lastDateRejection: string | undefined;

  const inspectRow = (rowText: string, anchor: cheerio.Cheerio<any>) => {
    const href = anchor.attr('href')?.trim();
    if (!href) return;
    let resolvedUrl = '';
    try {
      resolvedUrl = new URL(href, baseUrl).toString();
    } catch {
      return;
    }

    const isPdf = /\.pdf(?:$|[?#])/i.test(resolvedUrl) || /download|bulletin|archive/i.test(resolvedUrl);
    if (!isPdf) return;
    if (!isAllowedOfficialImdUrl(resolvedUrl)) return;

    const title = (anchor.text().replace(/\s+/g, ' ').trim() || rowText.replace(/\s+/g, ' ').trim()).slice(0, 180);
    if (!title) return;

    const dateRes = normalizeOfficialIstDate(rowText, nowMs);
    if (!dateRes.iso) {
      if (dateRes.rejectedReason) lastDateRejection = dateRes.rejectedReason;
      return;
    }

    candidates.push({
      title,
      documentUrl: sanitizeUrl(resolvedUrl),
      issuedAt: dateRes.iso,
      bulletinType: classifyBulletinType(`${title} ${rowText}`),
      ms: Date.parse(dateRes.iso),
    });
  };

  $('table tr').each((_, tr) => {
    const row = $(tr);
    const rowText = row.text().replace(/\s+/g, ' ').trim();
    row.find('a[href]').each((__, a) => {
      inspectRow(rowText, $(a));
    });
  });

  // Fallback for non-table archive layouts listing PDF links inside list/article containers
  if (candidates.length === 0) {
    $('li a[href], article a[href], .archive a[href], .bulletin a[href]').each((_, a) => {
      const anchor = $(a);
      const containerText = anchor.parent().text().replace(/\s+/g, ' ').trim();
      inspectRow(containerText, anchor);
    });
  }

  if (candidates.length === 0) {
    return {
      candidate: null,
      rejectedReason:
        lastDateRejection ||
        'IMD bulletin archive contained no valid dated official PDF bulletin links.',
    };
  }

  candidates.sort((a, b) => b.ms - a.ms);
  const newest = candidates[0];
  return {
    candidate: {
      title: newest.title,
      documentUrl: newest.documentUrl,
      issuedAt: newest.issuedAt,
      bulletinType: newest.bulletinType,
    },
  };
}

/**
 * Parses IMD Cyclone Information page (https://mausam.imd.gov.in/responsive/cycloneinformation.php)
 * to resolve the latest official Tropical Weather Outlook / National Bulletin link OR
 * an inline dated outlook block with explicit issue timestamp.
 * Strictly ignores bare homepage chrome and enforces official HTTPS IMD host allowlist.
 */
export function parseImdCycloneInformationHtml(
  html: string,
  baseUrl = 'https://mausam.imd.gov.in/responsive/cycloneinformation.php',
  nowMs = Date.now()
): {
  candidate: ParsedImdArchiveCandidate | null;
  inlineText: string | null;
  inlineIssuedAt: string | null;
  rejectedReason?: string;
} {
  if (!html || !html.trim()) {
    return {
      candidate: null,
      inlineText: null,
      inlineIssuedAt: null,
      rejectedReason: 'IMD cyclone information page returned an empty response.',
    };
  }

  const $ = cheerio.load(html);
  const candidates: Array<ParsedImdArchiveCandidate & { ms: number; priority: number }> = [];
  let lastDateRejection: string | undefined;

  $('a[href]').each((_, a) => {
    const anchor = $(a);
    const href = anchor.attr('href')?.trim();
    if (!href || /^(?:#|javascript:|mailto:)/i.test(href)) return;

    let resolvedUrl = '';
    try {
      resolvedUrl = new URL(href, baseUrl).toString();
    } catch {
      return;
    }
    if (!isAllowedOfficialImdUrl(resolvedUrl)) return;

    const anchorText = anchor.text().replace(/\s+/g, ' ').trim();
    const rowText = (
      anchor.closest('tr, li, article, .bulletin, .card, p, div').text() || anchorText
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 400);
    const combined = `${anchorText} ${rowText} ${resolvedUrl}`;
    const isBulletinLink =
      /\.(?:pdf|xml|txt)(?:$|[?#])/i.test(resolvedUrl) ||
      /(tropical\s*weather\s*outlook|national\s*bulletin|cyclone\s*(?:warning|bulletin|update)|rsmc\s*bulletin)/i.test(
        combined
      );
    if (!isBulletinLink) return;
    // Skip links pointing back to the index page itself
    if (/cycloneinformation\.php(?:$|[?#])/i.test(resolvedUrl)) return;

    const title = (anchorText || rowText).slice(0, 180);
    if (!title) return;

    const dateRes = normalizeOfficialIstDate(`${anchorText} ${rowText}`, nowMs);
    if (!dateRes.iso) {
      if (dateRes.rejectedReason) lastDateRejection = dateRes.rejectedReason;
      return;
    }

    const priority = /tropical\s*weather\s*outlook|national\s*bulletin/i.test(combined) ? 2 : 1;
    candidates.push({
      title,
      documentUrl: sanitizeUrl(resolvedUrl),
      issuedAt: dateRes.iso,
      bulletinType: classifyBulletinType(combined),
      ms: Date.parse(dateRes.iso),
      priority,
    });
  });

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.ms - a.ms || b.priority - a.priority);
    const newest = candidates[0];
    return {
      candidate: {
        title: newest.title,
        documentUrl: newest.documentUrl,
        issuedAt: newest.issuedAt,
        bulletinType: newest.bulletinType,
      },
      inlineText: null,
      inlineIssuedAt: null,
    };
  }

  // Fallback: inspect explicit dated outlook/bulletin blocks embedded directly in the page.
  let bestInline: { text: string; issuedAt: string; ms: number } | null = null;
  $('article, main, section, .bulletin, .outlook, .content, #bulletin, td, p, div').each((_, el) => {
    const node = $(el);
    if (node.children('article, main, section, table, div').length > 2) return;
    const text = node.text().replace(/\s+/g, ' ').trim();
    if (text.length < 40 || text.length > 4000) return;
    const hasOutlookContext =
      /\b(tropical weather outlook|national bulletin|rsmc new delhi|cyclone bulletin)\b/i.test(text) &&
      /\b(no cyclonic circulation|no cyclonic disturbance|no active cyclone|no storm warning|no tropical cyclone|cyclonic storm|deep depression|depression|low pressure area)\b/i.test(
        text
      );
    if (!hasOutlookContext) return;

    const dateRes = normalizeOfficialIstDate(text, nowMs);
    if (!dateRes.iso) {
      if (dateRes.rejectedReason) lastDateRejection = dateRes.rejectedReason;
      return;
    }
    const ms = Date.parse(dateRes.iso);
    if (!bestInline || ms > bestInline.ms) {
      bestInline = { text, issuedAt: dateRes.iso, ms };
    }
  });

  if (bestInline) {
    const found = bestInline as { text: string; issuedAt: string; ms: number };
    return {
      candidate: null,
      inlineText: found.text,
      inlineIssuedAt: found.issuedAt,
    };
  }

  return {
    candidate: null,
    inlineText: null,
    inlineIssuedAt: null,
    rejectedReason:
      lastDateRejection ||
      'IMD cyclone information page reachable, but no current dated official outlook or bulletin was verified.',
  };
}

export function isValidPdfBuffer(buffer: Uint8Array | null, contentType: string | null): boolean {
  if (!buffer || buffer.byteLength < 8) return false;
  const header = Buffer.from(buffer.subarray(0, 8)).toString('ascii');
  const hasPdfMagic = header.startsWith('%PDF-');
  const lowerCt = (contentType || '').toLowerCase();
  if (lowerCt.includes('text/html') && !hasPdfMagic) return false;
  if (!hasPdfMagic) return false;
  return true;
}

export async function extractPdfTextFromBuffer(buffer: Uint8Array): Promise<string> {
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: buffer.slice() });
  try {
    const result = await parser.getText();
    return (result?.text || '').replace(/\s+/g, ' ').trim();
  } finally {
    try {
      await parser.destroy();
    } catch {
      // Best-effort parser cleanup.
    }
  }
}

/**
 * Evaluates extracted PDF text for coherent official cyclone bulletin structure.
 * Never invents active cyclones or "no active cyclone" states from garbled or non-bulletin PDFs.
 */
export function evaluateBulletinText(
  text: string,
  meta: {
    title: string;
    issuedAt: string;
    documentUrl: string;
    fetchedAt: string;
    bulletinType?: 'NATIONAL' | 'RSMC' | 'TROPICAL_OUTLOOK';
  }
): {
  valid: boolean;
  verifiedNoActiveCyclone: boolean;
  record: OfficialBulletinRecord | null;
  system: WeatherSystemEvent | null;
  error: string | null;
} {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 25) {
    return {
      valid: false,
      verifiedNoActiveCyclone: false,
      record: null,
      system: null,
      error: 'Bulletin PDF contained insufficient readable text.',
    };
  }

  // Reject garbled / binary text
  const replacementCount = (cleaned.match(/\uFFFD/g) || []).length;
  if (replacementCount > Math.max(5, cleaned.length * 0.05)) {
    return {
      valid: false,
      verifiedNoActiveCyclone: false,
      record: null,
      system: null,
      error: 'Bulletin PDF text appears garbled or unreadable.',
    };
  }

  const hasBulletinStructure =
    /\b(bulletin|tropical weather outlook|rsmc|india meteorological department|imd|bay of bengal|arabian sea|north indian ocean|cyclonic storm|cyclone|deep depression|depression|low pressure area|sea area)\b/i.test(
      cleaned
    );

  if (!hasBulletinStructure) {
    return {
      valid: false,
      verifiedNoActiveCyclone: false,
      record: null,
      system: null,
      error: 'PDF does not contain coherent official cyclone bulletin or outlook structure.',
    };
  }

  const explicitNoSystem =
    /\b(no\s+active\s+(?:tropical\s+)?cyclone|no\s+cyclonic\s+disturbance|no\s+active\s+cyclonic\s+disturbance|no\s+cyclonic\s+circulation(?:\s+likely)?|no\s+storm\s+warning|no\s+significant\s+cyclonic|no\s+depression\s+(?:or|and)\s+no\s+cyclone|nil\s+cyclonic\s+disturbance|no\s+tropical\s+cyclone\s+formation|no\s+cyclonic\s+development)\b/i.test(
      cleaned
    );

  const record: OfficialBulletinRecord = {
    provider: 'IMD',
    bulletinType: meta.bulletinType || classifyBulletinType(`${meta.title} ${cleaned.slice(0, 200)}`),
    title: meta.title,
    issuedAt: meta.issuedAt,
    documentUrl: sanitizeUrl(meta.documentUrl),
    fetchedAt: meta.fetchedAt,
    extractedText: cleaned.slice(0, 4000),
  };

  if (explicitNoSystem) {
    return {
      valid: true,
      verifiedNoActiveCyclone: true,
      record,
      system: null,
      error: null,
    };
  }

  const parsedSystem = parseCycloneBulletinText(cleaned, {
    title: meta.title,
    source: 'IMD Official Bulletin Archive',
    sourceUrl: sanitizeUrl(meta.documentUrl),
    issuedAt: meta.issuedAt,
    fetchedAt: meta.fetchedAt,
  });

  if (!parsedSystem) {
    return {
      valid: false,
      verifiedNoActiveCyclone: false,
      record: null,
      system: null,
      error: 'Bulletin PDF lacked an explicit active disturbance classification or verified no-system statement.',
    };
  }

  return {
    valid: true,
    verifiedNoActiveCyclone: false,
    record,
    system: parsedSystem,
    error: null,
  };
}

export function sanitizeErrorMessage(raw: unknown, fallback = 'Upstream request failed'): string {
  let msg = '';
  if (raw instanceof Error) {
    const cause = (raw as Error & { cause?: unknown }).cause;
    const errCode = (raw as Error & { code?: unknown }).code;
    const causeCode =
      cause && typeof cause === 'object' && 'code' in cause ? String((cause as { code: unknown }).code) : '';
    const causeMsg =
      cause instanceof Error
        ? cause.message
        : cause && typeof cause === 'object' && 'message' in cause
        ? String((cause as { message: unknown }).message)
        : '';

    const parts: string[] = [];
    if (errCode) parts.push(String(errCode));
    if (causeCode && causeCode !== String(errCode || '')) parts.push(causeCode);
    if (raw.message) parts.push(raw.message);
    if (causeMsg && !raw.message?.includes(causeMsg)) parts.push(causeMsg);
    msg = parts.join(': ');
  } else if (typeof raw === 'string') {
    msg = raw;
  } else {
    msg = fallback;
  }

  // Strip stack traces, newlines, bearer tokens, and secret query parameters.
  const cleaned = msg
    .split(/\r?\n/)[0]
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/([?&](?:api[_-]?key|token|key|secret|password|auth|sig|signature|access_token)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return fallback;
  return cleaned.length > 240 ? `${cleaned.slice(0, 237)}...` : cleaned;
}

/**
 * Validates that an upstream RSS/Atom XML document is well-formed enough to parse
 * and contains a usable publication/updated timestamp within the freshness window.
 * Never marks HTML error pages, malformed XML, empty bodies, future dates, or stale feeds as LIVE.
 */
export function validateRssDocument(
  xml: string,
  options: RssValidationOptions = {}
): RssValidationResult {
  const contentType = (options.contentType || '').toLowerCase().trim();
  const maxAgeHours =
    typeof options.maxAgeHours === 'number' && Number.isFinite(options.maxAgeHours) && options.maxAgeHours > 0
      ? options.maxAgeHours
      : DEFAULT_RSS_MAX_AGE_HOURS;
  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const isSachet = options.provider === 'SACHET';

  const fail = (error: string, isHtml?: boolean): RssValidationResult => ({
    valid: false,
    fresh: false,
    status: 'UNAVAILABLE',
    latestTimestamp: null,
    newestItemAt: null,
    channelPubDate: null,
    itemCount: 0,
    ageHours: null,
    freshnessLimitHours: maxAgeHours,
    ...(isHtml !== undefined ? { isHtml } : {}),
    error,
  });

  if (!xml || !xml.trim()) {
    return fail('Feed returned an empty response body.');
  }

  const trimmed = xml.trim();
  const lower = trimmed.toLowerCase();

  const looksLikeHtmlContentType = contentType.includes('text/html');
  const looksLikeHtmlBody =
    (lower.startsWith('<!doctype html') || lower.startsWith('<html') || lower.includes('<body')) &&
    !lower.includes('<rss') &&
    !lower.includes('<feed');

  if (
    (looksLikeHtmlContentType || contentType.includes('application/json')) &&
    !lower.includes('<rss') &&
    !lower.includes('<feed')
  ) {
    return fail(
      isSachet && looksLikeHtmlContentType
        ? SACHET_HTML_ERROR
        : `Unexpected content-type (${contentType}) instead of RSS/XML.`,
      looksLikeHtmlContentType
    );
  }

  if (looksLikeHtmlBody) {
    return fail(
      isSachet ? SACHET_HTML_ERROR : 'Feed returned an HTML page instead of RSS/XML.',
      true
    );
  }

  const isRss = /<rss\b/i.test(trimmed);
  const isAtom = /<feed\b/i.test(trimmed);

  if (!isRss && !isAtom) {
    return fail('Response is missing an RSS or Atom root element.');
  }

  if (isRss && !/<\/rss\s*>/i.test(trimmed)) {
    return fail('Malformed RSS document (missing closing </rss> tag).');
  }

  if (isAtom && !/<\/feed\s*>/i.test(trimmed)) {
    return fail('Malformed Atom feed (missing closing </feed> tag).');
  }

  const openItems = (trimmed.match(/<item\b[^>]*>/gi) || []).length;
  const closeItems = (trimmed.match(/<\/item\s*>/gi) || []).length;
  if (openItems !== closeItems) {
    return fail('Malformed RSS document (unbalanced <item> elements).');
  }

  const openEntries = (trimmed.match(/<entry\b[^>]*>/gi) || []).length;
  const closeEntries = (trimmed.match(/<\/entry\s*>/gi) || []).length;
  if (openEntries !== closeEntries) {
    return fail('Malformed Atom feed (unbalanced <entry> elements).');
  }

  // Parse channel metadata separately from item-level timestamps so channel pubDate
  // never masks stale items or acts as a proxy when items exist.
  const $ = cheerio.load(trimmed, { xmlMode: true });
  const pickValidTimestamp = (candidates: string[]): { ms: number | null; iso: string | null; sawFuture: boolean } => {
    let newestMs: number | null = null;
    let newestIso: string | null = null;
    let sawFuture = false;
    for (const raw of candidates) {
      const cleaned = decodeXmlText(raw);
      if (!cleaned) continue;
      const parsed = Date.parse(cleaned);
      if (Number.isNaN(parsed)) continue;
      if (parsed > nowMs + FUTURE_CLOCK_SKEW_MS) {
        sawFuture = true;
        continue;
      }
      if (newestMs === null || parsed > newestMs) {
        newestMs = parsed;
        newestIso = new Date(parsed).toISOString();
      }
    }
    return { ms: newestMs, iso: newestIso, sawFuture };
  };

  const channelRawDates: string[] = [];
  if (isRss) {
    $('channel > pubDate, channel > lastBuildDate, channel > dc\\:date, channel > updated').each((_, el) => {
      channelRawDates.push($(el).text());
    });
  } else {
    $('feed > updated, feed > published').each((_, el) => {
      channelRawDates.push($(el).text());
    });
  }
  const channelDateInfo = pickValidTimestamp(channelRawDates);
  const channelPubDate = channelDateInfo.iso;

  const itemElements = isRss ? $('channel > item, rss > item') : $('feed > entry');
  const itemCount = itemElements.length;

  const itemRawDates: string[] = [];
  itemElements.each((_, el) => {
    const item = $(el);
    item.find('pubDate, updated, published, dc\\:date, sent, cap\\:sent').each((__, dt) => {
      itemRawDates.push($(dt).text());
    });
  });

  const itemDateInfo = pickValidTimestamp(itemRawDates);

  // When items exist, freshness MUST come strictly from item-level timestamps.
  if (itemCount > 0) {
    if (itemDateInfo.ms === null || !itemDateInfo.iso) {
      return {
        valid: false,
        fresh: false,
        status: 'UNAVAILABLE',
        latestTimestamp: null,
        newestItemAt: null,
        channelPubDate,
        itemCount,
        ageHours: null,
        freshnessLimitHours: maxAgeHours,
        error: itemDateInfo.sawFuture
          ? 'RSS/XML item timestamp is in the future and was rejected as invalid.'
          : 'RSS/XML items lack a usable item-level pubDate or CAP sent timestamp.',
      };
    }

    const ageHours = Math.max(0, Number(((nowMs - itemDateInfo.ms) / (1000 * 60 * 60)).toFixed(1)));
    if (ageHours > maxAgeHours) {
      return {
        valid: true,
        fresh: false,
        status: 'STALE',
        latestTimestamp: itemDateInfo.iso,
        newestItemAt: itemDateInfo.iso,
        channelPubDate,
        itemCount,
        ageHours,
        freshnessLimitHours: maxAgeHours,
        error: `Newest RSS item is stale (${Math.round(ageHours)}h old; max ${maxAgeHours}h).`,
      };
    }

    return {
      valid: true,
      fresh: true,
      status: 'LIVE',
      latestTimestamp: itemDateInfo.iso,
      newestItemAt: itemDateInfo.iso,
      channelPubDate,
      itemCount,
      ageHours,
      freshnessLimitHours: maxAgeHours,
      error: null,
    };
  }

  // Valid RSS/Atom XML root with zero items: treat as EMPTY (never falsely STALE due to old channel metadata).
  // Still reject explicitly future-dated channel timestamps.
  if (channelDateInfo.ms === null && channelDateInfo.sawFuture) {
    return {
      valid: false,
      fresh: false,
      status: 'UNAVAILABLE',
      latestTimestamp: null,
      newestItemAt: null,
      channelPubDate: null,
      itemCount: 0,
      ageHours: null,
      freshnessLimitHours: maxAgeHours,
      error: 'RSS/XML document timestamp is in the future and was rejected as invalid.',
    };
  }

  return {
    valid: true,
    fresh: true,
    status: 'EMPTY',
    latestTimestamp: null,
    newestItemAt: null,
    channelPubDate,
    itemCount: 0,
    ageHours: null,
    freshnessLimitHours: maxAgeHours,
    error: null,
  };
}

export function isValidFreshRssDocument(
  xml: string,
  options: RssValidationOptions = {}
): boolean {
  return validateRssDocument(xml, options).status === 'LIVE';
}

interface ConditionalFeedCache {
  etag: string | null;
  lastModified: string | null;
  body: string;
  contentType: string | null;
  finalUrl: string | null;
  items: ParsedCapRssItem[];
  format?: 'RSS' | 'CAP';
  capAlerts?: ParsedCapAlert[];
  resolvedNewestItemAt?: string | null;
  lastParsedAt: string;
}

interface ArchiveCacheEntry {
  etag: string | null;
  lastModified: string | null;
  cachedAtMs: number;
  evaluation: ImdArchiveEvaluation;
}

export class CycloneIngestionService {
  private static instance: CycloneIngestionService;

  private cachedPayload: CyclonePayload | null = null;
  private inFlightPayloadPromise: Promise<CyclonePayload> | null = null;
  private lastFetchTime = 0;
  private lastVerifiedSync: string | null = null;
  private lastSuccessfulByProvider: Record<string, string | null> = {
    imdCyclone: null,
    imdWarnings: null,
    sachet: null,
    imdArchive: null,
  };
  private rssCache: Partial<Record<'imdWarnings' | 'sachet', ConditionalFeedCache>> = {};
  private archiveCache: ArchiveCacheEntry | null = null;
  private inFlightArchivePromise: Promise<ImdArchiveEvaluation> | null = null;
  // Per-instance in-memory cooldown map keyed by upstream source (not shared across serverless instances).
  private sourceCooldowns = new Map<string, SourceCooldownEntry>();
  private lastWarningLogAtMs = 0;
  private readonly CACHE_TTL_MS = 10 * 60 * 1000; // 10m live bulletin cache TTL
  private readonly STALE_TTL_MS = 60 * 60 * 1000; // 60m retain verified cache during outages/429
  private readonly TOTAL_INGESTION_BUDGET_MS = 8500;
  private readonly PROVIDER_TIMEOUT_MS = 3500;

  private ingestionStatus: 'IDLE' | 'RUNNING' | 'COMPLETE' | 'FAILED' = 'IDLE';
  private lastIngestionDurationMs = 0;
  private lastKnownProviderHealth: CyclonePayload['providerHealth'] | null = null;
  private lastVerifiedCycloneStatus: VerificationStatus = 'UNAVAILABLE';
  private lastVerifiedAlertStatus: VerificationStatus = 'UNAVAILABLE';
  private lastAlertState: AlertFeedState = 'UNAVAILABLE';
  private lastCycloneSynopticState: CycloneSynopticState = 'UNAVAILABLE';
  private lastVerifiedNoActiveCyclone = false;
  private lastDataStatus: CycloneFeedState = 'UNAVAILABLE';

  private rsmcUrl = 'https://rsmcnewdelhi.imd.gov.in';

  private getImdCapRssUrl(): string {
    return (
      process.env.MAUSAM_IMD_CAP_RSS_URL?.trim() ||
      'https://cap-sources.s3.amazonaws.com/in-imd-en/rss.xml'
    );
  }

  public getSachetRssUrl(): string | null {
    return validateSachetFeedUrl(process.env.MAUSAM_SACHET_RSS_URL).url;
  }

  private getImdArchiveUrl(): string {
    return (
      process.env.MAUSAM_IMD_ARCHIVE_URL?.trim() ||
      'https://mausam.imd.gov.in/responsive/cyclone_bulletin_archive.php'
    );
  }

  private getImdCycloneInfoUrl(): string {
    return IMD_CYCLONE_INFO_URL;
  }

  public static getInstance(): CycloneIngestionService {
    if (!CycloneIngestionService.instance) {
      CycloneIngestionService.instance = new CycloneIngestionService();
    }
    return CycloneIngestionService.instance;
  }

  public resetCache(): void {
    this.cachedPayload = null;
    this.inFlightPayloadPromise = null;
    this.inFlightArchivePromise = null;
    this.sourceCooldowns.clear();
    this.lastWarningLogAtMs = 0;
    this.lastFetchTime = 0;
    this.lastVerifiedSync = null;
    this.rssCache = {};
    this.archiveCache = null;
    this.ingestionStatus = 'IDLE';
    this.lastIngestionDurationMs = 0;
    this.lastKnownProviderHealth = null;
    this.lastVerifiedCycloneStatus = 'UNAVAILABLE';
    this.lastVerifiedAlertStatus = 'UNAVAILABLE';
    this.lastAlertState = 'UNAVAILABLE';
    this.lastCycloneSynopticState = 'UNAVAILABLE';
    this.lastVerifiedNoActiveCyclone = false;
    this.lastDataStatus = 'UNAVAILABLE';
    this.lastSuccessfulByProvider = {
      imdCyclone: null,
      imdWarnings: null,
      sachet: null,
      imdArchive: null,
    };
  }

  private deriveSourceKey(url: string, explicitKey?: string): string {
    if (explicitKey) return explicitKey;
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      if (host.includes('rsmcnewdelhi')) return 'rsmc';
      if (host.includes('cap-sources.s3')) return 'imdWarnings';
      if (host.includes('sachet.ndma')) return 'sachet';
      if (parsed.pathname.includes('archive')) return 'imdArchive';
      if (host.includes('mausam.imd')) return 'imdInfo';
      return host;
    } catch {
      return 'unknown';
    }
  }

  public getSourceCooldownStatus(sourceKey: string, nowMs = Date.now()): {
    active: boolean;
    cooldownUntilMs: number;
    retryAfterSeconds: number;
    consecutive429s: number;
  } {
    const entry = this.sourceCooldowns.get(sourceKey);
    if (!entry || nowMs >= entry.cooldownUntilMs) {
      return { active: false, cooldownUntilMs: 0, retryAfterSeconds: 0, consecutive429s: entry?.consecutive429s ?? 0 };
    }
    return {
      active: true,
      cooldownUntilMs: entry.cooldownUntilMs,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.cooldownUntilMs - nowMs) / 1000)),
      consecutive429s: entry.consecutive429s,
    };
  }

  public getActiveRateLimitSummary(nowMs = Date.now()): {
    rateLimited: boolean;
    maxCooldownUntilMs: number;
    retryAfterSeconds: number;
    sources: string[];
  } {
    let maxUntil = 0;
    const sources: string[] = [];
    for (const [key, entry] of this.sourceCooldowns.entries()) {
      if (entry.cooldownUntilMs > nowMs) {
        sources.push(key);
        if (entry.cooldownUntilMs > maxUntil) maxUntil = entry.cooldownUntilMs;
      }
    }
    return {
      rateLimited: sources.length > 0,
      maxCooldownUntilMs: maxUntil,
      retryAfterSeconds: maxUntil > nowMs ? Math.max(1, Math.ceil((maxUntil - nowMs) / 1000)) : 0,
      sources,
    };
  }

  private recordSourceRateLimit(
    sourceKey: string,
    retryAfterHeader: string | null,
    httpStatus = 429,
    nowMs = Date.now(),
    requestId?: string
  ): SourceCooldownEntry {
    const prev = this.sourceCooldowns.get(sourceKey);
    const consecutive429s = (prev?.consecutive429s ?? 0) + 1;
    const jitterMs = Math.floor(Math.random() * RATE_LIMIT_JITTER_MAX_MS);
    const retryAfterMs = parseUpstreamRetryAfterMs(retryAfterHeader, consecutive429s, nowMs, jitterMs);
    const cooldownUntilMs = Math.max(prev?.cooldownUntilMs ?? 0, nowMs + retryAfterMs);
    const shouldLog = !prev || nowMs >= prev.cooldownUntilMs || nowMs - prev.lastLoggedAtMs >= DEFAULT_RATE_LIMIT_COOLDOWN_MS;
    const entry: SourceCooldownEntry = {
      cooldownUntilMs,
      consecutive429s,
      lastLoggedAtMs: shouldLog ? nowMs : prev.lastLoggedAtMs,
      lastHttpStatus: httpStatus,
      retryAfterMs,
    };
    this.sourceCooldowns.set(sourceKey, entry);

    if (shouldLog && process.env.NODE_ENV !== 'test') {
      console.warn(
        JSON.stringify({
          event: 'cyclone_upstream_rate_limited',
          requestId: requestId || null,
          source: sourceKey,
          httpStatus,
          consecutive429s,
          retryAfterSeconds: Math.ceil((cooldownUntilMs - nowMs) / 1000),
          cooldownUntil: new Date(cooldownUntilMs).toISOString(),
          cacheAvailable: Boolean(this.cachedPayload),
          at: new Date(nowMs).toISOString(),
        })
      );
    }
    return entry;
  }

  private clearSourceCooldownOnSuccess(sourceKey: string): void {
    if (this.sourceCooldowns.has(sourceKey)) {
      this.sourceCooldowns.delete(sourceKey);
    }
  }

  public getCacheMeta(): { lastVerifiedSync: string | null; staleCacheAvailable: boolean } {
    return {
      lastVerifiedSync: this.lastVerifiedSync,
      staleCacheAvailable: Boolean(
        this.cachedPayload && Date.now() - this.lastFetchTime < this.STALE_TTL_MS
      ),
    };
  }

  /**
   * Fast, zero-upstream-fetch health snapshot for GET /api/cyclone?mode=health.
   */
  public getFastHealthSnapshot(requestId?: string): CycloneGatewayHealthResponse {
    const checkedAt = new Date().toISOString();
    const cacheMeta = this.getCacheMeta();
    const providers: CyclonePayload['providerHealth'] = this.lastKnownProviderHealth || {
      imdCyclone: {
        name: 'RSMC',
        status: 'UNKNOWN',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.imdCyclone,
        error: null,
      },
      imdWarnings: {
        name: 'IMD CAP',
        status: 'UNKNOWN',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.imdWarnings,
        error: null,
      },
      sachet: {
        name: 'SACHET',
        status: 'UNKNOWN',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.sachet,
        error: null,
      },
      imdArchive: {
        name: 'IMD Archive',
        status: 'UNKNOWN',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.imdArchive,
        error: null,
      },
    };

    const status: CycloneFeedState = this.cachedPayload
      ? this.lastDataStatus === 'LIVE' && Date.now() - this.lastFetchTime < this.CACHE_TTL_MS
        ? 'LIVE'
        : 'CACHED'
      : this.lastDataStatus;

    return {
      apiGatewayReachable: true,
      gatewayStatus: 'LIVE',
      gateway: {
        status: 'LIVE',
        checkedAt,
        ...(requestId ? { requestId } : {}),
      },
      ingestion: {
        status: this.ingestionStatus,
        lastDurationMs: this.lastIngestionDurationMs,
      },
      cache: {
        available: cacheMeta.staleCacheAvailable,
        lastVerifiedAt: cacheMeta.lastVerifiedSync,
      },
      status,
      verifiedCycloneStatus: this.lastVerifiedCycloneStatus,
      verifiedAlertStatus: this.lastVerifiedAlertStatus,
      alertState: this.lastAlertState,
      cycloneSynopticState: this.lastCycloneSynopticState,
      verifiedNoActiveCyclone: this.lastVerifiedNoActiveCyclone,
      cacheAvailable: cacheMeta.staleCacheAvailable,
      cacheLastVerifiedAt: cacheMeta.lastVerifiedSync,
      lastVerifiedSync: cacheMeta.lastVerifiedSync,
      staleCacheAvailable: cacheMeta.staleCacheAvailable,
      checkedAt,
      providers,
      imdCyclone: providers.imdCyclone,
      imdWarnings: providers.imdWarnings,
      sachet: providers.sachet,
      imdArchive: providers.imdArchive,
      ...(requestId ? { requestId } : {}),
    };
  }

  public getCyclonePayload(
    forceRefresh = false,
    requestId?: string
  ): Promise<CyclonePayload> {
    const now = Date.now();

    if (!forceRefresh && this.cachedPayload && now - this.lastFetchTime < this.CACHE_TTL_MS) {
      return Promise.resolve(this.cachedPayload);
    }

    // All concurrent callers in this warm server process share one provider ingestion run.
    // A force refresh also joins an already-running refresh.
    if (this.inFlightPayloadPromise) {
      return this.inFlightPayloadPromise;
    }

    const pending = this.loadCyclonePayload(forceRefresh, requestId);
    this.inFlightPayloadPromise = pending;

    // Attach cleanup without creating an unhandled rejected finally-promise.
    void pending.then(
      () => {
        if (this.inFlightPayloadPromise === pending) {
          this.inFlightPayloadPromise = null;
        }
      },
      () => {
        if (this.inFlightPayloadPromise === pending) {
          this.inFlightPayloadPromise = null;
        }
      }
    );

    return pending;
  }

  public getDeadlineFallbackPayload(): CyclonePayload {
    const nowIso = new Date().toISOString();
    const message =
      'Cyclone ingestion exceeded the server response deadline. No new live status was verified.';

    if (this.cachedPayload && Date.now() - this.lastFetchTime < this.STALE_TTL_MS) {
      const cached = this.buildCachedFallbackPayload(this.lastKnownProviderHealth || undefined);
      return {
        ...cached,
        dataStatus: 'CACHED',
        dataState: 'CACHED',
      };
    }

    const health: CyclonePayload['providerHealth'] = {
      imdCyclone: {
        name: 'RSMC',
        status: 'UNAVAILABLE',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.imdCyclone,
        error: message,
      },
      imdWarnings: {
        name: 'IMD CAP',
        status: 'UNAVAILABLE',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.imdWarnings,
        error: message,
      },
      sachet: {
        name: 'SACHET',
        status: 'UNAVAILABLE',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.sachet,
        error: message,
      },
      imdArchive: {
        name: 'IMD Archive',
        status: 'UNAVAILABLE',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.imdArchive,
        error: 'Archive refresh is separate from the cyclone bundle request.',
      },
    };

    const unavailableRegions: RegionalWarningStatus[] = ALL_36_INDIA_REGIONS.map((region) => ({
      regionCode: region.code,
      regionName: region.name,
      regionType: region.type,
      warningLevel: 'UNKNOWN',
      hazards: [],
      affectedDistricts: [],
      sourceWarnings: [],
      validFrom: '',
      validUntil: 'Cyclone data unavailable — request deadline exceeded',
      lastUpdated: nowIso,
      status: 'DATA_UNAVAILABLE',
    }));

    return {
      ...this.buildTruthfulSynopticPayload(nowIso, health, [], unavailableRegions),
      dataStatus: 'UNAVAILABLE',
      dataState: 'UNAVAILABLE',
      verifiedCycloneStatus: 'UNAVAILABLE',
      verifiedAlertStatus: 'UNAVAILABLE',
      alertState: 'UNAVAILABLE',
      cycloneSynopticState: 'UNAVAILABLE',
      verifiedNoActiveCyclone: false,
    };
  }

  private async loadCyclonePayload(
    forceRefresh = false,
    requestId?: string
  ): Promise<CyclonePayload> {
    const now = Date.now();
    if (!forceRefresh && this.cachedPayload && now - this.lastFetchTime < this.CACHE_TTL_MS) {
      return this.cachedPayload;
    }

    const startedAt = Date.now();
    this.ingestionStatus = 'RUNNING';
    try {
      const payload = await this.ingestLiveCycloneData(forceRefresh, requestId);
      this.lastIngestionDurationMs = Date.now() - startedAt;
      this.ingestionStatus = 'COMPLETE';
      this.lastKnownProviderHealth = payload.providerHealth;
      this.lastVerifiedCycloneStatus = payload.verifiedCycloneStatus || 'UNAVAILABLE';
      this.lastVerifiedAlertStatus = payload.verifiedAlertStatus || 'UNAVAILABLE';
      this.lastAlertState = payload.alertState || 'UNAVAILABLE';
      this.lastCycloneSynopticState = payload.cycloneSynopticState || 'UNAVAILABLE';
      this.lastVerifiedNoActiveCyclone = Boolean(payload.verifiedNoActiveCyclone);

      const anyLive =
        payload.providerHealth.imdCyclone.status === 'LIVE' ||
        payload.providerHealth.imdWarnings.status === 'LIVE' ||
        payload.providerHealth.sachet.status === 'LIVE' ||
        payload.providerHealth.imdArchive?.status === 'LIVE';

      const anyRateLimited = [
        payload.providerHealth.imdCyclone,
        payload.providerHealth.imdWarnings,
        payload.providerHealth.sachet,
      ].some((h) => h.httpStatus === 429 || h.errorCode === 'RATE_LIMITED');
      const rlSummary = this.getActiveRateLimitSummary(Date.now());

      if (anyLive) {
        const livePayload: CyclonePayload = {
          ...payload,
          fetchedAt: payload.fetchedAt || payload.lastSync,
          stale: false,
          staleReason: null,
          retryAfterSeconds: null,
          cooldownUntil: null,
          lastError: null,
        };
        this.cachedPayload = livePayload;
        this.lastFetchTime = now;
        this.lastVerifiedSync = livePayload.lastSync;
        this.lastDataStatus = 'LIVE';
        return livePayload;
      }

      if (this.cachedPayload && now - this.lastFetchTime < this.STALE_TTL_MS) {
        this.lastDataStatus = 'CACHED';
        const fallback = this.buildCachedFallbackPayload(payload.providerHealth);
        if (anyRateLimited || rlSummary.rateLimited) {
          return {
            ...fallback,
            stale: true,
            staleReason: 'rate_limited',
            retryAfterSeconds: rlSummary.retryAfterSeconds || Math.ceil(DEFAULT_RATE_LIMIT_COOLDOWN_MS / 1000),
            cooldownUntil: rlSummary.maxCooldownUntilMs
              ? new Date(rlSummary.maxCooldownUntilMs).toISOString()
              : new Date(Date.now() + DEFAULT_RATE_LIMIT_COOLDOWN_MS).toISOString(),
            lastError: {
              code: 'RATE_LIMITED',
              httpStatus: 429,
              message: 'Upstream cyclone feed rate limited (HTTP 429). Serving verified cached data.',
            },
          };
        }
        return fallback;
      }

      this.lastDataStatus = payload.dataStatus || 'UNAVAILABLE';
      if (anyRateLimited || rlSummary.rateLimited) {
        return {
          ...payload,
          stale: false,
          staleReason: 'rate_limited',
          retryAfterSeconds: rlSummary.retryAfterSeconds || Math.ceil(DEFAULT_RATE_LIMIT_COOLDOWN_MS / 1000),
          cooldownUntil: rlSummary.maxCooldownUntilMs
            ? new Date(rlSummary.maxCooldownUntilMs).toISOString()
            : new Date(Date.now() + DEFAULT_RATE_LIMIT_COOLDOWN_MS).toISOString(),
          lastError: {
            code: 'RATE_LIMITED',
            httpStatus: 429,
            message: 'Upstream cyclone feed temporarily rate limited (HTTP 429).',
          },
        };
      }
      return payload;
    } catch (err: unknown) {
      this.lastIngestionDurationMs = Date.now() - startedAt;
      this.ingestionStatus = 'FAILED';
      if (this.cachedPayload && now - this.lastFetchTime < this.STALE_TTL_MS) {
        this.lastDataStatus = 'CACHED';
        return this.buildCachedFallbackPayload();
      }
      const errMsg = sanitizeErrorMessage(err, 'Upstream cyclone & bulletin feed unreachable');
      const health: CyclonePayload['providerHealth'] = {
        imdCyclone: { name: 'RSMC', status: 'UNAVAILABLE', providerTransport: 'UNAVAILABLE', latencyMs: null, lastFetch: null, error: errMsg },
        imdWarnings: { name: 'IMD CAP', status: 'UNAVAILABLE', providerTransport: 'UNAVAILABLE', alertState: 'UNAVAILABLE', latencyMs: null, lastFetch: null, error: errMsg },
        sachet: { name: 'SACHET', status: 'UNAVAILABLE', providerTransport: 'UNAVAILABLE', alertState: 'UNAVAILABLE', latencyMs: null, lastFetch: null, error: errMsg },
        imdArchive: { name: 'IMD Archive', status: 'UNAVAILABLE', providerTransport: 'UNAVAILABLE', latencyMs: null, lastFetch: null, error: errMsg },
      };
      this.lastKnownProviderHealth = health;
      this.lastVerifiedCycloneStatus = 'UNAVAILABLE';
      this.lastVerifiedAlertStatus = 'UNAVAILABLE';
      this.lastAlertState = 'UNAVAILABLE';
      this.lastCycloneSynopticState = 'UNAVAILABLE';
      this.lastVerifiedNoActiveCyclone = false;
      this.lastDataStatus = 'UNAVAILABLE';
      return {
        ...this.buildTruthfulSynopticPayload(new Date().toISOString(), health),
        dataStatus: 'UNAVAILABLE',
        dataState: 'UNAVAILABLE',
        verifiedCycloneStatus: 'UNAVAILABLE',
        verifiedAlertStatus: 'UNAVAILABLE',
        alertState: 'UNAVAILABLE',
        cycloneSynopticState: 'UNAVAILABLE',
      };
    }
  }

  private buildCachedFallbackPayload(
    latestHealth?: CyclonePayload['providerHealth']
  ): CyclonePayload {
    const cached = this.cachedPayload!;
    const rl = this.getActiveRateLimitSummary(Date.now());
    const any429 =
      rl.rateLimited ||
      [latestHealth?.imdCyclone, latestHealth?.imdWarnings, latestHealth?.sachet].some(
        (h) => h?.httpStatus === 429 || h?.errorCode === 'RATE_LIMITED'
      );
    return {
      ...cached,
      dataStatus: 'CACHED',
      dataState: 'CACHED',
      fetchedAt: cached.fetchedAt || cached.lastSync,
      stale: true,
      staleReason: any429 ? 'rate_limited' : 'provider_unavailable',
      retryAfterSeconds: any429 && rl.retryAfterSeconds > 0 ? rl.retryAfterSeconds : null,
      cooldownUntil: any429 && rl.maxCooldownUntilMs > 0 ? new Date(rl.maxCooldownUntilMs).toISOString() : null,
      providerHealth: {
        imdCyclone: {
          ...cached.providerHealth.imdCyclone,
          status: 'STALE',
          error: latestHealth?.imdCyclone?.error ?? cached.providerHealth.imdCyclone.error ?? null,
        },
        imdWarnings: {
          ...cached.providerHealth.imdWarnings,
          status: 'STALE',
          error: latestHealth?.imdWarnings?.error ?? cached.providerHealth.imdWarnings.error ?? null,
        },
        sachet: {
          ...cached.providerHealth.sachet,
          status: 'STALE',
          error: latestHealth?.sachet?.error ?? cached.providerHealth.sachet.error ?? null,
        },
        imdArchive: cached.providerHealth.imdArchive
          ? {
              ...cached.providerHealth.imdArchive,
              status: 'STALE',
              error: latestHealth?.imdArchive?.error ?? cached.providerHealth.imdArchive.error ?? null,
            }
          : latestHealth?.imdArchive,
      },
    };
  }

  private async resolveLinkedCapNewestTimestamp(
    items: ParsedCapRssItem[],
    nowMs = Date.now(),
    getRemainingMs?: () => number
  ): Promise<string | null> {
    const capLinks = items
      .map((item) => item.link?.trim())
      .filter(
        (link): link is string =>
          Boolean(link) && isAllowedCapXmlUrl(link) && /(?:cap|xml|FetchXMLFile)/i.test(link)
      )
      .slice(0, CAP_XML_FETCH_LIMIT);

    let newestMs: number | null = null;
    let newestIso: string | null = null;

    for (const link of capLinks) {
      const rem = getRemainingMs ? getRemainingMs() : CAP_XML_TIMEOUT_MS;
      if (rem <= 200) break;
      const capRes = await this.fetchWithTimeout(link, Math.min(2000, rem), {
        accept: 'application/xml, text/xml, */*;q=0.1',
      });
      if (!capRes.ok || !capRes.body) continue;
      const sentIso = extractCapSentTimestamp(capRes.body, nowMs);
      if (!sentIso) continue;
      const ms = Date.parse(sentIso);
      if (!Number.isNaN(ms) && (newestMs === null || ms > newestMs)) {
        newestMs = ms;
        newestIso = sentIso;
      }
    }
    return newestIso;
  }

  private capAlertsToRssItems(alerts: ParsedCapAlert[], sourceName: string): ParsedCapRssItem[] {
    const items: ParsedCapRssItem[] = [];
    for (const alert of alerts) {
      const info = alert.infos[0];
      const areas = info?.areas?.map((a) => a.areaDesc).filter(Boolean).join(', ') || '';
      const title = info?.headline || info?.event || `CAP Alert ${alert.identifier}`;
      const description = [info?.description || info?.event || title, areas ? `Area: ${areas}` : '']
        .filter(Boolean)
        .join(' ');
      items.push({
        title,
        description,
        link: 'https://sachet.ndma.gov.in/',
        pubDate: alert.sent,
        sourceName,
      });
    }
    return items;
  }

  private async evaluateRssFeedResult(
    settled: PromiseSettledResult<UpstreamFetchResult>,
    sourceLabel: string,
    providerKey: 'imdWarnings' | 'sachet',
    sourceNameForItems: string,
    endpoint: string,
    fetchTimestamp: string,
    getRemainingMs?: () => number
  ): Promise<{ health: CycloneProviderHealth; items: ParsedCapRssItem[] }> {
    const sanitizedEndpoint = sanitizeUrl(endpoint);
    const displayName = providerKey === 'sachet' ? 'SACHET' : 'IMD CAP';
    const isSachet = providerKey === 'sachet';
    const lastSuccess = this.lastSuccessfulByProvider[providerKey];
    const cached = this.rssCache[providerKey];

    const evaluateDocumentBody = async (
      body: string,
      contentType: string | null,
      httpStatus: number | null,
      latencyMs: number | null,
      etag: string | null,
      lastModified: string | null,
      finalUrl: string,
      notModified: boolean,
      rawBodyPrefix: string | null,
      previousAlerts?: ParsedCapAlert[]
    ): Promise<{ health: CycloneProviderHealth; items: ParsedCapRssItem[] }> => {
      const nowMs = Date.now();
      const trimmedBody = (body || '').trim();
      const hasCapAlertRoot = /<(?:[a-z0-9_-]+:)?alert\b/i.test(trimmedBody);
      const hasRssOrAtomRoot = /<(?:rss|feed)\b/i.test(trimmedBody);

      // Native CAP XML <alert> evaluation (primary format for SACHET FetchXMLFile)
      if (isSachet && hasCapAlertRoot && !hasRssOrAtomRoot) {
        const cap = parseCapAlertDocument(body, {
          contentType,
          nowMs,
          maxAgeHours: DEFAULT_RSS_MAX_AGE_HOURS,
          previousAlerts: notModified ? [] : previousAlerts,
        });
        const items = this.capAlertsToRssItems(cap.activeAlerts, sourceNameForItems);

        if (!cap.valid) {
          return {
            health: {
              name: displayName,
              status: 'UNAVAILABLE',
              providerTransport: httpStatus && httpStatus >= 200 && httpStatus < 400 ? 'LIVE' : 'ERROR',
              documentState: cap.documentState,
              alertState: 'UNAVAILABLE',
              feedState: 'UNAVAILABLE',
              latencyMs,
              lastFetch: null,
              lastCheckedAt: fetchTimestamp,
              lastSuccessfulFetch: lastSuccess,
              httpStatus,
              endpoint: sanitizedEndpoint,
              finalUrl,
              contentType,
              freshnessStatus: 'UNAVAILABLE',
              verifiedTimestamp: null,
              newestItemAt: null,
              channelPubDate: null,
              itemCount: 0,
              ageHours: null,
              freshnessLimitHours: cap.freshnessLimitHours,
              etag,
              notModified,
              bodyPrefix: rawBodyPrefix || sanitizeBodyPrefix(body),
              error: cap.error || `${sourceLabel} returned invalid CAP XML.`,
            },
            items: [],
          };
        }

        if (cap.alertState === 'EMPTY') {
          if (!notModified) {
            this.rssCache[providerKey] = {
              etag,
              lastModified,
              body,
              contentType,
              finalUrl,
              items: [],
              format: 'CAP',
              capAlerts: cap.activeAlerts,
              resolvedNewestItemAt: null,
              lastParsedAt: fetchTimestamp,
            };
          }
          return {
            health: {
              name: displayName,
              status: 'LIVE',
              providerTransport: 'LIVE',
              documentState: 'EMPTY',
              alertState: 'EMPTY',
              feedState: 'EMPTY',
              latencyMs,
              lastFetch: fetchTimestamp,
              lastCheckedAt: fetchTimestamp,
              lastSuccessfulFetch: lastSuccess,
              httpStatus,
              endpoint: sanitizedEndpoint,
              finalUrl,
              contentType,
              freshnessStatus: 'EMPTY',
              verifiedTimestamp: null,
              newestItemAt: null,
              channelPubDate: null,
              itemCount: cap.activeAlerts.length,
              ageHours: null,
              freshnessLimitHours: cap.freshnessLimitHours,
              etag,
              notModified,
              bodyPrefix: null,
              error: null,
            },
            items,
          };
        }

        if (cap.alertState === 'STALE') {
          if (!notModified && (etag || lastModified)) {
            this.rssCache[providerKey] = {
              etag,
              lastModified,
              body,
              contentType,
              finalUrl,
              items,
              format: 'CAP',
              capAlerts: cap.activeAlerts,
              resolvedNewestItemAt: cap.newestSentAt,
              lastParsedAt: fetchTimestamp,
            };
          }
          return {
            health: {
              name: displayName,
              status: 'STALE',
              providerTransport: 'LIVE',
              documentState: 'STALE',
              alertState: 'STALE',
              feedState: 'POPULATED',
              latencyMs,
              lastFetch: null,
              lastCheckedAt: fetchTimestamp,
              lastSuccessfulFetch: lastSuccess,
              httpStatus,
              endpoint: sanitizedEndpoint,
              finalUrl,
              contentType,
              freshnessStatus: 'STALE',
              verifiedTimestamp: cap.newestSentAt,
              newestItemAt: cap.newestSentAt,
              channelPubDate: null,
              itemCount: cap.totalAlertCount,
              ageHours: cap.ageHours,
              freshnessLimitHours: cap.freshnessLimitHours,
              etag,
              notModified,
              bodyPrefix: null,
              error: cap.error || `${sourceLabel} CAP alerts are stale.`,
            },
            items: [],
          };
        }

        this.lastSuccessfulByProvider[providerKey] = fetchTimestamp;
        if (!notModified) {
          this.rssCache[providerKey] = {
            etag,
            lastModified,
            body,
            contentType,
            finalUrl,
            items,
            format: 'CAP',
            capAlerts: cap.activeAlerts,
            resolvedNewestItemAt: cap.newestSentAt,
            lastParsedAt: fetchTimestamp,
          };
        }
        return {
          health: {
            name: displayName,
            status: 'LIVE',
            providerTransport: 'LIVE',
            documentState: 'VALID',
            alertState: 'LIVE',
            feedState: cap.activeAlerts.length > 0 ? 'POPULATED' : 'EMPTY',
            latencyMs,
            lastFetch: fetchTimestamp,
            lastCheckedAt: fetchTimestamp,
            lastSuccessfulFetch: fetchTimestamp,
            httpStatus,
            endpoint: sanitizedEndpoint,
            finalUrl,
            contentType,
            freshnessStatus: 'LIVE',
            verifiedTimestamp: cap.newestSentAt,
            newestItemAt: cap.newestSentAt,
            channelPubDate: null,
            itemCount: cap.activeAlerts.length,
            ageHours: cap.ageHours,
            freshnessLimitHours: cap.freshnessLimitHours,
            etag,
            notModified,
            bodyPrefix: null,
            error: null,
          },
          items,
        };
      }

      let validation = validateRssDocument(body, {
        contentType,
        maxAgeHours: DEFAULT_RSS_MAX_AGE_HOURS,
        nowMs,
        provider: isSachet ? 'SACHET' : 'IMD_CAP',
      });

      const parsedItems =
        !validation.isHtml && hasRssOrAtomRoot ? parseRssItems(body, sourceNameForItems) : [];

      // If items exist but lacked item-level pubDate, use cached resolvedNewestItemAt on 304 or probe linked official CAP XML <sent>.
      if (validation.itemCount > 0 && !validation.newestItemAt && !validation.isHtml) {
        const capSentIso = notModified
          ? cached?.resolvedNewestItemAt || null
          : parsedItems.length > 0
          ? await this.resolveLinkedCapNewestTimestamp(parsedItems, nowMs, getRemainingMs)
          : null;
        if (capSentIso) {
          const capMs = Date.parse(capSentIso);
          const capAgeHours = Math.max(0, Number(((nowMs - capMs) / (1000 * 60 * 60)).toFixed(1)));
          const isFresh = capAgeHours <= DEFAULT_RSS_MAX_AGE_HOURS;
          validation = {
            ...validation,
            valid: true,
            fresh: isFresh,
            status: isFresh ? 'LIVE' : 'STALE',
            latestTimestamp: capSentIso,
            newestItemAt: capSentIso,
            ageHours: capAgeHours,
            error: isFresh
              ? null
              : `Newest CAP item <sent> timestamp is stale (${Math.round(capAgeHours)}h old; max ${DEFAULT_RSS_MAX_AGE_HOURS}h).`,
          };
        }
      }

      if (validation.status === 'EMPTY') {
        if (!notModified) {
          this.rssCache[providerKey] = {
            etag,
            lastModified,
            body,
            contentType,
            finalUrl,
            items: [],
            format: 'RSS',
            resolvedNewestItemAt: null,
            lastParsedAt: fetchTimestamp,
          };
        }
        return {
          health: {
            name: displayName,
            status: 'LIVE',
            providerTransport: 'LIVE',
            documentState: 'EMPTY',
            alertState: 'EMPTY',
            feedState: 'EMPTY',
            latencyMs,
            lastFetch: fetchTimestamp,
            lastCheckedAt: fetchTimestamp,
            lastSuccessfulFetch: lastSuccess,
            httpStatus,
            endpoint: sanitizedEndpoint,
            finalUrl,
            contentType,
            freshnessStatus: 'EMPTY',
            verifiedTimestamp: null,
            newestItemAt: null,
            channelPubDate: validation.channelPubDate,
            itemCount: 0,
            ageHours: null,
            freshnessLimitHours: validation.freshnessLimitHours,
            etag,
            notModified,
            bodyPrefix: null,
            error: null,
          },
          items: [],
        };
      }

      if (validation.status !== 'LIVE') {
        const docState: FeedDocumentState = validation.isHtml
          ? 'HTML'
          : validation.status === 'STALE'
          ? 'STALE'
          : 'MALFORMED';
        const transportState: ProviderTransportState =
          httpStatus && httpStatus >= 200 && httpStatus < 400 ? 'LIVE' : 'ERROR';

        if (!notModified && validation.valid && (etag || lastModified)) {
          this.rssCache[providerKey] = {
            etag,
            lastModified,
            body,
            contentType,
            finalUrl,
            items: parsedItems,
            format: 'RSS',
            resolvedNewestItemAt: validation.newestItemAt,
            lastParsedAt: fetchTimestamp,
          };
        }

        return {
          health: {
            name: displayName,
            status: validation.status,
            providerTransport: transportState,
            documentState: docState,
            alertState: validation.status === 'STALE' ? 'STALE' : 'UNAVAILABLE',
            feedState: validation.itemCount > 0 ? 'POPULATED' : 'UNAVAILABLE',
            latencyMs,
            lastFetch: null,
            lastCheckedAt: fetchTimestamp,
            lastSuccessfulFetch: lastSuccess,
            httpStatus,
            endpoint: sanitizedEndpoint,
            finalUrl,
            contentType,
            freshnessStatus: validation.status,
            verifiedTimestamp: validation.latestTimestamp,
            newestItemAt: validation.newestItemAt,
            channelPubDate: validation.channelPubDate,
            itemCount: validation.itemCount,
            ageHours: validation.ageHours,
            freshnessLimitHours: validation.freshnessLimitHours,
            etag,
            notModified,
            bodyPrefix: rawBodyPrefix || sanitizeBodyPrefix(body),
            error: validation.error || `${sourceLabel} returned invalid or stale RSS data.`,
          },
          items: [],
        };
      }

      this.lastSuccessfulByProvider[providerKey] = fetchTimestamp;
      if (!notModified) {
        this.rssCache[providerKey] = {
          etag,
          lastModified,
          body,
          contentType,
          finalUrl,
          items: parsedItems,
          format: 'RSS',
          resolvedNewestItemAt: validation.newestItemAt,
          lastParsedAt: fetchTimestamp,
        };
      }

      return {
        health: {
          name: displayName,
          status: 'LIVE',
          providerTransport: 'LIVE',
          documentState: 'VALID',
          alertState: 'LIVE',
          feedState: 'POPULATED',
          latencyMs,
          lastFetch: fetchTimestamp,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: fetchTimestamp,
          httpStatus,
          endpoint: sanitizedEndpoint,
          finalUrl,
          contentType,
          freshnessStatus: 'LIVE',
          verifiedTimestamp: validation.latestTimestamp,
          newestItemAt: validation.newestItemAt,
          channelPubDate: validation.channelPubDate,
          itemCount: validation.itemCount,
          ageHours: validation.ageHours,
          freshnessLimitHours: validation.freshnessLimitHours,
          etag,
          notModified,
          bodyPrefix: null,
          error: null,
        },
        items: notModified ? cached?.items || parsedItems : parsedItems,
      };
    };

    if (settled.status !== 'fulfilled') {
      return {
        health: {
          name: displayName,
          status: 'UNAVAILABLE',
          providerTransport: 'ERROR',
          alertState: 'UNAVAILABLE',
          feedState: 'UNAVAILABLE',
          latencyMs: null,
          lastFetch: null,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: null,
          endpoint: sanitizedEndpoint,
          finalUrl: null,
          contentType: null,
          freshnessStatus: 'UNAVAILABLE',
          verifiedTimestamp: null,
          newestItemAt: null,
          channelPubDate: null,
          itemCount: 0,
          ageHours: null,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          bodyPrefix: null,
          error: sanitizeErrorMessage(settled.reason, `${sourceLabel} unreachable`),
        },
        items: [],
      };
    }

    const res = settled.value;
    const hasHttpResponse = res.status > 0;
    const finalUrl = res.finalUrl ? sanitizeUrl(res.finalUrl) : sanitizedEndpoint;

    // HTTP 304 Not Modified WITH cached validated body -> reuse immediately (never parse empty 304 body).
    if (res.status === 304) {
      if (cached && cached.body && cached.body.trim().length > 0) {
        return evaluateDocumentBody(
          cached.body,
          cached.contentType,
          304,
          hasHttpResponse ? res.latencyMs : null,
          res.etag || cached.etag,
          res.lastModified || cached.lastModified,
          cached.finalUrl || finalUrl,
          true,
          null,
          cached.capAlerts
        );
      }

      // HTTP 304 WITHOUT cached validated body -> explicit ERROR/UNAVAILABLE (never infer empty feed!).
      return {
        health: {
          name: displayName,
          status: 'ERROR',
          providerTransport: 'ERROR',
          alertState: 'UNAVAILABLE',
          feedState: 'UNAVAILABLE',
          latencyMs: hasHttpResponse ? res.latencyMs : null,
          lastFetch: null,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: 304,
          endpoint: sanitizedEndpoint,
          finalUrl,
          contentType: res.contentType,
          freshnessStatus: 'UNAVAILABLE',
          verifiedTimestamp: null,
          newestItemAt: null,
          channelPubDate: null,
          itemCount: 0,
          ageHours: null,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          etag: res.etag || null,
          notModified: true,
          bodyPrefix: null,
          error: isSachet
            ? SACHET_304_NO_CACHE_ERROR
            : `${sourceLabel} returned HTTP 304 without a cached validated feed body.`,
        },
        items: [],
      };
    }

    if (!res.ok) {
      return {
        health: {
          name: displayName,
          status: 'UNAVAILABLE',
          providerTransport: hasHttpResponse ? 'ERROR' : 'UNAVAILABLE',
          alertState: 'UNAVAILABLE',
          feedState: 'UNAVAILABLE',
          latencyMs: hasHttpResponse ? res.latencyMs : null,
          lastFetch: null,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: hasHttpResponse ? res.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl,
          contentType: res.contentType,
          freshnessStatus: 'UNAVAILABLE',
          verifiedTimestamp: null,
          newestItemAt: null,
          channelPubDate: null,
          itemCount: 0,
          ageHours: null,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          bodyPrefix: res.bodyPrefix || null,
          errorCode: (res.errorCode as CycloneProviderHealth['errorCode']) ?? (res.status === 429 ? 'RATE_LIMITED' : null),
          retryAfterSeconds: res.retryAfterMs ? Math.max(1, Math.ceil(res.retryAfterMs / 1000)) : null,
          cooldownUntil: res.cooldownUntilMs ? new Date(res.cooldownUntilMs).toISOString() : null,
          error: res.error || `${sourceLabel} unreachable`,
        },
        items: [],
      };
    }

    return evaluateDocumentBody(
      res.body,
      res.contentType,
      hasHttpResponse ? res.status : null,
      hasHttpResponse ? res.latencyMs : null,
      res.etag || null,
      res.lastModified || null,
      finalUrl,
      false,
      res.bodyPrefix || null,
      cached?.capAlerts
    );
  }

  /**
   * Fetches and validates the latest official IMD cyclone bulletin PDF from the archive page.
   * Timeout: 15s max, 1 bounded retry with jitter ONLY for transient timeout/5xx (no retry on 4xx).
   * Caches parsed archive results and sends conditional ETag / Last-Modified headers.
   */
  public async fetchImdBulletinArchive(
    fetchTimestamp = new Date().toISOString(),
    nowMs = Date.now(),
    forceRefresh = false
  ): Promise<ImdArchiveEvaluation> {
    const archiveUrl = this.getImdArchiveUrl();
    const sanitizedEndpoint = sanitizeUrl(archiveUrl);
    const lastSuccess = this.lastSuccessfulByProvider.imdArchive;

    if (!isAllowedOfficialImdUrl(archiveUrl)) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'ERROR',
          latencyMs: null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: null,
          endpoint: sanitizedEndpoint,
          finalUrl: null,
          contentType: null,
          freshnessStatus: 'UNAVAILABLE',
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: 'Configured MAUSAM_IMD_ARCHIVE_URL is not an allowed HTTPS IMD host.',
        },
      };
    }

    if (
      !forceRefresh &&
      this.archiveCache &&
      nowMs - this.archiveCache.cachedAtMs < ARCHIVE_CACHE_TTL_MS
    ) {
      return this.archiveCache.evaluation;
    }

    // Deduplicate concurrent archive refreshes without colliding with live bundle refreshes.
    if (this.inFlightArchivePromise) {
      return this.inFlightArchivePromise;
    }

    const archiveCooldown = this.getSourceCooldownStatus('imdArchive', nowMs);
    if (archiveCooldown.active) {
      if (this.archiveCache) {
        return {
          ...this.archiveCache.evaluation,
          health: {
            ...this.archiveCache.evaluation.health,
            status: 'STALE',
            httpStatus: 429,
            errorCode: 'RATE_LIMITED',
            retryAfterSeconds: archiveCooldown.retryAfterSeconds,
            cooldownUntil: new Date(archiveCooldown.cooldownUntilMs).toISOString(),
            error: `IMD Archive rate limited (HTTP 429). Retry after ${archiveCooldown.retryAfterSeconds}s.`,
          },
        };
      }
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'UNAVAILABLE',
          latencyMs: null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: 429,
          errorCode: 'RATE_LIMITED',
          retryAfterSeconds: archiveCooldown.retryAfterSeconds,
          cooldownUntil: new Date(archiveCooldown.cooldownUntilMs).toISOString(),
          endpoint: sanitizedEndpoint,
          finalUrl: null,
          contentType: null,
          freshnessStatus: 'UNAVAILABLE',
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: `IMD Archive rate limited (HTTP 429). Retry after ${archiveCooldown.retryAfterSeconds}s.`,
        },
      };
    }

    const pendingArchive = (async (): Promise<ImdArchiveEvaluation> => {
    const archiveRes = await this.fetchWithTimeout(archiveUrl, ARCHIVE_TIMEOUT_MS, {
      etag: this.archiveCache?.etag,
      lastModified: this.archiveCache?.lastModified,
      retryTransientOnce: true,
      accept: 'text/html, application/xhtml+xml, */*;q=0.5',
    });
    const hasHttp = archiveRes.status > 0;
    const archiveFinalUrl = archiveRes.finalUrl ? sanitizeUrl(archiveRes.finalUrl) : sanitizedEndpoint;

    // HTTP 304 Not Modified: reuse cached archive result after re-verifying age
    if (archiveRes.status === 304 && this.archiveCache) {
      const prev = this.archiveCache.evaluation;
      const issuedAt = prev.record?.issuedAt || prev.health.issuedAt;
      const ageHours = issuedAt
        ? Math.max(0, Number(((nowMs - Date.parse(issuedAt)) / (1000 * 60 * 60)).toFixed(1)))
        : prev.health.ageHours ?? null;
      const stillFresh = ageHours !== null && ageHours <= DEFAULT_RSS_MAX_AGE_HOURS && prev.health.status === 'LIVE';
      const updated: ImdArchiveEvaluation = {
        ...prev,
        health: {
          ...prev.health,
          status: stillFresh ? 'LIVE' : ageHours !== null && ageHours > DEFAULT_RSS_MAX_AGE_HOURS ? 'STALE' : prev.health.status,
          freshnessStatus: stillFresh ? 'LIVE' : ageHours !== null && ageHours > DEFAULT_RSS_MAX_AGE_HOURS ? 'STALE' : prev.health.freshnessStatus,
          httpStatus: 304,
          latencyMs: hasHttp ? archiveRes.latencyMs : null,
          ageHours,
          etag: archiveRes.etag || this.archiveCache.etag,
          notModified: true,
          retryCount: archiveRes.retryCount ?? 0,
        },
      };
      this.archiveCache = {
        etag: archiveRes.etag || this.archiveCache.etag,
        lastModified: archiveRes.lastModified || this.archiveCache.lastModified,
        cachedAtMs: nowMs,
        evaluation: updated,
      };
      return updated;
    }

    if (!archiveRes.ok) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'UNAVAILABLE',
          latencyMs: hasHttp ? archiveRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: hasHttp ? archiveRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: archiveFinalUrl,
          contentType: archiveRes.contentType,
          freshnessStatus: 'UNAVAILABLE',
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          bodyPrefix: archiveRes.bodyPrefix || null,
          retryCount: archiveRes.retryCount ?? 0,
          errorCode: (archiveRes.errorCode as CycloneProviderHealth['errorCode']) ?? (archiveRes.status === 429 ? 'RATE_LIMITED' : null),
          retryAfterSeconds: archiveRes.retryAfterMs ? Math.max(1, Math.ceil(archiveRes.retryAfterMs / 1000)) : null,
          cooldownUntil: archiveRes.cooldownUntilMs ? new Date(archiveRes.cooldownUntilMs).toISOString() : null,
          error: archiveRes.error || 'IMD cyclone bulletin archive unreachable.',
        },
      };
    }

    const parsed = parseImdArchiveHtml(archiveRes.body, archiveFinalUrl || 'https://mausam.imd.gov.in/', nowMs);
    if (!parsed.candidate) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'UNAVAILABLE',
          latencyMs: hasHttp ? archiveRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: hasHttp ? archiveRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: archiveFinalUrl,
          contentType: archiveRes.contentType,
          freshnessStatus: 'UNAVAILABLE',
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: parsed.rejectedReason || 'No valid official cyclone bulletin link found in IMD archive.',
        },
      };
    }

    const candidate = parsed.candidate;
    const issuedMs = Date.parse(candidate.issuedAt);
    const ageHours = Math.max(0, Number(((nowMs - issuedMs) / (1000 * 60 * 60)).toFixed(1)));

    // Do NOT download old PDFs outside the freshness window.
    if (ageHours > DEFAULT_RSS_MAX_AGE_HOURS) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'STALE',
          latencyMs: hasHttp ? archiveRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: hasHttp ? archiveRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: candidate.documentUrl,
          contentType: archiveRes.contentType,
          freshnessStatus: 'STALE',
          verifiedTimestamp: candidate.issuedAt,
          issuedAt: candidate.issuedAt,
          newestItemAt: candidate.issuedAt,
          documentUrl: candidate.documentUrl,
          bulletinType: candidate.bulletinType,
          ageHours,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: `Latest IMD archive bulletin is stale (${Math.round(ageHours)}h old; max ${DEFAULT_RSS_MAX_AGE_HOURS}h).`,
        },
      };
    }

    // Re-check strict HTTPS IMD allowlist before downloading PDF
    if (!isAllowedOfficialImdUrl(candidate.documentUrl)) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'ERROR',
          latencyMs: hasHttp ? archiveRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: hasHttp ? archiveRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: candidate.documentUrl,
          contentType: archiveRes.contentType,
          freshnessStatus: 'UNAVAILABLE',
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: 'Bulletin document URL failed official IMD host allowlist check.',
        },
      };
    }

    const pdfRes = await this.fetchBinaryWithTimeout(candidate.documentUrl, 10000);
    const pdfHasHttp = pdfRes.status > 0;
    const pdfFinalUrl = pdfRes.finalUrl ? sanitizeUrl(pdfRes.finalUrl) : candidate.documentUrl;

    if (pdfRes.finalUrl && !isAllowedOfficialImdUrl(pdfRes.finalUrl)) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'ERROR',
          latencyMs: pdfHasHttp ? pdfRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: pdfHasHttp ? pdfRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: pdfFinalUrl,
          contentType: pdfRes.contentType,
          freshnessStatus: 'UNAVAILABLE',
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: 'Bulletin redirect left the allowed official IMD domain.',
        },
      };
    }

    if (!pdfRes.ok || !pdfRes.data) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'UNAVAILABLE',
          latencyMs: pdfHasHttp ? pdfRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: pdfHasHttp ? pdfRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: pdfFinalUrl,
          contentType: pdfRes.contentType,
          freshnessStatus: 'UNAVAILABLE',
          issuedAt: candidate.issuedAt,
          ageHours,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: pdfRes.error || 'Failed to download official IMD bulletin PDF.',
        },
      };
    }

    if (!isValidPdfBuffer(pdfRes.data, pdfRes.contentType)) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'ERROR',
          latencyMs: pdfHasHttp ? pdfRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: pdfHasHttp ? pdfRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: pdfFinalUrl,
          contentType: pdfRes.contentType,
          freshnessStatus: 'UNAVAILABLE',
          issuedAt: candidate.issuedAt,
          ageHours,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: `Bulletin link returned non-PDF content (${pdfRes.contentType || 'unknown'}).`,
        },
      };
    }

    let extractedText = '';
    try {
      extractedText = await extractPdfTextFromBuffer(pdfRes.data);
    } catch (err: unknown) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'ERROR',
          latencyMs: pdfHasHttp ? pdfRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: pdfHasHttp ? pdfRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: pdfFinalUrl,
          contentType: pdfRes.contentType,
          freshnessStatus: 'UNAVAILABLE',
          issuedAt: candidate.issuedAt,
          ageHours,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: sanitizeErrorMessage(err, 'Failed to parse official IMD bulletin PDF.'),
        },
      };
    }

    const evaluation = evaluateBulletinText(extractedText, {
      title: candidate.title,
      issuedAt: candidate.issuedAt,
      documentUrl: pdfFinalUrl,
      fetchedAt: fetchTimestamp,
      bulletinType: candidate.bulletinType,
    });

    if (!evaluation.valid || !evaluation.record) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'IMD Archive',
          status: 'ERROR',
          latencyMs: pdfHasHttp ? pdfRes.latencyMs : null,
          lastFetch: null,
          lastSuccessfulFetch: lastSuccess,
          httpStatus: pdfHasHttp ? pdfRes.status : null,
          endpoint: sanitizedEndpoint,
          finalUrl: pdfFinalUrl,
          contentType: pdfRes.contentType,
          freshnessStatus: 'UNAVAILABLE',
          issuedAt: candidate.issuedAt,
          ageHours,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: evaluation.error || 'Official IMD bulletin PDF lacked valid cyclone structure.',
        },
      };
    }

    this.lastSuccessfulByProvider.imdArchive = fetchTimestamp;

    const archiveEvalResult: ImdArchiveEvaluation = {
      record: evaluation.record,
      system: evaluation.system,
      verifiedNoActiveCyclone: evaluation.verifiedNoActiveCyclone,
      health: {
        name: 'IMD Archive',
        status: 'LIVE',
        latencyMs: pdfHasHttp ? pdfRes.latencyMs : null,
        lastFetch: fetchTimestamp,
        lastSuccessfulFetch: fetchTimestamp,
        httpStatus: pdfHasHttp ? pdfRes.status : null,
        endpoint: sanitizedEndpoint,
        finalUrl: pdfFinalUrl,
        contentType: pdfRes.contentType,
        freshnessStatus: 'LIVE',
        verifiedTimestamp: evaluation.record.issuedAt,
        issuedAt: evaluation.record.issuedAt,
        newestItemAt: evaluation.record.issuedAt,
        documentUrl: evaluation.record.documentUrl,
        bulletinType: evaluation.record.bulletinType,
        ageHours,
        freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
        etag: archiveRes.etag || null,
        retryCount: archiveRes.retryCount ?? 0,
        error: null,
      },
    };

    this.archiveCache = {
      etag: archiveRes.etag || null,
      lastModified: archiveRes.lastModified || null,
      cachedAtMs: nowMs,
      evaluation: archiveEvalResult,
    };

    return archiveEvalResult;
    })();
    this.inFlightArchivePromise = pendingArchive;
    try {
      return await pendingArchive;
    } finally {
      if (this.inFlightArchivePromise === pendingArchive) {
        this.inFlightArchivePromise = null;
      }
    }
  }

  private getCachedArchiveEvaluation(nowMs = Date.now()): ImdArchiveEvaluation {
    if (this.archiveCache) {
      const cached = this.archiveCache.evaluation;
      const issuedAt = cached.record?.issuedAt || cached.health.issuedAt || null;
      const ageHours = issuedAt
        ? Math.max(0, Number(((nowMs - Date.parse(issuedAt)) / (1000 * 60 * 60)).toFixed(1)))
        : cached.health.ageHours ?? null;
      const cacheFresh = nowMs - this.archiveCache.cachedAtMs < ARCHIVE_CACHE_TTL_MS;
      const stillFresh =
        cached.health.status === 'LIVE' &&
        cacheFresh &&
        ageHours !== null &&
        ageHours <= DEFAULT_RSS_MAX_AGE_HOURS;

      if (stillFresh) {
        return {
          ...cached,
          health: {
            ...cached.health,
            ageHours,
          },
        };
      }
      if (cached.health.status === 'LIVE') {
        return {
          record: null,
          system: null,
          verifiedNoActiveCyclone: false,
          health: {
            ...cached.health,
            status: 'STALE',
            freshnessStatus: 'STALE',
            ageHours,
            error:
              ageHours !== null && ageHours > DEFAULT_RSS_MAX_AGE_HOURS
                ? `Cached IMD archive bulletin is stale (${Math.round(ageHours)}h old; max ${DEFAULT_RSS_MAX_AGE_HOURS}h).`
                : 'Cached IMD archive snapshot expired; refresh via /api/cyclone?mode=archive.',
          },
        };
      }
      return cached;
    }

    return {
      record: null,
      system: null,
      verifiedNoActiveCyclone: false,
      health: {
        name: 'IMD Archive',
        status: 'UNAVAILABLE',
        latencyMs: null,
        lastFetch: null,
        lastSuccessfulFetch: this.lastSuccessfulByProvider.imdArchive,
        httpStatus: null,
        endpoint: sanitizeUrl(this.getImdArchiveUrl()),
        freshnessStatus: 'UNAVAILABLE',
        freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
        error: 'Archive bulletin refresh is decoupled from bundle requests (/api/cyclone?mode=archive).',
      },
    };
  }

  private async evaluateImdCycloneInfo(
    infoRes: UpstreamFetchResult,
    fetchTimestamp: string,
    getRemainingMs: () => number
  ): Promise<ImdArchiveEvaluation | null> {
    const endpoint = sanitizeUrl(this.getImdCycloneInfoUrl());
    const hasHttp = infoRes.status > 0;
    const infoFinalUrl = infoRes.finalUrl ? sanitizeUrl(infoRes.finalUrl) : endpoint;
    const nowMs = Date.now();

    if (!infoRes.ok || !infoRes.body) {
      return null;
    }

    const parsed = parseImdCycloneInformationHtml(infoRes.body, infoFinalUrl || endpoint, nowMs);

    // Inline dated outlook text on cycloneinformation.php
    if (parsed.inlineText && parsed.inlineIssuedAt) {
      const issuedMs = Date.parse(parsed.inlineIssuedAt);
      const ageHours = Math.max(0, Number(((nowMs - issuedMs) / (1000 * 60 * 60)).toFixed(1)));
      if (ageHours > DEFAULT_RSS_MAX_AGE_HOURS) {
        return {
          record: null,
          system: null,
          verifiedNoActiveCyclone: false,
          health: {
            name: 'RSMC',
            status: 'STALE',
            providerTransport: 'LIVE',
            documentState: 'STALE',
            latencyMs: hasHttp ? infoRes.latencyMs : null,
            lastFetch: null,
            lastCheckedAt: fetchTimestamp,
            lastSuccessfulFetch: this.lastSuccessfulByProvider.imdCyclone,
            httpStatus: hasHttp ? infoRes.status : null,
            endpoint,
            finalUrl: infoFinalUrl,
            contentType: infoRes.contentType,
            freshnessStatus: 'STALE',
            verifiedTimestamp: parsed.inlineIssuedAt,
            issuedAt: parsed.inlineIssuedAt,
            ageHours,
            freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
            error: `IMD cyclone outlook is stale (${Math.round(ageHours)}h old; max ${DEFAULT_RSS_MAX_AGE_HOURS}h).`,
          },
        };
      }

      const evalRes = evaluateBulletinText(parsed.inlineText, {
        title: 'IMD Cyclone Information Outlook',
        issuedAt: parsed.inlineIssuedAt,
        documentUrl: infoFinalUrl,
        fetchedAt: fetchTimestamp,
        bulletinType: 'TROPICAL_OUTLOOK',
      });
      if (!evalRes.valid || !evalRes.record) {
        return null;
      }

      this.lastSuccessfulByProvider.imdCyclone = fetchTimestamp;
      return {
        record: evalRes.record,
        system: evalRes.system,
        verifiedNoActiveCyclone: evalRes.verifiedNoActiveCyclone,
        health: {
          name: 'RSMC',
          status: 'LIVE',
          providerTransport: 'LIVE',
          documentState: 'VALID',
          latencyMs: hasHttp ? infoRes.latencyMs : null,
          lastFetch: fetchTimestamp,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: fetchTimestamp,
          httpStatus: hasHttp ? infoRes.status : null,
          endpoint,
          finalUrl: infoFinalUrl,
          contentType: infoRes.contentType,
          freshnessStatus: 'LIVE',
          verifiedTimestamp: evalRes.record.issuedAt,
          issuedAt: evalRes.record.issuedAt,
          documentUrl: evalRes.record.documentUrl,
          bulletinType: evalRes.record.bulletinType,
          ageHours,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: null,
        },
      };
    }

    if (!parsed.candidate) {
      return null;
    }

    const candidate = parsed.candidate;
    const issuedMs = Date.parse(candidate.issuedAt);
    const ageHours = Math.max(0, Number(((nowMs - issuedMs) / (1000 * 60 * 60)).toFixed(1)));
    if (ageHours > DEFAULT_RSS_MAX_AGE_HOURS) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'RSMC',
          status: 'STALE',
          providerTransport: 'LIVE',
          documentState: 'STALE',
          latencyMs: hasHttp ? infoRes.latencyMs : null,
          lastFetch: null,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: this.lastSuccessfulByProvider.imdCyclone,
          httpStatus: hasHttp ? infoRes.status : null,
          endpoint,
          finalUrl: candidate.documentUrl,
          contentType: infoRes.contentType,
          freshnessStatus: 'STALE',
          verifiedTimestamp: candidate.issuedAt,
          issuedAt: candidate.issuedAt,
          documentUrl: candidate.documentUrl,
          bulletinType: candidate.bulletinType,
          ageHours,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: `Latest IMD cyclone outlook is stale (${Math.round(ageHours)}h old; max ${DEFAULT_RSS_MAX_AGE_HOURS}h).`,
        },
      };
    }

    if (!isAllowedOfficialImdUrl(candidate.documentUrl)) {
      return null;
    }

    const rem = getRemainingMs();
    if (rem <= 200) {
      return null;
    }
    const isPdfUrl = /\.pdf(?:$|[?#])/i.test(candidate.documentUrl);
    let extractedText = '';
    let docFinalUrl = candidate.documentUrl;
    let docContentType: string | null = null;
    let docHttpStatus: number | null = hasHttp ? infoRes.status : null;

    if (isPdfUrl) {
      const pdfRes = await this.fetchBinaryWithTimeout(candidate.documentUrl, Math.min(2500, rem));
      if (pdfRes.finalUrl && !isAllowedOfficialImdUrl(pdfRes.finalUrl)) return null;
      if (!pdfRes.ok || !pdfRes.data || !isValidPdfBuffer(pdfRes.data, pdfRes.contentType)) return null;
      docFinalUrl = pdfRes.finalUrl ? sanitizeUrl(pdfRes.finalUrl) : candidate.documentUrl;
      docContentType = pdfRes.contentType;
      docHttpStatus = pdfRes.status > 0 ? pdfRes.status : docHttpStatus;
      try {
        extractedText = await extractPdfTextFromBuffer(pdfRes.data);
      } catch {
        return null;
      }
    } else {
      const docRes = await this.fetchWithTimeout(candidate.documentUrl, Math.min(2500, rem), {
        accept: 'application/xml, text/xml, text/plain, text/html;q=0.7',
      });
      if (docRes.finalUrl && !isAllowedOfficialImdUrl(docRes.finalUrl)) return null;
      if (!docRes.ok || !docRes.body) return null;
      docFinalUrl = docRes.finalUrl ? sanitizeUrl(docRes.finalUrl) : candidate.documentUrl;
      docContentType = docRes.contentType;
      docHttpStatus = docRes.status > 0 ? docRes.status : docHttpStatus;
      extractedText = decodeXmlText(docRes.body);
    }

    // Prefer an issue timestamp embedded INSIDE the bulletin document itself when present.
    const innerDate = normalizeOfficialIstDate(extractedText.slice(0, 600), nowMs);
    const effectiveIssuedAt = innerDate.iso || candidate.issuedAt;
    const effectiveAgeHours = Math.max(
      0,
      Number(((nowMs - Date.parse(effectiveIssuedAt)) / (1000 * 60 * 60)).toFixed(1))
    );
    if (innerDate.rejectedReason && /future-dated/i.test(innerDate.rejectedReason)) {
      return null;
    }
    if (effectiveAgeHours > DEFAULT_RSS_MAX_AGE_HOURS) {
      return {
        record: null,
        system: null,
        verifiedNoActiveCyclone: false,
        health: {
          name: 'RSMC',
          status: 'STALE',
          providerTransport: 'LIVE',
          documentState: 'STALE',
          latencyMs: hasHttp ? infoRes.latencyMs : null,
          lastFetch: null,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: this.lastSuccessfulByProvider.imdCyclone,
          httpStatus: docHttpStatus,
          endpoint,
          finalUrl: docFinalUrl,
          contentType: docContentType,
          freshnessStatus: 'STALE',
          verifiedTimestamp: effectiveIssuedAt,
          issuedAt: effectiveIssuedAt,
          documentUrl: docFinalUrl,
          bulletinType: candidate.bulletinType,
          ageHours: effectiveAgeHours,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: `IMD cyclone bulletin timestamp is stale (${Math.round(effectiveAgeHours)}h old; max ${DEFAULT_RSS_MAX_AGE_HOURS}h).`,
        },
      };
    }

    const evalRes = evaluateBulletinText(extractedText, {
      title: candidate.title,
      issuedAt: effectiveIssuedAt,
      documentUrl: docFinalUrl,
      fetchedAt: fetchTimestamp,
      bulletinType: candidate.bulletinType,
    });
    if (!evalRes.valid || !evalRes.record) {
      return null;
    }

    this.lastSuccessfulByProvider.imdCyclone = fetchTimestamp;
    return {
      record: evalRes.record,
      system: evalRes.system,
      verifiedNoActiveCyclone: evalRes.verifiedNoActiveCyclone,
      health: {
        name: 'RSMC',
        status: 'LIVE',
        providerTransport: 'LIVE',
        documentState: 'VALID',
        latencyMs: hasHttp ? infoRes.latencyMs : null,
        lastFetch: fetchTimestamp,
        lastCheckedAt: fetchTimestamp,
        lastSuccessfulFetch: fetchTimestamp,
        httpStatus: docHttpStatus,
        endpoint,
        finalUrl: docFinalUrl,
        contentType: docContentType,
        freshnessStatus: 'LIVE',
        verifiedTimestamp: evalRes.record.issuedAt,
        issuedAt: evalRes.record.issuedAt,
        documentUrl: evalRes.record.documentUrl,
        bulletinType: evalRes.record.bulletinType,
        ageHours: effectiveAgeHours,
        freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
        error: null,
      },
    };
  }

  private async ingestLiveCycloneData(
    _forceRefresh = false,
    requestId?: string
  ): Promise<CyclonePayload> {
    const startedAt = Date.now();
    const fetchTimestamp = new Date(startedAt).toISOString();
    const remaining = () =>
      Math.max(0, this.TOTAL_INGESTION_BUDGET_MS - (Date.now() - startedAt));
    const boundedFetch = (
      url: string,
      options: {
        etag?: string | null;
        lastModified?: string | null;
        accept?: string;
        userAgent?: string;
      } = {}
    ): Promise<UpstreamFetchResult> => {
      const rem = remaining();
      if (rem <= 100) {
        return Promise.resolve({
          ok: false,
          status: 0,
          body: '',
          latencyMs: null,
          contentType: null,
          finalUrl: sanitizeUrl(url),
          bodyPrefix: null,
          retryCount: 0,
          error: 'TIME_BUDGET_EXCEEDED: skipped request to honor total 8.5s ingestion budget.',
        });
      }
      return this.fetchWithTimeout(url, Math.min(this.PROVIDER_TIMEOUT_MS, rem), options);
    };

    const useAuthApi = isImdApiConfigured();
    const imdCapRssUrl = this.getImdCapRssUrl();
    const sachetValidation = validateSachetFeedUrl(process.env.MAUSAM_SACHET_RSS_URL);
    const sachetRssUrl = sachetValidation.url;

    let imdCycloneHealth: CycloneProviderHealth;
    let liveSystems: WeatherSystemEvent[] = [];
    const parsedCapItems: ParsedCapRssItem[] = [];

    const authApiPromise: Promise<{ systems: WeatherSystemEvent[]; latencyMs: number } | null> =
      useAuthApi
        ? (async () => {
            const rem = remaining();
            if (rem <= 100) {
              throw new Error('TIME_BUDGET_EXCEEDED: skipped authenticated IMD API.');
            }
            const timeoutMs = Math.min(this.PROVIDER_TIMEOUT_MS, rem);
            const authStart = Date.now();
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              const fetched = await Promise.race([
                imdApiProvider.fetchSystems(),
                new Promise<never>((_, reject) => {
                  timer = setTimeout(
                    () => reject(new Error(`Timed out after ${timeoutMs}ms`)),
                    timeoutMs
                  );
                }),
              ]);
              if (!Array.isArray(fetched)) {
                throw new Error('IMD structured API returned an invalid response shape');
              }
              return {
                systems: fetched as WeatherSystemEvent[],
                latencyMs: Math.max(1, Date.now() - authStart),
              };
            } finally {
              if (timer) clearTimeout(timer);
            }
          })()
        : Promise.resolve(null);

    // Never send an HTTP request to SACHET unless a real FetchXMLFile?identifier=... URL is configured.
    const sachetFetchPromise: Promise<UpstreamFetchResult> | null = sachetRssUrl
      ? boundedFetch(sachetRssUrl, {
          etag: this.rssCache.sachet?.etag,
          lastModified: this.rssCache.sachet?.lastModified,
          accept: 'application/xml, text/xml, application/cap+xml',
          userAgent: SACHET_USER_AGENT,
        })
      : null;

    // Launch all independent providers concurrently under a single bounded budget.
    // Slow IMD archive PDF scraping is intentionally decoupled into ?mode=archive.
    const [rsmcRes, imdInfoRes, imdCapRes, sachetRes, authRes] = await Promise.allSettled([
      boundedFetch(this.rsmcUrl, {
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5',
      }),
      useAuthApi
        ? Promise.resolve<UpstreamFetchResult | null>(null)
        : boundedFetch(this.getImdCycloneInfoUrl(), {
            accept: 'text/html, application/xhtml+xml, application/xml;q=0.8, */*;q=0.5',
          }),
      boundedFetch(imdCapRssUrl, {
        etag: this.rssCache.imdWarnings?.etag,
        lastModified: this.rssCache.imdWarnings?.lastModified,
        accept: 'application/rss+xml, application/xml, text/xml, */*',
      }),
      sachetFetchPromise || Promise.resolve<UpstreamFetchResult | null>(null),
      authApiPromise,
    ]);

    let verifiedNoActiveFromOutlook = false;

    if (useAuthApi) {
      if (authRes.status === 'fulfilled' && authRes.value) {
        liveSystems = authRes.value.systems;
        this.lastSuccessfulByProvider.imdCyclone = fetchTimestamp;
        imdCycloneHealth = {
          name: 'RSMC',
          status: 'LIVE',
          providerTransport: 'LIVE',
          documentState: 'VALID',
          latencyMs: authRes.value.latencyMs,
          lastFetch: fetchTimestamp,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: fetchTimestamp,
          httpStatus: 200,
          endpoint: sanitizeUrl(imdApiProvider.getBaseUrl()),
          finalUrl: sanitizeUrl(imdApiProvider.getBaseUrl()),
          freshnessStatus: 'LIVE',
          verifiedTimestamp: fetchTimestamp,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: null,
        };
      } else {
        const err = authRes.status === 'rejected' ? authRes.reason : 'IMD API unreachable';
        imdCycloneHealth = {
          name: 'RSMC',
          status: 'UNAVAILABLE',
          providerTransport: 'ERROR',
          latencyMs: null,
          lastFetch: null,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: this.lastSuccessfulByProvider.imdCyclone,
          httpStatus: null,
          endpoint: sanitizeUrl(imdApiProvider.getBaseUrl()),
          freshnessStatus: 'UNAVAILABLE',
          verifiedTimestamp: null,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: sanitizeErrorMessage(err, 'IMD API unreachable'),
        };
      }
    } else {
      // Check official IMD Cyclone Information / Daily Outlook adapter first; NEVER trust bare RSMC homepage HTML.
      const outlookEval =
        imdInfoRes.status === 'fulfilled' && imdInfoRes.value
          ? await this.evaluateImdCycloneInfo(imdInfoRes.value, fetchTimestamp, remaining)
          : null;

      if (outlookEval) {
        imdCycloneHealth = outlookEval.health;
        if (outlookEval.system) {
          liveSystems.push(outlookEval.system);
        }
        if (outlookEval.verifiedNoActiveCyclone) {
          verifiedNoActiveFromOutlook = true;
        }
      } else if (rsmcRes.status === 'fulfilled') {
        const rsmc = rsmcRes.value;
        const hasHttp = rsmc.status > 0;
        const isHtml = (rsmc.contentType || '').toLowerCase().includes('text/html') || /<html/i.test(rsmc.body || '');
        // Do NOT treat an accessible RSMC HTML homepage as proof of a verified cyclone bulletin.
        imdCycloneHealth = {
          name: 'RSMC',
          status: 'UNAVAILABLE',
          providerTransport: rsmc.ok ? 'LIVE' : hasHttp ? 'ERROR' : 'UNAVAILABLE',
          ...(isHtml ? { documentState: 'HTML' as FeedDocumentState } : {}),
          latencyMs: hasHttp ? rsmc.latencyMs : null,
          lastFetch: null,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: this.lastSuccessfulByProvider.imdCyclone,
          httpStatus: hasHttp ? rsmc.status : null,
          endpoint: sanitizeUrl(this.rsmcUrl),
          finalUrl: rsmc.finalUrl ? sanitizeUrl(rsmc.finalUrl) : sanitizeUrl(this.rsmcUrl),
          contentType: rsmc.contentType,
          freshnessStatus: 'UNAVAILABLE',
          verifiedTimestamp: null,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: rsmc.ok
            ? 'RSMC homepage reachable, but no current parseable cyclone bulletin was verified.'
            : rsmc.error || 'RSMC New Delhi endpoint unreachable',
        };
      } else {
        imdCycloneHealth = {
          name: 'RSMC',
          status: 'UNAVAILABLE',
          providerTransport: 'ERROR',
          latencyMs: null,
          lastFetch: null,
          lastCheckedAt: fetchTimestamp,
          lastSuccessfulFetch: this.lastSuccessfulByProvider.imdCyclone,
          httpStatus: null,
          endpoint: sanitizeUrl(this.rsmcUrl),
          finalUrl: null,
          contentType: null,
          freshnessStatus: 'UNAVAILABLE',
          verifiedTimestamp: null,
          freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
          error: sanitizeErrorMessage(rsmcRes.reason, 'RSMC New Delhi endpoint unreachable'),
        };
      }
    }

    const imdCapEval = await this.evaluateRssFeedResult(
      imdCapRes,
      'IMD CAP RSS feed',
      'imdWarnings',
      'IMD CAP RSS',
      imdCapRssUrl,
      fetchTimestamp,
      remaining
    );

    const sachetEval: { health: CycloneProviderHealth; items: ParsedCapRssItem[] } =
      sachetRssUrl && sachetRes.status === 'fulfilled' && sachetRes.value
        ? await this.evaluateRssFeedResult(
            { status: 'fulfilled', value: sachetRes.value },
            'NDMA SACHET CAP feed',
            'sachet',
            'NDMA SACHET CAP',
            sachetRssUrl,
            fetchTimestamp,
            remaining
          )
        : sachetRssUrl && sachetRes.status === 'rejected'
        ? await this.evaluateRssFeedResult(
            sachetRes,
            'NDMA SACHET CAP feed',
            'sachet',
            'NDMA SACHET CAP',
            sachetRssUrl,
            fetchTimestamp,
            remaining
          )
        : {
            health: {
              name: 'SACHET',
              status: 'UNAVAILABLE',
              providerTransport: 'UNAVAILABLE',
              alertState: 'UNAVAILABLE',
              feedState: 'UNAVAILABLE',
              latencyMs: null,
              lastFetch: null,
              lastCheckedAt: fetchTimestamp,
              lastSuccessfulFetch: this.lastSuccessfulByProvider.sachet,
              httpStatus: null,
              endpoint: 'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile',
              finalUrl: null,
              contentType: null,
              freshnessStatus: 'UNAVAILABLE',
              verifiedTimestamp: null,
              newestItemAt: null,
              channelPubDate: null,
              itemCount: 0,
              ageHours: null,
              freshnessLimitHours: DEFAULT_RSS_MAX_AGE_HOURS,
              bodyPrefix: null,
              error: sachetValidation.reason || SACHET_NOT_CONFIGURED_ERROR,
            },
            items: [],
          };

    const archiveEval = this.getCachedArchiveEvaluation(Date.now());
    const imdWarningsHealth = imdCapEval.health;
    parsedCapItems.push(...imdCapEval.items);
    const sachetHealth = sachetEval.health;
    parsedCapItems.push(...sachetEval.items);

    const totalMs = Date.now() - startedAt;
    if (process.env.NODE_ENV !== 'test') {
      console.info(
        JSON.stringify({
          event: 'cyclone_ingestion_complete',
          requestId: requestId || null,
          durationMs: totalMs,
          budgetMs: this.TOTAL_INGESTION_BUDGET_MS,
          providers: {
            rsmc: { status: imdCycloneHealth.status, latencyMs: imdCycloneHealth.latencyMs },
            imdCap: {
              status: imdWarningsHealth.status,
              documentState: imdWarningsHealth.documentState,
              alertState: imdWarningsHealth.alertState,
              latencyMs: imdWarningsHealth.latencyMs,
            },
            sachet: {
              status: sachetHealth.status,
              documentState: sachetHealth.documentState,
              alertState: sachetHealth.alertState,
              latencyMs: sachetHealth.latencyMs,
            },
            imdArchive: { status: archiveEval.health.status, cached: Boolean(this.archiveCache) },
          },
        })
      );
    }

    if (archiveEval.system) {
      liveSystems.push(archiveEval.system);
    }

    // Parse live cyclonic disturbances directly from verified live SACHET / IMD CAP items
    let parsedCycloneFromCap = false;
    if (parsedCapItems.length > 0) {
      const cycloneCandidates = parsedCapItems.filter((item) =>
        /(cyclone|cyclonic|deep depression|depression|well[\s-]*marked low pressure|tropical storm)/i.test(
          `${item.title} ${item.description}`
        )
      );

      const seenNames = new Set<string>(liveSystems.map((s) => s.name.toLowerCase()));
      for (const item of cycloneCandidates) {
        const parsedDate = item.pubDate ? new Date(item.pubDate) : null;
        const issuedIso =
          parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : fetchTimestamp;
        const parsedSystem = parseCycloneBulletinText(item.description, {
          title: item.title,
          source: item.sourceName,
          sourceUrl: item.link,
          issuedAt: issuedIso,
          fetchedAt: fetchTimestamp,
        });

        if (parsedSystem) {
          parsedCycloneFromCap = true;
          const dedupKey = parsedSystem.name.toLowerCase();
          if (!seenNames.has(dedupKey)) {
            seenNames.add(dedupKey);
            liveSystems.push(parsedSystem);
          }
        }
      }
    }

    const imdArchiveHealth = archiveEval.health;
    const verifiedCycloneStatus: VerificationStatus =
      imdCycloneHealth.status === 'LIVE' || imdArchiveHealth.status === 'LIVE' || parsedCycloneFromCap
        ? 'LIVE'
        : imdCycloneHealth.status === 'STALE' || imdArchiveHealth.status === 'STALE'
        ? 'STALE'
        : imdArchiveHealth.status === 'ERROR'
        ? 'ERROR'
        : 'UNAVAILABLE';

    // Separated alert feed status: distinguish LIVE (populated fresh alerts) vs EMPTY vs STALE vs UNAVAILABLE.
    const alertStates = [imdWarningsHealth.alertState, sachetHealth.alertState];
    const alertState: AlertFeedState = alertStates.includes('LIVE')
      ? 'LIVE'
      : alertStates.includes('STALE')
      ? 'STALE'
      : alertStates.includes('EMPTY')
      ? 'EMPTY'
      : 'UNAVAILABLE';

    const verifiedAlertStatus: VerificationStatus =
      alertState === 'LIVE'
        ? 'LIVE'
        : alertState === 'STALE'
        ? 'STALE'
        : 'UNAVAILABLE';

    const verifiedNoActiveCyclone =
      verifiedCycloneStatus === 'LIVE' &&
      liveSystems.length === 0 &&
      (archiveEval.verifiedNoActiveCyclone ||
        verifiedNoActiveFromOutlook ||
        (useAuthApi && imdCycloneHealth.status === 'LIVE'));

    const cycloneSynopticState: CycloneSynopticState =
      verifiedCycloneStatus === 'LIVE' && liveSystems.length > 0
        ? 'LIVE'
        : verifiedNoActiveCyclone
        ? 'NO_SYSTEM_VERIFIED'
        : verifiedCycloneStatus === 'STALE'
        ? 'STALE'
        : 'UNAVAILABLE';

    const anyLive =
      imdCycloneHealth.status === 'LIVE' ||
      imdWarningsHealth.status === 'LIVE' ||
      sachetHealth.status === 'LIVE' ||
      imdArchiveHealth.status === 'LIVE';

    if (!anyLive) {
      return {
        systems: [],
        activeCount: 0,
        selectedSystemId: null,
        regionalWarnings: ALL_36_INDIA_REGIONS.map((region) => ({
          regionCode: region.code,
          regionName: region.name,
          regionType: region.type,
          warningLevel: 'UNKNOWN',
          hazards: [],
          affectedDistricts: [],
          sourceWarnings: [],
          validFrom: '',
          validUntil: 'Upstream cyclone & bulletin feed could not be verified',
          lastUpdated: fetchTimestamp,
          status: 'DATA_UNAVAILABLE',
        })),
        stateCount: ALL_36_INDIA_REGIONS.filter((r) => r.type === 'STATE').length,
        utCount: ALL_36_INDIA_REGIONS.filter((r) => r.type === 'UNION_TERRITORY').length,
        totalRegions: ALL_36_INDIA_REGIONS.length,
        lastSync: fetchTimestamp,
        dataStatus: 'UNAVAILABLE',
        dataState: 'UNAVAILABLE',
        verifiedCycloneStatus,
        verifiedAlertStatus,
        alertState,
        cycloneSynopticState,
        verifiedNoActiveCyclone: false,
        providerHealth: {
          imdCyclone: imdCycloneHealth,
          imdWarnings: imdWarningsHealth,
          sachet: sachetHealth,
          imdArchive: imdArchiveHealth,
        },
      };
    }

    const regionalWarnings =
      parsedCapItems.length > 0
        ? deriveRegionalWarningsFromCapItems(parsedCapItems, fetchTimestamp)
        : verifiedNoActiveCyclone || imdCycloneHealth.status === 'LIVE' || imdArchiveHealth.status === 'LIVE'
        ? undefined
        : ALL_36_INDIA_REGIONS.map((region) => ({
            regionCode: region.code,
            regionName: region.name,
            regionType: region.type,
            warningLevel: 'UNKNOWN' as WarningLevel,
            hazards: [],
            affectedDistricts: [],
            sourceWarnings: [],
            validFrom: '',
            validUntil: 'Official cyclone bulletin unverified (no active CAP alerts received)',
            lastUpdated: fetchTimestamp,
            status: 'DATA_UNAVAILABLE' as RegionalWarningState,
          }));

    const payload = this.buildTruthfulSynopticPayload(
      fetchTimestamp,
      {
        imdCyclone: imdCycloneHealth,
        imdWarnings: imdWarningsHealth,
        sachet: sachetHealth,
        imdArchive: imdArchiveHealth,
      },
      liveSystems,
      regionalWarnings
    );

    return {
      ...payload,
      verifiedCycloneStatus,
      verifiedAlertStatus,
      alertState,
      cycloneSynopticState,
      verifiedNoActiveCyclone,
    };
  }

  /**
   * Truthful synoptic payload grounded in verified live CAP RSS / IMD Archive / IMD API ingestion.
   * Never fabricates active cyclones, forecast tracks, or regional warnings.
   */
  private buildTruthfulSynopticPayload(
    fetchTimestamp: string,
    health?: CyclonePayload['providerHealth'],
    systems: WeatherSystemEvent[] = [],
    parsedRegionalWarnings?: RegionalWarningStatus[]
  ): CyclonePayload {
    const regionalWarnings: RegionalWarningStatus[] =
      parsedRegionalWarnings ||
      ALL_36_INDIA_REGIONS.map((region) => ({
        regionCode: region.code,
        regionName: region.name,
        regionType: region.type,
        warningLevel: 'NO_WARNING',
        hazards: [],
        affectedDistricts: [],
        sourceWarnings: [],
        validFrom: fetchTimestamp,
        validUntil: 'Routine Synoptic Surveillance',
        lastUpdated: fetchTimestamp,
        status: 'NO_ACTIVE_WARNING',
      }));

    const states = regionalWarnings.filter((r) => r.regionType === 'STATE');
    const uts = regionalWarnings.filter((r) => r.regionType === 'UNION_TERRITORY');
    const activeSystems = systems.filter((s) => s.status === 'ACTIVE' || s.status === 'WEAKENED');

    const resolvedHealth: CyclonePayload['providerHealth'] = health || {
      imdCyclone: { name: 'RSMC', status: 'UNAVAILABLE' as const, latencyMs: null, lastFetch: null },
      imdWarnings: { name: 'IMD CAP', status: 'UNAVAILABLE' as const, latencyMs: null, lastFetch: null },
      sachet: { name: 'SACHET', status: 'UNAVAILABLE' as const, latencyMs: null, lastFetch: null },
      imdArchive: { name: 'IMD Archive', status: 'UNAVAILABLE' as const, latencyMs: null, lastFetch: null },
    };
    const isLive =
      resolvedHealth.imdCyclone.status === 'LIVE' ||
      resolvedHealth.imdWarnings.status === 'LIVE' ||
      resolvedHealth.sachet.status === 'LIVE' ||
      resolvedHealth.imdArchive?.status === 'LIVE';
    const feedState = isLive ? 'LIVE' : 'UNAVAILABLE';

    return {
      systems,
      activeCount: activeSystems.length,
      selectedSystemId: activeSystems[0]?.id || systems[0]?.id || null,
      regionalWarnings,
      stateCount: states.length,
      utCount: uts.length,
      totalRegions: regionalWarnings.length,
      lastSync: fetchTimestamp,
      dataStatus: feedState,
      dataState: feedState,
      providerHealth: resolvedHealth,
    };
  }

  private async fetchWithTimeout(
    url: string,
    timeoutMs = 4500,
    options: {
      etag?: string | null;
      lastModified?: string | null;
      accept?: string;
      userAgent?: string;
      retryTransientOnce?: boolean;
    } = {}
  ): Promise<UpstreamFetchResult> {
    if (timeoutMs <= 0) {
      return {
        ok: false,
        status: 0,
        body: '',
        latencyMs: 0,
        contentType: null,
        finalUrl: sanitizeUrl(url),
        bodyPrefix: null,
        retryCount: 0,
        error: 'TIME_BUDGET_EXCEEDED: no remaining request budget.',
      };
    }

    const sourceKey = this.deriveSourceKey(url);
    const activeCooldown = this.getSourceCooldownStatus(sourceKey);
    if (activeCooldown.active) {
      return {
        ok: false,
        status: 429,
        body: '',
        latencyMs: 0,
        contentType: null,
        finalUrl: sanitizeUrl(url),
        bodyPrefix: null,
        retryCount: 0,
        retryAfterMs: activeCooldown.retryAfterSeconds * 1000,
        cooldownUntilMs: activeCooldown.cooldownUntilMs,
        errorCode: 'RATE_LIMITED',
        error: `Upstream HTTP 429 cooldown active for ${sourceKey}. Retry after ${activeCooldown.retryAfterSeconds}s.`,
      };
    }

    const maxAttempts = options.retryTransientOnce ? 2 : 1;
    let lastResult: UpstreamFetchResult | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        const jitterMs = 250 + Math.floor(Math.random() * 250);
        await new Promise((resolve) => setTimeout(resolve, jitterMs));
      }

      const start = Date.now();
      const controller = new AbortController();
      let didTimeout = false;
      let rejectAbort: ((reason: Error) => void) | null = null;
      const abortPromise = new Promise<never>((_, reject) => {
        rejectAbort = reject;
      });
      const timer = setTimeout(() => {
        didTimeout = true;
        controller.abort();
        if (rejectAbort) {
          const timeoutErr = new Error(`Timed out after ${timeoutMs}ms`);
          timeoutErr.name = 'AbortError';
          rejectAbort(timeoutErr);
        }
      }, timeoutMs);

      const headers: Record<string, string> = {
        'User-Agent':
          options.userAgent ||
          'MAUSAM-Atmospheric-Intelligence/1.0 (+https://mausamgovt.vercel.app)',
        Accept:
          options.accept ||
          'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5',
      };
      if (options.etag) headers['If-None-Match'] = options.etag;
      if (options.lastModified) headers['If-Modified-Since'] = options.lastModified;

      try {
        const result = await Promise.race([
          (async (): Promise<UpstreamFetchResult> => {
            const res = await fetch(url, {
              method: 'GET',
              redirect: 'follow',
              headers,
              signal: controller.signal,
            });

            const contentType = res.headers?.get?.('content-type') || null;
            const etag = res.headers?.get?.('etag') || null;
            const lastModified = res.headers?.get?.('last-modified') || null;
            const retryAfterHeader = res.headers?.get?.('retry-after') || null;
            const finalUrl = sanitizeUrl(res.url || url);

            if (res.status === 304) {
              this.clearSourceCooldownOnSuccess(sourceKey);
              return {
                ok: false,
                status: 304,
                body: '',
                latencyMs: Date.now() - start,
                contentType,
                finalUrl,
                etag,
                lastModified,
                notModified: true,
                bodyPrefix: null,
                retryCount: attempt,
                error: null,
              };
            }

            if (res.status === 429) {
              const cd = this.recordSourceRateLimit(sourceKey, retryAfterHeader, 429, Date.now());
              const retrySec = Math.max(1, Math.ceil((cd.cooldownUntilMs - Date.now()) / 1000));
              return {
                ok: false,
                status: 429,
                body: '',
                latencyMs: Date.now() - start,
                contentType,
                finalUrl,
                etag,
                lastModified,
                bodyPrefix: null,
                retryCount: attempt,
                retryAfterMs: cd.retryAfterMs,
                cooldownUntilMs: cd.cooldownUntilMs,
                errorCode: 'RATE_LIMITED',
                error: `HTTP 429 Too Many Requests from ${sourceKey}. Retry after ${retrySec}s.`,
              };
            }

            // IMPORTANT: keep the abort timer active while reading the body so stalls abort too.
            const text = await res.text();
            if (res.ok) {
              this.clearSourceCooldownOnSuccess(sourceKey);
            }
            return {
              ok: res.ok,
              status: res.status,
              body: text,
              latencyMs: Date.now() - start,
              contentType,
              finalUrl,
              etag,
              lastModified,
              bodyPrefix: sanitizeBodyPrefix(text),
              retryCount: attempt,
              errorCode: res.ok
                ? null
                : res.status === 401 || res.status === 403
                ? 'AUTH_ERROR'
                : res.status >= 500
                ? 'UPSTREAM_5XX'
                : 'UNAVAILABLE',
              error: res.ok
                ? null
                : sanitizeErrorMessage(
                    `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`,
                    'HTTP error'
                  ),
            };
          })(),
          abortPromise,
        ]);

        // Retry ONCE only on 5xx transient errors when explicitly opted in; never retry on 4xx or 429.
        if (!result.ok && result.status >= 500 && attempt + 1 < maxAttempts) {
          lastResult = result;
          continue;
        }
        return result;
      } catch (err: unknown) {
        const isAbort =
          didTimeout ||
          (err instanceof Error && err.name === 'AbortError') ||
          (typeof DOMException !== 'undefined' &&
            err instanceof DOMException &&
            err.name === 'AbortError');
        lastResult = {
          ok: false,
          status: 0,
          body: '',
          latencyMs: Date.now() - start,
          contentType: null,
          finalUrl: sanitizeUrl(url),
          bodyPrefix: null,
          retryCount: attempt,
          errorCode: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
          error: isAbort
            ? `Request timed out after ${timeoutMs}ms`
            : sanitizeErrorMessage(err, 'Upstream network error'),
        };
        if (attempt + 1 < maxAttempts) {
          continue;
        }
        return lastResult;
      } finally {
        clearTimeout(timer);
      }
    }

    return lastResult!;
  }

  private async fetchBinaryWithTimeout(
    url: string,
    timeoutMs = 10000
  ): Promise<UpstreamBinaryFetchResult> {
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': 'MAUSAM-Atmospheric-Intelligence/1.0 (+https://mausamgovt.vercel.app)',
          Accept: 'application/pdf, application/octet-stream;q=0.8, */*;q=0.1',
        },
        signal: controller.signal,
      });

      const contentType = res.headers?.get?.('content-type') || null;
      const finalUrl = sanitizeUrl(res.url || url);

      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          data: null,
          latencyMs: Date.now() - start,
          contentType,
          finalUrl,
          error: sanitizeErrorMessage(
            `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`,
            'HTTP error'
          ),
        };
      }

      const arrayBuf = await res.arrayBuffer();
      const latencyMs = Date.now() - start;
      if (arrayBuf.byteLength > MAX_PDF_BYTES) {
        return {
          ok: false,
          status: res.status,
          data: null,
          latencyMs,
          contentType,
          finalUrl,
          error: `Bulletin PDF exceeds maximum allowed size (${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB).`,
        };
      }

      return {
        ok: true,
        status: res.status,
        data: new Uint8Array(arrayBuf),
        latencyMs,
        contentType,
        finalUrl,
        error: null,
      };
    } catch (err: unknown) {
      const isAbort =
        (err instanceof Error && err.name === 'AbortError') ||
        (typeof DOMException !== 'undefined' &&
          err instanceof DOMException &&
          err.name === 'AbortError');
      return {
        ok: false,
        status: 0,
        data: null,
        latencyMs: null,
        contentType: null,
        finalUrl: null,
        error: isAbort
          ? `PDF request timed out after ${timeoutMs}ms`
          : sanitizeErrorMessage(err, 'PDF download failed'),
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export const cycloneIngestionService = CycloneIngestionService.getInstance();

export const SERVER_RESPONSE_BUDGET_MS = 10_000;
let activeServerResponseBudgetMs = SERVER_RESPONSE_BUDGET_MS;

export function setServerResponseBudgetMsForTesting(ms: number | null): void {
  activeServerResponseBudgetMs = ms !== null && ms > 0 ? ms : SERVER_RESPONSE_BUDGET_MS;
}

/**
 * Primary Vercel & Express API Handler (/api/cyclone)
 */
export default async function cycloneHandler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, {});
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(
      res,
      405,
      { error: 'Method Not Allowed', status: 'ERROR' },
      { 'Cache-Control': 'no-store' }
    );
  }

  const rawRequestId =
    (typeof req.headers?.['x-mausam-request-id'] === 'string' &&
      req.headers['x-mausam-request-id']) ||
    (typeof req.headers?.get === 'function' && req.headers.get('x-mausam-request-id')) ||
    '';
  const requestId =
    rawRequestId.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64) ||
    `ms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const handlerStartedAt = Date.now();
  const serverTimingHeader = () => `app;dur=${Date.now() - handlerStartedAt}`;

  const query = parseQuery(req);
  const mode = (query.mode || 'bundle').toString().toLowerCase();
  const force = query.force === '1' || query.refresh === 'true';

  // Fast health endpoint: NEVER invokes ingestLiveCycloneData() or external upstream fetches.
  if (mode === 'health') {
    const snapshot = cycloneIngestionService.getFastHealthSnapshot(requestId);
    return sendJson(res, 200, snapshot, {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'X-MAUSAM-Request-ID': requestId,
      'Server-Timing': serverTimingHeader(),
    });
  }

  // Dedicated archive refresh endpoint: isolated from synchronous bundle requests.
  if (mode === 'archive') {
    try {
      const evalResult = await cycloneIngestionService.fetchImdBulletinArchive(
        new Date().toISOString(),
        Date.now(),
        force
      );
      return sendJson(
        res,
        200,
        {
          status: evalResult.health.status,
          verifiedNoActiveCyclone: evalResult.verifiedNoActiveCyclone,
          hasSystem: Boolean(evalResult.system),
          system: evalResult.system,
          health: evalResult.health,
          requestId,
        },
        {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'X-MAUSAM-Request-ID': requestId,
          'Server-Timing': serverTimingHeader(),
        }
      );
    } catch (err: unknown) {
      return sendJson(
        res,
        200,
        {
          status: 'UNAVAILABLE',
          verifiedNoActiveCyclone: false,
          hasSystem: false,
          system: null,
          error: sanitizeErrorMessage(err, 'IMD archive refresh failed'),
          requestId,
        },
        {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'X-MAUSAM-Request-ID': requestId,
          'Server-Timing': serverTimingHeader(),
        }
      );
    }
  }

  try {
    const responseBudgetMs = activeServerResponseBudgetMs;
    const pendingPayload = cycloneIngestionService.getCyclonePayload(force, requestId);
    // Prevent late rejections from becoming unhandledRejection if the deadline wins.
    pendingPayload.catch(() => {});

    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    let payloadOrDeadline: CyclonePayload | null;
    try {
      payloadOrDeadline = await Promise.race<CyclonePayload | null>([
        pendingPayload,
        new Promise<null>((resolve) => {
          deadlineTimer = setTimeout(() => resolve(null), responseBudgetMs);
        }),
      ]);
    } finally {
      if (deadlineTimer) clearTimeout(deadlineTimer);
    }

    if (payloadOrDeadline === null) {
      const fallback = cycloneIngestionService.getDeadlineFallbackPayload();

      console.warn(
        JSON.stringify({
          event: 'cyclone_gateway_response_deadline',
          requestId,
          mode,
          budgetMs: responseBudgetMs,
          durationMs: Date.now() - handlerStartedAt,
          at: new Date().toISOString(),
          fallbackStatus: fallback.dataStatus,
        })
      );

      return sendJson(res, 200, fallback, {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'X-MAUSAM-Request-ID': requestId,
        'X-MAUSAM-Gateway-Deadline': String(responseBudgetMs),
        'Server-Timing': serverTimingHeader(),
      });
    }

    const payload = payloadOrDeadline;
    const isRateLimitedPayload =
      payload.staleReason === 'rate_limited' || payload.lastError?.code === 'RATE_LIMITED';
    const retryAfterHdr =
      isRateLimitedPayload && payload.retryAfterSeconds && payload.retryAfterSeconds > 0
        ? { 'Retry-After': String(Math.ceil(payload.retryAfterSeconds)) }
        : {};
    const cacheHeader =
      force || payload.dataStatus !== 'LIVE'
        ? 'no-cache, no-store, must-revalidate'
        : 'public, s-maxage=600, stale-while-revalidate=1800';

    if (process.env.NODE_ENV !== 'test') {
      console.info(
        JSON.stringify({
          event: 'cyclone_gateway_response',
          requestId,
          mode,
          durationMs: Date.now() - handlerStartedAt,
          status: payload.dataStatus,
          staleReason: payload.staleReason ?? null,
          retryAfterSeconds: payload.retryAfterSeconds ?? null,
        })
      );
    }

    switch (mode) {
      case 'system':
      case 'active': {
        if (payload.verifiedCycloneStatus !== 'LIVE' && payload.dataStatus !== 'CACHED') {
          return sendJson(
            res,
            200,
            {
              status: 'DATA_UNAVAILABLE',
              staleReason: payload.staleReason ?? null,
              retryAfterSeconds: payload.retryAfterSeconds ?? null,
              cooldownUntil: payload.cooldownUntil ?? null,
              message: isRateLimitedPayload
                ? 'Live cyclone feed temporarily rate-limited. Verified synoptic status could not be refreshed.'
                : 'Live cyclone bulletin could not be verified from upstream RSMC/IMD/SACHET servers.',
            },
            {
              'Cache-Control': 'no-cache, no-store, must-revalidate',
              'X-MAUSAM-Request-ID': requestId,
              'Server-Timing': serverTimingHeader(),
              ...retryAfterHdr,
            }
          );
        }
        const active = payload.systems.find((s) => s.status === 'ACTIVE') || null;
        if (!active && !payload.verifiedNoActiveCyclone && payload.dataStatus !== 'CACHED') {
          return sendJson(
            res,
            200,
            {
              status: 'DATA_UNAVAILABLE',
              staleReason: payload.staleReason ?? null,
              retryAfterSeconds: payload.retryAfterSeconds ?? null,
              cooldownUntil: payload.cooldownUntil ?? null,
              message: 'No active cyclone bulletin verified. Alert feed alone does not confirm an all-clear.',
            },
            {
              'Cache-Control': 'no-cache, no-store, must-revalidate',
              'X-MAUSAM-Request-ID': requestId,
              'Server-Timing': serverTimingHeader(),
              ...retryAfterHdr,
            }
          );
        }
        return sendJson(
          res,
          200,
          active || {
            status: 'NO_ACTIVE_SYSTEM',
            message: 'No active cyclonic disturbance in Indian seas',
          },
          {
            'Cache-Control': cacheHeader,
            'X-MAUSAM-Request-ID': requestId,
            'Server-Timing': serverTimingHeader(),
            ...retryAfterHdr,
          }
        );
      }

      case 'regions':
      case 'states': {
        return sendJson(res, 200, payload.regionalWarnings, {
          'Cache-Control': cacheHeader,
          'X-MAUSAM-Request-ID': requestId,
          'Server-Timing': serverTimingHeader(),
          ...retryAfterHdr,
        });
      }

      case 'bundle':
      default: {
        return sendJson(res, 200, payload, {
          'Cache-Control': cacheHeader,
          'X-MAUSAM-Request-ID': requestId,
          'Server-Timing': serverTimingHeader(),
          ...retryAfterHdr,
        });
      }
    }
  } catch (err: unknown) {
    return sendJson(
      res,
      500,
      {
        error: sanitizeErrorMessage(err, 'Cyclone service failure'),
        status: 'ERROR',
        requestId,
      },
      {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'X-MAUSAM-Request-ID': requestId,
        'Server-Timing': serverTimingHeader(),
      }
    );
  }
}
