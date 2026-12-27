import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeInitialGlobeZoom,
  DEFAULT_GLOBAL_LOCATION,
  GLOBAL_MAJOR_ANCHORS,
  GLOBAL_MAP_CAMERA_MAX_ZOOM,
  GLOBAL_MAP_CONFIG,
  GLOBAL_MAP_STYLE,
  GLOBAL_MAP_FALLBACK_STYLE,
  GLOBAL_RASTER_FALLBACK_STYLE,
  OPENFREEMAP_VECTOR_SOURCE_MAX_ZOOM,
  WORLD_LOCATIONS,
} from '../src/config/globalMapConfig';
import {
  detectVectorSourceId,
  extractClickedFeatureInfo,
  GLOBAL_GEOGRAPHIC_LAYER_IDS,
  installGlobalGeographicLabels,
  installGlobalPlaceLabels,
} from '../src/components/map/layers/installGlobalGeographicLabels';
import {
  clearReverseGeocodeCache,
  reverseGeocodeMapLocation,
} from '../src/services/map/reverseGeocodeService';
import {
  buildGlobalGraticuleGeoJSON,
  MAUSAM_RADAR_LAYER_ID,
  MAUSAM_RADAR_SOURCE_ID,
  parseCoordinateSearchQuery,
  switchMapProjection,
  syncGlobalRadarLayer,
} from '../src/utils/globalMapCamera';
import {
  fixMapGlyphFonts,
  isValidMausamFontStack,
  MAUSAM_MAP_FONT,
} from '../src/utils/map/fixGlyphFonts';
import {
  classifyMapError,
  formatMapErrorMessage,
  isRetryableMapError,
} from '../src/services/map/mapErrorClassifier';
import {
  attachViewportWeatherSync,
  computeRoundedViewportKey,
} from '../src/services/map/viewportWeatherSync';
import {
  fetchGlobalAtmosphericField,
  GLOBAL_WIND_LATS,
  GLOBAL_WIND_LNGS,
  normalizeLongitude,
  sampleGlobalWindField,
  windSpeedDirToUV,
  type GlobalAtmosphericField,
  type GlobalGridSample,
} from '../src/services/globalWindService';
import { CycloneLiveDataService } from '../src/services/CycloneLiveDataService';
import { searchGlobalLocationsSync } from '../src/services/globalGeocodingService';
import { locationService } from '../src/services/locationService';

test('Global map config defaults to full Earth view and NOT India/Bhubaneswar', () => {
  assert.ok(GLOBAL_MAP_CONFIG.zoom <= 2.2, 'Default zoom must show planet-wide Earth');
  assert.ok(GLOBAL_MAP_CONFIG.minZoom <= 1.0, 'Users must be able to zoom out to entire planet');
  assert.equal(GLOBAL_MAP_CONFIG.renderWorldCopies, true);
  assert.equal(GLOBAL_MAP_CONFIG.attributionControl, false);
  assert.match(GLOBAL_MAP_STYLE, /openfreemap\.org/);
  assert.match(GLOBAL_MAP_FALLBACK_STYLE, /openfreemap\.org/);
  assert.equal(GLOBAL_RASTER_FALLBACK_STYLE.version, 8);

  // Ensure default primary location is global, not Bhubaneswar
  assert.notEqual(DEFAULT_GLOBAL_LOCATION.city, 'Bhubaneswar');
  assert.equal(locationService.getAllLocations()[0].id, DEFAULT_GLOBAL_LOCATION.id);

  // Ensure all major continents / regions are present in WORLD_LOCATIONS
  for (const key of [
    'global',
    'northAmerica',
    'southAmerica',
    'europe',
    'africa',
    'middleEast',
    'asia',
    'southAsia',
    'australia',
    'pacific',
    'antarctica',
  ] as const) {
    assert.ok(WORLD_LOCATIONS[key], `Missing WORLD_LOCATIONS.${key}`);
  }
});

test('computeInitialGlobeZoom scales responsively across mobile, laptop, desktop, and 4K', () => {
  const mobile = computeInitialGlobeZoom(390, 844);
  const laptop = computeInitialGlobeZoom(1366, 768);
  const desktop = computeInitialGlobeZoom(1920, 1080);
  const ultra4k = computeInitialGlobeZoom(3840, 2160);

  assert.ok(mobile >= 1.4 && mobile <= 1.9, `Unexpected mobile zoom ${mobile}`);
  assert.ok(laptop >= 1.9 && laptop <= 2.2, `Unexpected laptop zoom ${laptop}`);
  assert.ok(desktop >= 2.1 && desktop <= 2.4, `Unexpected desktop zoom ${desktop}`);
  assert.ok(ultra4k >= desktop && ultra4k <= 2.4, `Unexpected 4K zoom ${ultra4k}`);
});

