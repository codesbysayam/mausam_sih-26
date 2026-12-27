// ====================================================================
// MAUSAM — Immutable Raw Forecast Persistence Schema (Pre-Calibration)
// Stores frozen RawForecastRecord snapshots with modelRun, issuedAt,
// leadHours, validAt, qualityFlags, and deterministic integrity checksum
// BEFORE any bias-correction or ML calibration is applied.
// ====================================================================

import type {
  ImmutableRawForecastRecord,
  RawForecastRecord,
} from '../types/forecastAdapter';

export const RAW_FORECAST_SCHEMA_VERSION = '1.0.0' as const;

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function isValidIsoTimestamp(value: string | null | undefined): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;
  return Number.isFinite(Date.parse(value));
}

export function computeRawForecastChecksum(record: RawForecastRecord): string {
  const canonical = JSON.stringify({
    schemaVersion: RAW_FORECAST_SCHEMA_VERSION,
    sourceId: record.sourceId,
    provider: record.provider,
    modelId: record.modelId,
    productId: record.productId,
    modelRun: record.modelRun,
    issuedAt: record.issuedAt,
    validAt: record.validAt,
    leadHours: record.leadHours,
    latitude: record.latitude,
    longitude: record.longitude,
    elevationM: record.elevationM,
    variable: record.variable,
    value: record.value,
    unit: record.unit,
    gridResolutionKm: record.gridResolutionKm,
    sourceUrl: record.sourceUrl,
    qualityFlags: [...record.qualityFlags].sort(),
  });
  return fnv1aHex(canonical);
}

export function validateRawForecastRecord(record: RawForecastRecord): {
  ok: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!record.sourceId) errors.push('Missing sourceId.');
  if (!record.provider) errors.push('Missing provider.');
  if (!record.modelId) errors.push('Missing modelId.');
  if (!record.variable) errors.push('Missing variable.');
  if (!record.unit) errors.push('Missing unit.');
  if (!isValidIsoTimestamp(record.validAt)) errors.push('validAt must be a valid ISO timestamp.');
  if (!isValidIsoTimestamp(record.fetchedAt)) errors.push('fetchedAt must be a valid ISO timestamp.');
  if (record.modelRun !== null && !isValidIsoTimestamp(record.modelRun)) {
    errors.push('modelRun must be null or a valid ISO timestamp.');
  }
  if (record.issuedAt !== null && !isValidIsoTimestamp(record.issuedAt)) {
    errors.push('issuedAt must be null or a valid ISO timestamp.');
  }
  if (!Number.isFinite(record.leadHours) || record.leadHours < 0) {
    errors.push('leadHours must be a finite number >= 0.');
  }
  if (!Number.isFinite(record.latitude) || record.latitude < -90 || record.latitude > 90) {
    errors.push('latitude out of bounds [-90, 90].');
  }
  if (!Number.isFinite(record.longitude) || record.longitude < -180 || record.longitude > 180) {
    errors.push('longitude out of bounds [-180, 180].');
  }
  if (record.value !== null && !Number.isFinite(record.value)) {
    errors.push('value must be null or a finite number (never NaN/Infinity).');
  }
  if (!Array.isArray(record.qualityFlags)) {
    errors.push('qualityFlags must be an array of strings.');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Wraps a validated raw forecast record in a deeply frozen immutable envelope
 * before any calibration or post-processing step may read it.
 */
export function createImmutableRawForecastRecord(
  input: RawForecastRecord
): ImmutableRawForecastRecord {
  const check = validateRawForecastRecord(input);
  if (!check.ok) {
    throw new Error(`Invalid RawForecastRecord: ${check.errors.join(' ')}`);
  }

  const normalizedFlags = Array.from(
    new Set(
      input.value === null
        ? [...input.qualityFlags, 'MISSING_VALUE']
        : [...input.qualityFlags]
    )
  ).sort();

  const base: RawForecastRecord = {
    sourceId: input.sourceId,
    provider: input.provider,
    modelId: input.modelId,
    productId: input.productId,
    modelRun: input.modelRun,
    issuedAt: input.issuedAt,
    validAt: input.validAt,
    leadHours: input.leadHours,
    latitude: input.latitude,
    longitude: input.longitude,
    elevationM: input.elevationM,
    variable: input.variable,
    value: input.value,
    unit: input.unit,
    gridResolutionKm: input.gridResolutionKm,
    fetchedAt: input.fetchedAt,
    sourceUrl: input.sourceUrl,
    qualityFlags: normalizedFlags,
  };

  const checksum = computeRawForecastChecksum(base);
  const recordId = `${base.sourceId}:${base.variable}:${base.validAt}:${base.latitude.toFixed(4)}:${base.longitude.toFixed(4)}:${checksum}`;

  const frozenFlags = Object.freeze([...base.qualityFlags]) as unknown as string[];
  return Object.freeze({
    ...base,
    qualityFlags: frozenFlags,
    schemaVersion: RAW_FORECAST_SCHEMA_VERSION,
    recordId,
    checksum,
    isImmutable: true as const,
    preCalibration: true as const,
  });
}

/**
 * Append-only in-memory store for immutable pre-calibration forecast records.
 * Deduplicates by recordId and refuses mutation/overwrite of existing IDs.
 */
export class ImmutableRawForecastStore {
  private readonly records = new Map<string, ImmutableRawForecastRecord>();

  public append(input: RawForecastRecord): {
    inserted: boolean;
    record: ImmutableRawForecastRecord;
  } {
    const record = createImmutableRawForecastRecord(input);
    const existing = this.records.get(record.recordId);
    if (existing) {
      return { inserted: false, record: existing };
    }
    this.records.set(record.recordId, record);
    return { inserted: true, record };
  }

  public getById(recordId: string): ImmutableRawForecastRecord | undefined {
    return this.records.get(recordId);
  }

  public query(filter: {
    sourceId?: RawForecastRecord['sourceId'];
    variable?: string;
  } = {}): readonly ImmutableRawForecastRecord[] {
    const out: ImmutableRawForecastRecord[] = [];
    for (const rec of this.records.values()) {
      if (filter.sourceId && rec.sourceId !== filter.sourceId) continue;
      if (filter.variable && rec.variable !== filter.variable) continue;
      out.push(rec);
    }
    return Object.freeze(out);
  }

  public verifyIntegrity(recordId: string): boolean {
    const rec = this.records.get(recordId);
    if (!rec) return false;
    return computeRawForecastChecksum(rec) === rec.checksum;
  }

  public size(): number {
    return this.records.size;
  }

  public clear(): void {
    this.records.clear();
  }
}
