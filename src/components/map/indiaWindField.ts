import {
  sampleGlobalWindField,
  type GlobalAtmosphericField,
} from '../../services/globalWindService';
import { ALL_INDIA_STATES_MET_PROFILES } from '../../data/allIndiaStatesProfiles';
import type { StateWeatherData } from './IndiaWeatherMap';

export const INDIA_SVG_BOUNDS = {
  width: 612,
  height: 696,
  minLng: 68.18,
  maxLng: 97.4,
  minLat: 6.75,
  maxLat: 37.09,
} as const;

export interface WindVectorSample {
  /** Zonal wind component (positive = eastward) */
  u: number;
  /** Meridional wind component (positive = northward) */
  v: number;
  /** Wind speed in km/h */
  speedKmh: number;
}

export interface IndiaWindStationSample {
  x: number;
  y: number;
  u: number;
  v: number;
  speedKmh: number;
}

export interface WindParticle {
  x: number;
  y: number;
  age: number;
  maxAge: number;
}

export type IndiaWindFieldSource = 'loading' | 'open-meteo' | 'state-idw' | 'unavailable';

const COMPASS_DEGREES: Record<string, number> = {
  N: 0,
  NNE: 22.5,
  NE: 45,
  ENE: 67.5,
  E: 90,
  ESE: 112.5,
  SE: 135,
  SSE: 157.5,
  S: 180,
  SSW: 202.5,
  SW: 225,
  WSW: 247.5,
  W: 270,
  WNW: 292.5,
  NW: 315,
  NNW: 337.5,
};

const STATE_COORDS_BY_KEY = new Map<string, { lat: number; lng: number }>();
for (const profile of ALL_INDIA_STATES_MET_PROFILES) {
  const coords = { lat: profile.lat, lng: profile.lng };
  STATE_COORDS_BY_KEY.set(profile.name.toLowerCase(), coords);
  STATE_COORDS_BY_KEY.set(profile.code.toLowerCase(), coords);
  STATE_COORDS_BY_KEY.set(`in-${profile.code.toLowerCase()}`, coords);
  STATE_COORDS_BY_KEY.set(profile.id.toLowerCase(), coords);
  if (Array.isArray(profile.aliases)) {
    for (const alias of profile.aliases) {
      STATE_COORDS_BY_KEY.set(alias.toLowerCase(), coords);
    }
  }
}

export function projectIndiaGeoToSvg(lng: number, lat: number): { x: number; y: number } {
  const x =
    ((lng - INDIA_SVG_BOUNDS.minLng) / (INDIA_SVG_BOUNDS.maxLng - INDIA_SVG_BOUNDS.minLng)) *
    INDIA_SVG_BOUNDS.width;
  const y =
    ((INDIA_SVG_BOUNDS.maxLat - lat) / (INDIA_SVG_BOUNDS.maxLat - INDIA_SVG_BOUNDS.minLat)) *
    INDIA_SVG_BOUNDS.height;
  return { x, y };
}

export function unprojectIndiaSvgToGeo(x: number, y: number): { lng: number; lat: number } {
  const lng =
    INDIA_SVG_BOUNDS.minLng +
    (x / INDIA_SVG_BOUNDS.width) * (INDIA_SVG_BOUNDS.maxLng - INDIA_SVG_BOUNDS.minLng);
  const lat =
    INDIA_SVG_BOUNDS.maxLat -
    (y / INDIA_SVG_BOUNDS.height) * (INDIA_SVG_BOUNDS.maxLat - INDIA_SVG_BOUNDS.minLat);
  return { lng, lat };
}

/**
 * Parses a meteorological compass label (e.g. "ESE", "NW", "245°") to degrees FROM north.
 */
export function parseCompassDirToDegrees(dir?: string | null): number | null {
  if (!dir || typeof dir !== 'string') return null;
  const cleaned = dir.trim().toUpperCase().replace(/[°\s]/g, '');
  if (!cleaned) return null;
  if (Object.prototype.hasOwnProperty.call(COMPASS_DEGREES, cleaned)) {
    return COMPASS_DEGREES[cleaned];
  }
  const match = cleaned.match(/^([A-Z]{1,3})/);
  if (match && Object.prototype.hasOwnProperty.call(COMPASS_DEGREES, match[1])) {
    return COMPASS_DEGREES[match[1]];
  }
  const numeric = Number(cleaned);
  if (Number.isFinite(numeric)) {
    return ((numeric % 360) + 360) % 360;
  }
  return null;
}

/**
 * Converts meteorological speed (km/h) and direction-FROM degrees into eastward (u) / northward (v) components (m/s).
 */
export function windSpeedDirToUv(speedKmh: number, dirFromDeg: number): { u: number; v: number } {
  const speedMs = Math.max(0, speedKmh) / 3.6;
  const rad = (dirFromDeg * Math.PI) / 180;
  return {
    u: -Math.sin(rad) * speedMs,
    v: -Math.cos(rad) * speedMs,
  };
}

/**
 * Extracts verified state wind stations with real numeric speed and direction for IDW fallback.
 */
export function buildStateWindSamples(stateData: StateWeatherData[] = []): IndiaWindStationSample[] {
  const samples: IndiaWindStationSample[] = [];
  for (const state of stateData) {
    if (typeof state.windSpeed !== 'number' || !Number.isFinite(state.windSpeed) || state.windSpeed < 0) {
      continue;
    }
    const dirDeg = parseCompassDirToDegrees(state.windDir);
    if (dirDeg === null) continue;

    const coords =
      STATE_COORDS_BY_KEY.get((state.id || '').toLowerCase()) ||
      STATE_COORDS_BY_KEY.get((state.name || '').toLowerCase());
    if (!coords) continue;

    const pos = projectIndiaGeoToSvg(coords.lng, coords.lat);
    const { u, v } = windSpeedDirToUv(state.windSpeed, dirDeg);
    samples.push({
      x: pos.x,
      y: pos.y,
      u,
      v,
      speedKmh: state.windSpeed,
    });
  }
  return samples;
}

