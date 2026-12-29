import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATMOSPHERE_LAYER_PROVENANCE,
  getLayerProvenanceBadge,
} from '../src/services/modelProvenanceService';
import {
  clearCalibrationArtifacts,
  registerCalibrationArtifactManifest,
  resolveShadowModeValue,
} from '../src/services/modelCalibrationService';
import {
  clearVerificationReports,
  getLayerAccuracySummary,
  listAllAtmosphereLayerAccuracies,
} from '../src/services/layerAccuracyService';
import { NWP_MODELS } from '../src/services/nwpModelService';

test('all six Atmosphere layers have explicit truthful provenance and are not MAUSAM-trained', () => {
  const keys = ['conditions', 'wind', 'rain', 'radar', 'satellite', 'mosdac'] as const;
  for (const key of keys) {
    const spec = ATMOSPHERE_LAYER_PROVENANCE[key];
    assert.equal(spec.isTrainedByMausam, false);
    assert.equal(spec.calibrationStatus, 'CALIBRATION NOT AVAILABLE');
    assert.equal(spec.evaluationStatus, 'NOT_EVALUATED');
  }
  assert.equal(ATMOSPHERE_LAYER_PROVENANCE.radar.radarMetadata?.rawDbzAvailable, false);
  assert.equal(ATMOSPHERE_LAYER_PROVENANCE.radar.radarMetadata?.rgbToDbzConversionPermitted, false);
  assert.equal(ATMOSPHERE_LAYER_PROVENANCE.mosdac.badge, 'SATELLITE');
  assert.equal(getLayerProvenanceBadge('mosdac').compactBadge, 'SAT');
});

test('NWP_MODELS do not expose hardcoded fake confidenceScore percentages', () => {
  for (const model of Object.values(NWP_MODELS)) {
    assert.equal(model.confidenceScore, null);
    assert.equal(model.evaluationStatus, 'NOT_EVALUATED');
    assert.equal(model.isExternalProxy, true);
  }
});

test('calibration service blocks radar/mosdac and under-sampled artifacts and defaults to shadow mode', () => {
  clearCalibrationArtifacts();
  const underSampled = registerCalibrationArtifactManifest({
    artifactId: 'surf-small',
    layerId: 'conditions',
    modelFamily: 'bias',
    version: '1.0.0',
    schemaVersion: '1.0.0',
    trainedAt: '2026-12-27T00:00:00Z',
    matchedPairCount: 150,
    minimumSampleGate: 1000,
    deploymentMode: 'SHADOW_ONLY',
    rollbackTargetArtifactId: null,
    baselineMae: 2.0,
    calibratedMae: 1.5,
    isEligibleForPromotion: false,
  });
  assert.equal(underSampled.accepted, false);

  const radarBlock = registerCalibrationArtifactManifest({
    artifactId: 'radar-rgb',
    layerId: 'radar',
    modelFamily: 'zr',
    version: '1.0.0',
    schemaVersion: '1.0.0',
    trainedAt: '2026-12-27T00:00:00Z',
    matchedPairCount: 5000,
    minimumSampleGate: 1000,
    deploymentMode: 'SHADOW_ONLY',
    rollbackTargetArtifactId: null,
    baselineMae: 2.0,
    calibratedMae: 1.5,
    isEligibleForPromotion: false,
  });
  assert.equal(radarBlock.accepted, false);

  const shadowAccepted = registerCalibrationArtifactManifest({
    artifactId: 'surf-shadow',
    layerId: 'conditions',
    modelFamily: 'bias',
    version: '1.0.0',
    schemaVersion: '1.0.0',
    trainedAt: '2026-12-27T00:00:00Z',
    matchedPairCount: 1500,
    minimumSampleGate: 1000,
    deploymentMode: 'SHADOW_ONLY',
    rollbackTargetArtifactId: null,
    baselineMae: 2.0,
    calibratedMae: 1.6,
    isEligibleForPromotion: true,
  });
  assert.equal(shadowAccepted.accepted, true);

  const shadowRes = resolveShadowModeValue('conditions', 25.0, (v) => v - 0.5);
  assert.equal(shadowRes.servedSource, 'RAW_UPSTREAM');
  assert.equal(shadowRes.servedValue, 25.0);
  assert.equal(shadowRes.shadowCalibratedValue, 24.5);
  clearCalibrationArtifacts();
});

