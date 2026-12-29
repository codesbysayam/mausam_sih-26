// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Consolidated Radar Gateway (/api/radar)
// Multiplexed via mode query parameter: metadata | frames | stations | satellite
// Strictly truthful: no fake frames, no fabricated echoes, UNAVAILABLE if offline
// Self-contained to guarantee zero module resolution errors in Vercel serverless.
// ====================================================================

function sendJson(res: any, status: number, data: any, customHeaders: Record<string, string> = {}) {
  const payload = JSON.stringify(data);
  const defaultHeaders: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload, 'utf8').toString(),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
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

const IMD_RADAR_STATIONS = [
  { id: 'PARADIP', name: 'Paradip DWR', state: 'Odisha', lat: 20.316, lon: 86.708, band: 'S-band', status: 'CATALOGED' },
  { id: 'GOPALPUR', name: 'Gopalpur DWR', state: 'Odisha', lat: 19.31, lon: 84.97, band: 'S-band', status: 'CATALOGED' },
  { id: 'KOLKATA', name: 'Kolkata DWR', state: 'West Bengal', lat: 22.57, lon: 88.36, band: 'S-band', status: 'CATALOGED' },
  { id: 'VISAKHAPATNAM', name: 'Visakhapatnam DWR', state: 'Andhra Pradesh', lat: 17.68, lon: 83.21, band: 'S-band', status: 'CATALOGED' },
  { id: 'CHENNAI', name: 'Chennai DWR', state: 'Tamil Nadu', lat: 13.08, lon: 80.27, band: 'S-band', status: 'CATALOGED' },
  { id: 'MUMBAI', name: 'Mumbai DWR', state: 'Maharashtra', lat: 18.92, lon: 72.83, band: 'S-band', status: 'CATALOGED' },
  { id: 'DELHI', name: 'Delhi Palam DWR', state: 'Delhi', lat: 28.58, lon: 77.11, band: 'S-band', status: 'CATALOGED' },
  { id: 'BHUJ', name: 'Bhuj DWR', state: 'Gujarat', lat: 23.24, lon: 69.66, band: 'S-band', status: 'CATALOGED' },
];

const RAINVIEWER_METADATA_URL = 'https://api.rainviewer.com/public/weather-maps.json';
const RAINVIEWER_MAX_NATIVE_ZOOM = 7;
const ALLOWED_RAINVIEWER_HOSTNAME_RE = /^(?:[a-z0-9-]+\.)?rainviewer\.com$/i;
const VALID_RAINVIEWER_PATH_RE = /^\/[a-zA-Z0-9_./-]+$/;

interface ValidatedRainViewerPayload {
  version: string;
  generated?: number;
  host: string;
  radar: {
    past: Array<{ time: number; path: string }>;
    nowcast: Array<{ time: number; path: string }>;
  };
  satellite: { infrared: unknown[] };
  maxNativeZoom: number;
  stale: boolean;
}

function isAllowedRainViewerHost(rawHost?: unknown): rawHost is string {
  if (typeof rawHost !== 'string' || !rawHost.trim()) return false;
  try {
    const parsed = new URL(rawHost.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return false;
    if (parsed.pathname !== '/' && parsed.pathname !== '') return false;
    return ALLOWED_RAINVIEWER_HOSTNAME_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

function isValidFramePath(rawPath: unknown): rawPath is string {
  if (typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('//')) return false;
  return VALID_RAINVIEWER_PATH_RE.test(trimmed);
}

function normalizeTileUrl(host: string, path: string): string {
  if (!isAllowedRainViewerHost(host) || !isValidFramePath(path)) return '';
  const cleanHost = host.trim().replace(/\/+$/, '');
  const cleanPath = path.trim().replace(/^\/+|\/+$/g, '');
  return cleanPath ? `${cleanHost}/${cleanPath}/256/{z}/{x}/{y}/2/1_1.png` : '';
}

function validateRainViewerPayload(raw: any): ValidatedRainViewerPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!isAllowedRainViewerHost(raw.host)) return null;
  const cleanHost = raw.host.trim().replace(/\/+$/, '');

  const normalizeFrames = (list: unknown): Array<{ time: number; path: string }> => {
    if (!Array.isArray(list)) return [];
    const byTime = new Map<number, { time: number; path: string }>();
    for (const item of list) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as any).time === 'number' &&
        Number.isFinite((item as any).time) &&
        (item as any).time > 0 &&
        isValidFramePath((item as any).path)
      ) {
        const t = (item as any).time;
        byTime.set(t, { time: t, path: (item as any).path.trim() });
      }
    }
    return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  };

  const past = normalizeFrames(raw.radar?.past);
  const nowcast = normalizeFrames(raw.radar?.nowcast);
  const infrared = normalizeFrames(raw.satellite?.infrared);
  if (past.length === 0) return null;

  const latestAgeMinutes = (Date.now() / 1000 - past[past.length - 1].time) / 60;

  return {
    version: String(raw.version ?? '2.0'),
    generated: typeof raw.generated === 'number' && Number.isFinite(raw.generated) ? raw.generated : undefined,
    host: cleanHost,
    radar: { past, nowcast },
    satellite: { infrared },
    maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
    stale: latestAgeMinutes > 120,
  };
}

