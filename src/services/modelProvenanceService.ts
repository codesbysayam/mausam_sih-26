// ====================================================================
// MAUSAM — Canonical Atmosphere Layer Provenance Registry
// Documents the exact live upstream sources used by Surface, Wind,
// Rain, Radar, Clouds, and MOSDAC without overclaiming local NWP
// training, raw DWR dBZ reflectivity, or fabricated accuracy scores.
// ====================================================================

import type {
  AtmosphereLayerKey,
  CompactLayerBadge,
  LayerProvenanceSpec,
  ProvenanceBadge,
} from '../types/modelProvenance';

export const ATMOSPHERE_LAYER_PROVENANCE: Record<AtmosphereLayerKey, LayerProvenanceSpec> = {
  conditions: {
    layerId: 'conditions',
    displayName: 'Surface Temperature',
    badge: 'MODEL',
    compactBadge: 'MODEL',
    sourceKind: 'EXTERNAL_NWP_PROXY',
    upstreamProvider: 'Open-Meteo Multi-Model API (external NWP guidance)',
    upstreamEndpoint: 'https://api.open-meteo.com/v1/forecast',
    isTrainedByMausam: false,
    calibrationStatus: 'CALIBRATION NOT AVAILABLE',
    deploymentMode: 'NONE',
    evaluationStatus: 'NOT_EVALUATED',
    nominalUnit: '°C',
    scientificNotes:
      'External gridded 2m temperature guidance. Station pressure and MSLP are never mixed without altitude normalization.',
    limitations: [
      'MAUSAM does not train or run the underlying NWP model.',
      'No held-out local bias-correction artifact is active yet.',
      'Sub-grid urban heat island and valley inversions may differ from grid values.',
    ],
    requiredMetrics: ['MAE (2m T)', 'RMSE (2m T)', 'Dew Point MAE', 'RH MAE', 'MSLP MAE', 'Visibility MAE'],
  },
  wind: {
    layerId: 'wind',
    displayName: 'Global Wind Streams',
    badge: 'MODEL',
    compactBadge: 'MODEL',
    sourceKind: 'EXTERNAL_NWP_PROXY',
    upstreamProvider: 'Open-Meteo 10m Wind Vector API (external NWP guidance)',
    upstreamEndpoint: 'https://api.open-meteo.com/v1/forecast',
    isTrainedByMausam: false,
    calibrationStatus: 'CALIBRATION NOT AVAILABLE',
    deploymentMode: 'NONE',
    evaluationStatus: 'NOT_EVALUATED',
    nominalUnit: 'kt',
    scientificNotes:
      '10m sustained wind vectors (u10/v10 components) reported separately from gusts. Direction error must use circular 0°/360° wrap-safe distance.',
    limitations: [
      'MAUSAM does not train or run the underlying NWP model.',
      'Global grid smooths coastal squalls and terrain channeling.',
      'No held-out vector calibration artifact is active yet.',
    ],
    requiredMetrics: [
      'Vector RMSE (u10, v10)',
      'Circular Direction MAE (°)',
      'Gust MAE & RMSE (separate from sustained)',
      'POD / FAR / CSI at 30, 40, 50 km/h',
    ],
  },
  rain: {
    layerId: 'rain',
    displayName: 'Global Rainfall & Precip',
    badge: 'MODEL',
    compactBadge: 'MODEL',
    sourceKind: 'EXTERNAL_NWP_PROXY',
    upstreamProvider: 'Open-Meteo Precipitation / RainViewer Composite',
    upstreamEndpoint: 'https://api.open-meteo.com/v1/forecast',
    isTrainedByMausam: false,
    calibrationStatus: 'CALIBRATION NOT AVAILABLE',
    deploymentMode: 'NONE',
    evaluationStatus: 'NOT_EVALUATED',
    nominalUnit: 'mm/3h',
    scientificNotes:
      'Two-stage precipitation formulation keeps occurrence and conditional amount separate. Missing rainfall records remain null and are never filled with 0 mm.',
    limitations: [
      'MAUSAM does not train or run the underlying NWP model.',
      'Convective point extremes are smoothed on global grids.',
      'No held-out Brier/FSS calibration artifact is active yet.',
    ],
    requiredMetrics: [
      'Brier Score & Reliability Curve',
      'ROC / PR Area',
      'POD / FAR / CSI at 1, 10, 25 mm',
      'Fractions Skill Score (FSS)',
    ],
  },
  radar: {
    layerId: 'radar',
    displayName: 'Radar Mosaic Composite',
    badge: 'OBS',
    compactBadge: 'OBS',
    sourceKind: 'RASTER_RADAR_MOSAIC',
    upstreamProvider: 'RainViewer Weather Maps Raster Mosaic',
    upstreamEndpoint: 'https://api.rainviewer.com/public/weather-maps.json',
    isTrainedByMausam: false,
    calibrationStatus: 'CALIBRATION NOT AVAILABLE',
    deploymentMode: 'NONE',
    evaluationStatus: 'NOT_EVALUATED',
    nominalUnit: 'mosaic',
    scientificNotes:
      'Displays external pre-rendered radar mosaic PNG tiles. Raw volumetric IMD DWR dBZ reflectivity is not ingested here, so RGB pixels are never converted into dBZ or used for QPE training.',
    limitations: [
      'RainViewer provides colorized raster mosaic tiles, not raw polar dBZ volumes.',
      'Clutter/AP filtering and Z-R gauge calibration require raw dBZ plus rain-gauge pairs.',
      'Coverage varies significantly by region.',
    ],
    requiredMetrics: ['Echo Detection POD/FAR/CSI (requires raw dBZ)', 'Gauge QPE RMSE (requires raw dBZ + gauges)'],
    radarMetadata: {
      rawDbzAvailable: false,
      rgbToDbzConversionPermitted: false,
      tileSource: 'RainViewer PNG mosaic (max native zoom 7)',
    },
  },
  satellite: {
    layerId: 'satellite',
    displayName: 'Global Cloud Cover',
    badge: 'MODEL',
    compactBadge: 'MODEL',
    sourceKind: 'EXTERNAL_NWP_PROXY',
    upstreamProvider: 'Open-Meteo Cloud Analysis (external NWP guidance)',
    upstreamEndpoint: 'https://api.open-meteo.com/v1/forecast',
    isTrainedByMausam: false,
    calibrationStatus: 'CALIBRATION NOT AVAILABLE',
    deploymentMode: 'NONE',
    evaluationStatus: 'NOT_EVALUATED',
    nominalUnit: '% cover',
    scientificNotes:
      'Bounded 0–100% cloud fraction separating total, low, mid, and high decks. Evaluated with percentage-point MAE/RMSE and >50%/>80% Brier scores.',
    limitations: [
      'MAUSAM does not train or run the underlying NWP cloud scheme.',
      'Day/night satellite-vs-model reliability has not yet been evaluated on held-out pairs.',
    ],
    requiredMetrics: [
      'Total / Low / Mid / High Cloud MAE & RMSE (pp)',
      'Brier Score (>50%, >80% cover)',
      'Day vs Night Reliability',
    ],
  },
  mosdac: {
    layerId: 'mosdac',
    displayName: 'ISRO MOSDAC Satellite',
    badge: 'SATELLITE',
    compactBadge: 'SAT',
    sourceKind: 'SATELLITE_IMAGERY_PRODUCT',
    upstreamProvider: 'ISRO MOSDAC / IMD INSAT-3D & INSAT-3DR',
    upstreamEndpoint: 'https://mausam.imd.gov.in/Satellite/Converted/',
    isTrainedByMausam: false,
    calibrationStatus: 'CALIBRATION NOT AVAILABLE',
    deploymentMode: 'NONE',
    evaluationStatus: 'NOT_EVALUATED',
    nominalUnit: 'TIR / VIS',
    scientificNotes:
      'Geostationary satellite imagery product metadata (not an NWP or ML model). Product-specific classification/retrieval metrics require calibrated radiance products with QC flags.',
    limitations: [
      'Currently exposes converted GIF imagery availability rather than calibrated Level-1B/Level-2 radiance arrays.',
      'Exact scan timestamp depends on upstream HTTP header/product availability.',
    ],
    requiredMetrics: ['Product Latency (min)', 'Channel Availability Ratio', 'Retrieval Validation (when L2 radiance available)'],
    satelliteMetadata: {
      satellite: 'INSAT-3D / INSAT-3DR',
      instrument: 'Imager (TIR-1 10.8µm, VIS 0.65µm, WV 6.8µm, RGB)',
      productType: 'Converted geostationary sector imagery (GIF)',
      productVersion: 'IMD public converted feed',
      resolutionNote: 'Display composite; not raw calibrated radiance',
      qcFlagsSupported: false,
    },
  },
};

