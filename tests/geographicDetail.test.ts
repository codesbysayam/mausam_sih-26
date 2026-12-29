import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEOGRAPHIC_DETAIL_ZOOM_BANDS,
  resolveDetailBand,
} from '../src/config/geographicDetailConfig';
import {
  buildFeatureCollection,
  buildGeographicCacheKey,
  buildOverpassDetailQuery,
  clearGeographicDetailCache,
  fetchGeographicDetailForViewport,
  getGeographicDetailCacheSize,
  getVerifiedStationsInBounds,
  isValidGeoBounds,
  isValidLonLat,
  normalizeOverpassElements,
  resolveNearestVerifiedStations,
  type GeoBounds,
} from '../src/services/map/geographicDetailService';

const KONNAGAR_BOUNDS: GeoBounds = {
  south: 22.69,
  west: 88.32,
  north: 22.73,
  east: 88.36,
};

test('resolveDetailBand maps all 8 progressive zoom bands accurately', () => {
  assert.equal(GEOGRAPHIC_DETAIL_ZOOM_BANDS.length, 8);
  assert.equal(resolveDetailBand(1).level, 'world');
  assert.equal(resolveDetailBand(3.5).level, 'country');
  assert.equal(resolveDetailBand(5.5).level, 'state');
  assert.equal(resolveDetailBand(7.5).level, 'district');
  assert.equal(resolveDetailBand(9.5).level, 'city');
  assert.equal(resolveDetailBand(12).level, 'neighbourhood');
  assert.equal(resolveDetailBand(14.5).level, 'street');
  assert.equal(resolveDetailBand(16.5).level, 'building');
  assert.equal(resolveDetailBand(Number.NaN).level, 'world');
});

test('coordinate and bounds validators reject invalid inputs', () => {
  assert.equal(isValidLonLat(88.34, 22.71), true);
  assert.equal(isValidLonLat(181, 22.71), false);
  assert.equal(isValidLonLat(88.34, -95), false);
  assert.equal(isValidLonLat(Number.NaN, 22.71), false);

  assert.equal(isValidGeoBounds(KONNAGAR_BOUNDS), true);
  assert.equal(
    isValidGeoBounds({ south: 23, west: 88, north: 22, east: 89 }),
    false
  );
  assert.equal(
    isValidGeoBounds({ south: 22, west: 89, north: 23, east: 88 }),
    false
  );
  assert.equal(isValidGeoBounds(null), false);
});

test('buildGeographicCacheKey includes zoom band, quantized bbox, sorted categories, and language', () => {
  const k1 = buildGeographicCacheKey(KONNAGAR_BOUNDS, 12.2, ['transport', 'places'], 'en');
  const k2 = buildGeographicCacheKey(KONNAGAR_BOUNDS, 12.2, ['places', 'transport'], 'en');
  const k3 = buildGeographicCacheKey(KONNAGAR_BOUNDS, 15.0, ['places', 'transport'], 'en');
  const k4 = buildGeographicCacheKey(KONNAGAR_BOUNDS, 12.2, ['places', 'transport'], 'bn');

  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, k4);
  assert.ok(k1.includes('neighbourhood'));
  assert.ok(k3.includes('street'));
});

test('buildOverpassDetailQuery respects zoom bands, bbox caps, and detail density limits', () => {
  // No Overpass calls below z11
  assert.equal(buildOverpassDetailQuery(KONNAGAR_BOUNDS, 10.5, ['places']), null);

  // Oversized bbox rejected
  const huge: GeoBounds = { south: 10, west: 70, north: 25, east: 90 };
  assert.equal(buildOverpassDetailQuery(huge, 12, ['places']), null);

  // z11.5: places only, no shops or house numbers
  const q11 = buildOverpassDetailQuery(KONNAGAR_BOUNDS, 11.5, ['places', 'businesses']);
  assert.ok(q11);
  assert.ok(q11.includes('neighbourhood'));
  assert.equal(q11.includes('shop'), false);
  assert.equal(q11.includes('addr:housenumber'), false);

  // z14.5: named roads allowed, house numbers still suppressed
  const q14 = buildOverpassDetailQuery(KONNAGAR_BOUNDS, 14.5, ['places', 'businesses']);
  assert.ok(q14);
  assert.ok(q14.includes('highway'));
  assert.equal(q14.includes('addr:housenumber'), false);

  // z16.5: shops and house numbers enabled
  const q16 = buildOverpassDetailQuery(KONNAGAR_BOUNDS, 16.5, ['places', 'businesses']);
  assert.ok(q16);
  assert.ok(q16.includes('shop'));
  assert.ok(q16.includes('addr:housenumber'));
});