test('Global observatory anchors cover all 7 continents', () => {
  const continents = new Set<string>(GLOBAL_MAJOR_ANCHORS.map((a) => a.continent));
  for (const expected of [
    'North America',
    'South America',
    'Europe',
    'Africa',
    'Asia',
    'Oceania',
    'Antarctica',
  ]) {
    assert.ok(continents.has(expected), `Expected continent ${expected} in GLOBAL_MAJOR_ANCHORS`);
  }
  assert.ok(GLOBAL_MAJOR_ANCHORS.length >= 40);
});

test('parseCoordinateSearchQuery parses decimal, negative, and N/S/E/W coordinates and rejects out-of-range', () => {
  const tokyo = parseCoordinateSearchQuery('35.6762, 139.6503');
  assert.deepEqual(tokyo, { lat: 35.6762, lng: 139.6503 });

  const sydney = parseCoordinateSearchQuery('33.8688° S, 151.2093° E');
  assert.ok(sydney);
  assert.ok(Math.abs(sydney.lat - -33.8688) < 1e-4);
  assert.ok(Math.abs(sydney.lng - 151.2093) < 1e-4);

  const nyc = parseCoordinateSearchQuery('40.7128N 74.0060W');
  assert.ok(nyc);
  assert.ok(Math.abs(nyc.lat - 40.7128) < 1e-4);
  assert.ok(Math.abs(nyc.lng - -74.006) < 1e-4);

  assert.equal(parseCoordinateSearchQuery('95.0, 12.0'), null);
  assert.equal(parseCoordinateSearchQuery('12.0, 195.0'), null);
  assert.equal(parseCoordinateSearchQuery('London'), null);
});

test('Global wind vectors convert meteorological direction to U/V and wrap antimeridian seamlessly', () => {
  // Meteorological 270 deg = wind blowing FROM west TOWARD east => u > 0, v ~ 0
  const westerly = windSpeedDirToUV(36, 270);
  assert.ok(westerly.u > 35, `Expected positive eastward u, got ${westerly.u}`);
  assert.ok(Math.abs(westerly.v) < 0.01);

  // Meteorological 180 deg = wind blowing FROM south TOWARD north => u ~ 0, v > 0
  const southerly = windSpeedDirToUV(20, 180);
  assert.ok(Math.abs(southerly.u) < 0.01);
  assert.ok(southerly.v > 19.9);

  // Antimeridian longitude normalization
  assert.equal(normalizeLongitude(185), -175);
  assert.equal(normalizeLongitude(-185), 175);
  assert.equal(normalizeLongitude(540), 180);

  // Bilinear sampling across antimeridian (-180 / +180)
  const lats = [-30, 0, 30];
  const lngs = [-165, -90, 0, 90, 165];
  const samples: GlobalGridSample[] = [];
  for (const lat of lats) {
    for (const lng of lngs) {
      samples.push({
        lat,
        lng,
        temperatureC: 24,
        windSpeedKmh: 28,
        windDirDeg: 270,
        u: 28,
        v: 0,
        rainMm: 0,
        cloudCoverPct: 40,
      });
    }
  }
  const field: GlobalAtmosphericField = {
    fetchedAt: new Date().toISOString(),
    source: 'Test Open-Meteo Grid',
    status: 'LIVE',
    lats,
    lngs,
    samples,
  };

  const fijiEast = sampleGlobalWindField(field, 178.0, -17.7);
  const fijiWest = sampleGlobalWindField(field, -179.0, -17.7);
  assert.ok(fijiEast && fijiEast.speedKmh > 25 && fijiEast.u > 25);
  assert.ok(fijiWest && fijiWest.speedKmh > 25 && fijiWest.u > 25);
});

test('searchGlobalLocationsSync resolves worldwide cities, countries, and coordinates without India lock', () => {
  for (const query of ['London', 'New York', 'Tokyo', 'Sydney', 'Cape Town', 'Dubai', 'Bhubaneswar']) {
    const matches = searchGlobalLocationsSync(query);
    assert.ok(matches.length > 0, `Expected global match for "${query}"`);
  }

  const coordMatches = searchGlobalLocationsSync('-33.87, 151.21');
  assert.equal(coordMatches.length, 1);
  assert.ok(Math.abs(coordMatches[0].lat - -33.87) < 0.01);
  assert.ok(Math.abs(coordMatches[0].lng - 151.21) < 0.01);
});

test('buildGlobalGraticuleGeoJSON produces full-planet meridians and parallels', () => {
  const graticule = buildGlobalGraticuleGeoJSON(30);
  assert.equal(graticule.type, 'FeatureCollection');
  assert.ok(graticule.features.length >= 15);
  const hasWest = graticule.features.some(
    (f) => f.geometry.type === 'LineString' && f.geometry.coordinates.some(([lng]) => lng <= -150)
  );
  const hasEast = graticule.features.some(
    (f) => f.geometry.type === 'LineString' && f.geometry.coordinates.some(([lng]) => lng >= 150)
  );
  assert.ok(hasWest && hasEast, 'Graticule must span both western and eastern hemispheres');
});