/**
 * Samples wind vector at SVG coordinate (x, y). Prefers live Open-Meteo U/V field,
 * falls back to IDW over live state station vectors, and returns null when neither exists.
 */
export function sampleIndiaWindVector(
  x: number,
  y: number,
  globalField: GlobalAtmosphericField | null,
  stateSamples: IndiaWindStationSample[] = []
): WindVectorSample | null {
  if (globalField && globalField.status === 'LIVE' && globalField.samples.length > 0) {
    const { lng, lat } = unprojectIndiaSvgToGeo(x, y);
    const sample = sampleGlobalWindField(globalField, lng, lat);
    if (
      sample &&
      Number.isFinite(sample.u) &&
      Number.isFinite(sample.v) &&
      Number.isFinite(sample.speedKmh)
    ) {
      return sample;
    }
  }

  if (stateSamples.length === 0) return null;

  let weightSum = 0;
  let uSum = 0;
  let vSum = 0;
  let speedSum = 0;
  const softening = 220;

  for (let i = 0; i < stateSamples.length; i += 1) {
    const s = stateSamples[i];
    const dx = x - s.x;
    const dy = y - s.y;
    const distSq = dx * dx + dy * dy + softening;
    const w = 1 / distSq;
    weightSum += w;
    uSum += s.u * w;
    vSum += s.v * w;
    speedSum += s.speedKmh * w;
  }

  if (weightSum <= 0) return null;
  return {
    u: uSum / weightSum,
    v: vSum / weightSum,
    speedKmh: speedSum / weightSum,
  };
}

/**
 * Observatory wind speed color ramp (km/h).
 */
export function getWindParticleColor(speedKmh: number): string {
  if (!Number.isFinite(speedKmh) || speedKmh < 12) return '#38BDF8'; // Calm/light breeze (cyan-sky)
  if (speedKmh < 26) return '#2DD4BF'; // Moderate breeze (teal)
  if (speedKmh < 42) return '#FBBF24'; // Fresh/strong breeze (amber)
  return '#F97316'; // Gale / high wind (orange)
}

export function createWindParticle(
  width: number = INDIA_SVG_BOUNDS.width,
  height: number = INDIA_SVG_BOUNDS.height,
  random: () => number = Math.random
): WindParticle {
  const maxAge = 45 + Math.floor(random() * 55);
  return {
    x: random() * width,
    y: random() * height,
    age: Math.floor(random() * maxAge * 0.6),
    maxAge,
  };
}

export interface ParticleStepResult {
  prevX: number;
  prevY: number;
  vector: WindVectorSample | null;
  respawned: boolean;
}

/**
 * Advances a single wind particle along the sampled SVG vector field.
 * Remember: +u moves East (+x), +v moves North (-y in SVG space).
 */
export function stepWindParticle(
  particle: WindParticle,
  dtSeconds: number,
  bounds: { width: number; height: number },
  sampler: (x: number, y: number) => WindVectorSample | null,
  random: () => number = Math.random
): ParticleStepResult {
  const prevX = particle.x;
  const prevY = particle.y;
  const vector = sampler(prevX, prevY);

  if (!vector) {
    return { prevX, prevY, vector: null, respawned: false };
  }

  const speedFactor = 11.5; // SVG units per second per m/s of wind (scaled for readable flow)
  const dt = Math.min(0.08, Math.max(0.008, dtSeconds));
  const nextX = prevX + vector.u * speedFactor * dt;
  const nextY = prevY - vector.v * speedFactor * dt;
  const nextAge = particle.age + 1;

  const outOfBounds =
    nextX < -8 || nextX > bounds.width + 8 || nextY < -8 || nextY > bounds.height + 8;

  if (outOfBounds || nextAge >= particle.maxAge) {
    const fresh = createWindParticle(bounds.width, bounds.height, random);
    particle.x = fresh.x;
    particle.y = fresh.y;
    particle.age = 0;
    particle.maxAge = fresh.maxAge;
    return { prevX, prevY, vector, respawned: true };
  }

  particle.x = nextX;
  particle.y = nextY;
  particle.age = nextAge;
  return { prevX, prevY, vector, respawned: false };
}

/**
 * Computes the exact rendered SVG box inside a flex container using xMidYMid meet aspect fitting.
 */
export function computeSvgContentRect(
  containerWidth: number,
  containerHeight: number,
  viewBoxWidth = INDIA_SVG_BOUNDS.width,
  viewBoxHeight = INDIA_SVG_BOUNDS.height
): { left: number; top: number; width: number; height: number } {
  if (containerWidth <= 0 || containerHeight <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const vbAspect = viewBoxWidth / viewBoxHeight;
  const boxAspect = containerWidth / containerHeight;

  if (boxAspect > vbAspect) {
    const height = containerHeight;
    const width = height * vbAspect;
    return {
      left: (containerWidth - width) / 2,
      top: 0,
      width,
      height,
    };
  }
  const width = containerWidth;
  const height = width / vbAspect;
  return {
    left: 0,
    top: (containerHeight - height) / 2,
    width,
    height,
  };
}
