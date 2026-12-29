// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Reusable Server-Side Radar Service
// Metadata, frames, radar stations, and satellite imagery telemetry
// Strictly truthful: no fake frames, no synthetic echo timestamps
// ====================================================================

import { IMD_DOPPLER_RADAR_NETWORK, findNearestRadarStation } from '../../data/radarStations';
import { serverCache } from './cacheService';
import {
  RAINVIEWER_MAX_NATIVE_ZOOM,
  RAINVIEWER_METADATA_URL,
  validateRainViewerMetadata,
  type ValidatedRainViewerMetadata,
} from '../../services/radarService';

const INSAT_URLS: Record<string, string> = {
  ir1: 'https://mausam.imd.gov.in/Satellite/Converted/IR1.gif',
  vis: 'https://mausam.imd.gov.in/Satellite/Converted/VIS.gif',
  wv: 'https://mausam.imd.gov.in/Satellite/Converted/WV.gif',
  rgb: 'https://mausam.imd.gov.in/Satellite/Converted/RGB.gif',
};

export class RadarService {
  private static instance: RadarService;
  private inFlightMetadataPromise: Promise<Record<string, unknown>> | null = null;

  public static getInstance(): RadarService {
    if (!RadarService.instance) {
      RadarService.instance = new RadarService();
    }
    return RadarService.instance;
  }

  public async getMetadata(): Promise<Record<string, unknown>> {
    const cacheKey = 'radar:metadata';
    const cached = serverCache.get(cacheKey);
    if (cached.data && !cached.isStale) {
      return cached.data as Record<string, unknown>;
    }
    if (this.inFlightMetadataPromise) {
      return this.inFlightMetadataPromise;
    }

    const fetchTask = (async (): Promise<Record<string, unknown>> => {
      try {
        const response = await fetch(RAINVIEWER_METADATA_URL, {
          headers: { 'User-Agent': 'Mausam-Radar-Service/3.0' },
          signal: AbortSignal.timeout(5000),
        });

        if (!response.ok) {
          if (cached.data) return { ...(cached.data as Record<string, unknown>), stale: true };
          return {
            status: 'UNAVAILABLE',
            available: false,
            message: `RainViewer upstream returned HTTP ${response.status}`,
            version: '2.0',
            host: '',
            radar: { past: [], nowcast: [] },
            satellite: { infrared: [] },
            maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
          };
        }

        const raw = await response.json();
        const validated: ValidatedRainViewerMetadata | null = validateRainViewerMetadata(raw);
        if (!validated) {
          if (cached.data) return { ...(cached.data as Record<string, unknown>), stale: true };
          return {
            status: 'UNAVAILABLE',
            available: false,
            message: 'Upstream radar metadata failed validation',
            version: '2.0',
            host: '',
            radar: { past: [], nowcast: [] },
            satellite: { infrared: [] },
            maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
          };
        }

        const normalized: Record<string, unknown> = {
          version: validated.version,
          generated: validated.generated,
          host: validated.host,
          radar: {
            past: validated.past,
            nowcast: validated.nowcast,
          },
          satellite: validated.satellite,
          maxNativeZoom: validated.maxNativeZoom,
          stale: validated.stale,
        };
        serverCache.set(cacheKey, normalized, 120, 600);
        return normalized;
      } catch (err: unknown) {
        if (cached.data) return { ...(cached.data as Record<string, unknown>), stale: true };
        return {
          status: 'UNAVAILABLE',
          available: false,
          message: 'Radar telemetry is currently unavailable from upstream provider',
          version: '2.0',
          host: '',
          radar: { past: [], nowcast: [] },
          satellite: { infrared: [] },
          maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })();

    this.inFlightMetadataPromise = fetchTask.finally(() => {
      if (this.inFlightMetadataPromise === fetchTask) {
        this.inFlightMetadataPromise = null;
      }
    });
    return this.inFlightMetadataPromise;
  }

  public async getFrames() {
    const meta = await this.getMetadata();
    const validated = validateRainViewerMetadata(meta);
    if (!validated) {
      return {
        status: 'UNAVAILABLE',
        host: '',
        past: [],
        nowcast: [],
        count: 0,
        maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
      };
    }

    return {
      status: validated.stale ? 'STALE' : 'OPERATIONAL',
      host: validated.host,
      past: validated.past,
      nowcast: validated.nowcast,
      count: validated.past.length + validated.nowcast.length,
      maxNativeZoom: validated.maxNativeZoom,
    };
  }

  public getStations(lat?: number, lon?: number) {
    if (typeof lat === 'number' && typeof lon === 'number' && !isNaN(lat) && !isNaN(lon)) {
      const nearest = findNearestRadarStation(lat, lon);
      return {
        total: IMD_DOPPLER_RADAR_NETWORK.length,
        nearestStation: nearest,
        stations: IMD_DOPPLER_RADAR_NETWORK,
      };
    }

    return {
      total: IMD_DOPPLER_RADAR_NETWORK.length,
      stations: IMD_DOPPLER_RADAR_NETWORK,
    };
  }

  public async getSatellite(channelName: string = 'ir1') {
    const channel = (channelName || 'ir1').toLowerCase();
    const targetUrl = INSAT_URLS[channel] || INSAT_URLS.ir1;
    const cacheKey = `radar:satellite:${channel}`;
    const cached = serverCache.get(cacheKey);
    if (cached.data && !cached.isStale) {
      return cached.data;
    }

    try {
      const headRes = await fetch(targetUrl, {
        method: 'HEAD',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(5000),
      });

      const contentType = headRes.headers.get('content-type') || '';
      const isImage = contentType.startsWith('image/');

      if (headRes.ok && isImage) {
        const result = {
          ok: true,
          channel,
          satellite: 'INSAT-3D / INSAT-3DR',
          source: 'ISRO MOSDAC / IMD',
          imageUrl: targetUrl,
          contentType,
          status: 'LIVE',
          observedAt: new Date().toISOString(),
          fetchedAt: new Date().toISOString(),
        };
        serverCache.set(cacheKey, result, 300, 600);
        return result;
      }

      return {
        ok: false,
        channel,
        satellite: 'INSAT-3D / INSAT-3DR',
        source: 'ISRO MOSDAC / IMD',
        status: 'UNAVAILABLE',
        imageUrl: null,
        message: 'Official ISRO MOSDAC / INSAT satellite feed is temporarily offline or inaccessible.',
        errorCode: 'SATELLITE_FEED_UNAVAILABLE',
        fetchedAt: null,
      };
    } catch (err: any) {
      if (cached.data) return cached.data;
      return {
        ok: false,
        channel,
        satellite: 'INSAT-3D / INSAT-3DR',
        source: 'ISRO MOSDAC / IMD',
        status: 'UNAVAILABLE',
        imageUrl: null,
        message: 'Satellite telemetry unreachable.',
        error: err?.message,
        errorCode: 'NETWORK_TIMEOUT',
        fetchedAt: null,
      };
    }
  }
}

export const radarService = RadarService.getInstance();
