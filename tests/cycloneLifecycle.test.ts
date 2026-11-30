import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CycloneLiveDataService } from '../src/services/CycloneLiveDataService';
import type { CyclonePayload, WeatherSystemEvent } from '../src/types/cyclone';
import cycloneHandler from '../api/cyclone';

function createSampleSystem(): WeatherSystemEvent {
  return {
    id: 'sys-bob-01',
    name: 'Cyclonic Storm Dana',
    classification: 'Cyclonic Storm',
    basin: 'Bay of Bengal',
    source: 'IMD / RSMC New Delhi',
    sourceUrl: 'https://rsmcnewdelhi.imd.gov.in',
    latitude: 18.2,
    longitude: 87.6,
    pressure: '992 hPa',
    maxSustainedWind: '75-85 km/h',
    windGust: '95 km/h',
    movementDirection: 'NW',
    movementSpeed: '14 km/h',
    currentLocation: 'Northwest Bay of Bengal (18.2°N, 87.6°E)',
    forecastTrack: [],
    historicalTrack: [],
    expectedLandfall: 'North Odisha coast',
    expectedLandfallWindow: 'Early morning tomorrow',
    issuedAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:00:00.000Z',
    nextBulletinAt: '2026-11-25T13:00:00.000Z',
    status: 'ACTIVE',
    affectedStates: ['Odisha', 'West Bengal'],
    affectedDistricts: ['Puri', 'Kendrapara'],
    rainfallThreat: 'RED',
    windThreat: 'ORANGE',
    stormSurgeThreat: 'ORANGE',
    thunderstormThreat: 'ORANGE',
    sourceStatus: 'LIVE',
    fetchedAt: '2026-11-25T10:00:00.000Z',
    advisoryText: 'Cyclonic Storm moving northwestwards over Bay of Bengal.',
  };
}

function createValidPayload(
  systems: WeatherSystemEvent[] = [],
  lastSync = '2026-11-25T12:00:00.000Z',
  providerStatus: 'LIVE' | 'UNAVAILABLE' = 'LIVE'
): CyclonePayload {
  return {
    systems,
    activeCount: systems.filter((s) => s.status === 'ACTIVE').length,
    selectedSystemId: systems[0]?.id ?? null,
    regionalWarnings: [],
    stateCount: 28,
    utCount: 8,
    totalRegions: 36,
    lastSync,
    providerHealth: {
      imdCyclone: {
        status: providerStatus,
        latencyMs: providerStatus === 'LIVE' ? 120 : null,
        lastFetch: providerStatus === 'LIVE' ? lastSync : null,
        httpStatus: providerStatus === 'LIVE' ? 200 : null,
      },
      imdWarnings: {
        status: providerStatus,
        latencyMs: providerStatus === 'LIVE' ? 95 : null,
        lastFetch: providerStatus === 'LIVE' ? lastSync : null,
        httpStatus: providerStatus === 'LIVE' ? 200 : null,
      },
      sachet: {
        status: providerStatus,
        latencyMs: providerStatus === 'LIVE' ? 88 : null,
        lastFetch: providerStatus === 'LIVE' ? lastSync : null,
        httpStatus: providerStatus === 'LIVE' ? 200 : null,
      },
    },
  };
}

function createFreshService(): any {
  const Ctor = CycloneLiveDataService as unknown as {
    instance?: CycloneLiveDataService;
    getInstance: () => CycloneLiveDataService;
  };
  Ctor.instance = undefined;
  return CycloneLiveDataService.getInstance() as any;
}

function createMockRes() {
  let statusCode = 200;
  const headers: Record<string, string> = {};
  let rawBody = '';
  return {
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    end(body: string) {
      rawBody = body;
    },
    send(body: string) {
      rawBody = body;
    },
    json(obj: unknown) {
      rawBody = JSON.stringify(obj);
    },
    getStatus: () => statusCode,
    getHeader: (k: string) => headers[k.toLowerCase()],
    getJson: () => JSON.parse(rawBody),
  };
}