export function isAtmosphereLayerKey(layerId: string): layerId is AtmosphereLayerKey {
  return layerId in ATMOSPHERE_LAYER_PROVENANCE;
}

export function getLayerProvenance(layerId: string): LayerProvenanceSpec | null {
  return isAtmosphereLayerKey(layerId) ? ATMOSPHERE_LAYER_PROVENANCE[layerId] : null;
}

export function getLayerProvenanceBadge(layerId: string): {
  badge: ProvenanceBadge;
  compactBadge: CompactLayerBadge;
  tooltip: string;
} {
  const spec = getLayerProvenance(layerId);
  if (spec) {
    return {
      badge: spec.badge,
      compactBadge: spec.compactBadge,
      tooltip: `${spec.displayName} — ${spec.badge} · ${spec.upstreamProvider} · Evaluation: ${
        spec.evaluationStatus === 'NOT_EVALUATED' ? 'not evaluated' : 'verified holdout'
      } · ${spec.calibrationStatus}`,
    };
  }

  if (layerId === 'warnings' || layerId === 'cyclones') {
    return {
      badge: 'OFFICIAL',
      compactBadge: 'OFFICIAL',
      tooltip: 'Official agency alert or bulletin feed (never overwritten by model calibration).',
    };
  }

  return {
    badge: 'MODEL',
    compactBadge: 'MODEL',
    tooltip: 'External model guidance (untrained by MAUSAM; not evaluated).',
  };
}