interface RadarCacheEntry {
  payload: any;
  expiresAt: number;
  staleUntil: number;
  cacheControl: string;
}

const radarResponseCache = new Map<string, RadarCacheEntry>();
let inFlightRainViewer: Promise<ValidatedRainViewerPayload> | null = null;

function getCachedRadar(key: string): { entry: RadarCacheEntry; isFresh: boolean } | null {
  const entry = radarResponseCache.get(key);
  if (!entry) return null;
  const now = Date.now();
  if (now <= entry.expiresAt) return { entry, isFresh: true };
  if (now <= entry.staleUntil) return { entry, isFresh: false };
  radarResponseCache.delete(key);
  return null;
}

function setCachedRadar(key: string, payload: any, ttlMs: number, staleMs: number, cacheControl: string) {
  const now = Date.now();
  radarResponseCache.set(key, {
    payload,
    expiresAt: now + ttlMs,
    staleUntil: now + ttlMs + staleMs,
    cacheControl,
  });
}

async function fetchValidatedRainViewer(): Promise<ValidatedRainViewerPayload> {
  if (inFlightRainViewer) return inFlightRainViewer;
  const task = (async () => {
    const response = await fetch(RAINVIEWER_METADATA_URL, {
      headers: { 'User-Agent': 'Mausam-Radar/1.0' },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) {
      throw new Error(`RainViewer HTTP ${response.status}`);
    }
    const raw = await response.json();
    const validated = validateRainViewerPayload(raw);
    if (!validated) {
      throw new Error('RainViewer metadata failed validation');
    }
    return validated;
  })();

  inFlightRainViewer = task.finally(() => {
    if (inFlightRainViewer === task) {
      inFlightRainViewer = null;
    }
  });
  return inFlightRainViewer;
}

export default async function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, {});
  }

  const query = parseQuery(req);
  const mode = (query.mode || 'metadata').toString().toLowerCase();

  try {
    switch (mode) {
      case 'stations': {
        return sendJson(res, 200, IMD_RADAR_STATIONS, {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=1200',
        });
      }

      case 'satellite': {
        const channel = (query.channel || query.type || 'ir1').toString().toLowerCase();
        const cacheKey = `satellite:${channel}`;
        const cached = getCachedRadar(cacheKey);
        if (cached?.isFresh) {
          return sendJson(res, 200, cached.entry.payload, { 'Cache-Control': cached.entry.cacheControl });
        }

        const urls: Record<string, string> = {
          ir1: 'https://mausam.imd.gov.in/Satellite/Converted/IR1.gif',
          vis: 'https://mausam.imd.gov.in/Satellite/Converted/VIS.gif',
          wv: 'https://mausam.imd.gov.in/Satellite/Converted/WV.gif',
          rgb: 'https://mausam.imd.gov.in/Satellite/Converted/RGB.gif',
        };
        const imageUrl = urls[channel] || urls.ir1;
        const headRes = await fetch(imageUrl, {
          method: 'HEAD',
          signal: AbortSignal.timeout(4500),
        }).catch(() => null);
        const isImage = Boolean(headRes?.ok && (headRes.headers.get('content-type') || '').startsWith('image/'));
        if (!isImage && cached) {
          return sendJson(res, 200, { ...cached.entry.payload, stale: true }, { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=180' });
        }
        const payload = {
          ok: isImage,
          channel,
          satellite: 'INSAT-3D / INSAT-3DR',
          source: 'ISRO MOSDAC / IMD',
          imageUrl: isImage ? imageUrl : null,
          status: isImage ? 'LIVE' : 'UNAVAILABLE',
          observedAt: isImage ? new Date().toISOString() : null,
          message: isImage ? null : 'Official INSAT satellite image is temporarily unreachable.',
          provenance: {
            badge: 'SATELLITE',
            instrument: 'INSAT-3D/3DR Imager',
            productType: 'CONVERTED_SECTOR_GIF',
            productVersion: 'IMD public converted imagery feed',
            isModelOutput: false,
            qcFlagsSupported: false,
          },
        };
        const cacheControl = isImage
          ? 'public, s-maxage=300, stale-while-revalidate=600'
          : 'no-store';
        if (isImage) {
          setCachedRadar(cacheKey, payload, 5 * 60 * 1000, 10 * 60 * 1000, cacheControl);
        }
        return sendJson(res, 200, payload, { 'Cache-Control': cacheControl });
      }

      case 'frames': {
        const cached = getCachedRadar('frames');
        if (cached?.isFresh) {
          return sendJson(res, 200, cached.entry.payload, { 'Cache-Control': cached.entry.cacheControl });
        }

        const validated = await fetchValidatedRainViewer();
        const past = validated.radar.past.map((f) => ({
          time: f.time,
          path: f.path,
          tileUrl: normalizeTileUrl(validated.host, f.path),
        }));
        const nowcast = validated.radar.nowcast.map((f) => ({
          time: f.time,
          path: f.path,
          tileUrl: normalizeTileUrl(validated.host, f.path),
        }));

        const payload = {
          status: validated.stale ? 'STALE' : 'LIVE',
          host: validated.host,
          past,
          nowcast,
          count: past.length + nowcast.length,
          maxNativeZoom: validated.maxNativeZoom,
          lastUpdated: past[past.length - 1].time,
          provenance: {
            badge: 'OBS',
            productType: 'RASTER_RADAR_MOSAIC',
            upstreamProvider: 'RainViewer Public Weather Maps',
            rawDbzAvailable: false,
            rgbToDbzConversionPermitted: false,
            isModelOutput: false,
          },
        };
        const cacheControl = 'public, s-maxage=120, stale-while-revalidate=600';
        setCachedRadar('frames', payload, 2 * 60 * 1000, 10 * 60 * 1000, cacheControl);
        return sendJson(res, 200, payload, { 'Cache-Control': cacheControl });
      }

      case 'metadata':
      default: {
        const cached = getCachedRadar('metadata');
        if (cached?.isFresh) {
          return sendJson(res, 200, cached.entry.payload, { 'Cache-Control': cached.entry.cacheControl });
        }

        const validated = await fetchValidatedRainViewer();
        const payload = {
          ...validated,
          provenance: {
            badge: 'OBS',
            productType: 'RASTER_RADAR_MOSAIC',
            upstreamProvider: 'RainViewer Public Weather Maps',
            rawDbzAvailable: false,
            rgbToDbzConversionPermitted: false,
            isModelOutput: false,
          },
        };
        const cacheControl = 'public, s-maxage=120, stale-while-revalidate=600';
        setCachedRadar('metadata', payload, 2 * 60 * 1000, 10 * 60 * 1000, cacheControl);
        return sendJson(res, 200, payload, { 'Cache-Control': cacheControl });
      }
    }
  } catch (err: any) {
    const cacheKey = mode === 'frames' ? 'frames' : mode === 'metadata' ? 'metadata' : '';
    const staleEntry = cacheKey ? getCachedRadar(cacheKey) : null;
    if (staleEntry) {
      return sendJson(
        res,
        200,
        { ...staleEntry.entry.payload, stale: true },
        { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' }
      );
    }

    const unavailablePayload = {
      status: 'UNAVAILABLE',
      available: false,
      message: 'Radar telemetry is currently unavailable from upstream provider',
      version: '2.0',
      host: '',
      radar: { past: [], nowcast: [] },
      satellite: { infrared: [] },
      maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
      error: err?.message,
    };
    return sendJson(res, 200, unavailablePayload, {
      'Cache-Control': 'no-store',
    });
  }
}
