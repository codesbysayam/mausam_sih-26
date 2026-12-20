import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPrecisePlaceFromAddress,
  clearPrecisePlaceCache,
  resolvePrecisePlace,
} from '../src/services/preciseLocation';
import {
  clearVerifiedLocationCache,
  haversineKm,
  resolveVerifiedLocation,
} from '../src/services/indianAdminLocation';
import {
  clearGlobalLocationCache,
  resolveGlobalLocation,
} from '../src/services/globalLocationResolver';

test('buildPrecisePlaceFromAddress prioritizes fine-grained locality and town over broad city', () => {
  const konnagar = buildPrecisePlaceFromAddress(
    {
      house_number: '12',
      road: 'RBC Road',
      neighbourhood: 'Konnagar',
      town: 'Serampore',
      city: 'Kolkata',
      state_district: 'Hooghly District',
      state: 'West Bengal',
      postcode: '712235',
      country: 'India',
    },
    22.71042,
    88.34218,
    42
  );

  assert.equal(konnagar.streetLine, '12 RBC Road');
  assert.equal(konnagar.locality, 'Konnagar');
  assert.equal(konnagar.townOrCity, 'Serampore');
  assert.equal(konnagar.district, 'Hooghly');
  assert.equal(konnagar.state, 'West Bengal');
  assert.equal(konnagar.postcode, '712235');
  assert.equal(konnagar.displayTitle, 'Konnagar, Serampore');
  assert.equal(konnagar.displayTitle.includes('Kolkata'), false);
  assert.equal(konnagar.displayTitle.includes('Cossipore'), false);
  assert.equal(konnagar.displaySubtitle, '12 RBC Road, Hooghly, West Bengal, 712235');
  assert.equal(konnagar.accuracyMeters, 42);
});

test('resolvePrecisePlace uses Nominatim zoom=18 with addressdetails=1 and caches at 5-decimal precision', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  clearPrecisePlaceCache();

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    const parsed = new URL(url);
    return new Response(
      JSON.stringify({
        lat: parsed.searchParams.get('lat'),
        lon: parsed.searchParams.get('lon'),
        address: {
          road: 'RBC Road',
          suburb: 'Konnagar',
          municipality: 'Serampore Uttarpara',
          state_district: 'Hooghly',
          state: 'West Bengal',
          postcode: '712235',
          country: 'India',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const first = await resolvePrecisePlace(22.710421, 88.342181, { accuracyMeters: 18 });
    const cached = await resolvePrecisePlace(22.710424, 88.342184, { accuracyMeters: 12 });
    const distant = await resolvePrecisePlace(22.720421, 88.352181, { accuracyMeters: 25 });

    assert.equal(requestedUrls.length, 2);
    assert.ok(requestedUrls[0].includes('zoom=18'));
    assert.ok(requestedUrls[0].includes('addressdetails=1'));
    assert.equal(first.locality, 'Konnagar');
    assert.equal(cached.locality, 'Konnagar');
    assert.equal(cached.accuracyMeters, 12);
    assert.equal(distant.accuracyMeters, 25);
  } finally {
    clearPrecisePlaceCache();
    globalThis.fetch = originalFetch;
  }
});

test('resolveVerifiedLocation rejects wrong-state Patamata Lanka / Vijayawada response >3 km from Konnagar', async () => {
  const originalFetch = globalThis.fetch;
  clearVerifiedLocationCache();

  assert.ok(haversineKm(22.71211, 88.3415, 16.497, 80.665) > 850);

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        lat: '16.49700',
        lon: '80.66500',
        address: {
          suburb: 'Patamata Lanka',
          city: 'Vijayawada',
          state_district: 'NTR',
          state: 'Andhra Pradesh',
          postcode: '520003',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const result = await resolveVerifiedLocation(22.71211, 88.3415);
    assert.equal(result.verified, false);
    assert.equal(result.primaryArea, '22.71211°N, 88.34150°E');
    assert.equal(result.fullBreadcrumb, 'Direct Coordinates (mismatch rejected)');
    assert.equal(result.state, '');
    assert.equal(result.postcode, '');
  } finally {
    clearVerifiedLocationCache();
    globalThis.fetch = originalFetch;
  }
});

test('resolveVerifiedLocation accepts real Konnagar Nominatim response within 3 km', async () => {
  const originalFetch = globalThis.fetch;
  clearVerifiedLocationCache();

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        lat: '22.7122300',
        lon: '88.3415035',
        address: {
          town: 'Konnagar',
          municipality: 'Greater Kolkata',
          county: 'Serampur Uttarpara',
          state_district: 'Hooghly',
          state: 'West Bengal',
          postcode: '712246',
          country: 'India',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const result = await resolveVerifiedLocation(22.71211, 88.3415);
    assert.equal(result.verified, true);
    assert.equal(result.primaryArea, 'Konnagar');
    assert.equal(result.district, 'Hooghly');
    assert.equal(result.state, 'West Bengal');
    assert.equal(result.postcode, '712246');
    assert.equal(result.fullBreadcrumb, 'Hooghly · West Bengal · PIN 712246');
  } finally {
    clearVerifiedLocationCache();
    globalThis.fetch = originalFetch;
  }
});

test('resolveGlobalLocation prefers Google Geocoding proxy, falls back to distance-verified Nominatim, and returns clean global coordinates on mismatch', async () => {
  const originalFetch = globalThis.fetch;
  clearGlobalLocationCache();

  // 1) Google Geocoding proxy succeeds (Tokyo, Japan)
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        primaryArea: 'Shibuya',
        secondaryArea: 'Shibuya City',
        region: 'Tokyo',
        country: 'Japan',
        postalCode: '150-0002',
        breadcrumb: 'Shibuya City · Tokyo · Japan · 150-0002',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const tokyo = await resolveGlobalLocation(35.6595, 139.7004);
    assert.equal(tokyo.source, 'GOOGLE_GEOCODE');
    assert.equal(tokyo.primaryArea, 'Shibuya');
    assert.equal(tokyo.country, 'Japan');

    // 2) Google proxy unconfigured (503) -> falls back to Nominatim (London, UK)
    clearGlobalLocationCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/geocode/google')) {
        return new Response(JSON.stringify({ error: 'Not configured' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          lat: '51.5074',
          lon: '-0.1278',
          address: {
            suburb: 'Covent Garden',
            city: 'London',
            state: 'England',
            country: 'United Kingdom',
            postcode: 'WC2E 9DD',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const london = await resolveGlobalLocation(51.5074, -0.1278);
    assert.equal(london.source, 'OSM_NOMINATIM');
    assert.equal(london.primaryArea, 'Covent Garden');
    assert.equal(london.country, 'United Kingdom');

    // 3) Distant Nominatim mismatch (>3 km) -> clean COORDINATES_ONLY fallback
    clearGlobalLocationCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/geocode/google')) {
        return new Response(JSON.stringify({ error: 'Not configured' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          lat: '16.4970',
          lon: '80.6650',
          address: { suburb: 'Wrong Place', country: 'Wrong Country' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const fallback = await resolveGlobalLocation(-33.8688, 151.2093);
    assert.equal(fallback.source, 'COORDINATES_ONLY');
    assert.equal(fallback.primaryArea, '33.86880°S, 151.20930°E');
    assert.equal(fallback.breadcrumb, 'Exact Coordinates');
    assert.equal(fallback.country, '');
  } finally {
    clearGlobalLocationCache();
    globalThis.fetch = originalFetch;
  }
});
