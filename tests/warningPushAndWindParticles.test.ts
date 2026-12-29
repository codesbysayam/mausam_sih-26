import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {
  doesWarningMatchDistrict,
  severityMeetsThreshold,
  urlBase64ToUint8Array,
} from '../src/services/warningPushService';
import {
  clearPushSubscriptionsForTest,
  getPushAvailability,
  getPushSubscriptionCount,
  hashPushEndpoint,
  isPushAvailable,
  isSafePushEndpoint,
  pushRouter,
  resetPushLogFlagForTest,
  runPushDeliverySafely,
} from '../server/routes/pushRoutes';
import {
  INDIA_SVG_BOUNDS,
  buildStateWindSamples,
  computeSvgContentRect,
  getWindParticleColor,
  parseCompassDirToDegrees,
  projectIndiaGeoToSvg,
  sampleIndiaWindVector,
  stepWindParticle,
  unprojectIndiaSvgToGeo,
  windSpeedDirToUv,
} from '../src/components/map/indiaWindField';
import type { GlobalAtmosphericField } from '../src/services/globalWindService';

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function withPushServer(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/api/push', pushRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind ephemeral push test server.');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('District Warning Web Push — client helpers', () => {
  it('decodes base64url VAPID keys to Uint8Array accurately', () => {
    const bytes = urlBase64ToUint8Array('SGVsbG8td29ybGRf');
    assert.ok(bytes instanceof Uint8Array);
    assert.ok(bytes.length > 0);
    assert.equal(String.fromCharCode(...Array.from(bytes.slice(0, 5))), 'Hello');
  });

  it('evaluates IMD severity thresholds correctly', () => {
    assert.equal(severityMeetsThreshold('red', 'red'), true);
    assert.equal(severityMeetsThreshold('purple', 'red'), true);
    assert.equal(severityMeetsThreshold('orange', 'red'), false);
    assert.equal(severityMeetsThreshold('orange', 'orange'), true);
    assert.equal(severityMeetsThreshold('yellow', 'orange'), false);
    assert.equal(severityMeetsThreshold('yellow', 'yellow'), true);
    assert.equal(severityMeetsThreshold('green', 'yellow'), false);
  });

  it('matches warnings by district, case-insensitively, and falls back to statewide alerts', () => {
    const hooghlyWarning = {
      state: 'West Bengal',
      affectedDistricts: ['Hooghly, Howrah', 'North 24 Parganas'],
      affectedAreaText: 'Heavy thunderstorm over Hooghly and Howrah',
      subdivision: 'Gangetic West Bengal',
    };
    assert.equal(doesWarningMatchDistrict(hooghlyWarning, 'hooghly', 'West Bengal'), true);
    assert.equal(doesWarningMatchDistrict(hooghlyWarning, 'Darjeeling', 'West Bengal'), false);

    const statewideWarning = {
      state: 'Odisha',
      affectedDistricts: [],
      affectedAreaText: 'All districts of Odisha under heavy rain watch',
      subdivision: 'Odisha',
    };
    assert.equal(doesWarningMatchDistrict(statewideWarning, 'Khordha', 'Odisha'), true);
    assert.equal(doesWarningMatchDistrict(statewideWarning, 'Khordha', 'Bihar'), false);
    assert.equal(doesWarningMatchDistrict(statewideWarning, '', ''), false);
  });
});

