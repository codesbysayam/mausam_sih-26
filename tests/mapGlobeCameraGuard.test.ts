import assert from 'node:assert/strict';
import test from 'node:test';
import type { Map as MapLibreMap } from 'maplibre-gl';
import {
  focusMapCoordinate,
  installGlobeEaseGuard,
  isGlobeProjectionActive,
  safeEaseTo,
} from '../src/utils/mapGlobeCameraGuard';

function createMockMap(projectionType: 'globe' | 'mercator' | undefined, throwOnGetProjection = false) {
  const easeCalls: Array<{ options: Record<string, unknown>; eventData?: unknown }> = [];
  const flyCalls: Array<Record<string, unknown>> = [];

  const mock = {
    getProjection() {
      if (throwOnGetProjection) {
        throw new Error('Style not loaded');
      }
      return projectionType ? { type: projectionType } : undefined;
    },
    easeTo(options: Record<string, unknown>, eventData?: unknown) {
      easeCalls.push({ options, eventData });
      return mock;
    },
    flyTo(options: Record<string, unknown>) {
      flyCalls.push(options);
      return mock;
    },
  };

  return {
    map: mock as unknown as MapLibreMap,
    easeCalls,
    flyCalls,
  };
}

test('isGlobeProjectionActive detects globe, mercator, style fallback, and throwing maps safely', () => {
  assert.equal(isGlobeProjectionActive(createMockMap('globe').map), true);
  assert.equal(isGlobeProjectionActive(createMockMap('mercator').map), false);
  assert.equal(isGlobeProjectionActive(createMockMap(undefined).map), false);
  assert.equal(isGlobeProjectionActive(createMockMap('globe', true).map), false);

  const styleFallbackMap = {
    getProjection: () => undefined,
    getStyle: () => ({ projection: { type: 'globe' } }),
  } as unknown as MapLibreMap;
  assert.equal(isGlobeProjectionActive(styleFallbackMap), true);
});

test('safeEaseTo strips around in globe mode and preserves it in mercator mode', () => {
  const globe = createMockMap('globe');
  const inputGlobe = { center: [88.3, 22.7] as [number, number], zoom: 6, around: [88.3, 22.7] as [number, number], duration: 300 };
  safeEaseTo(globe.map, inputGlobe, { source: 'test' });
  assert.equal(globe.easeCalls.length, 1);
  assert.equal('around' in globe.easeCalls[0].options, false);
  assert.deepEqual(globe.easeCalls[0].options.center, [88.3, 22.7]);
  assert.equal(globe.easeCalls[0].options.zoom, 6);
  assert.deepEqual(globe.easeCalls[0].eventData, { source: 'test' });
  // Ensure caller object is not mutated
  assert.equal('around' in inputGlobe, true);

  const mercator = createMockMap('mercator');
  safeEaseTo(mercator.map, {
    center: [88.3, 22.7],
    zoom: 6,
    around: [88.3, 22.7],
  });
  assert.equal(mercator.easeCalls.length, 1);
  assert.deepEqual(mercator.easeCalls[0].options.around, [88.3, 22.7]);
});

test('installGlobeEaseGuard intercepts direct map.easeTo calls idempotently', () => {
  const globe = createMockMap('globe');
  installGlobeEaseGuard(globe.map);
  // Installing twice must be a no-op and not double-wrap
  installGlobeEaseGuard(globe.map);

  (globe.map.easeTo as (o: Record<string, unknown>, e?: unknown) => unknown)(
    { zoom: 4, around: [77.2, 28.6], duration: 100 },
    { originalEvent: true }
  );

  assert.equal(globe.easeCalls.length, 1);
  assert.equal('around' in globe.easeCalls[0].options, false);
  assert.equal(globe.easeCalls[0].options.zoom, 4);
  assert.deepEqual(globe.easeCalls[0].eventData, { originalEvent: true });

  const mercator = createMockMap('mercator');
  installGlobeEaseGuard(mercator.map);
  (mercator.map.easeTo as (o: Record<string, unknown>) => unknown)({
    zoom: 4,
    around: [77.2, 28.6],
  });
  assert.equal(mercator.easeCalls.length, 1);
  assert.deepEqual(mercator.easeCalls[0].options.around, [77.2, 28.6]);
});

test('focusMapCoordinate uses flyTo on globe and easeTo on mercator without around', () => {
  const globe = createMockMap('globe');
  focusMapCoordinate(globe.map, 88.35, 22.7, 12);
  assert.equal(globe.flyCalls.length, 1);
  assert.equal(globe.easeCalls.length, 0);
  assert.deepEqual(globe.flyCalls[0].center, [88.35, 22.7]);
  assert.equal(globe.flyCalls[0].zoom, 12);
  assert.equal('around' in globe.flyCalls[0], false);

  const mercator = createMockMap('mercator');
  focusMapCoordinate(mercator.map, 88.35, 22.7, 12);
  assert.equal(mercator.flyCalls.length, 0);
  assert.equal(mercator.easeCalls.length, 1);
  assert.deepEqual(mercator.easeCalls[0].options.center, [88.35, 22.7]);
  assert.equal(mercator.easeCalls[0].options.zoom, 12);
  assert.equal('around' in mercator.easeCalls[0].options, false);
});

test('installGlobeEaseGuard intercepts internal _camera.easeTo gesture calls in globe mode', () => {
  const cameraCalls: Array<{ options: Record<string, unknown>; eventData?: unknown }> = [];
  const globe = createMockMap('globe');
  const rawCamera = {
    easeTo(options: Record<string, unknown>, eventData?: unknown) {
      cameraCalls.push({ options, eventData });
    },
  };
  (globe.map as unknown as { _camera: typeof rawCamera })._camera = rawCamera;

  installGlobeEaseGuard(globe.map);
  rawCamera.easeTo({ zoom: 5, around: [88.3, 22.5] }, { originalEvent: { type: 'wheel' } });

  assert.equal(cameraCalls.length, 1);
  assert.equal('around' in cameraCalls[0].options, false);
  assert.equal(cameraCalls[0].options.zoom, 5);
  assert.deepEqual(cameraCalls[0].eventData, { originalEvent: { type: 'wheel' } });
});