test('fixMapGlyphFonts normalizes missing or Open Sans font stacks to Noto Sans Regular and skips icon-only layers', () => {
  assert.equal(isValidMausamFontStack(['Noto Sans Regular']), true);
  assert.equal(isValidMausamFontStack(['Open Sans Regular', 'Arial Unicode MS Regular']), false);
  assert.equal(isValidMausamFontStack(undefined), false);

  const updates: Array<{ id: string; prop: string; value: unknown }> = [];
  const mockMap = {
    getStyle: () => ({
      layers: [
        { id: 'bg', type: 'background' },
        { id: 'icon-only', type: 'symbol', layout: { 'icon-image': 'airport' } },
        {
          id: 'country-valid',
          type: 'symbol',
          layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'] },
        },
        {
          id: 'mausam-anchor-labels',
          type: 'symbol',
          layout: { 'text-field': ['get', 'city'] },
        },
        {
          id: 'legacy-label',
          type: 'symbol',
          layout: {
            'text-field': '{name}',
            'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
          },
        },
      ],
    }),
    setLayoutProperty: (id: string, prop: string, value: unknown) => {
      updates.push({ id, prop, value });
    },
  };

  const count = fixMapGlyphFonts(mockMap as unknown as import('maplibre-gl').Map);
  assert.equal(count, 2);
  assert.deepEqual(
    updates.map((u) => ({ id: u.id, prop: u.prop, value: u.value })),
    [
      { id: 'mausam-anchor-labels', prop: 'text-font', value: MAUSAM_MAP_FONT },
      { id: 'legacy-label', prop: 'text-font', value: MAUSAM_MAP_FONT },
    ]
  );
});

test('classifyMapError separates 404/network/rate-limit/5xx from authentication and prevents false API-key errors', () => {
  assert.equal(classifyMapError(404, 'AJAXError: (404): fonts/Open Sans/0-255.pbf'), 'glyph');
  assert.equal(
    classifyMapError({ status: 404, url: 'https://tilecache.rainviewer.com/v2/radar/123/256/5/10/12/2/1_1.png', sourceType: 'raster' }),
    'coverage'
  );
  assert.equal(classifyMapError(401, 'Unauthorized'), 'authentication');
  assert.equal(classifyMapError(403, 'Forbidden'), 'forbidden');
  assert.equal(classifyMapError(429, 'Too Many Requests'), 'rate-limit');
  assert.equal(classifyMapError(503, 'Service Unavailable'), 'provider');
  assert.equal(classifyMapError(undefined, 'TypeError: Failed to fetch'), 'network');

  assert.equal(isRetryableMapError('network'), true);
  assert.equal(isRetryableMapError('rate-limit'), true);
  assert.equal(isRetryableMapError('provider'), true);
  assert.equal(isRetryableMapError('glyph'), false);
  assert.equal(isRetryableMapError('coverage'), false);
  assert.equal(isRetryableMapError('missing-resource'), false);
  assert.equal(isRetryableMapError('authentication'), false);
  assert.equal(isRetryableMapError('forbidden'), false);

  const missingMsg = formatMapErrorMessage('missing-resource', 'Radar overlay');
  assert.doesNotMatch(missingMsg.toLowerCase(), /api key/);
});