describe('District Warning Web Push — server route & security', () => {
  const prevPublic = process.env.VAPID_PUBLIC_KEY;
  const prevPrivate = process.env.VAPID_PRIVATE_KEY;
  const prevSubject = process.env.VAPID_SUBJECT;

  afterEach(() => {
    clearPushSubscriptionsForTest();
    resetPushLogFlagForTest();
    if (prevPublic === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = prevPublic;
    if (prevPrivate === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = prevPrivate;
    if (prevSubject === undefined) delete process.env.VAPID_SUBJECT;
    else process.env.VAPID_SUBJECT = prevSubject;
  });

  it('blocks non-HTTPS, credentialed, loopback, private, and link-local push endpoints', () => {
    assert.equal(isSafePushEndpoint('http://fcm.googleapis.com/fcm/send/abc'), false);
    assert.equal(isSafePushEndpoint('https://user:pass@fcm.googleapis.com/fcm/send/abc'), false);
    assert.equal(isSafePushEndpoint('https://localhost/push'), false);
    assert.equal(isSafePushEndpoint('https://127.0.0.1/push'), false);
    assert.equal(isSafePushEndpoint('https://10.0.0.5/push'), false);
    assert.equal(isSafePushEndpoint('https://172.16.4.2/push'), false);
    assert.equal(isSafePushEndpoint('https://192.168.1.10/push'), false);
    assert.equal(isSafePushEndpoint('https://169.254.169.254/latest/meta-data'), false);
    assert.equal(isSafePushEndpoint('https://[::1]/push'), false);
    assert.equal(isSafePushEndpoint('https://[fe80::1]/push'), false);
    assert.equal(isSafePushEndpoint('https://service.internal/push'), false);
    assert.equal(
      isSafePushEndpoint('https://fcm.googleapis.com/fcm/send/valid-token-123'),
      true
    );
  });

  it('never leaks VAPID_PRIVATE_KEY and handles subscribe/status/delete safely', async () => {
    process.env.VAPID_PUBLIC_KEY = 'test-public-key-value';
    process.env.VAPID_PRIVATE_KEY = 'super-secret-private-key-never-expose';
    process.env.VAPID_SUBJECT = 'mailto:alerts@example.org';

    const endpoint = 'https://fcm.googleapis.com/fcm/send/test-endpoint-abc';

    await withPushServer(async (baseUrl) => {
      const cfgRes = await fetch(`${baseUrl}/api/push/config`);
      assert.equal(cfgRes.status, 200);
      const cfgText = await cfgRes.text();
      assert.equal(cfgText.includes('super-secret-private-key'), false);
      const cfg = JSON.parse(cfgText);
      assert.equal(cfg.configured, true);
      assert.equal(cfg.available, true);
      assert.equal(cfg.pushAvailable, true);
      assert.equal(cfg.publicKey, 'test-public-key-value');
      assert.equal(cfg.storageMode, 'memory');

      // Reject private endpoint
      const badRes = await fetch(`${baseUrl}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: {
            endpoint: 'https://127.0.0.1/evil',
            keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbpC7' },
          },
          district: 'Hooghly',
          state: 'West Bengal',
        }),
      });
      assert.equal(badRes.status, 400);

      // Accept valid public HTTPS push subscription
      const subRes = await fetch(`${baseUrl}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: {
            endpoint,
            keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbpC7' },
          },
          district: 'Hooghly',
          state: 'West Bengal',
          minSeverity: 'orange',
        }),
      });
      assert.equal(subRes.status, 201);
      const subJson = await subRes.json();
      assert.equal(subJson.ok, true);
      assert.equal(subJson.id, hashPushEndpoint(endpoint).slice(0, 16));
      assert.equal(getPushSubscriptionCount(), 1);

      // Status lookup does not echo raw endpoint
      const statusRes = await fetch(
        `${baseUrl}/api/push/status?endpoint=${encodeURIComponent(endpoint)}`
      );
      assert.equal(statusRes.status, 200);
      const statusText = await statusRes.text();
      assert.equal(statusText.includes(endpoint), false);
      const statusJson = JSON.parse(statusText);
      assert.equal(statusJson.subscribed, true);
      assert.equal(statusJson.district, 'Hooghly');

      // Delete removes subscription
      const delRes = await fetch(`${baseUrl}/api/push/subscribe`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
      });
      assert.equal(delRes.status, 200);
      const delJson = await delRes.json();
      assert.equal(delJson.removed, true);
      assert.equal(getPushSubscriptionCount(), 0);
    });
  });

  it('reports pushAvailable=false and returns 503 PUSH_NOT_CONFIGURED when VAPID env vars are absent', async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;

    await withPushServer(async (baseUrl) => {
      const cfgRes = await fetch(`${baseUrl}/api/push/config`);
      assert.equal(cfgRes.status, 200);
      const cfg = await cfgRes.json();
      assert.equal(cfg.available, false);
      assert.equal(cfg.pushAvailable, false);
      assert.equal(cfg.configured, false);
      assert.equal(cfg.code, 'PUSH_NOT_CONFIGURED');
      assert.equal(cfg.publicKey, null);

      const subRes = await fetch(`${baseUrl}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: {
            endpoint: 'https://fcm.googleapis.com/fcm/send/disabled-test',
            keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbpC7' },
          },
          district: 'Hooghly',
          state: 'West Bengal',
        }),
      });
      assert.equal(subRes.status, 503);
      const subJson = await subRes.json();
      assert.equal(subJson.ok, false);
      assert.equal(subJson.available, false);
      assert.equal(subJson.pushAvailable, false);
      assert.equal(subJson.code, 'PUSH_NOT_CONFIGURED');
      assert.equal(getPushSubscriptionCount(), 0);
    });
  });

  it('treats partial or invalid VAPID configs as unavailable without throwing', async () => {
    const cases: Array<Record<string, string | undefined>> = [
      { VAPID_PUBLIC_KEY: 'only-pub', VAPID_PRIVATE_KEY: undefined, VAPID_SUBJECT: undefined },
      { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: undefined },
      { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'not-a-uri' },
      { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'http://insecure.example' },
    ];

    await withPushServer(async (baseUrl) => {
      for (const envCase of cases) {
        for (const [k, v] of Object.entries(envCase)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
        assert.equal(isPushAvailable(), false);
        const subRes = await fetch(`${baseUrl}/api/push/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription: {
              endpoint: 'https://fcm.googleapis.com/fcm/send/partial-test',
              keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbpC7' },
            },
            district: 'Hooghly',
            state: 'West Bengal',
          }),
        });
        assert.equal(subRes.status, 503);
        const body = await subRes.json();
        assert.equal(body.code, 'PUSH_NOT_CONFIGURED');
        assert.equal(getPushSubscriptionCount(), 0);
      }
    });
  });

  it('logs the disabled push notice at most once and emits zero console.error calls', () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
    resetPushLogFlagForTest();

    const originalInfo = console.info;
    const originalError = console.error;
    const infoCalls: unknown[][] = [];
    const errorCalls: unknown[][] = [];
    console.info = (...args: unknown[]) => { infoCalls.push(args); };
    console.error = (...args: unknown[]) => { errorCalls.push(args); };

    try {
      const first = getPushAvailability();
      const second = getPushAvailability();
      const third = isPushAvailable();
      assert.equal(first.pushAvailable, false);
      assert.equal(second.pushAvailable, false);
      assert.equal(third, false);
      assert.equal(infoCalls.length, 1);
      assert.equal(errorCalls.length, 0);
    } finally {
      console.info = originalInfo;
      console.error = originalError;
    }
  });

  it('skips push delivery jobs safely when unavailable and executes when configured', async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;

    let invoked = 0;
    const skippedResult = await runPushDeliverySafely(async () => {
      invoked += 1;
      return 99;
    });
    assert.deepEqual(skippedResult, {
      sent: 0,
      skipped: true,
      available: false,
      code: 'PUSH_NOT_CONFIGURED',
    });
    assert.equal(invoked, 0);

    process.env.VAPID_PUBLIC_KEY = 'pub-valid';
    process.env.VAPID_PRIVATE_KEY = 'priv-valid';
    process.env.VAPID_SUBJECT = 'https://mausam.example.org';

    const ranResult = await runPushDeliverySafely(async () => {
      invoked += 1;
      return 3;
    });
    assert.deepEqual(ranResult, {
      sent: 3,
      skipped: false,
      available: true,
    });
    assert.equal(invoked, 1);
  });
});

