// ====================================================================
// MAUSAM — Forecast Verification, Calibration & Drift Types
// Mirrors the canonical Python verification/registry manifest contract.
// ====================================================================

import type { AtmosphereLayerKey, CalibrationDeploymentMode } from './modelProvenance';

export interface ContinuousMetricSummary {
  mae: number | null;
  rmse: number | null;
  bias: number | null;
  sampleCount: number;
  unit: string;
}

export interface DichotomousMetricSummary {
  threshold: number;
  unit: string;
  pod: number | null;
  far: number | null;
  csi: number | null;
  hits: number;
  falseAlarms: number;
  misses: number;
  correctRejections: number;
  sampleCount: number;
}

export interface WindVerificationSummary {
  vectorRmse: number | null;
  speedMae: number | null;
  speedRmse: number | null;
  circularDirectionMaeDeg: number | null;
  gustMae: number | null;
  gustRmse: number | null;
  thresholdScores: DichotomousMetricSummary[];
  unit: string;
}

export interface PrecipitationVerificationSummary {
  brierScore: number | null;
  fss: number | null;
  amountMaeMm: number | null;
  amountRmseMm: number | null;
  thresholdScores: DichotomousMetricSummary[];
  missingPreservedCount: number;
}

export interface CloudVerificationSummary {
  totalCoverMaePp: number | null;
  totalCoverRmsePp: number | null;
  lowCoverMaePp: number | null;
  midCoverMaePp: number | null;
  highCoverMaePp: number | null;
  brierAbove50: number | null;
  brierAbove80: number | null;
}

export interface HeldOutVerificationReport {
  reportId: string;
  layerId: AtmosphereLayerKey;
  modelId: string;
  splitStrategy: 'ROLLING_ORIGIN' | 'STATION_HOLDOUT' | 'COMBINED';
  periodStart: string;
  periodEnd: string;
  matchedPairCount: number;
  minimumRequiredPairs: number;
  passesSampleGate: boolean;
  generatedAt: string;
  metricsAvailable: boolean;
  statusLabel: 'NOT_EVALUATED' | 'INSUFFICIENT_SAMPLES' | 'VERIFIED_HOLDOUT';
  surface?: Record<string, ContinuousMetricSummary>;
  wind?: WindVerificationSummary;
  rain?: PrecipitationVerificationSummary;
  clouds?: CloudVerificationSummary;
}

export interface CalibrationArtifactManifest {
  artifactId: string;
  layerId: AtmosphereLayerKey;
  modelFamily: string;
  version: string;
  schemaVersion: string;
  trainedAt: string;
  matchedPairCount: number;
  minimumSampleGate: number;
  deploymentMode: CalibrationDeploymentMode;
  rollbackTargetArtifactId: string | null;
  baselineMae: number | null;
  calibratedMae: number | null;
  isEligibleForPromotion: boolean;
}

export interface ShadowComparisonResult<T> {
  layerId: AtmosphereLayerKey;
  servedSource: 'RAW_UPSTREAM' | 'CALIBRATED';
  servedValue: T;
  shadowCalibratedValue: T | null;
  calibrationStatus: 'CALIBRATION NOT AVAILABLE' | 'SHADOW_MODE' | 'ACTIVE_CALIBRATED';
  artifactId: string | null;
  note: string;
}
