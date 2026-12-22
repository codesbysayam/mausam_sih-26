import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateHistoricalClimateDataset } from '../src/utils/validateHistoricalClimate';
import { summarizeEnvironmentalObservations } from '../src/utils/environmentalInsights';
import { INITIAL_CROWDSOURCE_REPORTS, OBSERVATION_MESSAGES } from '../src/data/crowdsourceData';
import { FORECASTING_TOOLS } from '../src/data/forecastingToolsData';
import { weatherService } from '../src/services/weatherService';
import { INDIA_WEATHER_DATA } from '../src/data/indiaWeatherData';
import { canMarkVerified, formatObservationStatusLabel } from '../src/utils/observationStatus';

describe('dataIntegrityAudit', () => {
  it('validateHistoricalClimateDataset accepts valid verified datasets and flags unverified/empty ones', () => {
    const emptyErrors = validateHistoricalClimateDataset({
      id: 'empty',
      name: 'Empty',
      region: 'India',
      baselinePeriod: '1961–1990',
      records: [],
      provenance: {
        provider: 'IMD',
        datasetName: 'Test',
        retrievalDate: '2026-12-22',
        coverageStart: 1951,
        coverageEnd: 2025,
      },
    });
    assert.ok(emptyErrors.some((e) => e.includes('No verified historical records')));

    const validErrors = validateHistoricalClimateDataset({
      id: 'imd-sample',
      name: 'IMD Sample',
      region: 'India',
      baselinePeriod: '1961–1990',
      records: [
        {
          year: 2020,
          tempAnomalyC: 0.48,
          rainfallDeparturePct: 9.0,
          monsoonDeparturePct: 9.0,
          source: 'IMD Annual Climate Summary',
          datasetId: 'imd-2020',
          verified: true,
        },
      ],
      provenance: {
        provider: 'IMD',
        datasetName: 'Annual Climate Summary',
        retrievalDate: '2026-12-22',
        coverageStart: 1951,
        coverageEnd: 2025,
      },
    });
    assert.equal(validErrors.length, 0);

    const badErrors = validateHistoricalClimateDataset({
      id: 'bad',
      name: 'Bad',
      region: 'India',
      baselinePeriod: '1961–1990',
      records: [
        {
          year: 2020,
          tempAnomalyC: Number.NaN,
          rainfallDeparturePct: null,
          monsoonDeparturePct: null,
          source: '',
          datasetId: '',
          verified: false,
        },
        {
          year: 2020,
          tempAnomalyC: 0.5,
          rainfallDeparturePct: null,
          monsoonDeparturePct: null,
          source: 'IMD',
          datasetId: 'd1',
          verified: true,
        },
      ],
      provenance: {
        provider: 'IMD',
        datasetName: 'Test',
        retrievalDate: '2026-12-22',
        coverageStart: 1951,
        coverageEnd: 2025,
      },
    });
    assert.ok(badErrors.some((e) => e.includes('Duplicate year')));
    assert.ok(badErrors.some((e) => e.includes('Unverified historical record')));
    assert.ok(badErrors.some((e) => e.includes('Invalid numeric value')));
  });

  it('summarizeEnvironmentalObservations reports UNAVAILABLE honestly and summarizes valid readings', () => {
    const empty = summarizeEnvironmentalObservations([]);
    assert.equal(empty.status, 'UNAVAILABLE');
    assert.equal(empty.meanPm25, null);

    const invalid = summarizeEnvironmentalObservations([
      { timestamp: 'not-a-date', pm25: 50, humidity: 60, temperature: 25, source: 'Test' },
      { timestamp: '2026-12-22T10:00:00Z', pm25: null, humidity: 60, temperature: 25, source: 'Test' },
    ]);
    assert.equal(invalid.status, 'UNAVAILABLE');

    const valid = summarizeEnvironmentalObservations([
      { timestamp: '2026-12-22T09:00:00Z', pm25: 30, humidity: 55, temperature: 22, source: 'CPCB' },
      { timestamp: '2026-12-22T10:00:00Z', pm25: 50, humidity: 52, temperature: 24, source: 'CPCB' },
    ]);
    assert.equal(valid.status, 'AVAILABLE');
    assert.equal(valid.count, 2);
    assert.equal(valid.meanPm25, 40);
    assert.equal(valid.latest.timestamp, '2026-12-22T10:00:00Z');
  });

  it('removes fabricated IMD-verified reports and misleading transmission messages', () => {
    assert.equal(INITIAL_CROWDSOURCE_REPORTS.length, 0);
    assert.equal(OBSERVATION_MESSAGES.DRAFT.includes('IMD'), false);
    assert.equal(OBSERVATION_MESSAGES.SUBMITTED.includes('IMD'), false);
    assert.equal(OBSERVATION_MESSAGES.RECEIVED.includes('MAUSAM server'), true);
  });

  it('keeps forecasting instrument reference free of invented live telemetry values', () => {
    assert.ok(FORECASTING_TOOLS.length >= 6);
    for (const tool of FORECASTING_TOOLS) {
      assert.equal('liveStatus' in tool, false);
      assert.equal('keyMetricValue' in tool, false);
      assert.ok(tool.officialSource.length > 0);
    }
  });

  it('blocks non-LIVE demo weather overrides in production mode', () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      assert.throws(() => weatherService.setDemoOverride('TEST_RAIN_NOW'));
      assert.doesNotThrow(() => weatherService.setDemoOverride('LIVE'));
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
  it('keeps INDIA_WEATHER_DATA as a 36-entry geographic registry without static weather measurements', () => {
    assert.equal(INDIA_WEATHER_DATA.length, 36);
    const forbiddenFields = [
      'temperature',
      'humidity',
      'aqi',
      'pollen',
      'rainfall',
      'condition',
      'windSpeed',
      'windDir',
      'warningLevel',
      'warningMessage',
      'updatedAt',
      'dataSource',
    ];
    for (const entry of INDIA_WEATHER_DATA) {
      assert.ok(entry.id.startsWith('IN-'));
      assert.ok(entry.name.length > 0);
      assert.ok(entry.city && entry.city.length > 0);
      for (const field of forbiddenFields) {
        assert.equal(field in entry, false, `Unexpected static field ${field} on ${entry.id}`);
      }
    }
  });

  it('requires reviewing authority and timestamp before treating an observation as verified', () => {
    assert.equal(canMarkVerified({ status: 'verified' }), false);
    assert.equal(
      canMarkVerified({ status: 'verified', verificationSource: 'Reviewer Desk' }),
      false
    );
    assert.equal(
      formatObservationStatusLabel({ status: 'verified', verificationSource: 'Reviewer Desk' }),
      'Unverified'
    );
    assert.equal(
      canMarkVerified({
        status: 'verified',
        verificationSource: 'MAUSAM Moderation',
        verificationTimestamp: '2026-12-22T12:00:00Z',
      }),
      true
    );
    assert.equal(
      formatObservationStatusLabel({
        status: 'verified',
        verificationSource: 'MAUSAM Moderation',
        verificationTimestamp: '2026-12-22T12:00:00Z',
      }),
      'Verified'
    );
  });
});