describe('India Map Wind Particle Field — projection & physics', () => {
  it('round-trips geographic coordinates and India SVG viewBox positions', () => {
    const samples = [
      { lng: 88.3639, lat: 22.5726 }, // Kolkata
      { lng: 72.8777, lat: 19.076 }, // Mumbai
      { lng: 77.209, lat: 28.6139 }, // New Delhi
      { lng: 80.2707, lat: 13.0827 }, // Chennai
    ];
    for (const s of samples) {
      const svg = projectIndiaGeoToSvg(s.lng, s.lat);
      assert.ok(svg.x >= 0 && svg.x <= INDIA_SVG_BOUNDS.width);
      assert.ok(svg.y >= 0 && svg.y <= INDIA_SVG_BOUNDS.height);
      const back = unprojectIndiaSvgToGeo(svg.x, svg.y);
      assert.ok(Math.abs(back.lng - s.lng) < 0.001);
      assert.ok(Math.abs(back.lat - s.lat) < 0.001);
    }
  });

  it('parses compass directions and follows meteorological FROM convention', () => {
    assert.equal(parseCompassDirToDegrees('N'), 0);
    assert.equal(parseCompassDirToDegrees('ese'), 112.5);
    assert.equal(parseCompassDirToDegrees('245°'), 245);
    assert.equal(parseCompassDirToDegrees(''), null);

    // Wind FROM west (270°) blows eastward (+u)
    const fromWest = windSpeedDirToUv(36, 270);
    assert.ok(fromWest.u > 9.9);
    assert.ok(Math.abs(fromWest.v) < 0.01);

    // Wind FROM south (180°) blows northward (+v)
    const fromSouth = windSpeedDirToUv(36, 180);
    assert.ok(Math.abs(fromSouth.u) < 0.01);
    assert.ok(fromSouth.v > 9.9);
  });

  it('prefers live Open-Meteo U/V field, falls back to state IDW, and returns null when empty', () => {
    const empty = sampleIndiaWindVector(300, 300, null, []);
    assert.equal(empty, null);

    const stateSamples = buildStateWindSamples([
      { id: 'in-od', name: 'Odisha', windSpeed: 18, windDir: 'SE' },
      { id: 'in-mh', name: 'Maharashtra', windSpeed: 24, windDir: 'W' },
    ]);
    assert.equal(stateSamples.length, 2);

    const idwVec = sampleIndiaWindVector(300, 300, null, stateSamples);
    assert.ok(idwVec !== null);
    assert.ok(Number.isFinite(idwVec.u) && Number.isFinite(idwVec.v));

    const liveField: GlobalAtmosphericField = {
      lats: [5, 35],
      lngs: [75, 105],
      status: 'LIVE',
      fetchedAt: '2026-12-29T00:00:00Z',
      source: 'Open-Meteo Test',
      samples: [
        { lat: 5, lng: 75, windSpeedKmh: 20, windDirDeg: 270, u: 5.5, v: 0, temperatureC: 28, rainMm: 0, cloudCoverPct: 10 },
        { lat: 5, lng: 105, windSpeedKmh: 20, windDirDeg: 270, u: 5.5, v: 0, temperatureC: 28, rainMm: 0, cloudCoverPct: 10 },
        { lat: 35, lng: 75, windSpeedKmh: 20, windDirDeg: 270, u: 5.5, v: 0, temperatureC: 15, rainMm: 0, cloudCoverPct: 10 },
        { lat: 35, lng: 105, windSpeedKmh: 20, windDirDeg: 270, u: 5.5, v: 0, temperatureC: 15, rainMm: 0, cloudCoverPct: 10 },
      ],
    };
    const liveVec = sampleIndiaWindVector(300, 300, liveField, stateSamples);
    assert.ok(liveVec !== null);
    assert.ok(Math.abs(liveVec.u - 5.5) < 0.05);
  });

  it('advects wind particles east (+x) and north (-y) and respawns when out of bounds', () => {
    const particle = { x: 200, y: 300, age: 0, maxAge: 50 };
    const step = stepWindParticle(
      particle,
      0.05,
      INDIA_SVG_BOUNDS,
      () => ({ u: 6, v: 4, speedKmh: 26 }),
      () => 0.5
    );
    assert.equal(step.respawned, false);
    assert.ok(particle.x > 200);
    assert.ok(particle.y < 300);

    const edge = { x: INDIA_SVG_BOUNDS.width + 7, y: 100, age: 0, maxAge: 50 };
    const respawnStep = stepWindParticle(
      edge,
      0.05,
      INDIA_SVG_BOUNDS,
      () => ({ u: 10, v: 0, speedKmh: 36 }),
      () => 0.4
    );
    assert.equal(respawnStep.respawned, true);
    assert.ok(edge.x >= 0 && edge.x <= INDIA_SVG_BOUNDS.width);
  });

  it('maps wind speeds to Observatory ramp colors and fits SVG content rect accurately', () => {
    assert.equal(getWindParticleColor(8), '#38BDF8');
    assert.equal(getWindParticleColor(18), '#2DD4BF');
    assert.equal(getWindParticleColor(32), '#FBBF24');
    assert.equal(getWindParticleColor(55), '#F97316');

    const wide = computeSvgContentRect(800, 460, 612, 696);
    assert.ok(Math.abs(wide.height - 460) < 0.1);
    assert.ok(wide.left > 0);
    assert.ok(wide.width < 800);
  });
});

