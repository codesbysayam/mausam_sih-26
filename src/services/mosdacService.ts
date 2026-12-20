// ====================================================================
// MAUSAM — ISRO MOSDAC / INSAT-3D/3DR Satellite Feed Client
// Queries the server-side /api/radar?mode=satellite proxy truthfully.
// Returns LIVE imagery metadata only when the upstream image responds OK;
// never fabricates synthetic satellite URLs or timestamps.
// ====================================================================

export type MosdacChannelId = 'ir1' | 'vis' | 'wv' | 'rgb';

export interface MosdacChannelSpec {
  id: MosdacChannelId;
  label: string;
  band: string;
  description: string;
}

export const MOSDAC_CHANNELS: readonly MosdacChannelSpec[] = [
  {
    id: 'ir1',
    label: 'TIR-1',
    band: '10.8 µm',
    description: 'Thermal Infrared cloud-top temperature & deep convection',
  },
  {
    id: 'vis',
    label: 'VIS',
    band: '0.65 µm',
    description: 'Daytime visible cloud albedo & coastal stratus deck',
  },
  {
    id: 'wv',
    label: 'WV',
    band: '6.8 µm',
    description: 'Upper-tropospheric water vapor & moisture plumes',
  },
  {
    id: 'rgb',
    label: 'RGB',
    band: 'Multi',
    description: 'INSAT-3D/3DR color composite for synoptic cloud systems',
  },
] as const;

/**
 * Geographic footprint of the INSAT-3D/3DR Indian subcontinent &
 * North Indian Ocean sector (MapLibre image source coordinate order:
 * top-left, top-right, bottom-right, bottom-left as [lng, lat]).
 */
export const MOSDAC_SECTOR_COORDS: [
  [number, number],
  [number, number],
  [number, number],
  [number, number],
] = [
  [44.5, 45.5],
  [120.0, 45.5],
  [120.0, -10.5],
  [44.5, -10.5],
];

export interface MosdacSatelliteStatus {
  ok: boolean;
  status: 'LIVE' | 'UNAVAILABLE';
  channel: MosdacChannelId;
  satellite: string;
  source: string;
  imageUrl: string | null;
  observedAt: string | null;
  message: string | null;
}

const LIVE_CACHE_TTL_MS = 2 * 60 * 1000;
const UNAVAILABLE_CACHE_TTL_MS = 60 * 1000;

interface CachedMosdacEntry {
  status: MosdacSatelliteStatus;
  expiresAt: number;
}

const mosdacCache = new Map<MosdacChannelId, CachedMosdacEntry>();
const mosdacInflight = new Map<MosdacChannelId, Promise<MosdacSatelliteStatus>>();

function buildUnavailableStatus(channel: MosdacChannelId, message: string): MosdacSatelliteStatus {
  return {
    ok: false,
    status: 'UNAVAILABLE',
    channel,
    satellite: 'INSAT-3D / INSAT-3DR',
    source: 'ISRO MOSDAC / IMD',
    imageUrl: null,
    observedAt: null,
    message,
  };
}

export async function fetchMosdacSatelliteStatus(
  channel: MosdacChannelId = 'ir1',
  signal?: AbortSignal
): Promise<MosdacSatelliteStatus> {
  const now = Date.now();
  const cached = mosdacCache.get(channel);
  if (cached && cached.expiresAt > now) {
    return cached.status;
  }

  let promise = mosdacInflight.get(channel);
  if (!promise) {
    promise = (async (): Promise<MosdacSatelliteStatus> => {
      try {
        const res = await fetch(`/api/radar?mode=satellite&channel=${encodeURIComponent(channel)}`, {
          headers: { Accept: 'application/json' },
        });
        if (res.status === 429) {
          const limited = buildUnavailableStatus(
            channel,
            'ISRO MOSDAC status request rate-limited; showing cloud cover grid.'
          );
          mosdacCache.set(channel, { status: limited, expiresAt: Date.now() + UNAVAILABLE_CACHE_TTL_MS });
          return limited;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new Error('Non-JSON satellite response');
        }
        const data = (await res.json()) as Partial<MosdacSatelliteStatus>;
        const isLive = Boolean(data.ok && typeof data.imageUrl === 'string' && data.imageUrl.length > 0);
        const result: MosdacSatelliteStatus = {
          ok: isLive,
          status: isLive ? 'LIVE' : 'UNAVAILABLE',
          channel,
          satellite: data.satellite || 'INSAT-3D / INSAT-3DR',
          source: data.source || 'ISRO MOSDAC / IMD',
          imageUrl: isLive ? (data.imageUrl as string) : null,
          observedAt: isLive && typeof data.observedAt === 'string' ? data.observedAt : null,
          message:
            typeof data.message === 'string'
              ? data.message
              : isLive
              ? null
              : 'INSAT-3D/3DR imagery feed temporarily unavailable.',
        };
        mosdacCache.set(channel, {
          status: result,
          expiresAt: Date.now() + (isLive ? LIVE_CACHE_TTL_MS : UNAVAILABLE_CACHE_TTL_MS),
        });
        return result;
      } catch {
        const fallback = buildUnavailableStatus(channel, 'ISRO MOSDAC / INSAT satellite gateway unreachable.');
        mosdacCache.set(channel, { status: fallback, expiresAt: Date.now() + UNAVAILABLE_CACHE_TTL_MS });
        return fallback;
      } finally {
        mosdacInflight.delete(channel);
      }
    })();
    mosdacInflight.set(channel, promise);
  }

  if (!signal) {
    return promise;
  }

  if (signal.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }

  return new Promise<MosdacSatelliteStatus>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise!.then(
      (result) => {
        signal.removeEventListener('abort', onAbort);
        resolve(result);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}
