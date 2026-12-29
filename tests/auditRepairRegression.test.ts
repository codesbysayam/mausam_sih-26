import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearPinVerificationCache,
  verifyIndianPinRequest,
} from '../shared/pincodeVerifier.ts';
import vercelPincodeVerifyHandler from '../api/pincode/verify.ts';
import {
  parseWallClockHour,
  formatWallClockHourLabel,
  getNowPartsInTimeZone,
  findForecastStartIndex,
  mapWmoConditionStrict,
  parseOpenMeteoModelPayload,
  calculateModelComparison,
} from '../src/services/nwpModelService.ts';
import {
  OFFLINE_CACHE_NAMES,
  readResponseFreshnessMetadata,
} from '../src/services/offlineCacheService.ts';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Root-cause repair regressions', () => {
  beforeEach(() => {
    clearPinVerificationCache();
  });

  it('shared PIN verifier handles invalid format, verified match, mismatch, not found, upstream outage, and cache reuse', async () => {
    let fetchCalls = 0;

    // Invalid format never triggers upstream fetch
    const invalidRes = await verifyIndianPinRequest(
      { pincode: '01234', state: 'West Bengal' },
      {
        nowIso: '2026-12-25T10:00:00.000Z',
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error('Should not be called');
        },
      }
    );
    assert.equal(invalidRes.status, 200);
    assert.equal(invalidRes.body.reason, 'INVALID_FORMAT');
    assert.equal(invalidRes.body.verified, false);
    assert.equal(invalidRes.body.pin, null);
    assert.equal(fetchCalls, 0);

    // Valid upstream response verifies matching locality/district/state and caches by PIN
    const mockFetch: typeof fetch = async (input) => {
      fetchCalls += 1;
      const url = String(input);
      assert.equal(url.startsWith('https://api.postalpincode.in/pincode/'), true);
      if (url.endsWith('/712235')) {
        return new Response(
          JSON.stringify([
            {
              Status: 'Success',
              PostOffice: [
                {
                  Name: 'Konnagar',
                  District: 'Hooghly',
                  State: 'West Bengal',
                  Division: 'Serampore',
                },
              ],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/999999')) {
        return new Response(JSON.stringify([{ Status: 'Error', PostOffice: null }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Upstream error', { status: 503 });
    };

    const verified = await verifyIndianPinRequest(
      { pincode: '712235', locality: 'Konnagar', district: 'Hooghly', state: 'West Bengal' },
      { fetchImpl: mockFetch, nowIso: '2026-12-25T10:00:00.000Z' }
    );
    assert.equal(verified.body.reason, 'VERIFIED');
    assert.equal(verified.body.verified, true);
    assert.equal(verified.body.pin, '712235');
    assert.equal(verified.body.postOfficeMatch, 'Konnagar');
    assert.equal(fetchCalls, 1);

    // Cached repeat with conflicting state produces MISMATCH without re-fetching
    const mismatch = await verifyIndianPinRequest(
      { pincode: '712235', locality: 'Konnagar', district: 'Hooghly', state: 'Maharashtra' },
      { fetchImpl: mockFetch, nowIso: '2026-12-25T10:00:01.000Z' }
    );
    assert.equal(mismatch.body.reason, 'MISMATCH');
    assert.equal(mismatch.body.verified, false);
    assert.equal(mismatch.body.pin, null);
    assert.equal(fetchCalls, 1);

    // Not found
    const notFound = await verifyIndianPinRequest(
      { pincode: '999999', state: 'Delhi' },
      { fetchImpl: mockFetch, nowIso: '2026-12-25T10:00:02.000Z' }
    );
    assert.equal(notFound.body.reason, 'NOT_FOUND');
    assert.equal(notFound.body.verified, false);
    assert.equal(notFound.body.pin, null);

    // Upstream unavailable returns no-store and does not fabricate verification
    const outage = await verifyIndianPinRequest(
      { pincode: '110001', state: 'Delhi' },
      { fetchImpl: mockFetch, nowIso: '2026-12-25T10:00:03.000Z' }
    );
    assert.equal(outage.body.reason, 'UPSTREAM_UNAVAILABLE');
    assert.equal(outage.body.verified, false);
    assert.equal(outage.cacheControl, 'no-store');
  });

  it('Vercel /api/pincode/verify handler enforces GET/HEAD/OPTIONS and shares Express contract', async () => {
    const createMockRes = () => {
      const headers: Record<string, string> = {};
      let statusCode = 200;
      let payload: unknown = null;
      return {
        headers,
        get statusCode() {
          return statusCode;
        },
        get payload() {
          return payload;
        },
        setHeader(k: string, v: string) {
          headers[k.toLowerCase()] = v;
        },
        status(code: number) {
          statusCode = code;
          return this;
        },
        json(body: unknown) {
          payload = body;
          return this;
        },
        end(body?: string) {
          if (typeof body === 'string') payload = body;
          return this;
        },
      };
    };

    const postRes = createMockRes();
    await vercelPincodeVerifyHandler({ method: 'POST', query: { pincode: '712235' } }, postRes);
    assert.equal(postRes.statusCode, 405);
    assert.equal(postRes.headers['allow'], 'GET, HEAD, OPTIONS');

    const invalidGetRes = createMockRes();
    await vercelPincodeVerifyHandler({ method: 'GET', query: { pincode: 'abc' } }, invalidGetRes);
    assert.equal(invalidGetRes.statusCode, 200);
    assert.deepEqual(
      {
        ok: (invalidGetRes.payload as Record<string, unknown>).ok,
        pin: (invalidGetRes.payload as Record<string, unknown>).pin,
        verified: (invalidGetRes.payload as Record<string, unknown>).verified,
        reason: (invalidGetRes.payload as Record<string, unknown>).reason,
      },
      { ok: true, pin: null, verified: false, reason: 'INVALID_FORMAT' }
    );

    const expressRoute = readProjectFile('server/routes/pincodeRoutes.ts');
    assert.match(expressRoute, /shared\/pincodeVerifier/);
    const vercelRoute = readProjectFile('api/pincode/verify.ts');
    assert.match(vercelRoute, /shared\/pincodeVerifier/);
  });

  it('NWP parser handles Asia/Kolkata timezone, strict WMO codes, null fields, and missing init time without fabricating values', () => {
    assert.equal(parseWallClockHour('2026-12-25T18:00'), 18);
    assert.equal(formatWallClockHourLabel('2026-12-25T00:00'), '12 AM');
    assert.equal(formatWallClockHourLabel('2026-12-25T13:00'), '1 PM');

    // 2026-12-25T10:30:00Z is 2026-12-25 16:00 IST (UTC+5:30)
    const utcInstant = new Date('2026-12-25T10:30:00.000Z');
    const istParts = getNowPartsInTimeZone('Asia/Kolkata', utcInstant);
    assert.equal(istParts.dateKey, '2026-12-25');
    assert.equal(istParts.hour, 16);

    const times = [
      '2026-12-25T14:00',
      '2026-12-25T15:00',
      '2026-12-25T16:00',
      '2026-12-25T17:00',
    ];
    assert.equal(findForecastStartIndex(times, 'Asia/Kolkata', utcInstant), 2);

    // Missing/non-finite WMO codes NEVER default to Clear Sky
    assert.notEqual(mapWmoConditionStrict(null).condition, 'Clear Sky');
    assert.equal(mapWmoConditionStrict(null).condition, 'Condition Unavailable');
    assert.equal(mapWmoConditionStrict(undefined).condition, 'Condition Unavailable');
    assert.equal(mapWmoConditionStrict(Number.NaN).condition, 'Condition Unavailable');

    // All-null payload must NOT claim MODEL_LIVE or invent temps/humidity/init time
    const emptyParsed = parseOpenMeteoModelPayload(
      {
        hourly: {
          time: times,
          temperature_2m: [null, null, null, null],
          relative_humidity_2m: [null, null, null, null],
          wind_speed_10m: [null, null, null, null],
          weather_code: [null, null, null, null],
        },
        daily: {
          time: ['2026-12-25'],
          temperature_2m_max: [null],
          temperature_2m_min: [null],
        },
      },
      'ECMWF',
      utcInstant
    );
    assert.equal(emptyParsed.isModelSpecificLive, false);
    assert.equal(emptyParsed.dataStatus, 'UNAVAILABLE');
    assert.equal(emptyParsed.hourly.length, 0);
    assert.equal(emptyParsed.daily.length, 0);
    assert.equal(emptyParsed.modelRunInitTime, undefined);

    // Valid temperature with missing optional fields stays null instead of defaulting
    const partialParsed = parseOpenMeteoModelPayload(
      {
        hourly: {
          time: times,
          temperature_2m: [22, 21.5, 20.2, 19.8],
          relative_humidity_2m: [null, null, null, null],
          wind_speed_10m: [null, null, null, null],
          precipitation_probability: [null, null, null, null],
          weather_code: [null, null, null, null],
        },
        daily: { time: [] },
      },
      'WRF',
      utcInstant
    );
    assert.equal(partialParsed.isModelSpecificLive, false);
    assert.equal(partialParsed.dataStatus, 'PARTIAL');
    assert.equal(partialParsed.hourly[0].humidity, null);
    assert.equal(partialParsed.hourly[0].windSpeed, null);
    assert.equal(partialParsed.hourly[0].rainProb, null);
    assert.equal(partialParsed.hourly[0].condition, 'Condition Unavailable');
    assert.equal(partialParsed.modelRunInitTime, undefined);
  });

  it('calculateModelComparison never fabricates WRF/GEFS offsets, CAPE, or consensus %', () => {
    const emptyCmp = calculateModelComparison([], []);
    assert.equal(emptyCmp.consensusAgreementPercent, null);
    for (const metric of emptyCmp.metrics) {
      assert.equal(metric.wrfValue, 'Unavailable');
      assert.equal(metric.gefsValue, 'Unavailable');
      assert.equal(metric.ecmwfValue, 'Unavailable');
      assert.equal(metric.consensusStatus, 'Unavailable');
    }

    const singleSeriesCmp = calculateModelComparison(
      [
        {
          time: '4 PM',
          hourNumber: 16,
          temp: 24,
          condition: 'Partly Cloudy',
          icon: 'partly-cloudy',
          aqi: null,
          rainProb: 10,
          windSpeed: 12,
          windDirection: 'NE',
          uv: 3,
          humidity: 60,
          cloudCover: 30,
          qpf: 1.5,
        },
      ],
      [
        {
          day: 'Today',
          date: '25 Dec',
          condition: 'Partly Cloudy',
          icon: 'partly-cloudy',
          high: 28,
          low: 17,
          rainProb: 10,
          precipMm: 1.5,
          uv: 5,
          aqi: null,
          humidity: null,
          wind: '12 km/h NE',
          barProgress: { startPercent: 15, widthPercent: 40, color: '#3B82F6' },
        },
      ]
    );
    assert.equal(singleSeriesCmp.consensusAgreementPercent, null);
    const maxTempMetric = singleSeriesCmp.metrics.find((m) => m.parameter.includes('Maximum Temp'));
    assert.ok(maxTempMetric);
    assert.equal(maxTempMetric.ecmwfValue, '28.0°C');
    assert.equal(maxTempMetric.wrfValue, 'Unavailable');
    assert.equal(maxTempMetric.gefsValue, 'Unavailable');
    assert.equal(maxTempMetric.ensembleSpread, '—');
    assert.equal(maxTempMetric.consensusStatus, 'Unavailable');
  });

  it('Service Worker splits caches by volatility, keeps /api/pincode NetworkOnly, and reports freshness metadata', () => {
    const viteCfg = readProjectFile('vite.config.ts');
    assert.match(viteCfg, /url\.pathname\.startsWith\('\/api\/pincode'\)/);
    assert.match(viteCfg, /cacheName:\s*'mausam-warnings-api-v2'/);
    assert.match(viteCfg, /maxAgeSeconds:\s*60\s*\*\s*10/);
    assert.match(viteCfg, /cacheName:\s*'mausam-radar-frames-v2'/);
    assert.match(viteCfg, /maxAgeSeconds:\s*60\s*\*\s*30/);
    assert.match(viteCfg, /cacheName:\s*'mausam-meteorology-api-v2'/);
    assert.match(viteCfg, /maxAgeSeconds:\s*60\s*\*\s*60\s*\*\s*2/);
    assert.match(viteCfg, /importScripts:\s*\['\/sw-freshness\.js',\s*'\/sw-push\.js'\]/);

    assert.equal(OFFLINE_CACHE_NAMES.includes('mausam-warnings-api-v2'), true);
    assert.equal(OFFLINE_CACHE_NAMES.includes('mausam-meteorology-api-v2'), true);
    assert.equal(OFFLINE_CACHE_NAMES.includes('mausam-radar-frames-v2'), true);

    const freshRes = new Response('{}', {
      status: 200,
      headers: {
        'X-Mausam-Cached-At': '2026-12-25T10:00:00.000Z',
        'X-Mausam-Cache-Tier': 'warnings',
        'X-Mausam-Max-Age-Seconds': '600',
      },
    });
    const freshMeta = readResponseFreshnessMetadata(
      freshRes,
      Date.parse('2026-12-25T10:05:00.000Z')
    );
    assert.equal(freshMeta.fromOfflineCache, true);
    assert.equal(freshMeta.cacheTier, 'warnings');
    assert.equal(freshMeta.ageSeconds, 300);
    assert.equal(freshMeta.isStale, false);

    const staleMeta = readResponseFreshnessMetadata(
      freshRes,
      Date.parse('2026-12-25T10:20:00.000Z')
    );
    assert.equal(staleMeta.isStale, true);
  });

  it('CSS duplicate import is removed and no stale aistudio-build User-Agent strings remain', () => {
    const shell = readProjectFile('src/components/mausam/MausamCompleteShell.tsx');
    assert.equal(/import\s+['"][^'"]*mausam-complete-ui\.css['"]/.test(shell), false);

    const filesToCheck = [
      'api/weather.ts',
      'server/routes/realMausamRoutes.ts',
      'server/authoritative/authoritativeService.ts',
      'shared/pincodeVerifier.ts',
    ];
    for (const rel of filesToCheck) {
      assert.equal(readProjectFile(rel).includes('aistudio-build'), false, `${rel} leaked aistudio-build`);
    }
  });
});
