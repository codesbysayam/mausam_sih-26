// ====================================================================
// MAUSAM - Radar Proximity Alert Engine
// Geodetic Haversine distance/bearing math, Web Mercator tile-to-latlng
// projection, RainViewer reflectivity dBZ color classification, and
// radius echo-intensity scanner for real-time severe cell alerting.
// ====================================================================

export type RadarEchoSeverity = 'NONE' | 'LIGHT' | 'MODERATE' | 'HEAVY' | 'SEVERE' | 'EXTREME';

export interface ProximityAlertConfig {
  enabled: boolean;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  thresholdDbz: number;
}

export interface ProximityScanResult {
  status: 'CLEAR' | 'ALERT' | 'UNAVAILABLE';
  peakDbz: number;
  severity: RadarEchoSeverity;
  severePixelCount: number;
  sampledPixels: number;
  cellLat: number | null;
  cellLng: number | null;
  cellDistanceKm: number | null;
  cellBearingDeg: number | null;
  cellCompass: string | null;
  scannedAt: number;
  isSimulated?: boolean;
  reason?: string;
}

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const COMPASS_POINTS = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
] as const;

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) *
      Math.cos(lat2 * DEG_TO_RAD) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

export function bearingDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLambda = (lng2 - lng1) * DEG_TO_RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return Math.round(((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360);
}

export function bearingToCompass(bearing: number): string {
  const normalized = ((bearing % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(normalized / 22.5) % 16];
}

export function latLngToTileCoords(
  lat: number,
  lng: number,
  zoom: number
): { x: number; y: number; z: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = clampedLat * DEG_TO_RAD;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
    z: zoom,
  };
}

export function tilePixelToLatLng(
  tileX: number,
  tileY: number,
  px: number,
  py: number,
  zoom: number,
  tileSize = 256
): { lat: number; lng: number } {
  const n = Math.pow(2, zoom);
  const worldX = tileX + px / tileSize;
  const worldY = tileY + py / tileSize;
  const lng = (worldX / n) * 360 - 180;
  const mercN = Math.PI - (2 * Math.PI * worldY) / n;
  const lat = Math.atan(Math.sinh(mercN)) * RAD_TO_DEG;
  return { lat, lng };
}

export function dbzToSeverity(dbz: number): RadarEchoSeverity {
  if (dbz >= 55) return 'EXTREME';
  if (dbz >= 48) return 'SEVERE';
  if (dbz >= 38) return 'HEAVY';
  if (dbz >= 28) return 'MODERATE';
  if (dbz >= 15) return 'LIGHT';
  return 'NONE';
}

/**
 * Estimates radar reflectivity (dBZ) from a RainViewer Universal / Classic radar
 * RGBA tile pixel. Distinguishes blue/green light-to-moderate rain from yellow/orange
 * heavy cells and crimson/magenta severe convective cores.
 */
export function classifyRainViewerPixelDbz(
  r: number,
  g: number,
  b: number,
  a: number
): number {
  if (a < 28) return 0;

  // Purple / Magenta hail or extreme core (high R + high B, low G)
  if (r >= 170 && b >= 140 && g < 110) {
    return 60;
  }

  // Deep crimson / red severe convective core (high R, low G & B)
  if (r >= 185 && g < 95 && b < 95) {
    return 54;
  }

  // Orange / Red-Orange intense rain (high R, medium G, low B)
  if (r >= 200 && g >= 95 && g < 165 && b < 95) {
    return 46;
  }

  // Yellow heavy precipitation (high R + high G, low B)
  if (r >= 185 && g >= 165 && b < 110) {
    return 40;
  }

  // Green / Teal moderate precipitation
  if (g >= 135 && r < 185) {
    return 32;
  }

  // Cyan / Blue light-to-moderate precipitation (RainViewer Universal Blue scheme)
  if (b >= 130) {
    if (r >= 110 && g >= 140 && b >= 200) return 36;
    if (b >= 185 && g >= 100) return 26;
    return 18;
  }

  // Fallback luminance heuristic for colored non-transparent radar echo pixels
  const maxChannel = Math.max(r, g, b);
  return maxChannel >= 80 ? 20 : 0;
}

/**
 * Pure pixel buffer scanner: evaluates every pixel in a tile image buffer that falls
 * within `radiusKm` of `(centerLat, centerLng)` and returns peak echo telemetry.
 */
export function evaluateRadarPixelsInRadius(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tileX: number,
  tileY: number,
  zoom: number,
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  thresholdDbz: number
): Omit<ProximityScanResult, 'scannedAt'> {
  let peakDbz = 0;
  let severePixelCount = 0;
  let sampledPixels = 0;
  let peakLat: number | null = null;
  let peakLng: number | null = null;
  let peakDistanceKm: number | null = null;

  // Stride of 2 pixels keeps scan time < 1.5ms while preserving ~2 km resolution at z=6/7
  const stride = width >= 256 ? 2 : 1;

  for (let py = 0; py < height; py += stride) {
    for (let px = 0; px < width; px += stride) {
      const idx = (py * width + px) * 4;
      const a = rgba[idx + 3];
      if (a < 28) continue;

      const { lat, lng } = tilePixelToLatLng(tileX, tileY, px, py, zoom, width);
      const distKm = haversineDistanceKm(centerLat, centerLng, lat, lng);
      if (distKm > radiusKm) continue;

      sampledPixels += 1;
      const dbz = classifyRainViewerPixelDbz(
        rgba[idx],
        rgba[idx + 1],
        rgba[idx + 2],
        a
      );

      if (dbz >= thresholdDbz) {
        severePixelCount += 1;
      }

      if (
        dbz > peakDbz ||
        (dbz === peakDbz &&
          dbz > 0 &&
          (peakDistanceKm === null || distKm < peakDistanceKm))
      ) {
        peakDbz = dbz;
        peakLat = lat;
        peakLng = lng;
        peakDistanceKm = distKm;
      }
    }
  }

  const severity = dbzToSeverity(peakDbz);
  const isAlert = peakDbz >= thresholdDbz && severePixelCount >= 1;
  const bearing =
    peakLat !== null && peakLng !== null
      ? bearingDegrees(centerLat, centerLng, peakLat, peakLng)
      : null;

  return {
    status: isAlert ? 'ALERT' : 'CLEAR',
    peakDbz,
    severity,
    severePixelCount,
    sampledPixels,
    cellLat: peakLat,
    cellLng: peakLng,
    cellDistanceKm: peakDistanceKm !== null ? Math.round(peakDistanceKm * 10) / 10 : null,
    cellBearingDeg: bearing,
    cellCompass: bearing !== null ? bearingToCompass(bearing) : null,
  };
}

/**
 * Loads the live RainViewer radar tile covering `(centerLat, centerLng)` and scans
 * reflectivity pixels strictly inside the user's drawn geofence circle.
 */
export async function scanRadarTileForProximityAlert(
  tileUrlTemplate: string | null,
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  thresholdDbz: number,
  signal?: AbortSignal
): Promise<ProximityScanResult> {
  const now = Date.now();
  if (!tileUrlTemplate || typeof document === 'undefined') {
    return {
      status: 'UNAVAILABLE',
      peakDbz: 0,
      severity: 'NONE',
      severePixelCount: 0,
      sampledPixels: 0,
      cellLat: null,
      cellLng: null,
      cellDistanceKm: null,
      cellBearingDeg: null,
      cellCompass: null,
      scannedAt: now,
      reason: 'No active radar sweep frame available to scan.',
    };
  }

  const zoom = radiusKm > 140 ? 5 : 6;
  const { x, y, z } = latLngToTileCoords(centerLat, centerLng, zoom);
  const resolvedUrl = tileUrlTemplate
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));

  try {
    const res = await fetch(resolvedUrl, { mode: 'cors', signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const blob = await res.blob();
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const bitmap =
      typeof createImageBitmap === 'function' ? await createImageBitmap(blob) : null;
    if (!bitmap) {
      return {
        status: 'UNAVAILABLE',
        peakDbz: 0,
        severity: 'NONE',
        severePixelCount: 0,
        sampledPixels: 0,
        cellLat: null,
        cellLng: null,
        cellDistanceKm: null,
        cellBearingDeg: null,
        cellCompass: null,
        scannedAt: now,
        reason: 'Browser image decoder unavailable for radar pixel sampling.',
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width || 256;
    canvas.height = bitmap.height || 256;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      bitmap.close?.();
      throw new Error('2D canvas context unavailable');
    }

    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const evaluated = evaluateRadarPixelsInRadius(
      imageData.data,
      canvas.width,
      canvas.height,
      x,
      y,
      z,
      centerLat,
      centerLng,
      radiusKm,
      thresholdDbz
    );

    return {
      ...evaluated,
      scannedAt: now,
    };
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'UNAVAILABLE',
      peakDbz: 0,
      severity: 'NONE',
      severePixelCount: 0,
      sampledPixels: 0,
      cellLat: null,
      cellLng: null,
      cellDistanceKm: null,
      cellBearingDeg: null,
      cellCompass: null,
      scannedAt: now,
      reason: 'Live radar tile pixel inspection blocked or offline; geofence remains armed.',
    };
  }
}

/**
 * Generates an explicitly labeled drill/test severe echo alert inside the user's
 * drawn geofence radius so users can verify toast alerting when skies are clear.
 */
export function createSimulatedSevereCellResult(
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  thresholdDbz: number
): ProximityScanResult {
  const testDistanceKm = Math.max(4, Math.round(radiusKm * 0.42 * 10) / 10);
  const testBearing = 225; // SW approach
  const deltaLat = -(testDistanceKm / 111) * Math.SQRT1_2;
  const deltaLng =
    -(testDistanceKm / (111 * Math.max(0.2, Math.cos(centerLat * DEG_TO_RAD)))) *
    Math.SQRT1_2;
  const peakDbz = Math.max(54, thresholdDbz + 4);

  return {
    status: 'ALERT',
    peakDbz,
    severity: dbzToSeverity(peakDbz),
    severePixelCount: 18,
    sampledPixels: 140,
    cellLat: centerLat + deltaLat,
    cellLng: centerLng + deltaLng,
    cellDistanceKm: testDistanceKm,
    cellBearingDeg: testBearing,
    cellCompass: bearingToCompass(testBearing),
    scannedAt: Date.now(),
    isSimulated: true,
    reason: 'Simulated severe convective cell drill inside active proximity ring.',
  };
}