test('layer accuracy service reports not evaluated without held-out verification reports', () => {
  clearVerificationReports();
  const list = listAllAtmosphereLayerAccuracies();
  assert.equal(list.length, 6);
  for (const item of list) {
    assert.equal(item.evaluationLabel, 'not evaluated');
    assert.equal(item.calibrationLabel, 'CALIBRATION NOT AVAILABLE');
  }
  assert.equal(getLayerAccuracySummary('mosdac').provenanceBadge, 'SATELLITE');
});

test('FORECAST_MODEL_OPTIONS expose only verified Open-Meteo models and migrate removed legacy IDs', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const ctx = await import('../src/context/ExperienceContext');
  const { resolveOpenMeteoSourceSpec } = await import('../src/hooks/useMinuteWeather');

  const { FORECAST_MODEL_OPTIONS, normalizeForecastModelId } = ctx;
  assert.equal('UNINTEGRATED_FORECAST_SOURCE_OPTIONS' in ctx, false);

  const ids = FORECAST_MODEL_OPTIONS.map((o) => o.id);
  const labels = FORECAST_MODEL_OPTIONS.map((o) => o.label);
  const modelIds = FORECAST_MODEL_OPTIONS.map((o) => o.modelId);

  assert.deepEqual(ids, ['open-meteo', 'ecmwf', 'gfs']);
  assert.deepEqual(labels, [
    'Open-Meteo Best Match',
    'ECMWF IFS · via Open-Meteo',
    'NOAA GFS · via Open-Meteo',
  ]);
  assert.deepEqual(modelIds, ['best_match', 'ecmwf_ifs025', 'gfs_seamless']);
  assert.equal(FORECAST_MODEL_OPTIONS[0].id, 'open-meteo');

  for (const opt of FORECAST_MODEL_OPTIONS) {
    assert.equal(opt.integrationStatus, 'INTEGRATED');
    assert.equal(opt.selectable, true);
    assert.equal(opt.label.toLowerCase().includes('google'), false);
    assert.equal(opt.label.toLowerCase().includes('not integrated'), false);
    assert.equal(opt.label.toLowerCase().includes('grib2'), false);
  }

  // Distinct upstream Open-Meteo model parameters and matching labels
  assert.equal(resolveOpenMeteoSourceSpec('open-meteo').modelId, 'best_match');
  assert.equal(resolveOpenMeteoSourceSpec('open-meteo').sourceLabel, 'Open-Meteo Best Match');
  assert.equal(resolveOpenMeteoSourceSpec('ecmwf').modelId, 'ecmwf_ifs025');
  assert.equal(resolveOpenMeteoSourceSpec('ecmwf').sourceLabel, 'ECMWF IFS · via Open-Meteo');
  assert.equal(resolveOpenMeteoSourceSpec('gfs').modelId, 'gfs_seamless');
  assert.equal(resolveOpenMeteoSourceSpec('gfs').sourceLabel, 'NOAA GFS · via Open-Meteo');

  // Legacy/removed selections migrate cleanly to open-meteo
  assert.equal(normalizeForecastModelId('open-meteo'), 'open-meteo');
  assert.equal(normalizeForecastModelId('ecmwf'), 'ecmwf');
  assert.equal(normalizeForecastModelId('gfs'), 'gfs');
  assert.equal(normalizeForecastModelId('google'), 'open-meteo');
  assert.equal(normalizeForecastModelId('google_weather_api'), 'open-meteo');
  assert.equal(normalizeForecastModelId('ecmwf_open_data_ifs'), 'open-meteo');
  assert.equal(normalizeForecastModelId('noaa_gfs_native'), 'open-meteo');
  assert.equal(normalizeForecastModelId('unknown-model'), 'open-meteo');
  assert.equal(normalizeForecastModelId(null), 'open-meteo');
  assert.equal(normalizeForecastModelId(undefined), 'open-meteo');

  // Verify user-facing workspace components contain no removed provider UI strings
  const uiFiles = [
    'src/components/experience/ForecastTimeline.tsx',
    'src/components/experience/ExploreWorkspace.tsx',
    'src/components/experience/WeatherHUD.tsx',
    'src/components/experience/AnalyzeWorkspace.tsx',
    'src/components/experience/ClassicWorkspace.tsx',
  ];
  for (const rel of uiFiles) {
    const src = readFileSync(resolve(process.cwd(), rel), 'utf8');
    assert.equal(src.includes('Not Integrated (Direct GRIB2)'), false, `${rel} must not show Direct GRIB2 optgroup`);
    assert.equal(src.includes('Google Weather API'), false, `${rel} must not expose Google Weather API`);
    assert.equal(src.includes('Switch to Open-Meteo'), false, `${rel} must not show Google switch button`);
    assert.equal(src.includes('useGoogleWeatherWithFallback'), false, `${rel} must not call Google weather hook`);
  }
  const timelineSrc = readFileSync(
    resolve(process.cwd(), 'src/components/experience/ForecastTimeline.tsx'),
    'utf8'
  );
  assert.equal(timelineSrc.includes('Hourly forecast unavailable for this source.'), true);
});