describe('Wiring & Service Worker contracts', () => {
  it('registers /sw-push.js safely and keeps /api/push NetworkOnly in vite.config.ts', () => {
    const viteConfig = readWorkspaceFile('vite.config.ts');
    assert.ok(viteConfig.includes("'/sw-push.js'"));
    assert.ok(viteConfig.includes("url.pathname.startsWith('/api/push')"));
    assert.ok(viteConfig.includes('injectRegister: false'));

    const swPush = readWorkspaceFile('public/sw-push.js');
    assert.ok(swPush.includes("addEventListener('push'"));
    assert.ok(swPush.includes("addEventListener('notificationclick'"));
    assert.ok(swPush.includes('/pwa-192x192.png'));
    assert.ok(swPush.includes('sanitizeRelativeUrl'));
  });

  it('mounts DistrictPushToggle in WarningHeader/Alerts and IndiaWindParticleLayer in IndiaWeatherMap', () => {
    const warningHeader = readWorkspaceFile('src/components/warnings/WarningHeader.tsx');
    assert.ok(warningHeader.includes('<DistrictPushToggle'));

    const alertsPage = readWorkspaceFile('src/pages/Alerts.tsx');
    assert.ok(alertsPage.includes('selectedLocation={selectedLocation}'));
    assert.ok(alertsPage.includes('warnings={warningsList}'));

    const indiaMap = readWorkspaceFile('src/components/map/IndiaWeatherMap.tsx');
    assert.ok(indiaMap.includes('<IndiaWindParticleLayer'));
    assert.ok(indiaMap.includes('btn-toggle-wind-particles'));
    assert.ok(indiaMap.includes('india-wind-flow-legend'));

    const envExample = readWorkspaceFile('.env.example');
    assert.equal(/^VAPID_(PUBLIC_KEY|PRIVATE_KEY|SUBJECT)=/m.test(envExample), false);
    assert.ok(envExample.includes('VAPID_PUBLIC_KEY'));
    assert.ok(envExample.includes('VAPID_PRIVATE_KEY'));
    assert.ok(envExample.includes('VAPID_SUBJECT'));

    const pushToggle = readWorkspaceFile('src/components/warnings/DistrictPushToggle.tsx');
    assert.ok(
      pushToggle
        .replace(/\s+/g, ' ')
        .includes(
          'Background push notifications are not configured. Alerts remain available in MAUSAM.'
        )
    );
    assert.equal(pushToggle.includes('VAPID_PRIVATE_KEY'), false);

    const pushService = readWorkspaceFile('src/services/warningPushService.ts');
    assert.equal(pushService.includes('VAPID_PRIVATE_KEY'), false);
  });
});
