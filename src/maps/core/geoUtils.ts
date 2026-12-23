/**
 * MAUSAM Universal Globe — Spherical Geodesic Geometry Helpers
 * Ensures circles, tracks, and ranges wrap conformally over a 3D sphere
 * with proper antimeridian splitting and zero flat-pixel distortion.
 */

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function normalizeLng(lng: number): number {
  let out = ((lng + 180) % 360 + 360) % 360 - 180;
  if (out === -180 && lng > 0) out = 180;
  return out;
}

/**
 * Computes a destination coordinate on a sphere given origin, bearing (deg), and distance (km).
 */
export function destinationPoint(
  lat: number,
  lng: number,
  bearingDeg: number,
  distanceKm: number,
): [number, number] {
  const delta = distanceKm / EARTH_RADIUS_KM;
  const theta = bearingDeg * DEG_TO_RAD;
  const phi1 = lat * DEG_TO_RAD;
  const lambda1 = lng * DEG_TO_RAD;

  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const sinDelta = Math.sin(delta);
  const cosDelta = Math.cos(delta);

  const sinPhi2 = sinPhi1 * cosDelta + cosPhi1 * sinDelta * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const lambda2 =
    lambda1 +
    Math.atan2(
      Math.sin(theta) * sinDelta * cosPhi1,
      cosDelta - sinPhi1 * Math.sin(phi2),
    );

  return [phi2 * RAD_TO_DEG, normalizeLng(lambda2 * RAD_TO_DEG)];
}

/**
 * Builds a closed GeoJSON Polygon ring representing a true geodesic circle on Earth.
 * Returns coordinates in GeoJSON [lng, lat] order.
 */
export function buildGeodesicCircleRing(
  lat: number,
  lng: number,
  radiusKm: number,
  steps = 72,
): [number, number][] {
  const ring: [number, number][] = [];
  const safeSteps = Math.max(16, steps);
  const safeRadius = Math.max(0.1, radiusKm);
  for (let i = 0; i <= safeSteps; i += 1) {
    const bearing = (i / safeSteps) * 360;
    const [pLat, pLng] = destinationPoint(lat, lng, bearing, safeRadius);
    ring.push([pLng, pLat]);
  }
  return ring;
}

/**
 * Splits a [lng, lat] polyline whenever consecutive points cross the antimeridian
 * (|Δlng| > 180°) so spherical tracks never draw horizontal wrap-around streaks.
 */
export function splitLineAtAntimeridian(
  coords: readonly [number, number][],
): [number, number][][] {
  if (coords.length < 2) return [];
  const segments: [number, number][][] = [];
  let current: [number, number][] = [coords[0]];

  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const next = coords[i];
    if (Math.abs(next[0] - prev[0]) > 180) {
      if (current.length >= 2) segments.push(current);
      current = [next];
    } else {
      current.push(next);
    }
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

/**
 * Checks whether a geographic coordinate is valid finite lat/lng.
 */
export function isValidLatLng(lat: unknown, lng: unknown): lat is number & number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}
