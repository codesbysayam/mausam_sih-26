import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRuntimeCalibrator,
  resolveForecastSourceAdapter,
} from '../src/services/forecastSourceAdapters';
import type { ForecastCalibrator, RawForecast } from '../src/types/forecastAdapter';

const req = { latitude: 22.5726, longitude: 88.3639, variable: 'temperature_2m', unit: '°C' };

function makeRaw(sourceId: RawForecast['record']['sourceId'], overrides: Partial<RawForecast> = {}): RawForecast {
  return {
    record: {
      sourceId,
      provider: sourceId === 'google_weather_api' ? 'Google Weather API' : 'Open-Meteo',
      modelId: sourceId === 'open_meteo_ecmwf_ifs' ? 'ecmwf_ifs025' : sourceId === 'open_meteo_gfs' ? 'gfs_seamless' : 'best_match',
      productId: sourceId,
      modelRun: '2026-12-27T00:00:00Z',
      issuedAt: '2026-12-27T00:00:00Z',
      validAt: '2026-12-27T06:00:00Z',
      leadHours: 6,
      latitude: 22.5726,
      longitude: 88.3639,
      elevationM: 9,
      variable: 'temperature_2m',
      value: 26,
      unit: '°C',
      gridResolutionKm: 25,
      fetchedAt: '2026-12-27T00:05:00Z',
      sourceUrl: 'https://example.invalid',
      qualityFlags: ['RAW_UPSTREAM'],
    },
    isLive: true,
    isStale: false,
    fetchedAt: '2026-12-27T00:05:00Z',
    ...overrides,
  };
}

test('each dropdown option maps to its own distinct source adapter and endpoint', () => {
  const google = resolveForecastSourceAdapter('google');
  const om = resolveForecastSourceAdapter('open-meteo');
  const ecmwf = resolveForecastSourceAdapter('ecmwf');
  const gfs = resolveForecastSourceAdapter('gfs');

  assert.equal(google.sourceId, 'google_weather_api');
  assert.equal(google.trainingPermitted, false);
  assert.match(google.buildRequestUrl(req), /^\/api\/weather\/google\?/);

  assert.equal(om.sourceId, 'open_meteo_best_match');
  assert.equal(om.isComposite, true);
  assert.match(om.buildRequestUrl(req), /models=best_match/);

  // ECMWF cannot silently return GFS; GFS cannot silently return ECMWF
  assert.equal(ecmwf.sourceId, 'open_meteo_ecmwf_ifs');
  assert.match(ecmwf.buildRequestUrl(req), /models=ecmwf_ifs025/);
  assert.doesNotMatch(ecmwf.buildRequestUrl(req), /gfs_seamless/);

  assert.equal(gfs.sourceId, 'open_meteo_gfs');
  assert.match(gfs.buildRequestUrl(req), /models=gfs_seamless/);
  assert.doesNotMatch(gfs.buildRequestUrl(req), /ecmwf_ifs025/);
});

test('runtime calibrator hides skill when unsupported, blocks stale calibration on failure, and isolates sources', () => {
  const ecmwfCal: ForecastCalibrator = {
    sourceId: 'open_meteo_ecmwf_ifs',
    modelVersion: '1.0.0',
    region: 'west_bengal',
    minLeadHours: 0,
    maxLeadHours: 24,
    approved: true,
    testSkillScore: 0.14,
    supports: (variable, lead, region) =>
      variable === 'temperature_2m' && lead >= 0 && lead <= 24 && region === 'west_bengal',
    predict: (raw) => ({
      sourceId: raw.record.sourceId,
      rawRecord: raw.record,
      servedValue: (raw.record.value ?? 0) - 1.2,
      rawValue: raw.record.value,
      calibratedValue: (raw.record.value ?? 0) - 1.2,
      calibrationStatus: 'CALIBRATED',
      calibrationVersion: '1.0.0',
      testSkillScore: 0.14,
      servedAsFallback: false,
      isLiveData: true,
      label: 'MAUSAM calibrated',
    }),
  };

  // Matching live ECMWF uses calibrator
  const ok = applyRuntimeCalibrator(makeRaw('open_meteo_ecmwf_ifs'), { region: 'west_bengal', leadHours: 6 }, ecmwfCal);
  assert.equal(ok.calibrationStatus, 'CALIBRATED');
  assert.equal(ok.servedValue, 24.8);
  assert.equal(ok.testSkillScore, 0.14);

  // Wrong source (GFS) returns NOT CALIBRATED and raw value
  const wrongSrc = applyRuntimeCalibrator(makeRaw('open_meteo_gfs'), { region: 'west_bengal', leadHours: 6 }, ecmwfCal);
  assert.equal(wrongSrc.calibrationStatus, 'NOT CALIBRATED');
  assert.equal(wrongSrc.servedValue, 26);
  assert.equal(wrongSrc.testSkillScore, null);

  // Unsupported region / lead returns NOT CALIBRATED and raw value
  const wrongRegion = applyRuntimeCalibrator(makeRaw('open_meteo_ecmwf_ifs'), { region: 'europe', leadHours: 6 }, ecmwfCal);
  assert.equal(wrongRegion.calibrationStatus, 'NOT CALIBRATED');
  assert.equal(wrongRegion.testSkillScore, null);

  // Stale / failed upstream never serves calibration as LIVE
  const stale = applyRuntimeCalibrator(makeRaw('open_meteo_ecmwf_ifs', { isLive: false, isStale: true }), { region: 'west_bengal', leadHours: 6 }, ecmwfCal);
  assert.equal(stale.calibrationStatus, 'NOT CALIBRATED');
  assert.equal(stale.isLiveData, false);
  assert.equal(stale.calibratedValue, null);
});

