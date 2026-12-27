// ====================================================================
// MAUSAM — Model & Layer Provenance Types
// Strictly distinguishes external agency NWP guidance, observations,
// raster radar mosaics, satellite products, and calibrated artifacts.
// ====================================================================

export type AtmosphereLayerKey =
  | 'conditions'
  | 'wind'
  | 'rain'
  | 'radar'
  | 'satellite'
  | 'mosdac';

export type ProvenanceBadge =
  | 'MODEL'
  | 'OBS'
  | 'SATELLITE'
  | 'MODEL + CALIBRATED'
  | 'OFFICIAL'
  | 'UNAVAILABLE'
  | 'STALE';

export type CompactLayerBadge = 'MODEL' | 'OBS' | 'SAT' | 'OFFICIAL' | 'CAL';

export type UpstreamSourceKind =
  | 'EXTERNAL_NWP_PROXY'
  | 'RASTER_RADAR_MOSAIC'
  | 'SATELLITE_IMAGERY_PRODUCT'
  | 'OFFICIAL_CAP_OR_BULLETIN'
  | 'DIRECT_STATION_OBS';

export type CalibrationDeploymentMode =
  | 'NONE'
  | 'SHADOW_ONLY'
  | 'ACTIVE_CALIBRATED'
  | 'ROLLED_BACK';

export interface LayerProvenanceSpec {
  layerId: AtmosphereLayerKey;
  displayName: string;
  badge: ProvenanceBadge;
  compactBadge: CompactLayerBadge;
  sourceKind: UpstreamSourceKind;
  upstreamProvider: string;
  upstreamEndpoint: string;
  isTrainedByMausam: false;
  calibrationStatus: 'CALIBRATION NOT AVAILABLE' | 'SHADOW_MODE' | 'CALIBRATED';
  deploymentMode: CalibrationDeploymentMode;
  evaluationStatus: 'NOT_EVALUATED' | 'VERIFIED_HOLDOUT';
  nominalUnit: string;
  scientificNotes: string;
  limitations: string[];
  requiredMetrics: string[];
  satelliteMetadata?: {
    satellite: string;
    instrument: string;
    productType: string;
    productVersion: string;
    resolutionNote: string;
    qcFlagsSupported: boolean;
  };
  radarMetadata?: {
    rawDbzAvailable: boolean;
    rgbToDbzConversionPermitted: false;
    tileSource: string;
  };
}
