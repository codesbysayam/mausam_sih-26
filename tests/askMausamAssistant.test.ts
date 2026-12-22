import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAskMausamSystemPrompt,
  buildGroundedTelemetryReply,
  buildTelemetryContextFromBundle,
  cleanLocationPlaceName,
  getCapabilityItems,
  getSuggestedInquiries,
  stripRawAsterisks,
  type AskMausamTelemetryContext,
} from '../src/services/askMausamAssistant';
import { resolveLocation } from '../src/services/askMausam/locationResolver';

const DOUBLE_STAR = String.fromCharCode(42, 42);

const SAMPLE_CTX: AskMausamTelemetryContext = {
  locationName: 'Kolkata',
  regionLabel: 'West Bengal, India',
  lat: 22.5726,
  lon: 88.3639,
  tempC: 24.4,
  feelsLikeC: 25.1,
  skyCondition: 'Clear Sky',
  humidityPct: 68,
  windKmh: 11,
  windDirection: 'NE',
  pressureHpa: 1014,
  rainProbPct: 12,
  aqi: null,
  warningSummary: 'None',
  alertCount: 0,
  dataSource: 'Open-Meteo Model Grid',
  isLive: true,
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

  it('buildTelemetryContextFromBundle binds live global weather bundle fields without forcing India', () => {
    const ctx = buildTelemetryContextFromBundle({
      selectedLocation: {
        id: 'lon-uk',
        name: 'London',
        displayName: 'London, United Kingdom',
        city: 'London',
        state: 'Greater London',
        country: 'United Kingdom',
        district: 'Westminster',
        lat: 51.5072,
        lng: -0.1276,
        timezone: 'Europe/London',
        weatherStation: 'Heathrow Met',
      },
      weatherBundle: {
        current: {
          temp: 12.6,
          feelsLike: 11.2,
          humidity: 76,
          windSpeed: 19,
          windDirection: 'SW',
          pressure: 1008,
          condition: 'Light Rain',
          aqiIndex: 42,
          aqiPm25: 9.4,
          aqiPm10: 16.2,
          aqiStatus: 'Good',
          precipitation: 0.6,
          precipitationProbability: 65,
          isRainingNow: true,
          stationName: 'Heathrow Met',
          stationCode: 'EGLL',
          lastUpdated: '2026-12-22T12:00:00Z',
          source: 'Google Weather + Open-Meteo',
          isLive: true,
        } as any,
        hourly: [],
        daily: [],
        trends: [],
        alerts: [
          {
            id: 'a1',
            agency: 'Met Office',
            title: 'YELLOW Rain Advisory',
            severity: 'yellow',
            description: 'Steady rain expected',
            affectedDistricts: ['Greater London'],
            issuedAt: '2026-12-22T10:00:00Z',
            validUntil: '2026-12-22T22:00:00Z',
            actionItem: 'Carry rain gear',
            color: '#F59E0B',
          },
        ],
        lastFetchedAt: new Date('2026-12-22T12:00:00Z'),
        isLive: true,
      },
      language: 'EN',
    });

    assert.equal(ctx.locationName, 'London');
    assert.equal(ctx.regionLabel, 'Greater London, United Kingdom');
    assert.equal(ctx.regionLabel.includes('India'), false);
    assert.equal(ctx.tempC, 12.6);
    assert.equal(ctx.feelsLikeC, 11.2);
    assert.equal(ctx.pressureHpa, 1008);
    assert.equal(ctx.rainProbPct, 65);
    assert.equal(ctx.aqi, 42);
    assert.equal(ctx.aqiCategory, 'Good');
    assert.equal(ctx.pm25, 9.4);
    assert.equal(ctx.pm10, 16.2);
    assert.equal(ctx.alertCount, 1);
    assert.equal(ctx.warningSummary, 'YELLOW Rain Advisory');
    assert.equal(ctx.isLive, true);
  });

  it('resolveLocation prioritizes active selectedLocation over stale conversation memory', () => {
    const resolved = resolveLocation(
      'What is the weather right now?',
      {
        name: 'Kolkata, West Bengal',
        city: 'Kolkata',
        state: 'West Bengal',
        district: 'Kolkata',
        lat: 22.5726,
        lng: 88.3639,
      },
      {
        previousLocation: {
          name: 'Bhubaneswar, Odisha',
          state: 'Odisha',
          latitude: 20.2961,
          longitude: 85.8245,
          timezone: 'Asia/Kolkata',
        },
      }
    );

    assert.equal(resolved.resolutionType, 'SELECTED_LOCATION');
    assert.equal(resolved.primaryLocation.name, 'Kolkata');
    assert.equal(resolved.primaryLocation.latitude, 22.5726);
  });

  it('buildAskMausamSystemPrompt contains synced telemetry and zero double asterisks', () => {
    const prompt = buildAskMausamSystemPrompt(SAMPLE_CTX);
    assert.equal(prompt.includes('Kolkata'), true);
    assert.equal(prompt.includes('West Bengal, India'), true);
    assert.equal(prompt.includes('24.4 C'), true);
    assert.equal(prompt.includes('feels like 25.1 C'), true);
    assert.equal(prompt.includes('1014 hPa'), true);
    assert.equal(prompt.includes('Rain chance 12%'), true);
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

  it('buildGroundedTelemetryReply reports live fields, Monitoring for null AQI, and None for 0 alerts', () => {
    const weatherReply = buildGroundedTelemetryReply('Current weather', SAMPLE_CTX);
    assert.ok(weatherReply.includes('Kolkata, West Bengal, India'));
    assert.ok(weatherReply.includes('24.4°C'));
    assert.ok(weatherReply.includes('feels like 25.1°C'));
    assert.ok(weatherReply.includes('1014 hPa'));
    assert.ok(weatherReply.includes('12%'));
    assert.ok(weatherReply.includes('Monitoring'));
    assert.ok(weatherReply.includes('None'));
    assert.equal(weatherReply.includes(DOUBLE_STAR), false);

    const aqiReplyHi = buildGroundedTelemetryReply('AQI kya hai', {
      ...SAMPLE_CTX,
      aqi: 88,
      aqiCategory: 'Moderate',
      pm25: 29.5,
      language: 'HI',
    });
    assert.ok(aqiReplyHi.includes('88 (Moderate)'));
    assert.ok(aqiReplyHi.includes('PM2.5: 29.5'));
    assert.ok(aqiReplyHi.includes('11 km/h NE'));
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