test('u10/v10 wind component decomposition, circular direction MAE, and vector RMSE handle 0/360 wrap-around', async () => {
  const {
    speedDirToUv,
    uvToSpeedDir,
    circularDirectionErrorDeg,
    computeCircularDirectionMaeDeg,
    computeWindVectorRmse,
    applyUvBiasCorrection,
  } = await import('../src/services/windComponentService');

  const vec = speedDirToUv(20, 270);
  assert.equal(vec.u10, 20);
  assert.ok(Math.abs(vec.v10) < 0.01);
  const back = uvToSpeedDir(vec.u10, vec.v10);
  assert.equal(back.speed, 20);
  assert.equal(back.directionFromDeg, 270);

  assert.equal(circularDirectionErrorDeg(355, 5), 10);
  assert.equal(computeCircularDirectionMaeDeg([355, 10], [5, 350]), 15);
  assert.equal(computeWindVectorRmse([3], [4], [0], [0]), 5);

  const corrected = applyUvBiasCorrection(vec, -2, 0);
  assert.equal(corrected.speed, 18);
});

test('per-source calibration registry isolates ECMWF, GFS, Open-Meteo Best Match, and Google strictly', () => {
  clearCalibrationArtifacts();
  const res = registerCalibrationArtifactManifest(
    {
      artifactId: 'ecmwf-wind-v1',
      layerId: 'wind',
      modelFamily: 'uv-bias',
      version: '1.0.0',
      schemaVersion: '1.0.0',
      trainedAt: '2026-12-27T00:00:00Z',
      matchedPairCount: 1500,
      minimumSampleGate: 1000,
      deploymentMode: 'ACTIVE_CALIBRATED',
      rollbackTargetArtifactId: null,
      baselineMae: 2.4,
      calibratedMae: 1.9,
      isEligibleForPromotion: true,
    },
    'open_meteo_ecmwf_ifs'
  );
  assert.equal(res.accepted, true);

  const ecmwfRes = resolveShadowModeValue('wind', 10, (v) => v - 1, 'open_meteo_ecmwf_ifs');
  const gfsRes = resolveShadowModeValue('wind', 10, (v) => v - 1, 'open_meteo_gfs');
  const omRes = resolveShadowModeValue('wind', 10, (v) => v - 1, 'open_meteo_best_match');
  const googleRes = resolveShadowModeValue('wind', 10, (v) => v - 1, 'google_weather_api');

  assert.equal(ecmwfRes.servedSource, 'CALIBRATED');
  assert.equal(ecmwfRes.servedValue, 9);
  assert.equal(gfsRes.calibrationStatus, 'CALIBRATION NOT AVAILABLE');
  assert.equal(omRes.calibrationStatus, 'CALIBRATION NOT AVAILABLE');
  assert.equal(googleRes.calibrationStatus, 'CALIBRATION NOT AVAILABLE');
  clearCalibrationArtifacts();
});
