import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { HourlyForecastItem } from '../src/types';
import type { WeatherDataBundle } from '../src/services/weatherService';
import {
  buildTemperaturePathSegments,
  computeTemperatureDomain,
  deriveWeatherHighlights,
  formatFiniteNumber,
  formatTimeInZone,
  normalizePrecipitationProbability,
  resolveBundleProvenance,
  selectNext24Hours,
} from '../src/utils/atmosphericEvolution';
import {
  extractChunkUrl,
  extractModuleName,
  isChunkLoadError,
  loadModuleWithRetry,
} from '../src/utils/lazyWithRetry';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function makeHourly(overrides: Partial<HourlyForecastItem> = {}): HourlyForecastItem {
  return {
    time: '9:00 PM',
    hourNumber: 21,
    temp: 24,
    condition: 'Clear',
    icon: 'sun',
    aqi: null,
    rainProb: 0,
    windSpeed: 8,
    windGusts: 12,
    uv: null,
    humidity: 60,
    cloudCover: 20,
    ...overrides,
  };
}

function makeBundle(overrides: Partial<WeatherDataBundle> = {}): WeatherDataBundle {
  return {
    current: {
      temp: 26.4,
      unit: 'C',
      high: 30,
      low: 21,
      condition: 'Partly Cloudy',
      normalizedCondition: 'PARTLY_CLOUDY',
      weatherType: 'sunny',
      icon: 'partly-cloudy',
      windSpeed: 10,
      windDirection: 'ESE',
      humidity: 64,
      pressure: 1012,
      dewPoint: 19,
      uvIndex: 3,
      pollen: null,
      aqiPm25: null,
      aqiStatus: 'Unavailable',
      precipitation: 0,
      precipitationProbability: 10,
      isRainingNow: false,
      stationName: 'Kolkata Grid',
      stationCode: 'OM-CCU',
      lastUpdated: '9:00 PM IST',
      source: 'Open-Meteo',
      validAt: '2026-12-28T15:30:00.000Z',
      fetchedAt: '2026-12-28T15:31:00.000Z',
      observationStatus: 'LIVE',
      provenance: {
        provider: 'Open-Meteo',
        product: 'NWP Model Grid',
        isModelData: true,
        isStationObservation: false,
        observedAt: null,
        validAt: '2026-12-28T15:30:00.000Z',
        fetchedAt: '2026-12-28T15:31:00.000Z',
        status: 'live',
      },
    },
    hourly: [],
    daily: [],
    trends: [],
    lastFetchedAt: new Date('2026-12-28T15:31:00.000Z'),
    isLive: true,
    ...overrides,
  };
}

