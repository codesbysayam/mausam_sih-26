import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPrecisePlaceFromAddress,
  clearPrecisePlaceCache,
  resolvePrecisePlace,
} from '../src/services/preciseLocation';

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
    return new Response(
      JSON.stringify({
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
