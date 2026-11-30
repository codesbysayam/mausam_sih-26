// ====================================================================
// MAUSAM - Real Global Atmospheric Wind & Surface Field Service
// Fetches real global 10m wind vectors (U/V components), surface temp,
// rain, and cloud cover across a planet-wide latitude/longitude grid
// from Open-Meteo (keyless, global coverage). Never invents data.
// ====================================================================

export interface GlobalGridSample {
  lat: number;
  lng: number;
  windSpeedKmh: number;
  windDirDeg: number;
  /** Zonal wind component (m/s equivalent scaled for vector flow: positive = eastward) */
  u: number;
  /** Meridional wind component (positive = northward) */
  v: number;
  temperatureC: number | null;
  rainMm: number | null;
  cloudCoverPct: number | null;
}

export interface GlobalAtmosphericField {
  lats: number[];
  lngs: number[];
  samples: GlobalGridSample[];
  fetchedAt: string;
  source: string;
  status: 'LIVE' | 'UNAVAILABLE';
}

// 5 latitude bands × 12 longitude bands = 60 evenly distributed global points covering -60°..+65° lat & -165°..+165° lng
export const GLOBAL_WIND_LATS = [-55, -25, 5, 35, 62] as const;
export const GLOBAL_WIND_LNGS = [-165, -135, -105, -75, -45, -15, 15, 45, 75, 105, 135, 165] as const;

interface AxisLookupMeta {
  regular: boolean;
  step: number;
  first: number;
  last: number;
}

interface GridIndexMeta {
  lat: AxisLookupMeta;
  lng: AxisLookupMeta;
  lngWrapSpan: number;
}

interface InflightFieldRequest {
  controller: AbortController;
  promise: Promise<GlobalAtmosphericField>;
  activeSubscribers: number;
}

let cachedField: GlobalAtmosphericField | null = null;
let cachedAtMs = 0;
let inflightRequest: InflightFieldRequest | null = null;
const CACHE_TTL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 9500;
const gridMetaCache = new WeakMap<GlobalAtmosphericField, GridIndexMeta>();

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Aborted', 'AbortError');
  }
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function isAbortError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name?: string }).name === 'AbortError'
  );
}

function analyzeAxis(values: number[]): AxisLookupMeta {
  const n = values.length;
  const first = values[0];
  const last = values[n - 1];
  const step = n >= 2 ? values[1] - values[0] : 0;
  let regular = n >= 2 && Number.isFinite(step) && step > 0;
  if (regular) {
    for (let i = 1; i < n - 1; i++) {
      if (Math.abs(values[i + 1] - values[i] - step) > 1e-6) {
        regular = false;
        break;
      }
    }
  }
  return { regular, step, first, last };
}

function getGridIndexMeta(field: GlobalAtmosphericField): GridIndexMeta {
  let meta = gridMetaCache.get(field);
  if (!meta) {
    const lat = analyzeAxis(field.lats);
    const lng = analyzeAxis(field.lngs);
    const lngWrapSpan = lng.first + 360 - lng.last || 1;
    meta = { lat, lng, lngWrapSpan };
    gridMetaCache.set(field, meta);
  }
  return meta;
}

function findBracketBinary(sorted: number[], value: number): number {
  let lo = 0;
  let hi = sorted.length - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (value < sorted[mid]) {
      hi = mid - 1;
    } else if (value > sorted[mid + 1]) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return Math.max(0, Math.min(sorted.length - 2, lo));
}

function createCombinedFetchSignal(
  parentSignal: AbortSignal,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const abortSignalCtor = AbortSignal as typeof AbortSignal & {
    any?: (signals: AbortSignal[]) => AbortSignal;
    timeout?: (ms: number) => AbortSignal;
  };

  if (
    typeof abortSignalCtor.any === 'function' &&
    typeof abortSignalCtor.timeout === 'function'
  ) {
    return {
      signal: abortSignalCtor.any([parentSignal, abortSignalCtor.timeout(timeoutMs)]),
      cleanup: () => {},
    };
  }

  const combined = new AbortController();
  const onParentAbort = () => combined.abort();
  if (parentSignal.aborted) {
    combined.abort();
  } else {
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = setTimeout(() => combined.abort(), timeoutMs);

  return {
    signal: combined.signal,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal.removeEventListener('abort', onParentAbort);
    },
  };
}

/**
 * Converts meteorological wind speed (km/h) and "from" compass bearing (deg)
 * into mathematical U (eastward) and V (northward) flow components.
 */
export function windSpeedDirToUV(speedKmh: number, fromDeg: number): { u: number; v: number } {
  const safeSpeed = Number.isFinite(speedKmh) && speedKmh >= 0 ? speedKmh : 0;
  const rad = ((Number.isFinite(fromDeg) ? fromDeg : 0) * Math.PI) / 180;
  // Wind blowing FROM north (0°) moves SOUTH (v < 0); FROM east (90°) moves WEST (u < 0)
  return {
    u: -safeSpeed * Math.sin(rad),
    v: -safeSpeed * Math.cos(rad),
  };
}