test('normalizeOverpassElements handles node/way centers, invalid coords, dedupe, local names, and cap', () => {
  const elements = [
    {
      type: 'node' as const,
      id: 1,
      lat: 22.712,
      lon: 88.342,
      tags: { place: 'neighbourhood', name: 'কানাইপুর', 'name:en': 'Kanaipur' },
    },
    {
      type: 'way' as const,
      id: 2,
      center: { lat: 22.713, lon: 88.344 },
      tags: { highway: 'residential', name: 'Station Road' },
    },
    {
      // Duplicate of vector tile label
      type: 'node' as const,
      id: 3,
      lat: 22.7121,
      lon: 88.3418,
      tags: { place: 'town', name: 'Konnagar' },
    },
    {
      // Invalid coordinate dropped
      type: 'node' as const,
      id: 4,
      lat: 999,
      lon: 88.34,
      tags: { place: 'locality', name: 'Invalid' },
    },
  ];

  const features = normalizeOverpassElements(elements, {
    language: 'en',
    existingVectorNames: new Set(['konnagar']),
    limit: 10,
  });

  assert.equal(features.length, 2);
  assert.equal(features[0].name, 'Kanaipur');
  assert.equal(features[0].nameLocal, 'কানাইপুর');
  assert.equal(features[1].name, 'Station Road');
  assert.equal(features[1].subcategory, 'Road (residential)');

  const capped = normalizeOverpassElements(elements, { limit: 1 });
  assert.equal(capped.length, 1);
});

test('verified station helpers return real Kolkata-area stations and build valid GeoJSON', () => {
  const kolkataBounds: GeoBounds = { south: 22.0, west: 88.0, north: 23.0, east: 89.0 };
  const stations = getVerifiedStationsInBounds(kolkataBounds);
  assert.ok(stations.length > 0);
  assert.ok(stations.every((s) => s.category === 'stations' && s.confidence === 'source-verified'));

  const nearest = resolveNearestVerifiedStations(22.7121, 88.3416);
  assert.ok(nearest.observatory);
  assert.ok(nearest.radar);
  assert.ok(Number.isFinite(nearest.observatory.distanceKm));
  assert.ok(Number.isFinite(nearest.radar.distanceKm));

  const fc = buildFeatureCollection(stations);
  assert.equal(fc.type, 'FeatureCollection');
  assert.equal(fc.features.length, stations.length);
});

test('fetchGeographicDetailForViewport caches empty responses briefly and never caches errors', async () => {
  clearGeographicDetailCache();
  const originalFetch = globalThis.fetch;

  try {
    // Provider 500 error -> status 'error', not cached
    globalThis.fetch = (async () =>
      new Response('Server Error', { status: 500 })) as typeof fetch;

    const errRes = await fetchGeographicDetailForViewport({
      bounds: { south: 22.701, west: 88.331, north: 22.719, east: 88.349 },
      zoom: 13.2,
      categories: { places: true, stations: false },
      includeVerifiedStations: false,
    });
    assert.equal(errRes.status, 'error');
    assert.equal(getGeographicDetailCacheSize(), 0);

    // Valid empty response -> status 'empty', cached briefly
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ elements: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    const emptyRes = await fetchGeographicDetailForViewport({
      bounds: { south: 22.702, west: 88.332, north: 22.718, east: 88.348 },
      zoom: 13.3,
      categories: { places: true, stations: false },
      includeVerifiedStations: false,
    });
    assert.equal(emptyRes.status, 'empty');
    assert.equal(getGeographicDetailCacheSize(), 1);

    // Pre-aborted signal should throw AbortError when querying a new uncached bbox
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(
      () =>
        fetchGeographicDetailForViewport({
          bounds: { south: 22.65, west: 88.25, north: 22.68, east: 88.29 },
          zoom: 13.4,
          categories: { places: true, stations: false },
          signal: ac.signal,
          includeVerifiedStations: false,
        }),
      (err: unknown) => err instanceof DOMException && err.name === 'AbortError'
    );
  } finally {
    globalThis.fetch = originalFetch;
    clearGeographicDetailCache();
  }
});