test('attachViewportWeatherSync debounces rapid moveend bursts, aborts superseded calls, and reuses rounded cache', async () => {
  // Tiny sub-0.05 jitter must hash to identical rounded key
  const keyA = computeRoundedViewportKey(-10.01, 10.02, 40.01, 50.03, 3.1);
  const keyB = computeRoundedViewportKey(-10.04, 10.01, 40.04, 50.01, 3.2);
  assert.equal(keyA, keyB);

  const listeners: Record<string, Array<() => void>> = {};
  let bounds = { west: -20, south: -10, east: 40, north: 50 };
  let zoom = 2.5;

  const mockMap = {
    loaded: () => true,
    on: (ev: string, fn: () => void) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(fn);
    },
    once: (ev: string, fn: () => void) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(fn);
    },
    off: (ev: string, fn: () => void) => {
      listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn);
    },
    getBounds: () => ({
      getWest: () => bounds.west,
      getSouth: () => bounds.south,
      getEast: () => bounds.east,
      getNorth: () => bounds.north,
    }),
    getCenter: () => ({ lng: (bounds.west + bounds.east) / 2, lat: (bounds.south + bounds.north) / 2 }),
    getZoom: () => zoom,
  };

  let fetchCalls = 0;
  let abortedCount = 0;
  const received: string[] = [];

  const detach = attachViewportWeatherSync<string>(
    mockMap as unknown as import('maplibre-gl').Map,
    {
      debounceMs: 25,
      cacheTtlMs: 60_000,
      fetcher: (vp, signal) =>
        new Promise<string>((resolve, reject) => {
          fetchCalls += 1;
          const timer = setTimeout(() => resolve(`ok:${vp.key}`), 80);
          signal.addEventListener('abort', () => {
            abortedCount += 1;
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
      onData: (d) => received.push(d),
    }
  );

  // Trigger rapid burst of moveend events — debounce should collapse them into 1 fetch
  for (let i = 0; i < 4; i++) {
    listeners['moveend']?.forEach((fn) => fn());
  }
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(fetchCalls, 1);
  assert.equal(received.length, 1);

  // Move to a new viewport, let fetch #2 start, then interrupt it while still in-flight
  bounds = { west: 50, south: 5, east: 120, north: 55 };
  zoom = 4.0;
  listeners['moveend']?.forEach((fn) => fn());
  await new Promise((r) => setTimeout(r, 40)); // debounce (25ms) elapsed; fetch #2 (80ms) is in-flight
  bounds = { west: -120, south: 15, east: -60, north: 55 };
  zoom = 4.5;
  listeners['moveend']?.forEach((fn) => fn());
  await new Promise((r) => setTimeout(r, 150));

  assert.ok(abortedCount >= 1, 'Superseded in-flight request must be aborted');
  assert.equal(fetchCalls, 3);
  assert.equal(received.length, 2);

  // Return to initial cached viewport — should serve from cache with ZERO additional fetch
  bounds = { west: -20, south: -10, east: 40, north: 50 };
  zoom = 2.5;
  listeners['moveend']?.forEach((fn) => fn());
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(fetchCalls, 3, 'Cached viewport must not fire redundant network request');
  assert.equal(received.length, 3);

  detach();
});

test('sampleGlobalWindField preserves exact bilinear interpolation on regular & irregular axes (including GLOBAL_WIND_LATS tail band)', () => {
  const lats = [...GLOBAL_WIND_LATS]; // [-55, -25, 5, 35, 62] (irregular last band: 27°)
  const lngs = [...GLOBAL_WIND_LNGS]; // [-165 .. 165] (regular step 30°)
  const samples: GlobalGridSample[] = [];

  for (const lat of lats) {
    for (const lng of lngs) {
      // Linearly varying field in both lat and lng for exact bilinear verification
      const u = 10 + 0.2 * lng + 0.1 * lat;
      const v = -5 + 0.05 * lat;
      samples.push({
        lat,
        lng,
        temperatureC: 20,
        windSpeedKmh: Math.hypot(u, v),
        windDirDeg: 270,
        u,
        v,
        rainMm: 0,
        cloudCoverPct: 20,
      });
    }
  }

  const field: GlobalAtmosphericField = {
    fetchedAt: new Date().toISOString(),
    source: 'Test Regular+Irregular Grid',
    status: 'LIVE',
    lats,
    lngs,
    samples,
  };

  // Sample in regular interior band (lat = 20 between 5 and 35; lng = 30 between 15 and 45)
  const mid = sampleGlobalWindField(field, 30, 20);
  assert.ok(mid);
  assert.ok(Math.abs(mid.u - (10 + 0.2 * 30 + 0.1 * 20)) < 1e-6);
  assert.ok(Math.abs(mid.v - (-5 + 0.05 * 20)) < 1e-6);

  // Sample in irregular top latitude band (lat = 48.5 halfway between 35 and 62; lng = -60)
  const top = sampleGlobalWindField(field, -60, 48.5);
  assert.ok(top);
  assert.ok(Math.abs(top.u - (10 + 0.2 * -60 + 0.1 * 48.5)) < 1e-6);
  assert.ok(Math.abs(top.v - (-5 + 0.05 * 48.5)) < 1e-6);

  // Equator, high southern boundary, grid boundary, and invalid NaN/Infinity coordinates
  const eq = sampleGlobalWindField(field, 0, 0);
  assert.ok(eq && Math.abs(eq.u - 10) < 1e-6 && Math.abs(eq.v - -5) < 1e-6);

  const southClamp = sampleGlobalWindField(field, -165, -80);
  assert.ok(southClamp && Math.abs(southClamp.u - (10 + 0.2 * -165 + 0.1 * -55)) < 1e-6);

  assert.equal(sampleGlobalWindField(field, Number.NaN, 10), null);
  assert.equal(sampleGlobalWindField(field, 10, Number.POSITIVE_INFINITY), null);
});

test('fetchGlobalAtmosphericField respects AbortSignal and preserves shared in-flight requests for other callers', async () => {
  const originalFetch = globalThis.fetch;
  const totalPoints = GLOBAL_WIND_LATS.length * GLOBAL_WIND_LNGS.length;
  let underlyingAbortCount = 0;
  let fetchInvocationCount = 0;

  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    fetchInvocationCount += 1;
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => {
        const list = Array.from({ length: totalPoints }, () => ({
          current: {
            temperature_2m: 22,
            wind_speed_10m: 18,
            wind_direction_10m: 270,
            rain: 0,
            cloud_cover: 15,
          },
        }));
        resolve(
          new Response(JSON.stringify(list), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }, 60);

      init?.signal?.addEventListener('abort', () => {
        underlyingAbortCount += 1;
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      });
    });
  }) as typeof fetch;

  try {
    // Scenario 1: Two callers share one in-flight request; aborting Caller A must NOT cancel Caller B
    const ctrlA = new AbortController();
    const ctrlB = new AbortController();

    const pA = fetchGlobalAtmosphericField(true, ctrlA.signal);
    const pB = fetchGlobalAtmosphericField(false, ctrlB.signal);
    ctrlA.abort();

    await assert.rejects(pA, (err: unknown) => err instanceof Error && err.name === 'AbortError');
    const resultB = await pB;
    assert.equal(resultB.status, 'LIVE');
    assert.equal(resultB.samples.length, totalPoints);
    assert.equal(underlyingAbortCount, 0, 'Shared fetch must stay alive while another subscriber awaits');
    assert.equal(fetchInvocationCount, 1, 'Both callers must share a single network request');

    // Scenario 2: Aborting the ONLY active caller must abort the underlying fetch signal
    const ctrlSolo = new AbortController();
    const pSolo = fetchGlobalAtmosphericField(true, ctrlSolo.signal);
    ctrlSolo.abort();

    await assert.rejects(pSolo, (err: unknown) => err instanceof Error && err.name === 'AbortError');
    assert.equal(underlyingAbortCount, 1, 'Underlying fetch must abort once all subscribers abort');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('switchMapProjection stops active animations, switches projection, and applies projection-specific pitch/bearing', () => {
  const calls: Array<{ method: string; args: unknown }> = [];
  const mockMap = {
    getCenter: () => ({ lng: 77.2, lat: 28.6 }),
    getZoom: () => 3.4,
    stop: () => calls.push({ method: 'stop', args: null }),
    setProjection: (spec: unknown) => calls.push({ method: 'setProjection', args: spec }),
    easeTo: (opts: unknown) => calls.push({ method: 'easeTo', args: opts }),
  };

  switchMapProjection(mockMap as unknown as import('maplibre-gl').Map, 'mercator');
  assert.deepEqual(calls, [
    { method: 'stop', args: null },
    { method: 'setProjection', args: { type: 'mercator' } },
    {
      method: 'easeTo',
      args: {
        center: [77.2, 28.6],
        zoom: 3.4,
        pitch: 0,
        bearing: 0,
        duration: 450,
        essential: true,
      },
    },
  ]);

  calls.length = 0;
  switchMapProjection(mockMap as unknown as import('maplibre-gl').Map, 'globe');
  assert.deepEqual(calls[2], {
    method: 'easeTo',
    args: {
      center: [77.2, 28.6],
      zoom: 3.4,
      pitch: 12,
      bearing: -6,
      duration: 450,
      essential: true,
    },
  });
});

test('syncGlobalRadarLayer creates source/layer once, updates tiles via setTiles(), and toggles visibility without recreating', () => {
  let addSourceCalls = 0;
  let addLayerCalls = 0;
  let removeSourceCalls = 0;
  let removeLayerCalls = 0;
  let setTilesCalls = 0;
  const layoutProps: Array<{ id: string; prop: string; value: unknown }> = [];
  const paintProps: Array<{ id: string; prop: string; value: unknown }> = [];
  const sources = new Map<string, { setTiles: (tiles: string[]) => void }>();
  const layers = new Set<string>(['mausam-anchor-halo']);

  const mockMap = {
    getSource: (id: string) => sources.get(id),
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    addSource: (id: string) => {
      addSourceCalls += 1;
      sources.set(id, {
        setTiles: () => {
          setTilesCalls += 1;
        },
      });
    },
    addLayer: (spec: { id: string }) => {
      addLayerCalls += 1;
      layers.add(spec.id);
    },
    removeSource: (id: string) => {
      removeSourceCalls += 1;
      sources.delete(id);
    },
    removeLayer: (id: string) => {
      removeLayerCalls += 1;
      layers.delete(id);
    },
    setLayoutProperty: (id: string, prop: string, value: unknown) => {
      layoutProps.push({ id, prop, value });
    },
    setPaintProperty: (id: string, prop: string, value: unknown) => {
      paintProps.push({ id, prop, value });
    },
  };

  // Frame 1: creates source and layer once
  let applied = syncGlobalRadarLayer(mockMap as unknown as import('maplibre-gl').Map, {
    visible: true,
    tileUrl: 'https://tilecache.rainviewer.com/frame1/{z}/{x}/{y}.png',
    opacity: 0.72,
    lastAppliedTileUrl: null,
    beforeLayerId: 'mausam-anchor-halo',
  });
  assert.equal(addSourceCalls, 1);
  assert.equal(addLayerCalls, 1);
  assert.equal(setTilesCalls, 0);

  // Same frame URL with new opacity: must NOT call setTiles or recreate source/layer
  applied = syncGlobalRadarLayer(mockMap as unknown as import('maplibre-gl').Map, {
    visible: true,
    tileUrl: 'https://tilecache.rainviewer.com/frame1/{z}/{x}/{y}.png',
    opacity: 0.56,
    lastAppliedTileUrl: applied,
    beforeLayerId: 'mausam-anchor-halo',
  });
  assert.equal(setTilesCalls, 0);
  assert.equal(addSourceCalls, 1);
  assert.equal(addLayerCalls, 1);

  // Frame 2: updates tile URL in-place via setTiles() without removing source/layer
  applied = syncGlobalRadarLayer(mockMap as unknown as import('maplibre-gl').Map, {
    visible: true,
    tileUrl: 'https://tilecache.rainviewer.com/frame2/{z}/{x}/{y}.png',
    opacity: 0.72,
    lastAppliedTileUrl: applied,
    beforeLayerId: 'mausam-anchor-halo',
  });
  assert.equal(setTilesCalls, 1);
  assert.equal(removeSourceCalls, 0);
  assert.equal(removeLayerCalls, 0);

  // Hiding radar sets visibility='none' without destroying source/layer
  syncGlobalRadarLayer(mockMap as unknown as import('maplibre-gl').Map, {
    visible: false,
    tileUrl: 'https://tilecache.rainviewer.com/frame2/{z}/{x}/{y}.png',
    opacity: 0.72,
    lastAppliedTileUrl: applied,
    beforeLayerId: 'mausam-anchor-halo',
  });
  assert.equal(removeSourceCalls, 0);
  assert.equal(removeLayerCalls, 0);
  assert.equal(sources.has(MAUSAM_RADAR_SOURCE_ID), true);
  assert.equal(layers.has(MAUSAM_RADAR_LAYER_ID), true);
  assert.deepEqual(layoutProps[layoutProps.length - 1], {
    id: MAUSAM_RADAR_LAYER_ID,
    prop: 'visibility',
    value: 'none',
  });
  assert.ok(paintProps.some((p) => p.prop === 'raster-opacity' && p.value === 0.56));
});

test('CycloneLiveDataService targets /api/cyclone?mode=bundle, enforces 5-minute failure cooldown, logs warning once, and never fabricates NO STORM WARNING', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const requestedUrls: string[] = [];
  let warnCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requestedUrls.push(String(input));
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;

  console.warn = (...args: unknown[]) => {
    const first = String(args[0] ?? '');
    if (first.includes('Cyclone live feed unavailable')) {
      warnCalls += 1;
    }
  };

  const svc = CycloneLiveDataService.getInstance() as unknown as {
    fetchCycloneData: (forceRefresh?: boolean) => Promise<import('../src/types/cyclone').CyclonePayload>;
    fetchMarineWarning: () => Promise<import('../src/services/CycloneLiveDataService').MarineWarningInfo>;
    fetchLatestBulletin: () => Promise<{ headline: string }>;
    getSystemStatus: () => import('../src/services/CycloneLiveDataService').SystemStatusSummary;
    getCachedPayload: () => import('../src/types/cyclone').CyclonePayload | null;
    cachedPayload: import('../src/types/cyclone').CyclonePayload | null;
    lastFetchTime: number;
    lastFailureTime: number;
    cooldownUntil: number;
    lastWarningTime: number;
  };

  try {
    svc.cachedPayload = null;
    svc.lastFetchTime = 0;
    svc.lastFailureTime = 0;
    svc.cooldownUntil = 0;
    svc.lastWarningTime = 0;

    const first = await svc.fetchCycloneData(false);
    const second = await svc.fetchCycloneData(false);
    const marine = await svc.fetchMarineWarning();
    const bulletin = await svc.fetchLatestBulletin();
    const status = svc.getSystemStatus();

    assert.equal(requestedUrls.length, 1, 'Second call inside 5-minute failure cooldown must not hit the network');
    assert.equal(requestedUrls[0], '/api/cyclone?mode=bundle');
    assert.equal(warnCalls, 1, `Expected exactly 1 warning per cooldown window, saw ${warnCalls}`);
    assert.deepEqual(first.systems, []);
    assert.equal(first.activeCount, 0);
    assert.equal(first.dataStatus, 'UNAVAILABLE');
    assert.equal(second.dataStatus, 'UNAVAILABLE');
    assert.equal(svc.getCachedPayload(), null, 'Error fallback payload must not pollute verified cache');
    assert.equal(marine.status, 'DATA_UNAVAILABLE', 'Unverified feed must never report NO_STORM_WARNING');
    assert.doesNotMatch(bulletin.headline, /NO STORM WARNING/i);
    assert.equal(status.statusBadge, 'UNAVAILABLE');
  } finally {
    svc.lastFailureTime = 0;
    svc.cooldownUntil = 0;
    svc.lastWarningTime = 0;
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('Zoom configuration aligns with OpenFreeMap native maxzoom 14 and camera overzoom 18', () => {
  assert.equal(OPENFREEMAP_VECTOR_SOURCE_MAX_ZOOM, 14);
  assert.equal(GLOBAL_MAP_CAMERA_MAX_ZOOM, 18);
  assert.equal(GLOBAL_MAP_CONFIG.maxZoom, 18);
});

test('installGlobalGeographicLabels reuses existing vector source, installs 11 progressive layers idempotently, and skips raster fallback', () => {
  const addedLayers: Array<{ spec: Record<string, unknown>; beforeId?: string }> = [];
  const layerIds = new Set<string>(['place_city', 'mausam-anchor-halo']);
  const fontUpdates: Array<{ id: string; value: unknown }> = [];

  const buildMockVectorMap = (hasContinentLayer = false) => {
    const existingLayers: Array<Record<string, unknown>> = [
      { id: 'place_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place' },
      { id: 'mausam-anchor-halo', type: 'circle', source: 'mausam-global-anchors' },
    ];
    if (hasContinentLayer) {
      existingLayers.push({
        id: 'label_continent',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
      });
    }

    return {
      isStyleLoaded: () => true,
      getStyle: () => ({
        sources: {
          openmaptiles: { type: 'vector' },
          'mausam-global-anchors': { type: 'geojson' },
        },
        layers: [
          ...existingLayers,
          ...addedLayers.map((entry) => entry.spec),
        ],
      }),
      getSource: (id: string) => (id === 'openmaptiles' ? { type: 'vector' } : undefined),
      getLayer: (id: string) => (layerIds.has(id) ? { id } : undefined),
      addLayer: (spec: Record<string, unknown>, beforeId?: string) => {
        addedLayers.push({ spec, beforeId });
        layerIds.add(String(spec.id));
      },
      setLayoutProperty: (id: string, prop: string, value: unknown) => {
        if (prop === 'text-font') fontUpdates.push({ id, value });
      },
    } as unknown as import('maplibre-gl').Map;
  };

  const vectorMap = buildMockVectorMap(false);
  assert.equal(detectVectorSourceId(vectorMap), 'openmaptiles');
  assert.equal(installGlobalPlaceLabels, installGlobalGeographicLabels);

  const firstRun = installGlobalGeographicLabels(vectorMap);
  assert.equal(firstRun.sourceId, 'openmaptiles');
  assert.equal(firstRun.installedLayers.length, GLOBAL_GEOGRAPHIC_LAYER_IDS.length);
  for (const entry of addedLayers) {
    assert.equal(entry.spec.source, 'openmaptiles', 'Every layer must reuse existing vector source');
    assert.equal(entry.beforeId, 'mausam-anchor-halo', 'Geographic labels must sit below MAUSAM anchor beacon');
    const layout = entry.spec.layout as Record<string, unknown>;
    assert.deepEqual(layout['text-font'], MAUSAM_MAP_FONT, 'Every symbol layer must use Noto Sans Regular');
  }

  // Second invocation must be strictly idempotent (zero duplicate layers)
  const secondRun = installGlobalGeographicLabels(vectorMap);
  assert.equal(secondRun.installedLayers.length, 0);

  // Raster-only fallback style must be skipped cleanly without errors
  const rasterOnlyMap = {
    isStyleLoaded: () => true,
    getStyle: () => ({
      sources: { 'osm-raster': { type: 'raster' } },
      layers: [{ id: 'osm-tiles', type: 'raster', source: 'osm-raster' }],
    }),
    getSource: () => undefined,
    getLayer: () => undefined,
  } as unknown as import('maplibre-gl').Map;
  assert.equal(detectVectorSourceId(rasterOnlyMap), null);
  const rasterResult = installGlobalGeographicLabels(rasterOnlyMap);
  assert.equal(rasterResult.sourceId, null);
  assert.equal(rasterResult.skippedReason, 'no-vector-source');
  assert.equal(rasterResult.installedLayers.length, 0);
});

test('extractClickedFeatureInfo prioritizes airport/POI/peak over roads/water and formats real OpenMapTiles attributes', () => {
  const result = extractClickedFeatureInfo([
    {
      sourceLayer: 'waterway',
      layer: { id: 'mausam-geo-waterway-labels' } as unknown as import('maplibre-gl').MapGeoJSONFeature['layer'],
      properties: { name: 'River Thames', class: 'river' },
    },
    {
      sourceLayer: 'aerodrome_label',
      layer: { id: 'mausam-geo-aerodrome-labels' } as unknown as import('maplibre-gl').MapGeoJSONFeature['layer'],
      properties: { 'name:en': 'London Heathrow Airport', class: 'international', iata: 'LHR' },
    },
    {
      sourceLayer: 'place',
      layer: { id: 'place_city' } as unknown as import('maplibre-gl').MapGeoJSONFeature['layer'],
      properties: { name: 'London', class: 'city' },
    },
  ]);

  assert.ok(result);
  assert.equal(result.name, 'London Heathrow Airport');
  assert.equal(result.category, 'International Airport');
  assert.equal(result.iata, 'LHR');
  assert.equal(result.sourceLayer, 'aerodrome_label');

  const peak = extractClickedFeatureInfo([
    {
      sourceLayer: 'mountain_peak',
      layer: { id: 'mausam-geo-peak-labels' } as unknown as import('maplibre-gl').MapGeoJSONFeature['layer'],
      properties: { 'name:en': 'Mount Fuji', class: 'volcano', ele: 3776.2 },
    },
  ]);
  assert.ok(peak);
  assert.equal(peak.name, 'Mount Fuji');
  assert.equal(peak.category, 'Volcano');
  assert.equal(peak.elevationM, 3776);
});

test('reverseGeocodeMapLocation validates coordinates, caches quantized lookups, and guards against HTML fallback responses', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  clearReverseGeocodeCache();

  // Out-of-range coordinates must return null without network calls
  assert.equal(await reverseGeocodeMapLocation(95, 10), null);
  assert.equal(await reverseGeocodeMapLocation(10, -210), null);
  assert.equal(fetchCount, 0);

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetchCount += 1;
    const url = String(input);
    if (url.startsWith('/api/geocode/reverse')) {
      return new Response(
        JSON.stringify({
          displayName: 'Koraput, Odisha, India',
          placeName: 'Koraput',
          locality: 'Koraput',
          district: 'Koraput',
          state: 'Odisha',
          country: 'India',
          countryCode: 'IN',
          category: 'Town',
          latitude: 18.81,
          longitude: 82.71,
          dataAvailability: 'EXACT',
          attribution: 'OpenStreetMap contributors via Photon',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected URL ${url}`);
  }) as typeof fetch;

  try {
    const first = await reverseGeocodeMapLocation(18.8101, 82.7102);
    const second = await reverseGeocodeMapLocation(18.8102, 82.7103); // Same 0.001 quantized cell
    assert.ok(first);
    assert.equal(first.displayName, 'Koraput, Odisha, India');
    assert.equal(first.district, 'Koraput');
    assert.equal(first.state, 'Odisha');
    assert.equal(first.country, 'India');
    assert.equal(second?.displayName, first.displayName);
    assert.equal(fetchCount, 1, 'Quantized nearby repeat lookup must hit cache');
  } finally {
    clearReverseGeocodeCache();
    globalThis.fetch = originalFetch;
  }
});

test('CycloneLiveDataService keeps 15s abort safeguard, retains request ID in warnings, and does not claim upstream outage without JSON', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const originalSetTimeout = globalThis.setTimeout;
  const capturedWarnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    capturedWarnings.push(args.map(String).join(' '));
  };

  try {
    const svc = Object.create(CycloneLiveDataService.prototype) as any;
    svc.cachedPayload = null;
    svc.lastFetchTime = 0;
    svc.CACHE_TTL_MS = 5 * 60 * 1000;
    svc.FAILURE_COOLDOWN_MS = 5 * 60 * 1000;
    svc.MAX_BACKOFF_MS = 15 * 60 * 1000;
    svc.REQUEST_TIMEOUT_MS = 15000;
    svc.inFlightPromise = null;
    svc.abortController = null;
    svc.cancelReason = 'none';
    svc.lastFailureTime = 0;
    svc.cooldownUntil = 0;
    svc.lastFailureState = 'UNAVAILABLE';
    svc.lastFailureMessage = '';
    svc.lastWarningTime = 0;
    svc.lastResponseDiagnostics = { requestId: null, serverTiming: null };
    svc.listeners = new Set();

    // (7) Verify client schedules a 15,000ms abort timer and aborts if API never responds
    let scheduledMs: number | null = null;
    let sentRequestId = '';
    globalThis.setTimeout = ((fn: (...args: any[]) => void, ms?: number, ...args: any[]) => {
      if (ms === 15000) {
        scheduledMs = ms;
        return originalSetTimeout(() => fn(...args), 25);
      }
      return originalSetTimeout(() => fn(...args), ms);
    }) as typeof setTimeout;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const hdrs = (init?.headers || {}) as Record<string, string>;
      sentRequestId = hdrs['X-MAUSAM-Request-ID'] || '';
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as typeof fetch;

    const payload = await svc.fetchCycloneData(true);
    assert.equal(scheduledMs, 15000, 'Client must keep REQUEST_TIMEOUT_MS at 15000');
    assert.ok(sentRequestId.length > 0, 'Client must attach X-MAUSAM-Request-ID');
    assert.equal(payload.dataStatus, 'UNAVAILABLE');

    // (8) Error message & warning log retain request ID and do NOT claim upstream provider outage when no JSON arrived
    assert.match(
      svc.lastFailureMessage,
      /did not respond within 15 seconds.*request id/i
    );
    assert.doesNotMatch(svc.lastFailureMessage, /upstream provider outage/i);
    assert.ok(
      capturedWarnings.some((w) => w.includes(`requestId=${sentRequestId}`)),
      'Warning log must include matching requestId'
    );
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});
