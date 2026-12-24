// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Doppler Radar Provider (RainViewer Weather Maps & IMD DWR Network)
// ====================================================================

import { RadarFrameInfo, DataStatus } from '../normalization/types';
import {
  RAINVIEWER_METADATA_URL,
  buildRainViewerTileUrl,
  validateRainViewerMetadata,
  type ValidatedRainViewerMetadata,
} from '../../src/services/radarService';

export class RadarProvider {
  public static readonly providerName = 'Doppler Radar & Weather Maps';
  public readonly name = 'Doppler Radar & Weather Maps';
  private static rainviewerApi = RAINVIEWER_METADATA_URL;

  public static isConfigured(): boolean {
    return true;
  }
  private static cachedMeta: { data: ValidatedRainViewerMetadata; timestamp: number } | null = null;
  private static inFlightPromise: Promise<ValidatedRainViewerMetadata | null> | null = null;
  private static CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes

  public static async checkHealth(): Promise<{ operational: boolean; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      const res = await fetch(this.rainviewerApi, {
        headers: { 'User-Agent': 'MAUSAM-Radar/3.0' },
        signal: AbortSignal.timeout(4000),
      });
      return {
        operational: res.ok,
        latencyMs: Date.now() - start,
        error: res.ok ? undefined : `HTTP ${res.status}`,
      };
    } catch (err: unknown) {
      return {
        operational: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private static async loadValidatedMetadata(): Promise<ValidatedRainViewerMetadata | null> {
    const now = Date.now();
    if (this.cachedMeta && now - this.cachedMeta.timestamp <= this.CACHE_TTL_MS) {
      return this.cachedMeta.data;
    }
    if (this.inFlightPromise) {
      return this.inFlightPromise;
    }

    const task = (async (): Promise<ValidatedRainViewerMetadata | null> => {
      try {
        const res = await fetch(this.rainviewerApi, {
          headers: { 'User-Agent': 'MAUSAM-Radar/3.0' },
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) {
          return this.cachedMeta?.data ?? null;
        }
        const raw = await res.json();
        const validated = validateRainViewerMetadata(raw, now);
        if (!validated) {
          return this.cachedMeta?.data ?? null;
        }
        this.cachedMeta = { data: validated, timestamp: now };
        return validated;
      } catch (err: unknown) {
        console.warn(
          '[RadarProvider] Failed to fetch weather-maps metadata:',
          err instanceof Error ? err.message : String(err)
        );
        return this.cachedMeta?.data ?? null;
      }
    })();

    this.inFlightPromise = task.finally(() => {
      if (this.inFlightPromise === task) {
        this.inFlightPromise = null;
      }
    });
    return this.inFlightPromise;
  }

  public static async fetchLatestFrame(): Promise<RadarFrameInfo | null> {
    const meta = await this.loadValidatedMetadata();
    if (!meta || meta.past.length === 0) {
      return null;
    }

    const latest = meta.past[meta.past.length - 1];
    const frameEpoch = latest.time;
    const observedTime = new Date(frameEpoch * 1000).toISOString();

    const ageSeconds = Math.max(0, Math.round((Date.now() - frameEpoch * 1000) / 1000));
    let status: DataStatus = 'LIVE';
    if (ageSeconds > 45 * 60) {
      status = 'RECENT';
    }
    if (ageSeconds > 180 * 60) {
      status = 'STALE';
    }

    const tileUrlTemplate = buildRainViewerTileUrl(meta.host, latest.path);
    if (!tileUrlTemplate) {
      return null;
    }
    const tileUrl = tileUrlTemplate.replace('{z}/{x}/{y}', '0/0/0');

    return {
      source: 'RainViewer Open Weather Maps API',
      observedTime,
      frameEpoch,
      path: latest.path,
      tileUrl,
      radarHost: meta.host,
      status,
      lastUpdated: new Date().toISOString(),
    };
  }
}