describe('atmosphericEvolution helpers', () => {
  it('formats finite numbers strictly and rejects non-finite/missing values', () => {
    assert.equal(formatFiniteNumber(26.44, 1), '26.4');
    assert.equal(formatFiniteNumber(0, 1), '0.0');
    assert.equal(formatFiniteNumber(null, 1), '—');
    assert.equal(formatFiniteNumber(undefined, 1), '—');
    assert.equal(formatFiniteNumber(Number.NaN, 1), '—');
    assert.equal(formatFiniteNumber(Number.POSITIVE_INFINITY, 1), '—');
    assert.equal(formatFiniteNumber('26.4', 1), '—');
  });

  it('normalizes precipitation probability with explicit unit contract and preserves null vs 0', () => {
    assert.equal(normalizePrecipitationProbability(0, 'percent'), 0);
    assert.equal(normalizePrecipitationProbability(0, 'fraction'), 0);
    assert.equal(normalizePrecipitationProbability(35.4, 'percent'), 35);
    assert.equal(normalizePrecipitationProbability(0.35, 'fraction'), 35);
    assert.equal(normalizePrecipitationProbability(1.2, 'fraction'), 100);
    assert.equal(normalizePrecipitationProbability(-5, 'percent'), 0);
    assert.equal(normalizePrecipitationProbability(null, 'percent'), null);
    assert.equal(normalizePrecipitationProbability(undefined, 'fraction'), null);
    assert.equal(normalizePrecipitationProbability(Number.NaN, 'percent'), null);
  });

  it('formats timestamps safely with valid timezone, invalid timezone fallback, and invalid ISO guard', () => {
    const validIst = formatTimeInZone('2026-12-28T15:30:00.000Z', 'Asia/Kolkata', { includeDate: false });
    assert.ok(validIst && validIst.includes('IST'));

    const fallbackZone = formatTimeInZone('2026-12-28T15:30:00.000Z', 'Invalid/Zone_Name', { includeDate: false });
    assert.ok(fallbackZone && fallbackZone.includes('IST'));

    assert.equal(formatTimeInZone('not-a-timestamp', 'Asia/Kolkata'), null);
    assert.equal(formatTimeInZone(null, 'Asia/Kolkata'), null);
  });

  it('selects up to 24 chronological hourly records starting at isNow', () => {
    const raw: HourlyForecastItem[] = Array.from({ length: 30 }, (_, i) =>
      makeHourly({
        time: `${i}h`,
        hourNumber: i % 24,
        isNow: i === 3,
        temp: 20 + i,
        rainProb: i === 4 ? null : i === 5 ? 0 : 25,
      })
    );

    const selected = selectNext24Hours(raw, 24);
    assert.equal(selected.length, 24);
    assert.equal(selected[0].label, '3h');
    assert.equal(selected[1].rainProbPct, null);
    assert.equal(selected[2].rainProbPct, 0);
    assert.equal(selected[3].rainProbPct, 25);

    assert.deepEqual(selectNext24Hours([]), []);
  });

  it('pads flat temperature domains without altering real extrema and handles empty/single points', () => {
    const flat = [
      { ...selectNext24Hours([makeHourly({ temp: 22 })])[0], index: 0 },
      { ...selectNext24Hours([makeHourly({ temp: 22 })])[0], index: 1 },
    ];
    const flatDomain = computeTemperatureDomain(flat);
    assert.equal(flatDomain.minTemp, 22);
    assert.equal(flatDomain.maxTemp, 22);
    assert.equal(flatDomain.domainMin, 21);
    assert.equal(flatDomain.domainMax, 23);
    assert.equal(flatDomain.hasGap, false);

    const empty = computeTemperatureDomain([]);
    assert.equal(empty.validCount, 0);
    assert.equal(empty.minTemp, null);
    assert.equal(empty.domainMin, null);
  });

  it('breaks SVG line path segments across missing temperature gaps and avoids lines for single points', () => {
    const single = selectNext24Hours([makeHourly({ time: 'Now', temp: 25 })]);
    const singleGeo = buildTemperaturePathSegments(single);
    assert.equal(singleGeo.segments.length, 0);
    assert.equal(singleGeo.markers.length, 1);

    const withGap = selectNext24Hours([
      makeHourly({ time: '9 PM', temp: 24 }),
      makeHourly({ time: '10 PM', temp: 23 }),
      makeHourly({ time: '11 PM', temp: Number.NaN }),
      makeHourly({ time: '12 AM', temp: 22 }),
      makeHourly({ time: '1 AM', temp: 21 }),
    ]);
    const gapGeo = buildTemperaturePathSegments(withGap);
    assert.equal(gapGeo.domain.hasGap, true);
    assert.equal(gapGeo.segments.length, 2);
    assert.equal(gapGeo.markers.length, 4);
  });

  it('distinguishes live, stale, unavailable, and mixed-source provenance truthfully', () => {
    const liveModel = resolveBundleProvenance(makeBundle(), 'Asia/Kolkata');
    assert.equal(liveModel.status, 'live');
    assert.equal(liveModel.statusLabel, 'Model Forecast');
    assert.equal(liveModel.isStale, false);

    const staleBundle = resolveBundleProvenance(
      makeBundle({
        isLive: false,
        current: { ...makeBundle().current, observationStatus: 'STALE' },
      }),
      'Asia/Kolkata'
    );
    assert.equal(staleBundle.status, 'stale');
    assert.equal(staleBundle.statusLabel, 'Stale / Cached');
    assert.doesNotMatch(staleBundle.statusLabel, /live/i);

    const unavailable = resolveBundleProvenance(
      makeBundle({
        isLive: false,
        current: { ...makeBundle().current, observationStatus: 'UNAVAILABLE' },
      }),
      'Asia/Kolkata'
    );
    assert.equal(unavailable.status, 'unavailable');
    assert.equal(unavailable.isUnavailable, true);

    const mixed = resolveBundleProvenance(
      makeBundle({
        provenance: {
          provider: 'Google Weather API',
          product: 'Proprietary Weather API',
          isModelData: true,
          isStationObservation: false,
          observedAt: null,
          fetchedAt: '2026-12-28T15:31:00.000Z',
          status: 'live',
        },
      }),
      'Asia/Kolkata'
    );
    assert.equal(mixed.hasMixedSources, true);
    assert.equal(mixed.sourceLabel, 'Sources vary by metric');
  });
});

