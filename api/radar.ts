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

interface RadarCacheEntry {
  payload: any;
  expiresAt: number;
  cacheControl: string;
}

const radarResponseCache = new Map<string, RadarCacheEntry>();

function getCachedRadar(key: string): RadarCacheEntry | null {
  const entry = radarResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    radarResponseCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedRadar(key: string, payload: any, ttlMs: number, cacheControl: string) {
  radarResponseCache.set(key, {
    payload,
    expiresAt: Date.now() + ttlMs,
    cacheControl,
  });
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
        if (cached) {
          return sendJson(res, 200, cached.payload, { 'Cache-Control': cached.cacheControl });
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
        const payload = {
          ok: isImage,
          channel,
          satellite: 'INSAT-3D / INSAT-3DR',
          source: 'ISRO MOSDAC / IMD',
          imageUrl: isImage ? imageUrl : null,
          status: isImage ? 'LIVE' : 'UNAVAILABLE',
          observedAt: isImage ? new Date().toISOString() : null,
          message: isImage ? null : 'Official INSAT satellite image is temporarily unreachable.',
        };
        const cacheControl = isImage
          ? 'public, s-maxage=300, stale-while-revalidate=600'
          : 'public, s-maxage=60, stale-while-revalidate=180';
        setCachedRadar(cacheKey, payload, isImage ? 5 * 60 * 1000 : 60 * 1000, cacheControl);
        return sendJson(res, 200, payload, { 'Cache-Control': cacheControl });
      }

      case 'frames': {
        const cached = getCachedRadar('frames');
        if (cached) {
          return sendJson(res, 200, cached.payload, { 'Cache-Control': cached.cacheControl });
        }

        const response = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
          headers: { 'User-Agent': 'Mausam-Radar/1.0' },
          signal: AbortSignal.timeout(6500),
        });
        if (!response.ok) {
          throw new Error(`RainViewer HTTP ${response.status}`);
        }
        const data = await response.json();
        const host = String(data?.host || 'https://tilecache.rainviewer.com').replace(/\/+$/, '');
        const normalizeTileUrl = (path?: string) => {
          const cleanPath = String(path || '').replace(/^\/+|\/+$/g, '');
          return cleanPath ? `${host}/${cleanPath}/256/{z}/{x}/{y}/2/1_1.png` : '';
        };
        const past = (data?.radar?.past || []).map((f: any) => ({
          time: f.time,
          path: f.path,
          tileUrl: normalizeTileUrl(f.path),
        }));
        const nowcast = (data?.radar?.nowcast || []).map((f: any) => ({
          time: f.time,
          path: f.path,
          tileUrl: normalizeTileUrl(f.path),
        }));

        const payload = {
          status: 'LIVE',
          host,
          past,
          nowcast,
          count: past.length + nowcast.length,
          lastUpdated: past.length > 0 ? past[past.length - 1].time : Date.now(),
        };
        const cacheControl = 'public, s-maxage=120, stale-while-revalidate=600';
        setCachedRadar('frames', payload, 2 * 60 * 1000, cacheControl);
        return sendJson(res, 200, payload, { 'Cache-Control': cacheControl });
      }

      case 'metadata':
      default: {
        const cached = getCachedRadar('metadata');
        if (cached) {
          return sendJson(res, 200, cached.payload, { 'Cache-Control': cached.cacheControl });
        }

        const response = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
          headers: { 'User-Agent': 'Mausam-Radar/1.0' },
          signal: AbortSignal.timeout(6500),
        });
        if (!response.ok) {
          throw new Error(`RainViewer HTTP ${response.status}`);
        }
        const data = await response.json();
        const cacheControl = 'public, s-maxage=120, stale-while-revalidate=600';
        setCachedRadar('metadata', data, 2 * 60 * 1000, cacheControl);
        return sendJson(res, 200, data, { 'Cache-Control': cacheControl });
      }
    }
  } catch (err: any) {
    const unavailablePayload = {
      status: 'UNAVAILABLE',
      available: false,
      message: 'Radar telemetry is currently unavailable from upstream provider',
      version: '2.0',
      host: '',
      radar: { past: [], nowcast: [] },
      satellite: { infrared: [] },
      error: err?.message,
    };
    const cacheKey = mode === 'frames' ? 'frames' : mode === 'metadata' ? 'metadata' : '';
    if (cacheKey) {
      setCachedRadar(cacheKey, unavailablePayload, 30 * 1000, 'public, s-maxage=30, stale-while-revalidate=60');
    }
    return sendJson(res, 200, unavailablePayload, {
      'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
    });
  }
}
