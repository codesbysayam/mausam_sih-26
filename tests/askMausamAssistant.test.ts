import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAskMausamSystemPrompt,
  buildGroundedTelemetryReply,
  cleanLocationPlaceName,
  getCapabilityItems,
  getSuggestedInquiries,
  stripRawAsterisks,
  type AskMausamTelemetryContext,
} from '../src/services/askMausamAssistant';

const DOUBLE_STAR = String.fromCharCode(42, 42);

const SAMPLE_CTX: AskMausamTelemetryContext = {
  locationName: 'Kolkata',
  regionLabel: 'West Bengal, India',
  lat: 22.5726,
  lon: 88.3639,
  tempC: 24.4,
  skyCondition: 'Clear Sky',
  humidityPct: 68,
  windKmh: 11,
  aqi: null,
  warningSummary: 'None',
  alertCount: 0,
  dataSource: 'Open-Meteo Model Grid',
  language: 'EN',
};

describe('askMausamAssistant', () => {
  it('stripRawAsterisks removes double and stray single asterisks', () => {
    const dirty = `${DOUBLE_STAR}Active Warnings${DOUBLE_STAR} for *Kolkata* — ${DOUBLE_STAR}Clear${DOUBLE_STAR}.`;
    const cleaned = stripRawAsterisks(dirty);
    assert.equal(cleaned.includes(DOUBLE_STAR), false);
    assert.equal(cleaned.includes('*'), false);
    assert.equal(cleaned, 'Active Warnings for Kolkata — Clear.');
  });

  it('cleanLocationPlaceName filters out bogus North Zone label and deduplicates region', () => {
    const res1 = cleanLocationPlaceName({
      city: 'North Zone',
      locality: 'Konnagar',
      state: 'West Bengal',
      country: 'India',
    });
    assert.equal(res1.locationName, 'Konnagar');
    assert.equal(res1.regionLabel, 'West Bengal, India');

    const res2 = cleanLocationPlaceName({
      name: 'North Zone, Bhubaneswar',
      state: 'Odisha',
      country: 'India',
    });
    assert.equal(res2.locationName, 'Bhubaneswar');
    assert.equal(res2.regionLabel, 'Odisha, India');

    const res3 = cleanLocationPlaceName({
      city: 'Kolkata',
      state: 'Kolkata',
      country: 'India',
    });
    assert.equal(res3.locationName, 'Kolkata');
    assert.equal(res3.regionLabel, 'India');
  });

  it('buildAskMausamSystemPrompt contains synced telemetry and zero double asterisks', () => {
    const prompt = buildAskMausamSystemPrompt(SAMPLE_CTX);
    assert.equal(prompt.includes('Kolkata'), true);
    assert.equal(prompt.includes('West Bengal, India'), true);
    assert.equal(prompt.includes('24.4 C'), true);
    assert.equal(prompt.includes('Monitoring'), true);
    assert.equal(prompt.includes(DOUBLE_STAR), false);
  });

  it('getSuggestedInquiries localizes for EN and HI using active place', () => {
    const en = getSuggestedInquiries('Konnagar', 'EN');
    const hi = getSuggestedInquiries('Konnagar', 'HI');
    assert.equal(en.length, 4);
    assert.equal(hi.length, 4);
    assert.ok(en.every((q) => !q.includes('Odisha') && !q.includes('Delhi') && !q.includes('Bhubaneswar')));
    assert.ok(en[0].includes('Konnagar'));
    assert.ok(hi[0].includes('Konnagar'));
  });

  it('getCapabilityItems omits hardcoded regional examples and tracks active location', () => {
    const itemsEn = getCapabilityItems('Kolkata', 'West Bengal, India', 'EN');
    const itemsHi = getCapabilityItems('Kolkata', 'West Bengal, India', 'HI');
    const joined = [...itemsEn, ...itemsHi].map((i) => `${i.title} ${i.hint}`).join(' ');
    assert.equal(joined.includes('Odisha'), false);
    assert.equal(joined.includes('Bhubaneswar'), false);
    assert.equal(joined.includes('Delhi'), false);
    assert.equal(joined.includes(DOUBLE_STAR), false);
    assert.equal(joined.includes('Kolkata'), true);
  });

  it('buildGroundedTelemetryReply reports Monitoring for null AQI and None for 0 alerts', () => {
    const weatherReply = buildGroundedTelemetryReply('Current weather', SAMPLE_CTX);
    assert.ok(weatherReply.includes('Kolkata, West Bengal, India'));
    assert.ok(weatherReply.includes('24.4°C'));
    assert.ok(weatherReply.includes('Monitoring'));
    assert.ok(weatherReply.includes('None'));
    assert.equal(weatherReply.includes(DOUBLE_STAR), false);

    const aqiReplyHi = buildGroundedTelemetryReply('AQI kya hai', {
      ...SAMPLE_CTX,
      language: 'HI',
    });
    assert.ok(aqiReplyHi.includes('Monitoring'));
    assert.ok(aqiReplyHi.includes('11 km/h'));
    assert.equal(aqiReplyHi.includes(DOUBLE_STAR), false);

    const warnReply = buildGroundedTelemetryReply('Any active warning?', {
      ...SAMPLE_CTX,
      alertCount: 1,
      warningSummary: 'ORANGE Alert',
    });
    assert.ok(warnReply.includes('1 active advisory'));
    assert.ok(warnReply.includes('ORANGE Alert'));
  });
});