describe('Analyze & Classic workspace enrichment contracts', () => {
  it('AnalyzeWorkspace registers Weather Detail tab exactly once and renders context strip with responsive nav intact', () => {
    const src = read('src/components/experience/AnalyzeWorkspace.tsx');
    const weatherTabMatches = src.match(/\{\s*id:\s*'weather',\s*label:\s*'Weather Detail'\s*\}/g) || [];
    assert.equal(weatherTabMatches.length, 1);
    assert.match(src, /effectiveTab === 'weather'/);
    assert.match(src, /data-testid="analyze-context-strip"/);
    assert.match(src, /Current Atmospheric Context/);
    assert.match(src, /flex-nowrap md:flex-wrap/);
    assert.match(src, /overflow-x-auto md:overflow-visible/);

    const tabIds = [...src.matchAll(/\{\s*id:\s*'([^']+)',\s*label:/g)].map((m) => m[1]);
    assert.equal(new Set(tabIds).size, tabIds.length, 'ANALYZE_TABS must have unique IDs');
  });

  it('ClassicWorkspace places 24h atmospheric evolution before the 7-day table with reduced-motion guards', () => {
    const src = read('src/components/experience/ClassicWorkspace.tsx');
    const hourlyIdx = src.indexOf('id="classic-hourly-heading"');
    const dailyIdx = src.indexOf('id="classic-daily-heading"');
    assert.ok(hourlyIdx > -1, 'classic-hourly-heading must exist');
    assert.ok(dailyIdx > -1, 'classic-daily-heading must exist');
    assert.ok(hourlyIdx < dailyIdx, 'Next 24 Hours section must appear before 7-Day Model Outlook');

    assert.match(src, /usePrefersReducedMotion/);
    assert.match(src, /reduceMotion \? '' : 'classic-evo-path--animated'/);
    assert.match(src, /data-scroll-region="table"/);
    assert.match(src, /N\/A/);
    assert.match(src, /0% = dry forecast/);
  });

  it('mausam.css includes container-query grid and reduced-motion-safe stroke reveal rules', () => {
    const css = read('src/styles/mausam.css');
    assert.match(css, /\.analyze-context-shell\s*\{[\s\S]*container-type:\s*inline-size/);
    assert.match(css, /@container\s*\(min-width:\s*720px\)/);
    assert.match(css, /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{[\s\S]*classic-evo-path--animated/);
    assert.match(css, /\[data-reduced-motion='true'\]\s*\.classic-evo-path--animated/);
  });

  it('derives Classic weather highlights strictly from actual data without filler', () => {
    const emptyHighlights = deriveWeatherHighlights(makeBundle({ alerts: [] }), []);
    assert.equal(emptyHighlights.length, 0);

    const hours = selectNext24Hours([
      makeHourly({ time: '9 AM', temp: 22, rainProb: 0, windSpeed: 8, windGusts: 12 }),
      makeHourly({ time: '3 PM', temp: 31, rainProb: 65, windSpeed: 18, windGusts: 36 }),
    ]);
    const highlights = deriveWeatherHighlights(
      makeBundle({
        alerts: [
          {
            id: 'a1',
            title: 'Thunderstorm Watch',
            severity: 'Yellow',
            description: 'Gusty winds likely',
            issuedBy: 'IMD',
            effectiveAt: '2026-12-28T10:00:00Z',
            expiresAt: '2026-12-28T16:00:00Z',
            area: 'Hooghly',
            category: 'Storm',
            instructions: 'Stay indoors',
          } as any,
        ],
      }),
      hours
    );
    const ids = highlights.map((h) => h.id);
    assert.ok(ids.includes('active-alerts'));
    assert.ok(ids.includes('temp-peak'));
    assert.ok(ids.includes('temp-swing'));
    assert.ok(ids.includes('rain-peak'));
    assert.ok(ids.includes('wind-peak'));
  });
});

describe('TermsOfObservation lazy chunk resilience and Places & Detail placement', () => {
  it('classifies dynamic import failures cleanly and extracts module names without treating generic errors as chunks', () => {
    const err = new TypeError(
      'Failed to fetch dynamically imported module: https://ais-dev.example.run.app/assets/TermsOfObservation-DMLGj_B0.js'
    );
    assert.equal(isChunkLoadError(err), true);
    assert.equal(
      extractChunkUrl(err),
      'https://ais-dev.example.run.app/assets/TermsOfObservation-DMLGj_B0.js'
    );
    assert.equal(extractModuleName(err, 'Fallback'), 'TermsOfObservation');
    assert.equal(isChunkLoadError(new TypeError('Cannot read properties of undefined')), false);
  });

  it('retries transient chunk errors with bounded attempts and succeeds without reloading', async () => {
    let calls = 0;
    const StubComponent = () => null;
    const loaded = await loadModuleWithRetry(
      async () => {
        calls++;
        if (calls < 2) {
          throw new TypeError(
            'Failed to fetch dynamically imported module: https://example.com/assets/TermsOfObservation-ABC12345.js'
          );
        }
        return { TermsOfObservation: StubComponent };
      },
      { exportName: 'TermsOfObservation', retries: 3, intervalMs: 5, allowReload: false }
    );
    assert.equal(calls, 2);
    assert.equal(loaded.default, StubComponent);
  });

  it('keeps TermsOfObservation exports compatible with named and default lazy imports', () => {
    const src = read('src/pages/TermsOfObservation.tsx');
    assert.match(src, /export const TermsOfObservation\b/);
    assert.match(src, /export default TermsOfObservation\b/);
  });

  it('shares a single chunk reload guard between lazyWithRetry and ErrorBoundary', () => {
    const eb = read('src/components/common/ErrorBoundary.tsx');
    assert.doesNotMatch(eb, /mausam_eb_reloaded_ts/);
    assert.match(eb, /hasRecentChunkReload/);
    assert.match(eb, /attemptSingleChunkReload/);
  });

  it('moves Places & Detail to bottom-right in GlobalWorldMap without duplicating or restoring the removed pill', () => {
    const mapSrc = read('src/components/map/GlobalWorldMap.tsx');
    assert.doesNotMatch(mapSrc, /absolute left-3 bottom-10 z-20/);
    assert.match(mapSrc, /className="mausam-places-detail-anchor pointer-events-auto z-20"/);
    assert.match(mapSrc, /placement="bottom-right"/);
    const controlMatches = mapSrc.match(/<GeographicDetailControl\b/g) || [];
    assert.equal(controlMatches.length, 1);

    const overlaySrc = read('src/components/map/GeographicDetailOverlay.tsx');
    assert.match(overlaySrc, /bottom-full right-0 mb-1\.5/);
    assert.match(overlaySrc, /e\.key === 'Escape'/);
    assert.match(overlaySrc, /mausam-places-label-short/);

    const exploreSrc = read('src/components/experience/ExploreWorkspace.tsx');
    assert.doesNotMatch(exploreSrc, /obs-live-corner-pill/);
  });
});
