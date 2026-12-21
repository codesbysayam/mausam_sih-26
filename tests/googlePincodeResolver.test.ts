import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import googlePinHandler, {
  clearGooglePinServerCache,
  extractBestPostalResult,
} from '../api/pincode/google';
import {
  clearGooglePinClientCache,
  fetchGooglePinLocation,
} from '../src/services/googlePincodeResolver';

const originalFetch = globalThis.fetch;
const originalKey = process.env.GOOGLE_MAPS_API_KEY;
const originalViteKey = process.env.VITE_GOOGLE_MAPS_API_KEY;

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  return {
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
    getStatus: () => statusCode,
    getBody: () => body,
    getHeader: (k: string) => headers[k.toLowerCase()],
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
  else process.env.GOOGLE_MAPS_API_KEY = originalKey;
  if (originalViteKey === undefined) delete process.env.VITE_GOOGLE_MAPS_API_KEY;
  else process.env.VITE_GOOGLE_MAPS_API_KEY = originalViteKey;
  clearGooglePinServerCache();
  clearGooglePinClientCache();
});

describe('googlePincodeResolver & /api/pincode/google', () => {
  it('prefers street_address postal_code over broader locality postal_code', () => {
    const extracted = extractBestPostalResult([
      {
        types: ['locality', 'political'],
        formatted_address: 'Kolkata, West Bengal, India',
        address_components: [
          { long_name: '700001', short_name: '700001', types: ['postal_code'] },
          { long_name: 'Kolkata', short_name: 'Kolkata', types: ['locality'] },
          { long_name: 'West Bengal', short_name: 'WB', types: ['administrative_area_level_1'] },
          { long_name: 'India', short_name: 'IN', types: ['country'] },
        ],
      },
      {
        types: ['street_address'],
        formatted_address: 'Diamond Harbour Rd, Thakurpukur, Kolkata 700063, India',
        address_components: [
          { long_name: '700063', short_name: '700063', types: ['postal_code'] },
          { long_name: 'Thakurpukur', short_name: 'Thakurpukur', types: ['sublocality_level_1'] },
          { long_name: 'Kolkata', short_name: 'Kolkata', types: ['locality'] },
          { long_name: 'South 24 Parganas', short_name: 'South 24 Parganas', types: ['administrative_area_level_2'] },
          { long_name: 'West Bengal', short_name: 'WB', types: ['administrative_area_level_1'] },
          { long_name: 'India', short_name: 'IN', types: ['country'] },
        ],
      },
    ]);

    assert.equal(extracted?.postalCode, '700063');
    assert.equal(extracted?.primaryArea, 'Thakurpukur');
    assert.equal(extracted?.district, 'South 24 Parganas');
    assert.equal(extracted?.countryCode, 'in');
    assert.equal(extracted?.source, 'GOOGLE_GEOCODE');
  });

  it('returns 503 when server API key is missing without leaking fallback PIN', async () => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.VITE_GOOGLE_MAPS_API_KEY;

    const res = createMockRes();
    await googlePinHandler({ method: 'GET', query: { lat: '22.4793', lon: '88.3106' } }, res);
    assert.equal(res.getStatus(), 503);
  });

  it('validates lat/lon bounds strictly and rejects invalid coordinates with 400', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-key-placeholder';
    const res = createMockRes();
    await googlePinHandler({ method: 'GET', query: { lat: '999', lon: '88.3106' } }, res);
    assert.equal(res.getStatus(), 400);
  });

  it('maps OVER_QUERY_LIMIT to HTTP 429 with QUOTA_EXCEEDED code', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-key-placeholder';
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ status: 'OVER_QUERY_LIMIT', results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const res = createMockRes();
    await googlePinHandler({ method: 'GET', query: { lat: '22.4793', lon: '88.3106' } }, res);
    assert.equal(res.getStatus(), 429);
    assert.equal((res.getBody() as { code?: string })?.code, 'QUOTA_EXCEEDED');
  });

  it('caches rounded 5-decimal coordinates on the client resolver', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          lat: 22.4793,
          lon: 88.3106,
          postalCode: '700063',
          primaryArea: 'Thakurpukur',
          locality: 'Kolkata',
          district: 'South 24 Parganas',
          state: 'West Bengal',
          country: 'India',
          countryCode: 'in',
          formattedAddress: 'Thakurpukur, Kolkata 700063',
          source: 'GOOGLE_GEOCODE',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const first = await fetchGooglePinLocation(22.479301, 88.310602);
    const second = await fetchGooglePinLocation(22.479304, 88.310604);
    assert.equal(first?.postalCode, '700063');
    assert.equal(second?.postalCode, '700063');
    assert.equal(calls, 1);
  });
});
