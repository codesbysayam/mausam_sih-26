import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { geolocationService } from '../src/services/geolocationService';
import {
  formatLocationAccuracyLabel,
  formatLocationSourceLabel,
} from '../src/components/location/LocationAccuracyNotice';

const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const origWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
const origFetch = globalThis.fetch;

function installBrowserMocks(getCurrentPosition: any, fetchImpl?: typeof fetch) {
  const nav = {
    geolocation: { getCurrentPosition },
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: nav,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: {
      navigator: nav,
      dispatchEvent: () => true,
    },
    configurable: true,
    writable: true,
  });
  if (fetchImpl) {
    globalThis.fetch = fetchImpl;
  }
}

afterEach(() => {
  geolocationService.clearSavedLocation();
  if (origNavigatorDesc) {
    Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
  }
  if (origWindowDesc) {
    Object.defineProperty(globalThis, 'window', origWindowDesc);
  }
  globalThis.fetch = origFetch;
});

describe('locationAndTypography', () => {
  it('accepts valid GPS coordinates even when accuracy is worse than 500m', async () => {
    installBrowserMocks(
      (success: PositionCallback) => {
        success({
          coords: {
            latitude: 22.5726,
            longitude: 88.3639,
            accuracy: 1250,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      },
      async () => new Response(JSON.stringify({}), { status: 503, headers: { 'content-type': 'application/json' } })
    );

    const coords = await geolocationService.getCurrentCoordinates();
    assert.equal(coords.latitude, 22.5726);
    assert.equal(coords.longitude, 88.3639);
    assert.equal(coords.accuracy, 1250);
  });

  it('rejects invalid latitude/longitude values from browser geolocation', async () => {
    installBrowserMocks((success: PositionCallback) => {
      success({
        coords: {
          latitude: 120,
          longitude: Number.NaN,
          accuracy: 50,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      });
    });

    await assert.rejects(
      () => geolocationService.getCurrentCoordinates(),
      (err: any) => err?.code === 'POSITION_UNAVAILABLE'
    );
  });

  it('maps PERMISSION_DENIED to actionable guidance without retrying', async () => {
    let calls = 0;
    installBrowserMocks((_success: PositionCallback, error: PositionErrorCallback) => {
      calls += 1;
      error({
        code: 1,
        message: 'User denied Geolocation',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      });
    });

    await assert.rejects(
      () => geolocationService.getCurrentCoordinates(),
      (err: any) =>
        err?.code === 'PERMISSION_DENIED' &&
        typeof err?.instruction === 'string' &&
        err.instruction.includes('Site Settings')
    );
    assert.equal(calls, 1);
  });

  it('retries with high-accuracy options when the fast first stage times out', async () => {
    const seenOptions: PositionOptions[] = [];
    installBrowserMocks(
      (success: PositionCallback, error: PositionErrorCallback, options?: PositionOptions) => {
        if (options) seenOptions.push(options);
        if (seenOptions.length === 1) {
          error({
            code: 3,
            message: 'Timeout',
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
          });
          return;
        }
        success({
          coords: {
            latitude: 20.2961,
            longitude: 85.8245,
            accuracy: 42,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      }
    );

    const coords = await geolocationService.getCurrentCoordinates();
    assert.equal(seenOptions.length, 2);
    assert.equal(seenOptions[0].enableHighAccuracy, false);
    assert.equal(seenOptions[1].enableHighAccuracy, true);
    assert.equal(coords.latitude, 20.2961);
  });

  it('preserves exact coordinates when reverse geocoding fails', async () => {
    installBrowserMocks(
      (success: PositionCallback) => {
        success({
          coords: {
            latitude: 22.5726,
            longitude: 88.3639,
            accuracy: 380,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      },
      async () => {
        throw new Error('Network offline');
      }
    );

    const resolved = await geolocationService.detectUserLocation(true);
    assert.equal(resolved.rawCoordinates.lat, 22.5726);
    assert.equal(resolved.rawCoordinates.lng, 88.3639);
    assert.equal(resolved.address.addressLookupUnavailable, true);
    assert.equal(resolved.source, 'DEVICE_GPS');
  });

  it('bypasses cached and pending results when forceRefresh is true', async () => {
    let callCount = 0;
    let resolveFirst!: (pos: GeolocationPosition) => void;

    installBrowserMocks(
      (success: PositionCallback) => {
        callCount += 1;
        if (callCount === 1) {
          resolveFirst = success;
          return;
        }
        success({
          coords: {
            latitude: 28.6139,
            longitude: 77.209,
            accuracy: 25,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      },
      async () => new Response(JSON.stringify({}), { status: 503, headers: { 'content-type': 'application/json' } })
    );

    const firstPromise = geolocationService.detectUserLocation(false);
    const forcedPromise = geolocationService.detectUserLocation(true);
    const forced = await forcedPromise;
    assert.equal(forced.rawCoordinates.lat, 28.6139);
    assert.equal(callCount, 2);

    resolveFirst({
      coords: {
        latitude: 19.076,
        longitude: 72.8777,
        accuracy: 100,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({}),
      },
      timestamp: Date.now(),
      toJSON: () => ({}),
    });
    await firstPromise;

    const cachedAfter = await geolocationService.detectUserLocation(false);
    assert.equal(cachedAfter.rawCoordinates.lat, 28.6139);
  });

  it('never labels IP approximate location as device GPS', () => {
    assert.equal(formatLocationSourceLabel('IP_APPROXIMATE'), 'Approximate network location');
    assert.equal(formatLocationSourceLabel('DEVICE_GPS'), 'Device location');
    assert.equal(formatLocationSourceLabel('MANUAL_SEARCH'), 'Manually selected');
    assert.equal(formatLocationAccuracyLabel(1500), 'Approx. ±1.5 km');
    assert.equal(formatLocationAccuracyLabel(45), 'Approx. ±45 m');
    assert.equal(formatLocationAccuracyLabel(null), 'Accuracy not provided');
  });

  it('has zero duplicate Google Fonts @import declarations in src/styles and preserves reduced-motion rules', () => {
    const stylesDir = path.resolve(process.cwd(), 'src/styles');
    const cssFiles = fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
    const fontImportHits: string[] = [];

    for (const file of cssFiles) {
      const content = fs.readFileSync(path.join(stylesDir, file), 'utf8');
      if (/@import\s+url\(['"]?https:\/\/fonts\.googleapis\.com/i.test(content)) {
        fontImportHits.push(file);
      }
    }
    assert.deepEqual(fontImportHits, []);

    const motionCss = fs.readFileSync(path.join(stylesDir, 'motion.css'), 'utf8');
    assert.ok(motionCss.includes('prefers-reduced-motion: reduce'));
    assert.ok(motionCss.includes('[data-reduced-motion="true"]'));
  });
});