test('all six canonical/future sourceIds map to distinct adapters and native GRIB2 feeds refuse silent Open-Meteo sharing', async () => {
  const ecmwfNative = resolveForecastSourceAdapter('ecmwf_open_data_ifs');
  const gfsNative = resolveForecastSourceAdapter('noaa_gfs_native');

  assert.equal(ecmwfNative.integrationStatus, 'NOT_INTEGRATED');
  assert.doesNotMatch(ecmwfNative.buildRequestUrl(req), /open-meteo\.com/);
  await assert.rejects(() => ecmwfNative.fetchForecast(req), /NOT_INTEGRATED/);

  assert.equal(gfsNative.integrationStatus, 'NOT_INTEGRATED');
  assert.doesNotMatch(gfsNative.buildRequestUrl(req), /open-meteo\.com/);
  await assert.rejects(() => gfsNative.fetchForecast(req), /NOT_INTEGRATED/);

  const urls = new Set([
    resolveForecastSourceAdapter('google_weather_api').buildRequestUrl(req),
    resolveForecastSourceAdapter('open_meteo_best_match').buildRequestUrl(req),
    resolveForecastSourceAdapter('open_meteo_ecmwf_ifs').buildRequestUrl(req),
    resolveForecastSourceAdapter('open_meteo_gfs').buildRequestUrl(req),
    ecmwfNative.buildRequestUrl(req),
    gfsNative.buildRequestUrl(req),
  ]);
  assert.equal(urls.size, 6);
});

test('ImmutableRawForecastStore freezes records, deduplicates by recordId, flags missing values, and rejects NaN/invalid ISO', async () => {
  const { ImmutableRawForecastStore } = await import('../src/services/rawForecastSchema');
  const store = new ImmutableRawForecastStore();
  const base = makeRaw('open_meteo_ecmwf_ifs').record;

  const first = store.append({ ...base, value: null, qualityFlags: ['RAW_UPSTREAM'] });
  assert.equal(first.inserted, true);
  assert.equal(Object.isFrozen(first.record), true);
  assert.equal(Object.isFrozen(first.record.qualityFlags), true);
  assert.equal(first.record.preCalibration, true);
  assert.equal(first.record.isImmutable, true);
  assert.ok(first.record.qualityFlags.includes('MISSING_VALUE'));
  assert.equal(store.verifyIntegrity(first.record.recordId), true);

  const dup = store.append({ ...base, value: null, qualityFlags: ['RAW_UPSTREAM'] });
  assert.equal(dup.inserted, false);
  assert.equal(store.size(), 1);

  assert.throws(() => store.append({ ...base, value: Number.NaN }));
  assert.throws(() => store.append({ ...base, validAt: 'not-a-timestamp' }));
  assert.throws(() => store.append({ ...base, modelRun: 'invalid-iso' }));
});

test('buildTimelineSeries never substitutes forecast hours for empty radar and preserves custom sourceLabel', async () => {
  const { buildTimelineSeries } = await import('../src/utils/playbackController');
  const hourly = [
    {
      time: '2026-12-27T12:00:00Z',
      hourNumber: 12,
      temp: 24,
      humidity: 60,
      precipitationProbability: 10,
      rainProb: 10,
      windSpeed: 12,
      windDirection: 'NE',
      condition: 'Clear',
      icon: 'sunny',
      uv: 0,
      aqi: null,
      isNow: true,
    },
  ];

  const radarEmpty = buildTimelineSeries('radar', hourly, null, null, 'ECMWF IFS (Open-Meteo)');
  assert.equal(radarEmpty.modeKey, 'radar');
  assert.equal(radarEmpty.frames.length, 0);

  const forecast = buildTimelineSeries('wind', hourly, null, null, 'ECMWF IFS (Open-Meteo)');
  assert.equal(forecast.modeKey, 'forecast');
  assert.equal(forecast.source, 'ECMWF IFS (Open-Meteo)');
  assert.equal(forecast.frames[0].source, 'ECMWF IFS (Open-Meteo)');
});
