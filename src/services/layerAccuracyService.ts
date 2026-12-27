// ====================================================================
// MAUSAM — Layer Accuracy Evaluation Reader
// Reports "not evaluated" honestly unless an explicit held-out
// verification report backed by real matched forecast/observation
// pairs has been loaded. Never returns hardcoded fake percentages.
// ====================================================================

import type { AtmosphereLayerKey } from '../types/modelProvenance';
import type { HeldOutVerificationReport } from '../types/modelVerification';
import { getLayerProvenance } from './modelProvenanceService';
import { MINIMUM_CALIBRATION_SAMPLE_GATE } from './modelCalibrationService';

export interface LayerAccuracySummary {
  layerId: AtmosphereLayerKey;
  displayName: string;
  provenanceBadge: string;
  evaluationLabel: string;
  calibrationLabel: string;
  matchedPairCount: number | null;
  report: HeldOutVerificationReport | null;
}

const verificationReports = new Map<AtmosphereLayerKey, HeldOutVerificationReport>();

export function loadVerificationReport(report: HeldOutVerificationReport): void {
  verificationReports.set(report.layerId, report);
}

export function clearVerificationReports(): void {
  verificationReports.clear();
}

export function getLayerAccuracySummary(layerId: AtmosphereLayerKey): LayerAccuracySummary {
  const provenance = getLayerProvenance(layerId);
  const report = verificationReports.get(layerId) ?? null;

  if (!report || !report.metricsAvailable) {
    return {
      layerId,
      displayName: provenance?.displayName ?? layerId,
      provenanceBadge: provenance?.badge ?? 'UNAVAILABLE',
      evaluationLabel: 'not evaluated',
      calibrationLabel: 'CALIBRATION NOT AVAILABLE',
      matchedPairCount: report ? report.matchedPairCount : null,
      report,
    };
  }

  const meetsGate = report.matchedPairCount >= MINIMUM_CALIBRATION_SAMPLE_GATE;
  return {
    layerId,
    displayName: provenance?.displayName ?? layerId,
    provenanceBadge: provenance?.badge ?? 'MODEL',
    evaluationLabel: meetsGate
      ? `verified holdout (n=${report.matchedPairCount})`
      : `insufficient samples (n=${report.matchedPairCount}; min ${MINIMUM_CALIBRATION_SAMPLE_GATE})`,
    calibrationLabel: meetsGate ? 'ELIGIBLE FOR SHADOW EVALUATION' : 'CALIBRATION NOT AVAILABLE',
    matchedPairCount: report.matchedPairCount,
    report,
  };
}

export function listAllAtmosphereLayerAccuracies(): LayerAccuracySummary[] {
  const keys: AtmosphereLayerKey[] = [
    'conditions',
    'wind',
    'rain',
    'radar',
    'satellite',
    'mosdac',
  ];
  return keys.map(getLayerAccuracySummary);
}
