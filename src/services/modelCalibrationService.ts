// ====================================================================
// MAUSAM — Shadow-Mode Calibration Gating Service
// Strictly enforces:
// 1. Minimum matched sample gate (1,000 pairs) before calibration exists.
// 2. Shadow-mode default: raw upstream guidance is returned until an
//    artifact passes held-out verification and is explicitly promoted.
// 3. Official warnings and direct observations are never overwritten.
// ====================================================================

import type { AtmosphereLayerKey } from '../types/modelProvenance';
import type {
  CalibrationArtifactManifest,
  ShadowComparisonResult,
} from '../types/modelVerification';
import { getLayerProvenance } from './modelProvenanceService';

export const MINIMUM_CALIBRATION_SAMPLE_GATE = 1000;

export const DEFAULT_CALIBRATION_SOURCE_ID = 'open_meteo_best_match';

const registeredArtifacts = new Map<string, CalibrationArtifactManifest>();

function makeRegistryKey(layerId: AtmosphereLayerKey, sourceId: string): string {
  return `${sourceId}::${layerId}`;
}

export function registerCalibrationArtifactManifest(
  manifest: CalibrationArtifactManifest,
  sourceId: string = DEFAULT_CALIBRATION_SOURCE_ID
): { accepted: boolean; reason: string; registryKey?: string } {
  if (manifest.layerId === 'radar') {
    return {
      accepted: false,
      reason: 'Radar mosaic PNG tiles cannot be calibrated as dBZ/QPE without raw reflectivity and rain gauges.',
    };
  }
  if (manifest.layerId === 'mosdac') {
    return {
      accepted: false,
      reason: 'MOSDAC satellite imagery is an observational product, not a forecast model to calibrate.',
    };
  }
  if (manifest.matchedPairCount < MINIMUM_CALIBRATION_SAMPLE_GATE) {
    return {
      accepted: false,
      reason: `Insufficient matched pairs (${manifest.matchedPairCount} < ${MINIMUM_CALIBRATION_SAMPLE_GATE}).`,
    };
  }
  const key = makeRegistryKey(manifest.layerId, sourceId);
  registeredArtifacts.set(key, manifest);
  return { accepted: true, reason: `Artifact manifest registered for ${sourceId}.`, registryKey: key };
}

export function clearCalibrationArtifacts(): void {
  registeredArtifacts.clear();
}

export function getActiveCalibrationManifest(
  layerId: AtmosphereLayerKey,
  sourceId: string = DEFAULT_CALIBRATION_SOURCE_ID
): CalibrationArtifactManifest | null {
  return registeredArtifacts.get(makeRegistryKey(layerId, sourceId)) ?? null;
}

export function resolveShadowModeValue<T>(
  layerId: AtmosphereLayerKey,
  rawUpstreamValue: T,
  computeCalibrated?: (raw: T, manifest: CalibrationArtifactManifest) => T,
  sourceId: string = DEFAULT_CALIBRATION_SOURCE_ID
): ShadowComparisonResult<T> {
  const provenance = getLayerProvenance(layerId);
  const manifest = registeredArtifacts.get(makeRegistryKey(layerId, sourceId)) ?? null;

  if (
    !provenance ||
    !manifest ||
    manifest.matchedPairCount < MINIMUM_CALIBRATION_SAMPLE_GATE ||
    !computeCalibrated
  ) {
    return {
      layerId,
      servedSource: 'RAW_UPSTREAM',
      servedValue: rawUpstreamValue,
      shadowCalibratedValue: null,
      calibrationStatus: 'CALIBRATION NOT AVAILABLE',
      artifactId: null,
      note: `CALIBRATION NOT AVAILABLE for ${sourceId} — serving unmodified external upstream value.`,
    };
  }

  const shadowCandidate = computeCalibrated(rawUpstreamValue, manifest);

  // Only serve calibrated output when explicitly promoted out of shadow mode for THIS source
  if (manifest.deploymentMode === 'ACTIVE_CALIBRATED' && manifest.isEligibleForPromotion) {
    return {
      layerId,
      servedSource: 'CALIBRATED',
      servedValue: shadowCandidate,
      shadowCalibratedValue: shadowCandidate,
      calibrationStatus: 'ACTIVE_CALIBRATED',
      artifactId: manifest.artifactId,
      note: `Served from source-specific artifact ${manifest.artifactId} (${sourceId}; rollback: ${manifest.rollbackTargetArtifactId ?? 'RAW_UPSTREAM'}).`,
    };
  }

  return {
    layerId,
    servedSource: 'RAW_UPSTREAM',
    servedValue: rawUpstreamValue,
    shadowCalibratedValue: shadowCandidate,
    calibrationStatus: 'SHADOW_MODE',
    artifactId: manifest.artifactId,
    note: `Shadow mode active for ${sourceId} (${manifest.artifactId}): raw upstream forecast served while calibrated candidate is logged for evaluation.`,
  };
}
