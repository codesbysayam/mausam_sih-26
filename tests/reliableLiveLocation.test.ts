import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fetchIpFallbackLocation,
  toLiveLocationState,
} from '../src/hooks/useReliableLiveLocation';

test('fetchIpFallbackLocation parses geojs.io primary response', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('get.geojs.io')) {
      return new Response(
        JSON.stringify({
          latitude: '22.7121',
          longitude: '88.3415',
          city: 'Kolkata',
          region: 'West Bengal',
          country: 'India',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('unexpected', { status: 500 });
  }) as typeof fetch;

  try {
    const loc = await fetchIpFallbackLocation();
    assert.ok(loc);
    assert.equal(loc.source, 'ip-fallback');
    assert.equal(loc.accuracyMeters, null);
    assert.equal(loc.label, 'Kolkata');
    assert.equal(loc.subLabel, 'West Bengal, India');
    assert.ok(Math.abs(loc.lat - 22.7121) < 0.0001);
    assert.ok(Math.abs(loc.lon - 88.3415) < 0.0001);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchIpFallbackLocation falls back to ipapi.co when geojs fails', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('get.geojs.io')) {
      return new Response('rate limited', { status: 429 });
    }
    if (url.includes('ipapi.co')) {
      return new Response(
        JSON.stringify({
          latitude: 51.5072,
          longitude: -0.1276,
          city: 'London',
          region: 'England',
          country_name: 'United Kingdom',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  try {
    const loc = await fetchIpFallbackLocation();
    assert.ok(loc);
    assert.equal(loc.source, 'ip-fallback');
    assert.equal(loc.label, 'London');
    assert.equal(loc.subLabel, 'England, United Kingdom');
    assert.equal(toLiveLocationState(loc, false)?.precisionTier, 'coarse');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
