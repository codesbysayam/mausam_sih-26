import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Map as MapLibreMap } from 'maplibre-gl';

import {
  ensureMapLayer,
  ensureMapSource,
  isMapRemoved,
  isMapStyleReady,
  waitForMapStyle,
  withReadyMapStyle,
} from '../src/components/map/mapStyleLifecycle';
import {
  ensureLocalPlacesLayer,
  updateLocalPlacesSource,
} from '../src/utils/mapLocalLabels';
import { createMapLibreRadarCrossfadeController } from '../src/utils/radarCrossfadeController';
import {
  MAP_SOURCE_CONTRACTS,
  getMapSourceContract,
  isZoomOverNativeMax,
} from '../src/services/map/mapSourceContracts';
import {
  classifyMapError,
  clearMapDiagnostics,
  formatMapErrorMessage,
  getRecentMapDiagnostics,
  isRetryableMapError,
  recordMapDiagnostic,
  redactDiagnosticUrl,
} from '../src/services/map/mapErrorClassifier';
import {
  RAINVIEWER_MAX_NATIVE_ZOOM,
  buildRainViewerTileUrl,
  isAllowedRainViewerHost,
  validateRainViewerMetadata,
} from '../src/services/radarService';

interface MockMapHarness {
  map: MapLibreMap;
  emit: (event: string) => void;
  setStyleLoaded: (ready: boolean) => void;
  setRemoved: (removed: boolean) => void;
  addSourceCalls: string[];
  addLayerCalls: string[];
  getSources: () => Set<string>;
}

function createMockMapHarness(initialLoaded = false): MockMapHarness {
  let styleLoaded = initialLoaded;
  let removed = false;
  const listeners = new Map<string, Set<() => void>>();
  const sources = new Set<string>();
  const layers = new Set<string>();
  const addSourceCalls: string[] = [];
  const addLayerCalls: string[] = [];

  const mock = {
    isStyleLoaded: () => styleLoaded,
    isRemoved: () => removed,
    on: (ev: string, fn: () => void) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(fn);
    },
    off: (ev: string, fn: () => void) => {
      listeners.get(ev)?.delete(fn);
    },
    getSource: (id: string) => (sources.has(id) ? { id, setData: () => undefined, setTiles: () => undefined } : undefined),
    addSource: (id: string) => {
      if (!styleLoaded) {
        throw new Error('Style is not done loading.');
      }
      addSourceCalls.push(id);
      sources.add(id);
    },
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    addLayer: (layer: { id: string }) => {
      if (!styleLoaded) {
        throw new Error('Style is not done loading.');
      }
      addLayerCalls.push(layer.id);
      layers.add(layer.id);
    },
    setLayoutProperty: () => {
      if (!styleLoaded) throw new Error('Style is not done loading.');
    },
    setPaintProperty: () => {
      if (!styleLoaded) throw new Error('Style is not done loading.');
    },
    getStyle: () => ({ layers: [] }),
  };

  return {
    map: mock as unknown as MapLibreMap,
    emit: (ev: string) => {
      for (const fn of Array.from(listeners.get(ev) || [])) {
        fn();
      }
    },
    setStyleLoaded: (ready: boolean) => {
      styleLoaded = ready;
    },
    setRemoved: (val: boolean) => {
      removed = val;
    },
    addSourceCalls,
    addLayerCalls,
    getSources: () => sources,
  };
}

