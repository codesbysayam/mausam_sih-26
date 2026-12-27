// ====================================================================
// MAUSAM — u10/v10 Wind Component Correction & Circular Verification
// Strictly decomposes meteorological wind speed + direction-from into
// zonal (u10) and meridional (v10) components so calibration never averages
// angles across the 0°/360° discontinuity.
// ====================================================================

export interface WindVectorComponents {
  /** Zonal component (positive = blowing eastward). */
  u10: number;
  /** Meridional component (positive = blowing northward). */
  v10: number;
  /** Reconstructed scalar wind speed in the same unit as input. */
  speed: number;
  /** Meteorological direction wind is blowing FROM, in [0, 360). */
  directionFromDeg: number;
}

export interface PerSourceWindVerificationSummary {
  sourceKey: string;
  matchedPairCount: number;
  minimumSampleGate: number;
  vectorRmse: number | null;
  circularDirectionMaeDeg: number | null;
  u10Bias: number | null;
  v10Bias: number | null;
  calibrationStatus: 'CALIBRATION NOT AVAILABLE' | 'SHADOW_MODE' | 'ACTIVE_CALIBRATED';
  evaluationLabel: string;
}

export function speedDirToUv(speed: number, directionFromDeg: number): WindVectorComponents {
  const rad = (directionFromDeg * Math.PI) / 180;
  const u10 = -speed * Math.sin(rad);
  const v10 = -speed * Math.cos(rad);
  const normalizedDir = ((directionFromDeg % 360) + 360) % 360;
  return {
    u10: Math.round(u10 * 100) / 100,
    v10: Math.round(v10 * 100) / 100,
    speed: Math.round(speed * 100) / 100,
    directionFromDeg: Math.round(normalizedDir * 10) / 10,
  };
}

export function uvToSpeedDir(u10: number, v10: number): WindVectorComponents {
  const speed = Math.hypot(u10, v10);
  const directionFromDeg = ((Math.atan2(-u10, -v10) * 180) / Math.PI + 360) % 360;
  return {
    u10: Math.round(u10 * 100) / 100,
    v10: Math.round(v10 * 100) / 100,
    speed: Math.round(speed * 100) / 100,
    directionFromDeg: Math.round(directionFromDeg * 10) / 10,
  };
}

/** Smallest angular separation on [0, 180] across 0°/360°. */
export function circularDirectionErrorDeg(forecastDeg: number, observedDeg: number): number {
  const diff = Math.abs(((forecastDeg - observedDeg) % 360 + 360) % 360);
  return Math.min(diff, 360 - diff);
}

export function computeCircularDirectionMaeDeg(
  forecastDeg: ReadonlyArray<number | null>,
  observedDeg: ReadonlyArray<number | null>
): number | null {
  const errors: number[] = [];
  const n = Math.min(forecastDeg.length, observedDeg.length);
  for (let i = 0; i < n; i++) {
    const f = forecastDeg[i];
    const o = observedDeg[i];
    if (f !== null && o !== null && Number.isFinite(f) && Number.isFinite(o)) {
      errors.push(circularDirectionErrorDeg(f, o));
    }
  }
  if (errors.length === 0) return null;
  return Math.round((errors.reduce((a, b) => a + b, 0) / errors.length) * 100) / 100;
}

export function computeWindVectorRmse(
  uForecast: ReadonlyArray<number | null>,
  vForecast: ReadonlyArray<number | null>,
  uObserved: ReadonlyArray<number | null>,
  vObserved: ReadonlyArray<number | null>
): number | null {
  const sqErrors: number[] = [];
  const n = Math.min(uForecast.length, vForecast.length, uObserved.length, vObserved.length);
  for (let i = 0; i < n; i++) {
    const uf = uForecast[i];
    const vf = vForecast[i];
    const uo = uObserved[i];
    const vo = vObserved[i];
    if (
      uf !== null &&
      vf !== null &&
      uo !== null &&
      vo !== null &&
      Number.isFinite(uf) &&
      Number.isFinite(vf) &&
      Number.isFinite(uo) &&
      Number.isFinite(vo)
    ) {
      sqErrors.push((uf - uo) ** 2 + (vf - vo) ** 2);
    }
  }
  if (sqErrors.length === 0) return null;
  return Math.round(Math.sqrt(sqErrors.reduce((a, b) => a + b, 0) / sqErrors.length) * 1000) / 1000;
}

/** Applies additive u10/v10 bias offsets only when non-null (never alters raw values otherwise). */
export function applyUvBiasCorrection(
  raw: WindVectorComponents,
  uBias: number | null,
  vBias: number | null
): WindVectorComponents {
  if (uBias === null || vBias === null) return raw;
  return uvToSpeedDir(raw.u10 + uBias, raw.v10 + vBias);
}