/**
 * Normalizes any longitude into [-180, 180) so antimeridian crossings wrap seamlessly.
 */
export function normalizeLongitude(lng: number): number {
  if (!Number.isFinite(lng)) return 0;
  let wrapped = ((lng + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180 && lng > 0) wrapped = 180;
  return wrapped;
}

/**
 * Bilinear interpolation across the global wind grid with O(1) indexing on regular axes,
 * binary bracket lookup on irregular axes, and seamless antimeridian wrapping.
 * Returns null if the global wind field is unavailable.
 */
export function sampleGlobalWindField(
  field: GlobalAtmosphericField | null,
  lng: number,
  lat: number
): { u: number; v: number; speedKmh: number } | null {
  if (
    !field ||
    field.status !== 'LIVE' ||
    field.samples.length === 0 ||
    !Number.isFinite(lng) ||
    !Number.isFinite(lat)
  ) {
    return null;
  }

  const lats = field.lats;
  const lngs = field.lngs;
  const nLat = lats.length;
  const nLng = lngs.length;
  if (nLat < 2 || nLng < 2) return null;

  const meta = getGridIndexMeta(field);
  const clampedLat = Math.max(meta.lat.first, Math.min(meta.lat.last, lat));
  const normLng = normalizeLongitude(lng);

  // Locate latitude bracket (O(1) arithmetic when regular, O(log N) binary search otherwise)
  const latIdx0 = meta.lat.regular
    ? Math.max(0, Math.min(nLat - 2, Math.floor((clampedLat - meta.lat.first) / meta.lat.step)))
    : findBracketBinary(lats, clampedLat);
  const latIdx1 = latIdx0 + 1;
  const latSpan = lats[latIdx1] - lats[latIdx0] || 1;
  const fy = (clampedLat - lats[latIdx0]) / latSpan;

  // Locate longitude bracket with periodic wrap across -180 / +180 antimeridian
  let lngIdx0: number;
  let lngIdx1: number;
  let fx: number;

  if (normLng < meta.lng.first) {
    lngIdx0 = nLng - 1;
    lngIdx1 = 0;
    fx = (normLng + 360 - meta.lng.last) / meta.lngWrapSpan;
  } else if (normLng >= meta.lng.last) {
    lngIdx0 = nLng - 1;
    lngIdx1 = 0;
    fx = (normLng - meta.lng.last) / meta.lngWrapSpan;
  } else {
    lngIdx0 = meta.lng.regular
      ? Math.max(0, Math.min(nLng - 2, Math.floor((normLng - meta.lng.first) / meta.lng.step)))
      : findBracketBinary(lngs, normLng);
    lngIdx1 = lngIdx0 + 1;
    const span = lngs[lngIdx1] - lngs[lngIdx0] || 1;
    fx = (normLng - lngs[lngIdx0]) / span;
  }

  const row0 = latIdx0 * nLng;
  const row1 = latIdx1 * nLng;
  const s00 = field.samples[row0 + lngIdx0];
  const s10 = field.samples[row0 + lngIdx1];
  const s01 = field.samples[row1 + lngIdx0];
  const s11 = field.samples[row1 + lngIdx1];
  if (!s00 || !s10 || !s01 || !s11) return null;

  const oneMinusFx = 1 - fx;
  const oneMinusFy = 1 - fy;

  const u0 = s00.u * oneMinusFx + s10.u * fx;
  const u1 = s01.u * oneMinusFx + s11.u * fx;
  const u = u0 * oneMinusFy + u1 * fy;

  const v0 = s00.v * oneMinusFx + s10.v * fx;
  const v1 = s01.v * oneMinusFx + s11.v * fx;
  const v = v0 * oneMinusFy + v1 * fy;

  return {
    u,
    v,
    speedKmh: Math.hypot(u, v),
  };
}

function createInflightGlobalFieldRequest(): InflightFieldRequest {
  const controller = new AbortController();

  const request: InflightFieldRequest = {
    controller,
    activeSubscribers: 0,
    promise: null as unknown as Promise<GlobalAtmosphericField>,
  };

  request.promise = (async (): Promise<GlobalAtmosphericField> => {
    const latList: number[] = [];
    const lngList: number[] = [];
    for (const lat of GLOBAL_WIND_LATS) {
      for (const lng of GLOBAL_WIND_LNGS) {
        latList.push(lat);
        lngList.push(lng);
      }
    }

    const params = new URLSearchParams({
      latitude: latList.join(','),
      longitude: lngList.join(','),
      current: 'temperature_2m,wind_speed_10m,wind_direction_10m,rain,cloud_cover',
      wind_speed_unit: 'kmh',
      timezone: 'GMT',
    });

    const endpoints = [
      `/api/proxy/open-meteo?${params.toString()}`,
      `https://api.open-meteo.com/v1/forecast?${params.toString()}`,
    ];

    try {
      for (const url of endpoints) {
        if (controller.signal.aborted) {
          throw createAbortError();
        }

        const { signal: combinedSignal, cleanup } = createCombinedFetchSignal(
          controller.signal,
          REQUEST_TIMEOUT_MS
        );

        try {
          const res = await fetch(url, { signal: combinedSignal });
          if (!res.ok) continue;
          const json = await res.json();
          const list = Array.isArray(json)
            ? json
            : Array.isArray(json?.raw)
            ? json.raw
            : json?.current
            ? [json]
            : [];

          if (list.length !== latList.length) continue;

          const samples: GlobalGridSample[] = list.map((item: any, idx: number) => {
            const cur = item?.current || {};
            const speed =
              typeof cur.wind_speed_10m === 'number' && Number.isFinite(cur.wind_speed_10m)
                ? cur.wind_speed_10m
                : 0;
            const dir =
              typeof cur.wind_direction_10m === 'number' && Number.isFinite(cur.wind_direction_10m)
                ? cur.wind_direction_10m
                : 0;
            const { u, v } = windSpeedDirToUV(speed, dir);
            return {
              lat: latList[idx],
              lng: lngList[idx],
              windSpeedKmh: speed,
              windDirDeg: dir,
              u,
              v,
              temperatureC:
                typeof cur.temperature_2m === 'number' && Number.isFinite(cur.temperature_2m)
                  ? cur.temperature_2m
                  : null,
              rainMm:
                typeof cur.rain === 'number' && Number.isFinite(cur.rain) ? cur.rain : null,
              cloudCoverPct:
                typeof cur.cloud_cover === 'number' && Number.isFinite(cur.cloud_cover)
                  ? cur.cloud_cover
                  : null,
            };
          });

          const field: GlobalAtmosphericField = {
            lats: [...GLOBAL_WIND_LATS],
            lngs: [...GLOBAL_WIND_LNGS],
            samples,
            fetchedAt: new Date().toISOString(),
            source: 'Open-Meteo Global Model Grid (10m Wind & Surface)',
            status: 'LIVE',
          };
          cachedField = field;
          cachedAtMs = Date.now();
          return field;
        } catch (err) {
          if (controller.signal.aborted || isAbortError(err)) {
            if (controller.signal.aborted) {
              throw createAbortError();
            }
          }
          // Non-abort error or per-endpoint timeout -> try next endpoint
        } finally {
          cleanup();
        }
      }

      if (controller.signal.aborted) {
        throw createAbortError();
      }

      return {
        lats: [...GLOBAL_WIND_LATS],
        lngs: [...GLOBAL_WIND_LNGS],
        samples: [],
        fetchedAt: new Date().toISOString(),
        source: 'Open-Meteo Global Grid Unavailable',
        status: 'UNAVAILABLE',
      };
    } finally {
      if (inflightRequest === request) {
        inflightRequest = null;
      }
    }
  })();

  // Prevent unhandled rejection when all subscribers abort and cancel the underlying fetch
  request.promise.catch(() => {});

  return request;
}

function attachSubscriberToRequest(
  request: InflightFieldRequest,
  signal?: AbortSignal
): Promise<GlobalAtmosphericField> {
  request.activeSubscribers += 1;

  if (!signal) {
    return request.promise.finally(() => {
      request.activeSubscribers = Math.max(0, request.activeSubscribers - 1);
    });
  }

  return new Promise<GlobalAtmosphericField>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      request.activeSubscribers = Math.max(0, request.activeSubscribers - 1);
      // Only abort the shared network request when NO active callers remain
      if (request.activeSubscribers === 0) {
        request.controller.abort();
      }
      reject(createAbortError());
    };

    if (signal.aborted) {
      onAbort();
      return;
    }

    signal.addEventListener('abort', onAbort, { once: true });

    request.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        request.activeSubscribers = Math.max(0, request.activeSubscribers - 1);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        request.activeSubscribers = Math.max(0, request.activeSubscribers - 1);
        reject(err);
      }
    );
  });
}

export async function fetchGlobalAtmosphericField(
  forceRefresh = false,
  signal?: AbortSignal
): Promise<GlobalAtmosphericField> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  if (
    !forceRefresh &&
    cachedField &&
    cachedField.status === 'LIVE' &&
    Date.now() - cachedAtMs < CACHE_TTL_MS
  ) {
    return cachedField;
  }

  if (!forceRefresh && inflightRequest) {
    return attachSubscriberToRequest(inflightRequest, signal);
  }

  const request = createInflightGlobalFieldRequest();
  inflightRequest = request;
  return attachSubscriberToRequest(request, signal);
}