test('mapStyleLifecycle blocks mutations before style.load and resolves cleanly on delayed load', async () => {
  const harness = createMockMapHarness(false);
  assert.equal(isMapStyleReady(harness.map), false);
  assert.equal(isMapRemoved(harness.map), false);

  // Calling ensureMapSource/Layer before load must be a safe no-op (never throws)
  assert.equal(
    ensureMapSource(harness.map, 'test-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }),
    false
  );
  assert.equal(
    ensureMapLayer(harness.map, { id: 'test-layer', type: 'circle', source: 'test-src' }),
    false
  );
  assert.equal(harness.addSourceCalls.length, 0);

  // Delayed style.load
  const waitPromise = waitForMapStyle(harness.map, 500);
  // Tile error must NOT prematurely abort waitForMapStyle
  harness.emit('error');
  setTimeout(() => {
    harness.setStyleLoaded(true);
    harness.emit('style.load');
  }, 15);

  const ready = await waitPromise;
  assert.equal(ready, true);
  assert.equal(
    ensureMapSource(harness.map, 'test-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }),
    true
  );
  // Second call is idempotent
  assert.equal(
    ensureMapSource(harness.map, 'test-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }),
    false
  );
  assert.equal(harness.addSourceCalls.length, 1);

  assert.equal(
    ensureMapLayer(harness.map, { id: 'test-layer', type: 'circle', source: 'test-src' }),
    true
  );
  assert.equal(
    ensureMapLayer(harness.map, { id: 'test-layer', type: 'circle', source: 'test-src' }),
    false
  );
  assert.equal(harness.addLayerCalls.length, 1);
});

test('mapStyleLifecycle returns false on unmount/remove, timeout, or superseded style generation', async () => {
  const removedHarness = createMockMapHarness(false);
  const removeWait = waitForMapStyle(removedHarness.map, 500);
  removedHarness.setRemoved(true);
  removedHarness.emit('remove');
  assert.equal(await removeWait, false);

  const timeoutHarness = createMockMapHarness(false);
  assert.equal(await waitForMapStyle(timeoutHarness.map, 20), false);

  // Rapid style switch: stale generation callback must NOT run
  const switchHarness = createMockMapHarness(false);
  let activeGeneration = 1;
  let mutated = false;
  const staleTask = withReadyMapStyle(
    switchHarness.map,
    () => {
      mutated = true;
    },
    { timeoutMs: 500, isCurrent: () => activeGeneration === 1 }
  );
  activeGeneration = 2;
  switchHarness.setStyleLoaded(true);
  switchHarness.emit('style.load');
  assert.equal(await staleTask, false);
  assert.equal(mutated, false);
});

test('ensureLocalPlacesLayer, updateLocalPlacesSource, and RadarCrossfadeController are safe before style.load', () => {
  const harness = createMockMapHarness(false);

  // Simulate resize/moveend firing before style.load
  assert.equal(ensureLocalPlacesLayer(harness.map), false);
  updateLocalPlacesSource(harness.map, { type: 'FeatureCollection', features: [] });
  assert.equal(harness.addSourceCalls.length, 0);

  const crossfade = createMapLibreRadarCrossfadeController(harness.map);
  crossfade.syncFrame({
    visible: true,
    tileUrl: 'https://tilecache.rainviewer.com/v2/radar/1700000000/256/{z}/{x}/{y}/2/1_1.png',
    frameTimestamp: 1700000000,
    opacity: 0.7,
    reducedMotion: true,
  });
  assert.equal(harness.addSourceCalls.length, 0);

  // Once loaded, local places layer installs cleanly
  harness.setStyleLoaded(true);
  assert.equal(ensureLocalPlacesLayer(harness.map), true);
  assert.ok(harness.getSources().has('mausam-local-places-src'));
});

test('mapErrorClassifier covers all categories honestly and redacts secrets in diagnostics', () => {
  clearMapDiagnostics();

  assert.equal(classifyMapError(401, 'Unauthorized'), 'authentication');
  assert.equal(classifyMapError(403, 'Forbidden'), 'forbidden');
  assert.equal(
    classifyMapError({ status: 404, url: 'https://tiles.openfreemap.org/fonts/Noto Sans Regular/0-255.pbf' }),
    'glyph'
  );
  assert.equal(
    classifyMapError({ status: 404, url: 'https://tilecache.rainviewer.com/v2/radar/1/256/5/1/1/2/1_1.png', sourceType: 'raster' }),
    'coverage'
  );
  assert.equal(classifyMapError(200, 'Zoom level not supported'), 'unsupported-zoom');
  assert.equal(classifyMapError(429, 'Too many requests'), 'rate-limit');
  assert.equal(classifyMapError(502, 'Bad gateway'), 'provider');
  assert.equal(classifyMapError(undefined, 'Request timeout'), 'network');
  assert.equal(classifyMapError(200, 'SyntaxError: Unexpected token < in JSON'), 'malformed-response');
  assert.equal(classifyMapError(503, 'Provider not configured'), 'configuration');

  // Never falsely emit "API key required" for non-auth errors
  for (const cat of [
    'unsupported-zoom',
    'coverage',
    'glyph',
    'style',
    'configuration',
    'malformed-response',
    'network',
    'forbidden',
    'missing-resource',
    'rate-limit',
    'provider',
  ] as const) {
    assert.doesNotMatch(formatMapErrorMessage(cat, 'Radar').toLowerCase(), /api key required/);
  }

  assert.equal(isRetryableMapError('network'), true);
  assert.equal(isRetryableMapError('rate-limit'), true);
  assert.equal(isRetryableMapError('provider'), true);
  assert.equal(isRetryableMapError('unsupported-zoom'), false);
  assert.equal(isRetryableMapError('configuration'), false);
  assert.equal(isRetryableMapError('malformed-response'), false);

  const redacted = redactDiagnosticUrl('https://maps.googleapis.com/maps/api/geocode/json?latlng=22,88&key=SECRET123&token=ABC');
  assert.ok(redacted?.includes('key=[REDACTED]'));
  assert.ok(redacted?.includes('token=[REDACTED]'));
  assert.ok(!redacted?.includes('SECRET123'));

  const first = recordMapDiagnostic({
    sourceId: 'mausam-global-radar-src-a',
    url: 'https://tilecache.rainviewer.com/tile.png?token=TOPSECRET',
    status: 404,
    category: 'coverage',
    message: 'Tile missing',
  });
  const duplicate = recordMapDiagnostic({
    sourceId: 'mausam-global-radar-src-a',
    url: 'https://tilecache.rainviewer.com/tile.png?token=TOPSECRET',
    status: 404,
    category: 'coverage',
    message: 'Tile missing',
  });
  assert.ok(first !== null);
  assert.equal(duplicate, null);
  assert.equal(getRecentMapDiagnostics().length, 1);
  assert.ok(!getRecentMapDiagnostics()[0].url?.includes('TOPSECRET'));
  clearMapDiagnostics();
});

test('MAP_SOURCE_CONTRACTS enforces native zoom bounds and keyless core sources', () => {
  const ids = Object.keys(MAP_SOURCE_CONTRACTS);
  assert.ok(ids.length >= 8);

  for (const id of ids) {
    const contract = getMapSourceContract(id);
    assert.ok(contract, `Missing contract for ${id}`);
    assert.ok(contract.minzoom <= contract.maxzoom, `${id} minzoom exceeds maxzoom`);
    if (contract.maxzoom < contract.cameraMaxZoom) {
      assert.equal(contract.overzoomSupported, true, `${id} must support overzoom when maxzoom < cameraMaxZoom`);
    }
    assert.equal(contract.requiresCredential, false, `Core source ${id} must remain keyless`);
    if (contract.type === 'raster') {
      assert.ok(typeof contract.tileSize === 'number' && contract.tileSize >= 256);
    }
  }

  assert.equal(getMapSourceContract('mausam-global-radar-src-a')?.maxzoom, RAINVIEWER_MAX_NATIVE_ZOOM);
  assert.equal(isZoomOverNativeMax('mausam-global-radar-src-a', RAINVIEWER_MAX_NATIVE_ZOOM + 1), true);
  assert.equal(isZoomOverNativeMax('mausam-global-radar-src-a', RAINVIEWER_MAX_NATIVE_ZOOM), false);
});

test('RainViewer validator and URL builder enforce HTTPS allowlist and keep past/nowcast distinct', () => {
  assert.equal(isAllowedRainViewerHost('https://tilecache.rainviewer.com'), true);
  assert.equal(isAllowedRainViewerHost('https://rainviewer.com'), true);
  assert.equal(isAllowedRainViewerHost('http://tilecache.rainviewer.com'), false);
  assert.equal(isAllowedRainViewerHost('https://evil.example.com'), false);
  assert.equal(isAllowedRainViewerHost('https://rainviewer.com.evil.com'), false);
  assert.equal(isAllowedRainViewerHost('https://user:pass@tilecache.rainviewer.com'), false);

  assert.equal(
    buildRainViewerTileUrl('https://tilecache.rainviewer.com', '/v2/radar/1700000000'),
    'https://tilecache.rainviewer.com/v2/radar/1700000000/256/{z}/{x}/{y}/2/1_1.png'
  );
  assert.equal(buildRainViewerTileUrl('https://evil.example.com', '/v2/radar/1700000000'), null);
  assert.equal(buildRainViewerTileUrl('https://tilecache.rainviewer.com', '/v2/../etc/passwd'), null);

  const nowMs = 1_700_000_600_000;
  const valid = validateRainViewerMetadata(
    {
      version: '2.0',
      host: 'https://tilecache.rainviewer.com',
      radar: {
        past: [
          { time: 1_700_000_300, path: '/v2/radar/1700000300' },
          { time: 1_700_000_000, path: '/v2/radar/1700000000' },
        ],
        nowcast: [{ time: 1_700_001_200, path: '/v2/radar/nowcast_1700001200' }],
      },
    },
    nowMs
  );
  assert.ok(valid);
  assert.equal(valid.maxNativeZoom, RAINVIEWER_MAX_NATIVE_ZOOM);
  assert.equal(valid.stale, false);
  // Sorted chronologically & past vs nowcast kept distinct
  assert.deepEqual(
    valid.past.map((f) => f.time),
    [1_700_000_000, 1_700_000_300]
  );
  assert.deepEqual(
    valid.nowcast.map((f) => f.time),
    [1_700_001_200]
  );

  // Stale detection (> 120m old)
  const stale = validateRainViewerMetadata(
    {
      host: 'https://tilecache.rainviewer.com',
      radar: { past: [{ time: 1_700_000_000, path: '/v2/radar/1700000000' }], nowcast: [] },
    },
    1_700_000_000_000 + 180 * 60 * 1000
  );
  assert.equal(stale?.stale, true);

  // Rejects untrusted host, empty past, invalid timestamp, invalid path
  assert.equal(
    validateRainViewerMetadata({
      host: 'https://attacker.example.com',
      radar: { past: [{ time: 1_700_000_000, path: '/v2/radar/1700000000' }] },
    }),
    null
  );
  assert.equal(
    validateRainViewerMetadata({
      host: 'https://tilecache.rainviewer.com',
      radar: { past: [], nowcast: [{ time: 1_700_001_200, path: '/v2/radar/n1' }] },
    }),
    null
  );
  assert.equal(
    validateRainViewerMetadata({
      host: 'https://tilecache.rainviewer.com',
      radar: { past: [{ time: Number.NaN, path: '/v2/radar/bad' }] },
    }),
    null
  );
  assert.equal(
    validateRainViewerMetadata({
      host: 'https://tilecache.rainviewer.com',
      radar: { past: [{ time: 1_700_000_000, path: 'no-leading-slash' }] },
    }),
    null
  );
});

test('vercel.json rewrites /api/proxy/rainviewer to /api/radar?mode=metadata before SPA catch-all', () => {
  const raw = fs.readFileSync(path.resolve('vercel.json'), 'utf8');
  const config = JSON.parse(raw) as { rewrites: Array<{ source: string; destination: string }> };
  const rainviewerIdx = config.rewrites.findIndex((r) => r.source === '/api/proxy/rainviewer');
  const spaIdx = config.rewrites.findIndex((r) => r.destination === '/index.html');

  assert.ok(rainviewerIdx >= 0, 'Missing /api/proxy/rainviewer rewrite');
  assert.equal(config.rewrites[rainviewerIdx].destination, '/api/radar?mode=metadata');
  assert.ok(spaIdx > rainviewerIdx, 'SPA catch-all must appear after /api/proxy/rainviewer rewrite');
});

test('isMapStyleReady and waitForMapStyle use MapLibre internal style._loaded so pending tiles never block style.load', async () => {
  const listeners = new Map<string, Set<() => void>>();
  const mapLike = {
    style: { _loaded: false },
    // Simulate MapLibre v6 returning false while vector tiles or sprites are still fetching
    isStyleLoaded: () => false,
    on: (ev: string, fn: () => void) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(fn);
    },
    off: (ev: string, fn: () => void) => {
      listeners.get(ev)?.delete(fn);
    },
  } as unknown as MapLibreMap;

  // Before style parses, must be false (prevents "Style is not done loading.")
  assert.equal(isMapStyleReady(mapLike), false);

  const waitPromise = waitForMapStyle(mapLike, 500);
  setTimeout(() => {
    (mapLike as unknown as { style: { _loaded: boolean } }).style._loaded = true;
    for (const fn of Array.from(listeners.get('style.load') || [])) fn();
  }, 15);

  const resolved = await waitPromise;
  assert.equal(resolved, true);
  assert.equal(isMapStyleReady(mapLike), true);
});

test('GlobalWorldMap wraps overlays in withReadyMapStyle with generation counter, enforces 15s timeout, recreates on Retry, and exposes Flat Map fallback', () => {
  const mapSrc = fs.readFileSync(path.resolve('src/components/map/GlobalWorldMap.tsx'), 'utf8');
  const workspaceSrc = fs.readFileSync(path.resolve('src/components/experience/ExploreWorkspace.tsx'), 'utf8');

  assert.ok(mapSrc.includes('STYLE_LOAD_TIMEOUT_MS = 15_000'));
  assert.ok(mapSrc.includes('withReadyMapStyle('));
  assert.ok(mapSrc.includes('ensureMapSource('));
  assert.ok(mapSrc.includes('ensureMapLayer('));
  assert.ok(mapSrc.includes('styleGenerationRef.current === generation'));
  assert.ok(mapSrc.includes('advanceStyleFallback'));
  assert.ok(mapSrc.includes("map.on('style.load', handleStyleLoad)"));
  assert.ok(mapSrc.includes("map.on('load', handleMapLoad)"));
  assert.ok(mapSrc.includes("map.on('idle', handleIdle)"));
  assert.ok(mapSrc.includes("map.off('idle', handleIdle)"));
  assert.ok(mapSrc.includes('queueMicrotask('));
  assert.ok(mapSrc.includes('webglcontextlost'));
  assert.ok(mapSrc.includes('handleSwitchToFlatMap'));
  assert.ok(mapSrc.includes('onRetryInstance'));

  // Loader must clear before optional overlays attach
  const clearLoaderIdx = mapSrc.indexOf('setIsStyleLoading(false);\n      setMapError(null);');
  const attachOverlayIdx = mapSrc.indexOf('attachMausamOverlayLayers(map, activeGen);');
  assert.ok(clearLoaderIdx > 0 && attachOverlayIdx > clearLoaderIdx, 'Basemap loader must dismiss before attaching optional overlays');

  // ExploreWorkspace must recreate GlobalWorldMap instance on Retry
  assert.ok(workspaceSrc.includes('onRetryInstance={() => setMapInstanceKey((k) => k + 1)}'));
});