test('1 & 2. Valid cyclone JSON (active system and verified empty list) sets LIVE provenance and truthful status', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // 1. Valid active cyclone JSON
    const svcActive = createFreshService();
    const activePayload = createValidPayload([createSampleSystem()], '2026-11-25T11:00:00.000Z', 'LIVE');
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(activePayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const liveRes = await svcActive.fetchCycloneData(false);
    assert.equal(liveRes.dataStatus, 'LIVE');
    assert.equal(liveRes.systems.length, 1);
    assert.equal(svcActive.getSystemStatus().hasActiveMarineCyclone, true);
    assert.equal(svcActive.getSystemStatus().statusBadge, 'ALERT');
    assert.equal((await svcActive.fetchMarineWarning()).status, 'WARNING_ACTIVE');

    // 2. Valid empty cyclone list (verified LIVE providers)
    const svcEmpty = createFreshService();
    const emptyPayload = createValidPayload([], '2026-11-25T11:30:00.000Z', 'LIVE');
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(emptyPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const emptyRes = await svcEmpty.fetchCycloneData(false);
    assert.equal(emptyRes.dataStatus, 'LIVE');
    assert.deepEqual(emptyRes.systems, []);
    assert.equal(svcEmpty.getSystemStatus().statusBadge, 'NORMAL');
    assert.equal((await svcEmpty.fetchMarineWarning()).status, 'NO_STORM_WARNING');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('3, 4, 5 & 6. HTTP 404, HTTP 500, network failure, and request timeout return UNAVAILABLE without caching failures', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    // 3. HTTP 404
    const svc404 = createFreshService();
    globalThis.fetch = (async () => new Response('Not Found', { status: 404 })) as typeof fetch;
    const res404 = await svc404.fetchCycloneData(false);
    assert.equal(res404.dataStatus, 'UNAVAILABLE');
    assert.equal(svc404.getCachedPayload(), null);

    // 4. HTTP 500
    const svc500 = createFreshService();
    globalThis.fetch = (async () => new Response('Server Error', { status: 500 })) as typeof fetch;
    const res500 = await svc500.fetchCycloneData(false);
    assert.equal(res500.dataStatus, 'UNAVAILABLE');
    assert.equal(svc500.getCachedPayload(), null);

    // 5. Network failure
    const svcNet = createFreshService();
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const resNet = await svcNet.fetchCycloneData(false);
    assert.equal(resNet.dataStatus, 'UNAVAILABLE');
    assert.equal(svcNet.getCachedPayload(), null);

    // 6. Request timeout
    const svcTimeout = createFreshService();
    svcTimeout.REQUEST_TIMEOUT_MS = 25;
    globalThis.fetch = ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Timed out', 'AbortError'));
        });
      })) as typeof fetch;
    const resTimeout = await svcTimeout.fetchCycloneData(false);
    assert.equal(resTimeout.dataStatus, 'UNAVAILABLE');
    assert.match(resTimeout.providerHealth.imdCyclone.error || '', /timed out/i);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('7, 8 & 9. Invalid JSON, HTML fallback response, and invalid payload shape return ERROR and never pollute cache', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    // 7. Invalid JSON
    const svcBadJson = createFreshService();
    globalThis.fetch = (async () =>
      new Response('{not-json', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
    const resBadJson = await svcBadJson.fetchCycloneData(false);
    assert.equal(resBadJson.dataStatus, 'ERROR');
    assert.equal(svcBadJson.getCachedPayload(), null);

    // 8. HTML response instead of JSON
    const svcHtml = createFreshService();
    globalThis.fetch = (async () =>
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })) as typeof fetch;
    const resHtml = await svcHtml.fetchCycloneData(false);
    assert.equal(resHtml.dataStatus, 'ERROR');
    assert.equal(svcHtml.getCachedPayload(), null);

    // 9. Invalid payload shape
    const svcBadShape = createFreshService();
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
    const resBadShape = await svcBadShape.fetchCycloneData(false);
    assert.equal(resBadShape.dataStatus, 'ERROR');
    assert.equal(svcBadShape.getCachedPayload(), null);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('10, 11, 12 & 13. Cooldown suppression, manual retry bypass, cached fallback timestamp preservation, and zero false all-clear', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  let warnCount = 0;
  console.warn = () => {
    warnCount += 1;
  };

  try {
    const svc = createFreshService();
    let calls = 0;
    let mode: 'fail' | 'live' = 'fail';
    const verifiedSync = '2026-11-25T09:15:00.000Z';

    globalThis.fetch = (async () => {
      calls += 1;
      if (mode === 'fail') {
        return new Response('Upstream error', { status: 502 });
      }
      return new Response(JSON.stringify(createValidPayload([], verifiedSync, 'LIVE')), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    // 10. Repeated failed requests within cooldown hit network once and warn once
    const f1 = await svc.fetchCycloneData(false);
    const f2 = await svc.fetchCycloneData(false);
    assert.equal(calls, 1);
    assert.equal(warnCount, 1);
    assert.equal(f1.dataStatus, 'UNAVAILABLE');
    assert.equal(f2.dataStatus, 'UNAVAILABLE');

    // 13. Zero false all-clear across all canonical methods while unavailable
    assert.equal(svc.getSystemStatus().statusBadge, 'UNAVAILABLE');
    assert.equal(svc.getSystemStatus().stageProtocolLabel, 'DATA UNAVAILABLE');
    assert.equal((await svc.fetchMarineWarning()).status, 'DATA_UNAVAILABLE');
    assert.doesNotMatch((await svc.fetchLatestBulletin()).headline, /NO STORM WARNING/i);
    assert.equal((await svc.fetchRainfallThreat()).maxThreatLevel, 'NOT_AVAILABLE');
    assert.equal((await svc.fetchWindThreat()).maxSpeedKmph, 'Unavailable');
    assert.deepEqual(await svc.fetchWarnings(), []);

    // 11. Manual retry bypasses cooldown and succeeds
    mode = 'live';
    const recovered = await svc.fetchCycloneData(true);
    assert.equal(calls, 2);
    assert.equal(recovered.dataStatus, 'LIVE');
    assert.equal(recovered.lastSync, verifiedSync);

    // 12. Later refresh failure preserves cached verified payload & original lastSync
    mode = 'fail';
    svc.lastFetchTime = Date.now() - 10 * 60 * 1000; // simulate stale cache
    const cachedFallback = await svc.fetchCycloneData(false);
    assert.equal(cachedFallback.dataStatus, 'CACHED');
    assert.equal(cachedFallback.lastSync, verifiedSync, 'Cached fallback must preserve original lastSync timestamp');
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('14, 15, 16 & 17. Request deduplication, cache-hit CACHED provenance, zero visibilitychange auto-fetches, online reconnect, and destroy() cleanup', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const originalWindow = (globalThis as any).window;
  const originalDocument = (globalThis as any).document;
  console.warn = () => {};

  const windowListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  const mockDoc = {
    hidden: false,
    addEventListener(ev: string, fn: () => void) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev)!.add(fn);
    },
    removeEventListener(ev: string, fn: () => void) {
      docListeners.get(ev)?.delete(fn);
    },
  };
  const mockWin = {
    addEventListener(ev: string, fn: () => void) {
      if (!windowListeners.has(ev)) windowListeners.set(ev, new Set());
      windowListeners.get(ev)!.add(fn);
    },
    removeEventListener(ev: string, fn: () => void) {
      windowListeners.get(ev)?.delete(fn);
    },
  };

  (globalThis as any).window = mockWin;
  (globalThis as any).document = mockDoc;

  try {
    const svc = createFreshService();
    let fetchCount = 0;

    globalThis.fetch = (async () => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 30));
      return new Response(JSON.stringify(createValidPayload([], '2026-11-25T12:00:00.000Z', 'LIVE')), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    // 15. Deduplicate concurrent in-flight requests
    const [r1, r2] = await Promise.all([svc.fetchCycloneData(false), svc.fetchCycloneData(false)]);
    assert.equal(fetchCount, 1);
    assert.equal(r1.dataStatus, 'LIVE');
    assert.equal(r2.dataStatus, 'LIVE');

    // Subsequent read from memory cache must be explicitly labeled CACHED (never mislabeled as fresh LIVE)
    const cachedHit = await svc.fetchCycloneData(false);
    assert.equal(fetchCount, 1);
    assert.equal(cachedHit.dataStatus, 'CACHED');
    assert.equal(cachedHit.lastSync, '2026-11-25T12:00:00.000Z');
    assert.equal(svc.getCachedPayload()?.dataStatus, 'CACHED');

    // 17. No visibilitychange auto-fetch listener is attached
    assert.equal(docListeners.get('visibilitychange')?.size ?? 0, 0, 'Must not attach visibilitychange auto-fetch listener');

    // 16. online event respects cooldown (does NOT fire during active failure cooldown)
    svc.lastFailureTime = Date.now();
    svc.cooldownUntil = Date.now() + 5 * 60 * 1000;
    svc.lastFetchTime = Date.now() - 10 * 60 * 1000;
    windowListeners.get('online')?.forEach((fn) => fn());
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(fetchCount, 1, 'online event during failure cooldown must not fetch');

    svc.lastFailureTime = 0;
    svc.cooldownUntil = 0;
    windowListeners.get('online')?.forEach((fn) => fn());
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(fetchCount, 2, 'online event after cooldown expiry triggers refresh');

    // 14. destroy() removes listeners, clears subscribers, and cancels cleanly without logging failure
    let notified = 0;
    svc.subscribe(() => {
      notified += 1;
    });
    assert.equal(windowListeners.get('online')?.size, 1);
    svc.destroy();
    assert.equal(windowListeners.get('online')?.size, 0);
    assert.equal(svc.listeners.size, 0);
    assert.ok(notified >= 1);
  } finally {
    (globalThis as any).window = originalWindow;
    (globalThis as any).document = originalDocument;
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('18, 19 & 20. Cyclone API handler, HTTP 405 method guard, no-store on unverified feeds, and server.ts route registration', async () => {
  const originalFetch = globalThis.fetch;

  try {
    // 19a. POST rejected with HTTP 405
    const postRes = createMockRes();
    await cycloneHandler({ method: 'POST', url: '/api/cyclone?mode=bundle', query: { mode: 'bundle' } }, postRes);
    assert.equal(postRes.getStatus(), 405);

    // 19b. Upstream offline -> truthful HTTP 200 JSON with UNAVAILABLE dataStatus & Cache-Control: no-store
    globalThis.fetch = (async () => new Response('', { status: 503 })) as typeof fetch;
    const bundleRes = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, bundleRes);
    assert.equal(bundleRes.getStatus(), 200);
    assert.match(bundleRes.getHeader('content-type') || '', /application\/json/);
    assert.match(bundleRes.getHeader('cache-control') || '', /no-store/);
    const body = bundleRes.getJson();
    assert.equal(Array.isArray(body.systems), true);
    assert.equal(Array.isArray(body.regionalWarnings), true);
    assert.equal(typeof body.activeCount, 'number');
    assert.equal(typeof body.lastSync, 'string');
    assert.ok(body.providerHealth);
    assert.equal(body.dataStatus, 'UNAVAILABLE');

    // 18 & 20. Verify server.ts registers /api/health, /api/cyclone, and /api/cyclone/* before SPA middleware
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const healthIdx = serverSrc.indexOf("app.get('/api/health'");
    const cycloneIdx = serverSrc.indexOf("app.all('/api/cyclone'");
    const cycloneWildIdx = serverSrc.indexOf("app.all('/api/cyclone/*'");
    const viteIdx = serverSrc.indexOf('app.use(vite.middlewares)');
    assert.ok(healthIdx > 0 && cycloneIdx > 0 && cycloneWildIdx > 0 && viteIdx > 0);
    assert.ok(healthIdx < viteIdx && cycloneIdx < viteIdx && cycloneWildIdx < viteIdx, 'API routes must mount before Vite SPA fallback');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
