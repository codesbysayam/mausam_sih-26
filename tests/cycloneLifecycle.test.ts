import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CycloneLiveDataService } from '../src/services/CycloneLiveDataService';
import type { CyclonePayload, WeatherSystemEvent } from '../src/types/cyclone';
import cycloneHandler, {
  cycloneIngestionService,
  evaluateBulletinText,
  extractCapSentTimestamp,
  extractPdfTextFromBuffer,
  isAllowedCapXmlUrl,
  isAllowedOfficialImdUrl,
  normalizeOfficialIstDate,
  parseCapAlertDocument,
  parseImdArchiveHtml,
  parseImdCycloneInformationHtml,
  SACHET_HTML_ERROR,
  SACHET_NOT_CONFIGURED_ERROR,
  sanitizeBodyPrefix,
  sanitizeErrorMessage,
  sanitizeUrl,
  SERVER_RESPONSE_BUDGET_MS,
  setServerResponseBudgetMsForTesting,
  validateRssDocument,
  validateSachetFeedUrl,
} from '../api/cyclone';
import { imdProvider } from '../src/services/cyclone/providers/imdProvider';
import { imdPublicProvider } from '../src/services/cyclone/providers/imdPublicProvider';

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
    assert.match(
      resTimeout.providerHealth.imdCyclone.error || '',
      /did not respond within 15 seconds|timed out/i
    );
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
    cycloneIngestionService.resetCache();
    globalThis.fetch = originalFetch;
  }
});

test('21. Upstream network failures preserve sanitized error details with null latency/httpStatus, and RSMC HTTP 200 HTML is never marked LIVE', async () => {
  const originalFetch = globalThis.fetch;
  const originalSachetEnv = process.env.MAUSAM_SACHET_RSS_URL;
  process.env.MAUSAM_SACHET_RSS_URL =
    'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=test-all-india-21';
  cycloneIngestionService.resetCache();

  try {
    // 21a. All upstream fetches reject with TypeError("Failed to fetch")
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const netRes = createMockRes();
    await cycloneHandler(
      { method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } },
      netRes
    );
    const netBody = netRes.getJson();
    assert.equal(netBody.dataStatus, 'UNAVAILABLE');
    for (const key of ['imdCyclone', 'imdWarnings', 'sachet'] as const) {
      assert.equal(netBody.providerHealth[key].status, 'UNAVAILABLE');
      assert.equal(netBody.providerHealth[key].httpStatus, null);
      assert.equal(netBody.providerHealth[key].latencyMs, null);
      assert.equal(netBody.providerHealth[key].lastFetch, null);
      assert.match(netBody.providerHealth[key].error || '', /failed to fetch/i);
    }

    // 21b. RSMC returns HTTP 200 HTML while RSS feeds fail -> must NOT mark LIVE
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('rsmcnewdelhi.imd.gov.in')) {
        return new Response('<!doctype html><html><body>RSMC Home</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('Service Unavailable', { status: 503, statusText: 'Service Unavailable' });
    }) as typeof fetch;

    const rsmcRes = createMockRes();
    await cycloneHandler(
      { method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } },
      rsmcRes
    );
    const rsmcBody = rsmcRes.getJson();
    assert.equal(rsmcBody.dataStatus, 'UNAVAILABLE');
    assert.equal(rsmcBody.providerHealth.imdCyclone.status, 'UNAVAILABLE');
    assert.equal(rsmcBody.providerHealth.imdCyclone.httpStatus, 200);
    assert.match(
      rsmcBody.providerHealth.imdCyclone.error || '',
      /no current parseable cyclone bulletin/i
    );
    assert.match(rsmcBody.providerHealth.imdWarnings.error || '', /HTTP 503/i);
    assert.match(rsmcBody.providerHealth.sachet.error || '', /HTTP 503/i);

    // 21c. imdProvider and imdPublicProvider must return null on HTTP 200 HTML and reject HTML SACHET warnings
    const bulletin = await imdProvider.fetchLatestBulletin();
    assert.equal(bulletin, null, 'RSMC HTML homepage must not fabricate NO STORM WARNING bulletin');
    const pubBulletin = await imdPublicProvider.fetchLatestBulletin();
    assert.equal(pubBulletin, null, 'Public provider must not fabricate NO STORM WARNING from HTML homepage');

    globalThis.fetch = (async () =>
      new Response('<html><body>CAP feed preview</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=UTF-8' },
      })) as typeof fetch;
    const pubWarnings = (await imdPublicProvider.fetchWarnings()) as { status: string; rawAlertsCount: number };
    assert.equal(pubWarnings.status, 'UNAVAILABLE');
    assert.equal(pubWarnings.rawAlertsCount, 0);
  } finally {
    if (originalSachetEnv === undefined) delete process.env.MAUSAM_SACHET_RSS_URL;
    else process.env.MAUSAM_SACHET_RSS_URL = originalSachetEnv;
    cycloneIngestionService.resetCache();
    globalThis.fetch = originalFetch;
  }
});

test('22. RSS/XML validation enforces structure and freshness; empty feed is EMPTY, never fake all-clear', async () => {
  const originalFetch = globalThis.fetch;
  const originalSachetEnv = process.env.MAUSAM_SACHET_RSS_URL;
  process.env.MAUSAM_SACHET_RSS_URL =
    'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=test-all-india-22';
  cycloneIngestionService.resetCache();

  const nowIso = new Date().toISOString();
  const staleIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();

  const freshEmptyRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>SACHET India</title><lastBuildDate>${nowIso}</lastBuildDate></channel></rss>`;
  const staleEmptyRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>SACHET India</title><lastBuildDate>${staleIso}</lastBuildDate></channel></rss>`;
  const staleItemRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>SACHET India</title><lastBuildDate>${nowIso}</lastBuildDate>
    <item><title>Old Alert</title><pubDate>${staleIso}</pubDate></item></channel></rss>`;
  const malformedRss = `<?xml version="1.0"?><rss version="2.0"><channel><item><title>Truncated`;

  assert.equal(validateRssDocument(freshEmptyRss, { contentType: 'application/rss+xml' }).status, 'EMPTY');
  assert.equal(validateRssDocument(staleEmptyRss, { contentType: 'application/xml' }).status, 'EMPTY');
  assert.equal(validateRssDocument(staleItemRss, { contentType: 'application/xml' }).status, 'STALE');
  assert.equal(validateRssDocument(malformedRss, { contentType: 'application/xml' }).status, 'UNAVAILABLE');
  assert.equal(
    validateRssDocument('<!doctype html><html><body>Error</body></html>', { contentType: 'text/html' }).status,
    'UNAVAILABLE'
  );

  try {
    // 22a. Partial provider success: RSMC HTML + IMD CAP 502 + SACHET valid empty RSS -> transport LIVE, alert EMPTY, cyclone UNAVAILABLE
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('rsmcnewdelhi.imd.gov.in')) {
        return new Response('<html><body>Home</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (url.includes('cap-sources.s3.amazonaws.com')) {
        return new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' });
      }
      if (url.includes('FetchXMLFile')) {
        return new Response(freshEmptyRss, {
          status: 200,
          headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
        });
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const partialRes = createMockRes();
    await cycloneHandler(
      { method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } },
      partialRes
    );
    const partialBody = partialRes.getJson();
    assert.equal(partialBody.dataStatus, 'LIVE');
    assert.equal(partialBody.providerHealth.imdCyclone.status, 'UNAVAILABLE');
    assert.equal(partialBody.providerHealth.imdWarnings.status, 'UNAVAILABLE');
    assert.equal(partialBody.providerHealth.sachet.status, 'LIVE');
    assert.equal(partialBody.providerHealth.sachet.providerTransport, 'LIVE');
    assert.equal(partialBody.providerHealth.sachet.documentState, 'EMPTY');
    assert.equal(partialBody.providerHealth.sachet.alertState, 'EMPTY');
    assert.equal(partialBody.verifiedCycloneStatus, 'UNAVAILABLE');
    assert.equal(partialBody.verifiedNoActiveCyclone, false);

    // 22b. ?mode=health exposes apiGatewayReachable, staleCacheAvailable, and separated states
    const healthRes = createMockRes();
    await cycloneHandler(
      { method: 'GET', url: '/api/cyclone?mode=health', query: { mode: 'health' } },
      healthRes
    );
    const healthBody = healthRes.getJson();
    assert.equal(healthRes.getStatus(), 200);
    assert.equal(healthBody.apiGatewayReachable, true);
    assert.equal(healthBody.staleCacheAvailable, true);
    assert.equal(healthBody.providers.sachet.status, 'LIVE');
    assert.equal(healthBody.sachet.alertState, 'EMPTY');
    assert.equal(healthBody.alertState, 'EMPTY');
    assert.equal(healthBody.cycloneSynopticState, 'UNAVAILABLE');

    // 22c. Malformed XML from SACHET must NOT be marked LIVE
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async () =>
      new Response(malformedRss, {
        status: 200,
        headers: { 'Content-Type': 'application/xml' },
      })) as typeof fetch;

    const badRes = createMockRes();
    await cycloneHandler(
      { method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } },
      badRes
    );
    assert.equal(badRes.getJson().dataStatus, 'UNAVAILABLE');
    assert.equal(badRes.getJson().providerHealth.sachet.status, 'UNAVAILABLE');

    // 22d. Stale RSS item timestamp must resolve to STALE (never LIVE)
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (String(input).includes('sachet.ndma.gov.in')) {
        return new Response(staleItemRss, {
          status: 200,
          headers: { 'Content-Type': 'application/xml' },
        });
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const staleRes = createMockRes();
    await cycloneHandler(
      { method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } },
      staleRes
    );
    assert.equal(staleRes.getJson().dataStatus, 'UNAVAILABLE');
    assert.equal(staleRes.getJson().providerHealth.sachet.status, 'STALE');
    assert.equal(staleRes.getJson().providerHealth.sachet.alertState, 'STALE');
  } finally {
    if (originalSachetEnv === undefined) delete process.env.MAUSAM_SACHET_RSS_URL;
    else process.env.MAUSAM_SACHET_RSS_URL = originalSachetEnv;
    cycloneIngestionService.resetCache();
    globalThis.fetch = originalFetch;
  }
});

test('23. Client distinguishes gateway connectivity failure, HTTP 429 Retry-After, and retains cached payload', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => {};

  try {
    // 23a. HTTP 429 with Retry-After header extends cooldown
    const svc429 = createFreshService();
    globalThis.fetch = (async () =>
      new Response('Too Many Requests', {
        status: 429,
        headers: { 'Retry-After': '600' },
      })) as typeof fetch;

    const before429 = Date.now();
    const res429 = await svc429.fetchCycloneData(false);
    assert.equal(res429.dataStatus, 'UNAVAILABLE');
    assert.match(res429.providerHealth.imdCyclone.error || '', /rate limited|429/i);
    assert.ok(svc429.cooldownUntil >= before429 + 590 * 1000, 'Retry-After 600s must be honored');

    // 23b. Unreachable API gateway with verified cached payload preserves CACHED & original lastSync
    const svcCached = createFreshService();
    const verifiedSync = '2026-12-01T08:30:00.000Z';
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(createValidPayload([], verifiedSync, 'LIVE')), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const live = await svcCached.fetchCycloneData(false);
    assert.equal(live.dataStatus, 'LIVE');

    svcCached.lastFetchTime = Date.now() - 10 * 60 * 1000;
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const fallback = await svcCached.fetchCycloneData(false);
    assert.equal(fallback.dataStatus, 'CACHED');
    assert.equal(fallback.lastSync, verifiedSync);
    assert.match(svcCached.lastFailureMessage, /api gateway/i);

    // 23c. fetchGatewayHealth() reports apiGatewayReachable: false when gateway fetch throws
    const healthDown = await svcCached.fetchGatewayHealth();
    assert.equal(healthDown.apiGatewayReachable, false);
    assert.match(healthDown.error || '', /api gateway/i);

    // 23d. sanitizeErrorMessage redacts tokens, query keys, and stack traces
    const sanitized = sanitizeErrorMessage(
      new Error('Fetch failed Bearer secretToken123 https://x.test?api_key=abc999\n    at stack.ts:1:1')
    );
    assert.doesNotMatch(sanitized, /secretToken123|abc999|stack\.ts/);
    assert.match(sanitized, /\[redacted\]/);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

/**
 * Generates a real, structurally valid PDF binary containing plain ASCII text
 * so end-to-end tests exercise the actual pdf-parse library.
 */
function buildMinimalPdf(text: string): Uint8Array {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > 70 && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);

  const ops = lines
    .map((line, i) => {
      const escaped = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
      return i === 0 ? `(${escaped}) Tj` : `T* (${escaped}) Tj`;
    })
    .join('\n');

  const stream = `BT /F1 11 Tf 14 TL 40 720 Td\n${ops}\nET`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(stream, 'ascii')} >> stream\n${stream}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, 'ascii'));
}

function makeArchiveHtml(rowDate: string, href: string, title: string): string {
  return `<!doctype html><html><body><table><tr><td>${rowDate}</td><td><a href="${href}">${title}</a></td></tr></table></body></html>`;
}

function formatDateDdMmYyyyIst(ms: number): string {
  const ist = new Date(ms + 5.5 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(ist.getUTCDate())}-${pad(ist.getUTCMonth() + 1)}-${ist.getUTCFullYear()} ${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())} IST`;
}

function mockResponseWithUrl(
  body: BodyInit | null,
  init: ResponseInit,
  finalUrl: string
): Response {
  const res = new Response(body, init);
  Object.defineProperty(res, 'url', { value: finalUrl, configurable: true });
  return res;
}

test('24. Cyclone failover & archive recovery patch — all 14 regression checks', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => {};

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const freshDateStr = formatDateDdMmYyyyIst(nowMs - 2 * 3600 * 1000);
  const oldDateStr = formatDateDdMmYyyyIst(nowMs - 72 * 3600 * 1000);
  const futureDateStr = formatDateDdMmYyyyIst(nowMs + 24 * 3600 * 1000);

  const freshValidRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>Official CAP</title><lastBuildDate>${nowIso}</lastBuildDate>
    <item><title>Heavy Rain Alert Odisha</title><description>Heavy rainfall warning issued for coastal Odisha.</description><pubDate>${nowIso}</pubDate><link>https://sachet.ndma.gov.in/alert/1</link></item>
    </channel></rss>`;
  const stale2147hIso = new Date(nowMs - 2147 * 3600 * 1000).toISOString();
  const staleImdCapRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>IMD CAP</title><lastBuildDate>${stale2147hIso}</lastBuildDate></channel></rss>`;

  const activeBulletinPdf = buildMinimalPdf(
    'India Meteorological Department National Bulletin: Cyclonic Storm Dana lay centered over Bay of Bengal near 18.2N and 87.6E moving northwest at 14 kmph with wind speed 75-85 kmph gusting to 95 kmph central pressure 992 hPa.'
  );
  const noSystemOutlookPdf = buildMinimalPdf(
    'India Meteorological Department RSMC New Delhi Tropical Weather Outlook: No cyclonic disturbance over Bay of Bengal and Arabian Sea. No active cyclone expected during next 72 hours.'
  );
  const unrelatedPdf = buildMinimalPdf(
    'Annual cafeteria menu and office holiday schedule for administrative staff buildings.'
  );

  // Sanity: URL sanitization & SSRF allowlist
  assert.equal(
    sanitizeUrl('https://mausam.imd.gov.in/bulletin.pdf?token=secret123#frag'),
    'https://mausam.imd.gov.in/bulletin.pdf?token=%5Bredacted%5D'
  );
  assert.equal(isAllowedOfficialImdUrl('https://mausam.imd.gov.in/docs/b.pdf'), true);
  assert.equal(isAllowedOfficialImdUrl('https://rsmcnewdelhi.imd.gov.in/docs/b.pdf'), true);
  assert.equal(isAllowedOfficialImdUrl('http://mausam.imd.gov.in/docs/b.pdf'), false);
  assert.equal(isAllowedOfficialImdUrl('https://127.0.0.1/docs/b.pdf'), false);
  assert.equal(isAllowedOfficialImdUrl('https://evil.example.com/b.pdf'), false);

  // Direct PDF extraction test via pdf-parse
  const parsedPdfText = await extractPdfTextFromBuffer(activeBulletinPdf);
  assert.match(parsedPdfText, /Cyclonic Storm Dana/i);

  try {
    process.env.MAUSAM_SACHET_RSS_URL =
      'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=test-all-india-24';

    // (1) SACHET returns text/html -> UNAVAILABLE with exact CAP XML message
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('sachet.ndma.gov.in')) {
        return mockResponseWithUrl(
          '<html><body>NDMA Portal</body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html;charset=utf-8' } },
          url
        );
      }
      if (url.includes('cap-sources.s3.amazonaws.com')) {
        // (3) IMD CAP empty feed with 2147h-old channel date -> EMPTY (not STALE)
        return mockResponseWithUrl(
          staleImdCapRss,
          { status: 200, headers: { 'Content-Type': 'text/xml' } },
          url
        );
      }
      return new Response('Service Unavailable', { status: 503 });
    }) as typeof fetch;

    const r1Bundle = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r1Bundle);
    const r1 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=health', query: { mode: 'health' } }, r1);
    const h1 = r1.getJson();
    assert.equal(h1.gatewayStatus, 'LIVE');
    assert.equal(h1.providers.sachet.status, 'UNAVAILABLE');
    assert.equal(h1.providers.sachet.error, SACHET_HTML_ERROR);
    assert.equal(h1.providers.imdWarnings.providerTransport, 'LIVE');
    assert.equal(h1.providers.imdWarnings.documentState, 'EMPTY');
    assert.equal(h1.providers.imdWarnings.alertState, 'EMPTY');
    assert.equal(h1.verifiedCycloneStatus, 'UNAVAILABLE');
    assert.equal(h1.verifiedAlertStatus, 'UNAVAILABLE');
    assert.equal(h1.alertState, 'EMPTY');
    // (10) Empty alert feed alone must NEVER fabricate no-cyclone statement
    assert.equal(h1.verifiedNoActiveCyclone, false);

    // (2) SACHET redirects to valid RSS XML -> parses finalUrl & validates LIVE
    // (4) IMD CAP feed current timestamp -> LIVE
    cycloneIngestionService.resetCache();
    const redirectedSachetUrl = 'https://sachet.ndma.gov.in/cap_public_website/rss/v2/rss_india.xml';
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('sachet.ndma.gov.in')) {
        return mockResponseWithUrl(
          freshValidRss,
          { status: 200, headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } },
          redirectedSachetUrl
        );
      }
      if (url.includes('cap-sources.s3.amazonaws.com')) {
        return mockResponseWithUrl(
          freshValidRss,
          { status: 200, headers: { 'Content-Type': 'application/xml' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r2Bundle = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r2Bundle);
    const r2 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=health', query: { mode: 'health' } }, r2);
    const h2 = r2.getJson();
    assert.equal(h2.providers.sachet.status, 'LIVE');
    assert.equal(h2.providers.sachet.finalUrl, redirectedSachetUrl);
    assert.equal(h2.providers.imdWarnings.status, 'LIVE');
    assert.equal(h2.verifiedAlertStatus, 'LIVE');
    // Empty/non-cyclone CAP feed alone must NOT confirm cyclone all-clear!
    assert.equal(h2.verifiedCycloneStatus, 'UNAVAILABLE');
    assert.equal(h2.verifiedNoActiveCyclone, false);

    // (5) IMD archive fresh valid bulletin PDF -> parsed & LIVE
    // (12) Other providers down, IMD archive succeeds -> preserves valid data
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        return mockResponseWithUrl(
          makeArchiveHtml(freshDateStr, '/responsive/docs/national_bulletin_dana.pdf', 'National Bulletin Dana'),
          { status: 200, headers: { 'Content-Type': 'text/html' } },
          url
        );
      }
      if (url.includes('national_bulletin_dana.pdf')) {
        return mockResponseWithUrl(
          activeBulletinPdf.slice(),
          { status: 200, headers: { 'Content-Type': 'application/pdf' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    // Refresh archive via dedicated ?mode=archive endpoint, then verify ?mode=bundle reuses it without blocking
    const r5Arch = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=archive&force=1', query: { mode: 'archive', force: '1' } }, r5Arch);
    assert.equal(r5Arch.getJson().status, 'LIVE');

    const r5 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r5);
    const b5 = r5.getJson();
    assert.equal(b5.dataStatus, 'LIVE');
    assert.equal(b5.verifiedCycloneStatus, 'LIVE');
    assert.equal(b5.providerHealth.imdArchive.status, 'LIVE');
    assert.equal(b5.providerHealth.imdArchive.documentUrl, 'https://mausam.imd.gov.in/responsive/docs/national_bulletin_dana.pdf');
    assert.equal(b5.systems.length, 1);
    assert.match(b5.systems[0].name, /Dana/i);

    // (11) Cached payload remains CACHED with original verified timestamp during subsequent outage
    const originalSync = b5.lastSync;
    if ((cycloneIngestionService as any).archiveCache) {
      (cycloneIngestionService as any).archiveCache.cachedAtMs = Date.now() - 31 * 60 * 1000;
    }
    globalThis.fetch = (async () => new Response('Down', { status: 503 })) as typeof fetch;
    const r11 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r11);
    const b11 = r11.getJson();
    assert.equal(b11.dataStatus, 'CACHED');
    assert.equal(b11.lastSync, originalSync);
    assert.equal(b11.systems.length, 1);

    // (6) IMD archive old bulletin -> STALE WITHOUT downloading old PDF
    cycloneIngestionService.resetCache();
    let downloadedOldPdf = false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        return mockResponseWithUrl(
          makeArchiveHtml(oldDateStr, '/responsive/docs/old_bulletin.pdf', 'Old National Bulletin'),
          { status: 200, headers: { 'Content-Type': 'text/html' } },
          url
        );
      }
      if (url.includes('old_bulletin.pdf')) {
        downloadedOldPdf = true;
        return new Response(activeBulletinPdf, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const evalOld = await cycloneIngestionService.fetchImdBulletinArchive(nowIso, nowMs);
    assert.equal(evalOld.health.status, 'STALE');
    assert.equal(downloadedOldPdf, false, 'Must not download stale PDF older than 24h');

    // (7) IMD archive link returns homepage HTML instead of PDF -> ERROR
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        return mockResponseWithUrl(
          makeArchiveHtml(freshDateStr, '/responsive/docs/fake_pdf.pdf', 'National Bulletin'),
          { status: 200, headers: { 'Content-Type': 'text/html' } },
          url
        );
      }
      if (url.includes('fake_pdf.pdf')) {
        return mockResponseWithUrl(
          '<!doctype html><html><body>Homepage</body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const evalHtmlPdf = await cycloneIngestionService.fetchImdBulletinArchive(nowIso, nowMs);
    assert.equal(evalHtmlPdf.health.status, 'ERROR');
    assert.match(evalHtmlPdf.health.error || '', /non-pdf/i);

    // (8) PDF contains no cyclone bulletin structure -> rejected (ERROR)
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        return mockResponseWithUrl(
          makeArchiveHtml(freshDateStr, '/responsive/docs/non_bulletin.pdf', 'National Bulletin'),
          { status: 200, headers: { 'Content-Type': 'text/html' } },
          url
        );
      }
      if (url.includes('non_bulletin.pdf')) {
        return mockResponseWithUrl(
          unrelatedPdf,
          { status: 200, headers: { 'Content-Type': 'application/pdf' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const evalBadPdf = await cycloneIngestionService.fetchImdBulletinArchive(nowIso, nowMs);
    assert.equal(evalBadPdf.health.status, 'ERROR');
    assert.match(evalBadPdf.health.error || '', /coherent official cyclone bulletin/i);

    // (9) Valid current official outlook explicitly indicates no cyclonic disturbance -> verified no-system state
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        return mockResponseWithUrl(
          makeArchiveHtml(freshDateStr, '/responsive/docs/two_outlook.pdf', 'Tropical Weather Outlook'),
          { status: 200, headers: { 'Content-Type': 'text/html' } },
          url
        );
      }
      if (url.includes('two_outlook.pdf')) {
        return mockResponseWithUrl(
          noSystemOutlookPdf,
          { status: 200, headers: { 'Content-Type': 'application/pdf' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r9Arch = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=archive&force=1', query: { mode: 'archive', force: '1' } }, r9Arch);
    assert.equal(r9Arch.getJson().status, 'LIVE');

    const r9Bundle = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r9Bundle);
    const r9 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=health', query: { mode: 'health' } }, r9);
    const h9 = r9.getJson();
    assert.equal(h9.verifiedCycloneStatus, 'LIVE');
    assert.equal(h9.verifiedNoActiveCyclone, true);

    const directEval = evaluateBulletinText(
      'India Meteorological Department RSMC New Delhi: No active cyclonic disturbance over Bay of Bengal.',
      {
        title: 'RSMC Tropical Weather Outlook',
        issuedAt: nowIso,
        documentUrl: 'https://mausam.imd.gov.in/responsive/docs/two.pdf',
        fetchedAt: nowIso,
      }
    );
    assert.equal(directEval.valid, true);
    assert.equal(directEval.verifiedNoActiveCyclone, true);

    // (13) Future-dated issue timestamp -> rejected as invalid (both archive & RSS)
    const futureNorm = normalizeOfficialIstDate(futureDateStr, nowMs);
    assert.equal(futureNorm.iso, null);
    assert.match(futureNorm.rejectedReason || '', /future-dated/i);

    const futureHtml = parseImdArchiveHtml(
      makeArchiveHtml(futureDateStr, '/responsive/docs/future.pdf', 'Future Bulletin'),
      'https://mausam.imd.gov.in/',
      nowMs
    );
    assert.equal(futureHtml.candidate, null);

    const futureRssIso = new Date(nowMs + 24 * 3600 * 1000).toISOString();
    const futureRssRes = validateRssDocument(
      `<rss version="2.0"><channel><lastBuildDate>${futureRssIso}</lastBuildDate></channel></rss>`,
      { contentType: 'application/xml', nowMs }
    );
    assert.equal(futureRssRes.status, 'UNAVAILABLE');
    assert.match(futureRssRes.error || '', /future/i);

    // (14) HTTP 429 -> honors Retry-After and prevents retry storm
    const svc429 = createFreshService();
    let calls429 = 0;
    globalThis.fetch = (async () => {
      calls429 += 1;
      return new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '420' } });
    }) as typeof fetch;

    await svc429.fetchCycloneData(false);
    await svc429.fetchCycloneData(false); // must be blocked by cooldown
    assert.equal(calls429, 1, 'Second request inside Retry-After cooldown must not hit server');
  } finally {
    delete process.env.MAUSAM_SACHET_RSS_URL;
    cycloneIngestionService.resetCache();
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('25. Item-level RSS freshness, linked CAP <sent>, ETag/304, bodyPrefix & archive retry/TTL safeguards', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => {};

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const freshItemIso = new Date(nowMs - 2 * 3600 * 1000).toISOString();
  const stale48hIso = new Date(nowMs - 48 * 3600 * 1000).toISOString();
  const stale2148hIso = new Date(nowMs - 2148 * 3600 * 1000).toISOString();
  const freshDateStr = formatDateDdMmYyyyIst(nowMs - 2 * 3600 * 1000);

  const activeBulletinPdf = buildMinimalPdf(
    'India Meteorological Department National Bulletin: Cyclonic Storm Dana lay centered over Bay of Bengal near 18.2N and 87.6E moving northwest at 14 kmph with wind speed 75-85 kmph gusting to 95 kmph central pressure 992 hPa.'
  );

  // Direct helper checks: CAP XML allowlist, <sent> extraction, sanitized bodyPrefix
  assert.equal(isAllowedCapXmlUrl('https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=123'), true);
  assert.equal(isAllowedCapXmlUrl('https://cap-sources.s3.amazonaws.com/in-imd-en/alert.xml'), true);
  assert.equal(isAllowedCapXmlUrl('http://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=123'), false);
  assert.equal(isAllowedCapXmlUrl('https://evil.example.com/alert.xml'), false);

  assert.equal(
    extractCapSentTimestamp(`<alert><sent>${freshItemIso}</sent></alert>`, nowMs),
    freshItemIso
  );
  assert.equal(
    extractCapSentTimestamp(`<alert><sent>${new Date(nowMs + 48 * 3600 * 1000).toISOString()}</sent></alert>`, nowMs),
    null,
    'Future CAP <sent> must be rejected'
  );

  const dirtyHtml = `<!doctype html><html><body>Visit https://sachet.ndma.gov.in/api?token=supersecret999&key=abc123 ${'x'.repeat(300)}</body></html>`;
  const cleanPrefix = sanitizeBodyPrefix(dirtyHtml, 200);
  assert.ok(cleanPrefix && cleanPrefix.length <= 200, 'bodyPrefix must be capped at 200 chars');
  assert.doesNotMatch(cleanPrefix, /supersecret999|abc123/);

  // (a) Item-level timestamp overrides channel pubDate in BOTH directions
  const staleItemFreshChannel = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>IMD CAP</title><pubDate>${nowIso}</pubDate>
    <item><title>Old Alert</title><description>Old rain warning.</description><pubDate>${stale48hIso}</pubDate></item>
    </channel></rss>`;
  const resStaleItem = validateRssDocument(staleItemFreshChannel, { contentType: 'text/xml', nowMs });
  assert.equal(resStaleItem.status, 'STALE', 'Fresh channel pubDate must NOT mask stale items');
  assert.equal(resStaleItem.itemCount, 1);
  assert.equal(resStaleItem.newestItemAt, stale48hIso);
  assert.equal(resStaleItem.channelPubDate, nowIso);

  const freshItemStaleChannel = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>IMD CAP</title><pubDate>${stale2148hIso}</pubDate>
    <item><title>Current Heavy Rain Alert</title><description>Fresh warning.</description><pubDate>${freshItemIso}</pubDate></item>
    </channel></rss>`;
  const resFreshItem = validateRssDocument(freshItemStaleChannel, { contentType: 'text/xml', nowMs });
  assert.equal(resFreshItem.status, 'LIVE', 'Stale channel pubDate must NOT hide a fresh item');
  assert.equal(resFreshItem.itemCount, 1);
  assert.equal(resFreshItem.newestItemAt, freshItemIso);
  assert.equal(resFreshItem.channelPubDate, stale2148hIso);

  // (b) Empty RSS with stale channel metadata preserves channelPubDate & reports EMPTY truthfully
  const emptyStaleRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>IMD CAP</title><pubDate>${stale2148hIso}</pubDate><lastBuildDate>${stale2148hIso}</lastBuildDate></channel></rss>`;
  const resEmpty = validateRssDocument(emptyStaleRss, { contentType: 'text/xml', nowMs });
  assert.equal(resEmpty.status, 'EMPTY');
  assert.equal(resEmpty.itemCount, 0);
  assert.equal(resEmpty.newestItemAt, null);
  assert.equal(resEmpty.channelPubDate, stale2148hIso);
  assert.equal(resEmpty.ageHours, null);
  assert.equal(resEmpty.error, null);

  try {
    process.env.MAUSAM_SACHET_RSS_URL =
      'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=test-all-india-25';
    // (c) Item lacks pubDate -> linked official CAP XML <sent> is fetched; untrusted host is skipped
    cycloneIngestionService.resetCache();
    let fetchedEvilCap = false;
    let fetchedOfficialCap = false;
    const rssWithLinkedCap = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>IMD CAP</title><pubDate>${stale2148hIso}</pubDate>
      <item><title>Untrusted Link</title><link>https://evil.example.com/fake.xml</link></item>
      <item><title>Cyclone Warning Odisha</title><description>Coastal warning.</description><link>https://cap-sources.s3.amazonaws.com/in-imd-en/latest.xml</link></item>
      </channel></rss>`;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('evil.example.com')) {
        fetchedEvilCap = true;
        return new Response(`<alert><sent>${nowIso}</sent></alert>`, { status: 200 });
      }
      if (url.includes('in-imd-en/latest.xml')) {
        fetchedOfficialCap = true;
        return new Response(`<alert><sent>${freshItemIso}</sent></alert>`, {
          status: 200,
          headers: { 'Content-Type': 'application/xml' },
        });
      }
      if (url.includes('cap-sources.s3.amazonaws.com/in-imd-en/rss.xml')) {
        return mockResponseWithUrl(
          rssWithLinkedCap,
          { status: 200, headers: { 'Content-Type': 'text/xml', ETag: '"imd-v1"' } },
          url
        );
      }
      if (url.includes('sachet.ndma.gov.in')) {
        // (e) SACHET returns HTML -> UNAVAILABLE with sanitized bodyPrefix retained
        return mockResponseWithUrl(
          dirtyHtml,
          { status: 200, headers: { 'Content-Type': 'text/html;charset=UTF-8' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const rCapBundle = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, rCapBundle);
    const rCap = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=health', query: { mode: 'health' } }, rCap);
    const hCap = rCap.getJson();
    assert.equal(fetchedEvilCap, false, 'Untrusted CAP XML host must never be fetched');
    assert.equal(fetchedOfficialCap, true, 'Allowlisted CAP XML link must be fetched for missing pubDate');
    assert.equal(hCap.providers.imdWarnings.status, 'LIVE');
    assert.equal(hCap.providers.imdWarnings.newestItemAt, freshItemIso);
    assert.equal(hCap.providers.imdWarnings.channelPubDate, stale2148hIso);
    assert.equal(hCap.providers.imdWarnings.itemCount, 2);
    assert.equal(hCap.providers.sachet.status, 'UNAVAILABLE');
    assert.ok(hCap.providers.sachet.bodyPrefix && hCap.providers.sachet.bodyPrefix.length <= 200);
    assert.doesNotMatch(hCap.providers.sachet.bodyPrefix, /supersecret999|abc123/);

    // (d) ETag / If-None-Match + HTTP 304 reuses cached RSS items and re-checks freshness
    let capturedIfNoneMatch: string | null = null;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('cap-sources.s3.amazonaws.com/in-imd-en/rss.xml')) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        capturedIfNoneMatch = hdrs['If-None-Match'] || null;
        return mockResponseWithUrl(null, { status: 304, headers: { ETag: '"imd-v1"' } }, url);
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r304Bundle = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r304Bundle);
    const r304 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=health', query: { mode: 'health' } }, r304);
    const h304 = r304.getJson();
    assert.equal(capturedIfNoneMatch, '"imd-v1"', 'Conditional request must send If-None-Match');
    assert.equal(h304.providers.imdWarnings.httpStatus, 304);
    assert.equal(h304.providers.imdWarnings.notModified, true);
    assert.equal(h304.providers.imdWarnings.status, 'LIVE');

    // (f) Archive bounded retry: 503 retries once -> succeeds (retryCount: 1); 404 does NOT retry; TTL cache skips duplicate fetch
    cycloneIngestionService.resetCache();
    let archiveCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        archiveCalls += 1;
        if (archiveCalls === 1) {
          return new Response('Temporary Error', { status: 503 });
        }
        return mockResponseWithUrl(
          makeArchiveHtml(freshDateStr, '/responsive/docs/dana_retry.pdf', 'National Bulletin Dana'),
          { status: 200, headers: { 'Content-Type': 'text/html', ETag: '"arch-1"' } },
          url
        );
      }
      if (url.includes('dana_retry.pdf')) {
        return mockResponseWithUrl(
          activeBulletinPdf.slice(),
          { status: 200, headers: { 'Content-Type': 'application/pdf' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const archRetry = await cycloneIngestionService.fetchImdBulletinArchive(nowIso, nowMs, false);
    assert.equal(archiveCalls, 2, 'Transient 503 must retry exactly once');
    assert.equal(archRetry.health.status, 'LIVE');
    assert.equal(archRetry.health.retryCount, 1);

    // Subsequent non-forced call within 5-min TTL must hit archive cache without fetching
    const archCached = await cycloneIngestionService.fetchImdBulletinArchive(nowIso, nowMs + 60_000, false);
    assert.equal(archiveCalls, 2, 'TTL cache must prevent duplicate archive fetches');
    assert.equal(archCached.health.status, 'LIVE');

    // Forced call sends If-None-Match and honors HTTP 304
    let archiveIfNoneMatch: string | null = null;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        archiveIfNoneMatch = hdrs['If-None-Match'] || null;
        return mockResponseWithUrl(null, { status: 304, headers: { ETag: '"arch-1"' } }, url);
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const arch304 = await cycloneIngestionService.fetchImdBulletinArchive(nowIso, nowMs + 120_000, true);
    assert.equal(archiveIfNoneMatch, '"arch-1"');
    assert.equal(arch304.health.httpStatus, 304);
    assert.equal(arch304.health.notModified, true);
    assert.equal(arch304.health.status, 'LIVE');

    // HTTP 404 must NOT retry
    cycloneIngestionService.resetCache();
    let calls404 = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        calls404 += 1;
        return new Response('Not Found', { status: 404 });
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const arch404 = await cycloneIngestionService.fetchImdBulletinArchive(nowIso, nowMs, true);
    assert.equal(calls404, 1, 'HTTP 4xx must never trigger a retry');
    assert.equal(arch404.health.status, 'UNAVAILABLE');
    assert.equal(arch404.health.httpStatus, 404);
    assert.equal(arch404.health.retryCount, 0);
  } finally {
    delete process.env.MAUSAM_SACHET_RSS_URL;
    cycloneIngestionService.resetCache();
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('26. Gateway timeout protection, body-stall abort, 8.5s budget, fast health & error classification (12 checks)', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const originalImdKey = process.env.IMD_API_KEY;
  const originalImdUrl = process.env.IMD_API_URL;
  const originalSachetEnv = process.env.MAUSAM_SACHET_RSS_URL;
  process.env.MAUSAM_SACHET_RSS_URL =
    'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=test-all-india-26';
  console.warn = () => {};

  const nowIso = new Date().toISOString();
  const freshValidRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>Official CAP</title><pubDate>${nowIso}</pubDate>
    <item><title>Heavy Rain Alert</title><description>Heavy rain expected.</description><pubDate>${nowIso}</pubDate></item>
    </channel></rss>`;

  try {
    // (1) fetch() resolves headers but response.text() never resolves -> aborts within configured timeout
    globalThis.fetch = (async () =>
      ({
        ok: true,
        status: 200,
        statusText: 'OK',
        url: 'https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml',
        headers: new Headers({ 'content-type': 'application/rss+xml' }),
        text: () => new Promise<string>(() => {}),
      }) as unknown as Response) as typeof fetch;

    const stallStart = Date.now();
    const stallRes = await (cycloneIngestionService as any).fetchWithTimeout(
      'https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml',
      150
    );
    const stallElapsed = Date.now() - stallStart;
    assert.equal(stallRes.ok, false);
    assert.equal(stallRes.status, 0);
    assert.match(stallRes.error || '', /timed out/i);
    assert.ok(stallElapsed < 1000, `Stalled body read must abort quickly (took ${stallElapsed}ms)`);

    // (2) fetch() rejects immediately with TypeError('Failed to fetch') -> structured failure, no throw
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const netFailRes = await (cycloneIngestionService as any).fetchWithTimeout(
      'https://cap-sources.s3.amazonaws.com/in-imd-en/rss.xml',
      500
    );
    assert.equal(netFailRes.ok, false);
    assert.equal(netFailRes.status, 0);
    assert.match(netFailRes.error || '', /Failed to fetch/i);

    // (3) One provider stalls, two respond quickly -> bundle completes within total budget
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('rsmcnewdelhi.imd.gov.in')) {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      return mockResponseWithUrl(
        freshValidRss,
        { status: 200, headers: { 'Content-Type': 'application/rss+xml' } },
        url
      );
    }) as typeof fetch;

    const t3 = Date.now();
    const r3 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r3);
    const e3 = Date.now() - t3;
    const b3 = r3.getJson();
    assert.ok(e3 < 8500, `Bundle must finish within 8.5s budget (took ${e3}ms)`);
    assert.equal(b3.dataStatus, 'LIVE');
    assert.equal(b3.providerHealth.imdCyclone.status, 'UNAVAILABLE');
    assert.equal(b3.providerHealth.imdWarnings.status, 'LIVE');
    assert.equal(b3.providerHealth.sachet.status, 'LIVE');

    // (4) & (8) All three providers stall with NO cache -> valid JSON UNAVAILABLE within 10s, never NO_ACTIVE_SYSTEM
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as typeof fetch;

    const t4 = Date.now();
    const r4 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r4);
    const e4 = Date.now() - t4;
    const b4 = r4.getJson();
    assert.ok(e4 < 10000, `All-stalled bundle must return within 10s (took ${e4}ms)`);
    assert.equal(r4.getStatus(), 200);
    assert.equal(b4.dataStatus, 'UNAVAILABLE');
    assert.equal(b4.verifiedNoActiveCyclone, false);

    // mode=active must also return DATA_UNAVAILABLE, never fabricated NO_ACTIVE_SYSTEM
    const rAct = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=active&force=1', query: { mode: 'active', force: '1' } }, rAct);
    assert.equal(rAct.getJson().status, 'DATA_UNAVAILABLE');

    // (5) Archive provider is slow/never responds -> bundle does NOT call or wait for archive
    cycloneIngestionService.resetCache();
    let archiveCalledByBundle = false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cyclone_bulletin_archive.php')) {
        archiveCalledByBundle = true;
        return new Promise<Response>(() => {});
      }
      return mockResponseWithUrl(
        freshValidRss,
        { status: 200, headers: { 'Content-Type': 'application/rss+xml' } },
        url
      );
    }) as typeof fetch;

    const t5 = Date.now();
    const r5 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r5);
    assert.equal(archiveCalledByBundle, false, 'Bundle route must NEVER block on archive scraping');
    assert.ok(Date.now() - t5 < 2000, 'Bundle route must finish promptly when public feeds are fast');
    assert.equal(r5.getJson().dataStatus, 'LIVE');

    // (6) Authenticated IMD API is slow -> runs concurrently; public providers still resolve inside budget
    process.env.IMD_API_KEY = 'test-key-never-real';
    process.env.IMD_API_URL = 'https://mock-imd-api.invalid';
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('mock-imd-api.invalid')) {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      return mockResponseWithUrl(
        freshValidRss,
        { status: 200, headers: { 'Content-Type': 'application/rss+xml' } },
        url
      );
    }) as typeof fetch;

    const t6 = Date.now();
    const r6 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r6);
    const b6 = r6.getJson();
    assert.ok(Date.now() - t6 < 8500, 'Slow auth IMD API must stay within total budget');
    assert.equal(b6.dataStatus, 'LIVE');
    assert.equal(b6.providerHealth.imdCyclone.status, 'UNAVAILABLE');
    assert.equal(b6.providerHealth.sachet.status, 'LIVE');
    delete process.env.IMD_API_KEY;
    delete process.env.IMD_API_URL;

    // (7) Cached payload exists and providers stall -> returns CACHED with original lastSync timestamp
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) =>
      mockResponseWithUrl(
        freshValidRss,
        { status: 200, headers: { 'Content-Type': 'application/rss+xml' } },
        String(input)
      )) as typeof fetch;
    const rSeed = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, rSeed);
    const originalVerifiedSync = rSeed.getJson().lastSync;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as typeof fetch;
    const rCached = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, rCached);
    const bCached = rCached.getJson();
    assert.equal(bCached.dataStatus, 'CACHED');
    assert.equal(bCached.lastSync, originalVerifiedSync);

    // (9) mode=health returns promptly with ZERO upstream fetches (even on cold cache -> UNKNOWN)
    cycloneIngestionService.resetCache();
    let healthUpstreamCalls = 0;
    globalThis.fetch = (async () => {
      healthUpstreamCalls += 1;
      return new Response('Should not be called', { status: 500 });
    }) as typeof fetch;

    const t9 = Date.now();
    const rHealth = createMockRes();
    await cycloneHandler(
      {
        method: 'GET',
        url: '/api/cyclone?mode=health',
        query: { mode: 'health' },
        headers: { 'x-mausam-request-id': 'req-test-health-1' },
      },
      rHealth
    );
    const hJson = rHealth.getJson();
    assert.equal(healthUpstreamCalls, 0, 'mode=health must perform zero upstream fetches');
    assert.ok(Date.now() - t9 < 250, 'mode=health must respond immediately');
    assert.equal(hJson.gateway.status, 'LIVE');
    assert.equal(hJson.gateway.requestId, 'req-test-health-1');
    assert.equal(hJson.ingestion.status, 'IDLE');
    assert.equal(hJson.cache.available, false);
    assert.equal(hJson.providers.imdCyclone.status, 'UNKNOWN');

    // (10) HTTP 200 application/json with provider UNAVAILABLE is classified as upstream outage, NOT gateway timeout
    const client10 = createFreshService();
    let capturedReqId = '';
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const hdrs = (init?.headers || {}) as Record<string, string>;
      capturedReqId = hdrs['X-MAUSAM-Request-ID'] || '';
      return new Response(JSON.stringify(createValidPayload([], nowIso, 'UNAVAILABLE')), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
    const p10 = await client10.fetchCycloneData(true);
    assert.ok(capturedReqId.length > 0, 'Client must send X-MAUSAM-Request-ID header');
    assert.equal(p10.dataStatus, 'UNAVAILABLE');
    assert.match(client10.lastFailureMessage, /upstream provider outage/i);
    assert.doesNotMatch(client10.lastFailureMessage, /gateway timed out|15s/i);

    // (11) HTTP 504 is classified as gateway/function timeout
    const client11 = createFreshService();
    globalThis.fetch = (async () =>
      new Response('Gateway Timeout', { status: 504, statusText: 'Gateway Timeout' })) as typeof fetch;
    const p11 = await client11.fetchCycloneData(true);
    assert.equal(p11.dataStatus, 'UNAVAILABLE');
    assert.match(client11.lastFailureMessage, /HTTP 504.*timeout/i);

    // (12) Timeout timers are always cleared in finally (both success and error paths)
    const activeTimers = new Set<any>();
    globalThis.setTimeout = ((fn: (...args: any[]) => void, ms?: number, ...args: any[]) => {
      const id = originalSetTimeout(() => {
        activeTimers.delete(id);
        fn(...args);
      }, ms);
      activeTimers.add(id);
      return id;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((id: any) => {
      activeTimers.delete(id);
      originalClearTimeout(id);
    }) as typeof clearTimeout;

    globalThis.fetch = (async () =>
      new Response('<rss version="2.0"><channel></channel></rss>', {
        status: 200,
        headers: { 'Content-Type': 'application/xml' },
      })) as typeof fetch;
    await (cycloneIngestionService as any).fetchWithTimeout('https://example.com/ok', 5000);
    assert.equal(activeTimers.size, 0, 'Timer must be cleared on successful fetchWithTimeout');

    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    await (cycloneIngestionService as any).fetchWithTimeout('https://example.com/fail', 5000);
    assert.equal(activeTimers.size, 0, 'Timer must be cleared on failed fetchWithTimeout');
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
    if (originalImdKey === undefined) delete process.env.IMD_API_KEY;
    else process.env.IMD_API_KEY = originalImdKey;
    if (originalImdUrl === undefined) delete process.env.IMD_API_URL;
    else process.env.IMD_API_URL = originalImdUrl;
    if (originalSachetEnv === undefined) delete process.env.MAUSAM_SACHET_RSS_URL;
    else process.env.MAUSAM_SACHET_RSS_URL = originalSachetEnv;
    cycloneIngestionService.resetCache();
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('27. Single-flight deduplication, hard 10s handler deadline, cached fallback, health independence, lazy pdf-parse & no unhandledRejection', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const originalGetCyclonePayload = cycloneIngestionService.getCyclonePayload.bind(cycloneIngestionService);
  const originalImdKey = process.env.IMD_API_KEY;
  const originalImdUrl = process.env.IMD_API_URL;
  const originalSachetEnv = process.env.MAUSAM_SACHET_RSS_URL;
  process.env.MAUSAM_SACHET_RSS_URL =
    'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=test-all-india-27';
  console.warn = () => {};

  const nowIso = new Date().toISOString();
  const freshValidRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>Official CAP</title><pubDate>${nowIso}</pubDate>
    <item><title>Heavy Rain Alert</title><description>Heavy rain expected.</description><pubDate>${nowIso}</pubDate></item>
    </channel></rss>`;

  try {
    assert.equal(SERVER_RESPONSE_BUDGET_MS, 10_000, 'Production response deadline must be 10s');

    // (1) Server single-flight: two concurrent calls share ONE upstream ingestion run
    cycloneIngestionService.resetCache();
    let fetchCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 40));
      return mockResponseWithUrl(
        freshValidRss,
        { status: 200, headers: { 'Content-Type': 'application/rss+xml' } },
        String(input)
      );
    }) as typeof fetch;

    const [pA, pB] = await Promise.all([
      cycloneIngestionService.getCyclonePayload(true, 'sf-1'),
      cycloneIngestionService.getCyclonePayload(true, 'sf-2'),
    ]);
    assert.equal(
      fetchCount,
      4,
      'Two concurrent bundle calls must trigger only ONE set of configured provider fetches (RSMC + IMD Info + IMD CAP + SACHET)'
    );
    assert.strictEqual(pA, pB, 'Both concurrent callers must share the same promise result');

    // (2) Handler hard response deadline (using fast 40ms test deadline; production stays 10,000ms)
    cycloneIngestionService.resetCache();
    setServerResponseBudgetMsForTesting(40);
    (cycloneIngestionService as any).getCyclonePayload = () => new Promise(() => {});

    const dStart = Date.now();
    const dRes = createMockRes();
    await cycloneHandler(
      {
        method: 'GET',
        url: '/api/cyclone?mode=bundle',
        query: { mode: 'bundle' },
        headers: { 'x-mausam-request-id': 'deadline-test-1' },
      },
      dRes
    );
    const dElapsed = Date.now() - dStart;
    const dJson = dRes.getJson();
    assert.ok(dElapsed < 1000, `Deadline fallback must respond promptly (took ${dElapsed}ms)`);
    assert.equal(dRes.getStatus(), 200);
    assert.match(dRes.getHeader('content-type') || '', /application\/json/i);
    assert.equal(dRes.getHeader('x-mausam-request-id'), 'deadline-test-1');
    assert.equal(dRes.getHeader('x-mausam-gateway-deadline'), '40');
    assert.match(dRes.getHeader('server-timing') || '', /^app;dur=\d+/);
    assert.equal(dJson.dataStatus, 'UNAVAILABLE');
    assert.equal(dJson.verifiedNoActiveCyclone, false);
    assert.equal(dJson.regionalWarnings.length, 36);
    assert.ok(
      dJson.regionalWarnings.every((r: any) => r.status === 'DATA_UNAVAILABLE' && r.warningLevel === 'UNKNOWN'),
      'All 36 regions must be DATA_UNAVAILABLE / UNKNOWN (never NO_WARNING) on deadline fallback'
    );

    // (3) Cached deadline fallback preserves original verified lastSync
    (cycloneIngestionService as any).getCyclonePayload = originalGetCyclonePayload;
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) =>
      mockResponseWithUrl(
        freshValidRss,
        { status: 200, headers: { 'Content-Type': 'application/rss+xml' } },
        String(input)
      )) as typeof fetch;

    setServerResponseBudgetMsForTesting(10_000);
    const seedRes = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, seedRes);
    const verifiedSync = seedRes.getJson().lastSync;

    setServerResponseBudgetMsForTesting(40);
    (cycloneIngestionService as any).getCyclonePayload = () => new Promise(() => {});
    const cRes = createMockRes();
    await cycloneHandler(
      { method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } },
      cRes
    );
    const cJson = cRes.getJson();
    assert.equal(cJson.dataStatus, 'CACHED');
    assert.equal(cJson.lastSync, verifiedSync, 'Cached deadline fallback must preserve original lastSync');

    // (4) Health independence: mode=health returns immediately even when getCyclonePayload hangs
    let healthFetchCalls = 0;
    globalThis.fetch = (async () => {
      healthFetchCalls += 1;
      return new Response('nope', { status: 500 });
    }) as typeof fetch;
    const hStart = Date.now();
    const hRes = createMockRes();
    await cycloneHandler(
      {
        method: 'GET',
        url: '/api/cyclone?mode=health',
        query: { mode: 'health' },
        headers: { 'x-mausam-request-id': 'health-indep-1' },
      },
      hRes
    );
    assert.ok(Date.now() - hStart < 150, 'mode=health must not wait for hanging getCyclonePayload');
    assert.equal(healthFetchCalls, 0);
    assert.match(hRes.getHeader('server-timing') || '', /^app;dur=\d+/);
    assert.equal(hRes.getHeader('x-mausam-request-id'), 'health-indep-1');

    // (5) PDF parser is lazy-loaded (never imported statically at top level of api/cyclone.ts)
    const apiSource = fs.readFileSync(path.resolve(process.cwd(), 'api/cyclone.ts'), 'utf8');
    assert.doesNotMatch(
      apiSource,
      /^\s*import\s+.*from\s+['"]pdf-parse['"]/m,
      'pdf-parse must NOT be imported statically at top level of api/cyclone.ts'
    );
    assert.match(
      apiSource,
      /await\s+import\(\s*['"]pdf-parse['"]\s*\)/,
      'extractPdfTextFromBuffer must dynamically import pdf-parse'
    );

    // (6) No unhandledRejection when underlying ingestion rejects after handler deadline won
    let unhandledCount = 0;
    const onUnhandled = () => {
      unhandledCount += 1;
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      cycloneIngestionService.resetCache();
      setServerResponseBudgetMsForTesting(30);
      (cycloneIngestionService as any).getCyclonePayload = () =>
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error('late boom after deadline')), 80);
        });

      const lateRes = createMockRes();
      await cycloneHandler(
        { method: 'GET', url: '/api/cyclone?mode=bundle', query: { mode: 'bundle' } },
        lateRes
      );
      assert.equal(lateRes.getJson().dataStatus, 'UNAVAILABLE');
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(unhandledCount, 0, 'Late rejection after deadline must not emit unhandledRejection');
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  } finally {
    if (originalImdKey === undefined) delete process.env.IMD_API_KEY;
    else process.env.IMD_API_KEY = originalImdKey;
    if (originalImdUrl === undefined) delete process.env.IMD_API_URL;
    else process.env.IMD_API_URL = originalImdUrl;
    if (originalSachetEnv === undefined) delete process.env.MAUSAM_SACHET_RSS_URL;
    else process.env.MAUSAM_SACHET_RSS_URL = originalSachetEnv;
    setServerResponseBudgetMsForTesting(null);
    (cycloneIngestionService as any).getCyclonePayload = originalGetCyclonePayload;
    cycloneIngestionService.resetCache();
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('28. Semantic feed verification: SACHET CAP XML/304/config, empty IMD CAP, cycloneinformation.php outlook & all 14 checks', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const originalSachetEnv = process.env.MAUSAM_SACHET_RSS_URL;
  console.warn = () => {};

  const nowMs = Date.now();
  const freshSentIso = new Date(nowMs - 2 * 3600 * 1000).toISOString();
  const freshSentLaterIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
  const staleItemIso = new Date(nowMs - 48 * 3600 * 1000).toISOString();
  const staleChannelIso = new Date(nowMs - 2193 * 3600 * 1000).toISOString();
  const freshDateStr = formatDateDdMmYyyyIst(nowMs - 2 * 3600 * 1000);
  const oldDateStr = formatDateDdMmYyyyIst(nowMs - 72 * 3600 * 1000);

  const emptyOldImdRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>IMD CAP</title><pubDate>${staleChannelIso}</pubDate><lastBuildDate>${staleChannelIso}</lastBuildDate></channel></rss>`;
  const staleItemImdRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>IMD CAP</title><pubDate>${new Date(nowMs).toISOString()}</pubDate>
    <item><title>Old Rain Alert</title><pubDate>${staleItemIso}</pubDate></item></channel></rss>`;
  const freshItemImdRss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>IMD CAP</title><pubDate>${staleChannelIso}</pubDate>
    <item><title>Heavy Rain Alert Odisha</title><description>Heavy rain expected in coastal Odisha.</description><pubDate>${freshSentIso}</pubDate></item></channel></rss>`;

  const sampleCapXml = `<?xml version="1.0" encoding="UTF-8"?>
    <alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
      <identifier>IN-NDMA-2026-001</identifier>
      <sender>ndma@sachet.ndma.gov.in</sender>
      <sent>${freshSentIso}</sent>
      <status>Actual</status>
      <msgType>Alert</msgType>
      <scope>Public</scope>
      <info>
        <event>Heavy Rainfall Warning</event>
        <urgency>Immediate</urgency>
        <severity>Severe</severity>
        <certainty>Likely</certainty>
        <effective>${freshSentIso}</effective>
        <expires>${new Date(nowMs + 12 * 3600 * 1000).toISOString()}</expires>
        <area>
          <areaDesc>Coastal Odisha</areaDesc>
          <geocode><valueName>LGD</valueName><value>21</value></geocode>
          <polygon>19.0,85.0 20.0,86.0 20.5,86.5 19.0,85.0</polygon>
        </area>
      </info>
    </alert>`;

  try {
    // (1) & (4) IMD RSS valid, 0 items, old channel pubDate -> transport LIVE, document EMPTY, alert EMPTY, never all-clear
    delete process.env.MAUSAM_SACHET_RSS_URL;
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cap-sources.s3.amazonaws.com')) {
        return mockResponseWithUrl(emptyOldImdRss, { status: 200, headers: { 'Content-Type': 'application/xml' } }, url);
      }
      if (url.includes('rsmcnewdelhi.imd.gov.in')) {
        return mockResponseWithUrl('<html><body>RSMC Home</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }, url);
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r1 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r1);
    const b1 = r1.getJson();
    assert.equal(b1.providerHealth.imdWarnings.providerTransport, 'LIVE');
    assert.equal(b1.providerHealth.imdWarnings.documentState, 'EMPTY');
    assert.equal(b1.providerHealth.imdWarnings.alertState, 'EMPTY');
    assert.equal(b1.providerHealth.imdWarnings.itemCount, 0);
    assert.equal(b1.verifiedCycloneStatus, 'UNAVAILABLE');
    assert.equal(b1.verifiedNoActiveCyclone, false);
    assert.equal(b1.cycloneSynopticState, 'UNAVAILABLE');
    assert.ok(b1.regionalWarnings.every((rw: any) => rw.status === 'DATA_UNAVAILABLE'));

    // (2) IMD RSS 1 item with old item pubDate -> STALE
    const vStale = validateRssDocument(staleItemImdRss, { contentType: 'application/xml', nowMs });
    assert.equal(vStale.status, 'STALE');
    assert.equal(vStale.itemCount, 1);

    // (3) IMD RSS 1 item with fresh item pubDate -> LIVE alert feed
    const vFresh = validateRssDocument(freshItemImdRss, { contentType: 'application/xml', nowMs });
    assert.equal(vFresh.status, 'LIVE');
    assert.equal(vFresh.itemCount, 1);
    assert.equal(vFresh.newestItemAt, freshSentIso);

    // (5) SACHET env missing (and placeholder XXXXXXXXXXX) -> zero HTTP request made, exact config diagnostic returned
    delete process.env.MAUSAM_SACHET_RSS_URL;
    assert.equal(validateSachetFeedUrl('').url, null);
    assert.equal(
      validateSachetFeedUrl('https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=XXXXXXXXXXX').url,
      null
    );
    assert.equal(
      validateSachetFeedUrl('https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml').url,
      null
    );

    cycloneIngestionService.resetCache();
    let sachetHttpCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('sachet.ndma.gov.in')) sachetHttpCalls += 1;
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r5 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r5);
    assert.equal(sachetHttpCalls, 0, 'Unconfigured SACHET must make zero HTTP requests');
    assert.equal(r5.getJson().providerHealth.sachet.status, 'UNAVAILABLE');
    assert.equal(r5.getJson().providerHealth.sachet.error, SACHET_NOT_CONFIGURED_ERROR);

    // (6) SACHET configured URL returns HTML -> UNAVAILABLE with exact HTML error, never LIVE
    process.env.MAUSAM_SACHET_RSS_URL =
      'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=real-test-id-28';
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('sachet.ndma.gov.in')) {
        return mockResponseWithUrl(
          '<!doctype html><html><body>SACHET Portal</body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r6 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r6);
    const s6 = r6.getJson().providerHealth.sachet;
    assert.equal(s6.status, 'UNAVAILABLE');
    assert.equal(s6.documentState, 'HTML');
    assert.equal(s6.error, SACHET_HTML_ERROR);

    // (7) Valid SACHET FetchXMLFile returns <alert> CAP XML -> parses fields & uses <sent>; checks exact headers
    cycloneIngestionService.resetCache();
    let capturedAccept = '';
    let capturedUa = '';
    let sachetCalls7 = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('sachet.ndma.gov.in')) {
        sachetCalls7 += 1;
        const hdrs = (init?.headers || {}) as Record<string, string>;
        capturedAccept = hdrs['Accept'] || '';
        capturedUa = hdrs['User-Agent'] || '';
        return mockResponseWithUrl(
          sampleCapXml,
          { status: 200, headers: { 'Content-Type': 'application/cap+xml', ETag: '"cap-etag-1"' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r7 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r7);
    const s7 = r7.getJson().providerHealth.sachet;
    assert.equal(capturedAccept, 'application/xml, text/xml, application/cap+xml');
    assert.equal(capturedUa, 'MAUSAM-Atmospheric-Intelligence/1.0');
    assert.equal(s7.status, 'LIVE');
    assert.equal(s7.providerTransport, 'LIVE');
    assert.equal(s7.documentState, 'VALID');
    assert.equal(s7.alertState, 'LIVE');
    assert.equal(s7.verifiedTimestamp, freshSentIso);
    assert.equal(s7.itemCount, 1);
    assert.equal(sachetCalls7, 1);

    // (8) SACHET returns 304 WITH cached XML -> reuses cached XML, preserves original <sent>, no extra fetch
    let capturedInm = '';
    let sachetCalls8 = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('sachet.ndma.gov.in')) {
        sachetCalls8 += 1;
        const hdrs = (init?.headers || {}) as Record<string, string>;
        capturedInm = hdrs['If-None-Match'] || '';
        return mockResponseWithUrl(null, { status: 304, headers: { ETag: '"cap-etag-1"' } }, url);
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r8 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r8);
    const s8 = r8.getJson().providerHealth.sachet;
    assert.equal(capturedInm, '"cap-etag-1"');
    assert.equal(sachetCalls8, 1);
    assert.equal(s8.httpStatus, 304);
    assert.equal(s8.notModified, true);
    assert.equal(s8.providerTransport, 'LIVE');
    assert.equal(s8.documentState, 'VALID');
    assert.equal(s8.alertState, 'LIVE');
    assert.equal(s8.verifiedTimestamp, freshSentIso);
    assert.ok(s8.lastCheckedAt);

    // (9) SACHET returns 304 WITHOUT cached XML -> ERROR / UNAVAILABLE (never infer empty feed)
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('sachet.ndma.gov.in')) {
        return mockResponseWithUrl(null, { status: 304, headers: { ETag: '"orphan"' } }, url);
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r9 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r9);
    const s9 = r9.getJson().providerHealth.sachet;
    assert.equal(s9.status, 'ERROR');
    assert.equal(s9.providerTransport, 'ERROR');
    assert.equal(s9.alertState, 'UNAVAILABLE');
    assert.match(s9.error || '', /304.*without a cached/i);

    // (10) CAP Update/Cancel via <references> and filtering out Test/Exercise/Draft
    const multiCapXml = `<alerts>
      <alert>
        <identifier>A-TEST</identifier><sent>${freshSentIso}</sent><status>Test</status><msgType>Alert</msgType><scope>Public</scope>
        <info><event>Drill</event></info>
      </alert>
      <alert>
        <identifier>A-EX</identifier><sent>${freshSentIso}</sent><status>Exercise</status><msgType>Alert</msgType><scope>Public</scope>
        <info><event>Exercise</event></info>
      </alert>
      <alert>
        <identifier>A-DRAFT</identifier><sent>${freshSentIso}</sent><status>Draft</status><msgType>Alert</msgType><scope>Public</scope>
        <info><event>Draft</event></info>
      </alert>
      <alert>
        <identifier>A-ORIG</identifier><sent>${freshSentIso}</sent><status>Actual</status><msgType>Alert</msgType><scope>Public</scope>
        <info><event>Initial Squall Warning</event><severity>Moderate</severity><urgency>Expected</urgency><certainty>Possible</certainty>
        <area><areaDesc>West Bengal Coast</areaDesc><geocode><valueName>LGD</valueName><value>19</value></geocode><polygon>21.5,87.5 22.0,88.5 21.5,87.5</polygon></area></info>
      </alert>
      <alert>
        <identifier>A-UPD</identifier><sent>${freshSentLaterIso}</sent><status>Actual</status><msgType>Update</msgType><scope>Public</scope>
        <references>ndma@sachet.ndma.gov.in,A-ORIG,${freshSentIso}</references>
        <info><event>Updated Heavy Rain Warning</event><severity>Severe</severity><urgency>Immediate</urgency><certainty>Likely</certainty>
        <area><areaDesc>Purba Medinipur</areaDesc></area></info>
      </alert>
    </alerts>`;
    const parsedMulti = parseCapAlertDocument(multiCapXml, { contentType: 'application/xml', nowMs });
    assert.equal(parsedMulti.valid, true);
    assert.equal(parsedMulti.alertState, 'LIVE');
    assert.equal(parsedMulti.activeAlerts.length, 1);
    assert.equal(parsedMulti.activeAlerts[0].identifier, 'A-UPD');
    assert.equal(parsedMulti.activeAlerts[0].infos[0].severity, 'Severe');
    assert.equal(parsedMulti.activeAlerts[0].infos[0].areas[0].areaDesc, 'Purba Medinipur');

    const cancelCapXml = `<alert>
      <identifier>A-CAN</identifier><sent>${new Date(nowMs - 30 * 60 * 1000).toISOString()}</sent><status>Actual</status><msgType>Cancel</msgType><scope>Public</scope>
      <references>ndma@sachet.ndma.gov.in,A-UPD,${freshSentLaterIso}</references>
      <info><event>Cancellation</event></info>
    </alert>`;
    const parsedCancel = parseCapAlertDocument(cancelCapXml, {
      contentType: 'application/xml',
      nowMs,
      previousAlerts: parsedMulti.activeAlerts,
    });
    assert.equal(parsedCancel.activeAlerts.length, 0, 'Cancel must remove referenced active alert');

    // (11) Current official IMD cycloneinformation.php outlook indicating no cyclonic development -> NO_SYSTEM_VERIFIED
    delete process.env.MAUSAM_SACHET_RSS_URL;
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cycloneinformation.php')) {
        return mockResponseWithUrl(
          `<html><body><article class="outlook">Tropical Weather Outlook issued ${freshDateStr}: No cyclonic circulation likely over Bay of Bengal and Arabian Sea during the next 72 hours.</article></body></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r11 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r11);
    const b11 = r11.getJson();
    assert.equal(b11.verifiedCycloneStatus, 'LIVE');
    assert.equal(b11.verifiedNoActiveCyclone, true);
    assert.equal(b11.cycloneSynopticState, 'NO_SYSTEM_VERIFIED');

    // (12) Missing / old / malformed IMD cycloneinformation.php bulletin -> STALE or UNAVAILABLE, never NO_SYSTEM_VERIFIED
    const oldInfo = parseImdCycloneInformationHtml(
      `<html><body><article class="outlook">Tropical Weather Outlook issued ${oldDateStr}: No cyclonic circulation likely over Bay of Bengal.</article></body></html>`,
      'https://mausam.imd.gov.in/responsive/cycloneinformation.php',
      nowMs
    );
    assert.ok(oldInfo.inlineIssuedAt);
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cycloneinformation.php')) {
        return mockResponseWithUrl(
          `<html><body><article class="outlook">Tropical Weather Outlook issued ${oldDateStr}: No cyclonic circulation likely over Bay of Bengal.</article></body></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r12 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r12);
    const b12 = r12.getJson();
    assert.equal(b12.cycloneSynopticState, 'STALE');
    assert.equal(b12.verifiedNoActiveCyclone, false);

    // (13) RSMC homepage HTTP 200 HTML -> NOT verified cyclone status
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('rsmcnewdelhi.imd.gov.in')) {
        return mockResponseWithUrl(
          '<html><body><h1>RSMC New Delhi Home</h1></body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html' } },
          url
        );
      }
      return new Response('Offline', { status: 503 });
    }) as typeof fetch;

    const r13 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r13);
    const b13 = r13.getJson();
    assert.equal(b13.providerHealth.imdCyclone.status, 'UNAVAILABLE');
    assert.equal(b13.providerHealth.imdCyclone.providerTransport, 'LIVE');
    assert.equal(b13.providerHealth.imdCyclone.documentState, 'HTML');
    assert.equal(b13.verifiedCycloneStatus, 'UNAVAILABLE');
    assert.equal(b13.verifiedNoActiveCyclone, false);

    // (14) All sources unavailable -> truthful UNAVAILABLE, no fake all-clear
    cycloneIngestionService.resetCache();
    globalThis.fetch = (async () => new Response('Unavailable', { status: 503 })) as typeof fetch;
    const r14 = createMockRes();
    await cycloneHandler({ method: 'GET', url: '/api/cyclone?mode=bundle&force=1', query: { mode: 'bundle', force: '1' } }, r14);
    const b14 = r14.getJson();
    assert.equal(b14.dataStatus, 'UNAVAILABLE');
    assert.equal(b14.alertState, 'UNAVAILABLE');
    assert.equal(b14.cycloneSynopticState, 'UNAVAILABLE');
    assert.equal(b14.verifiedNoActiveCyclone, false);
  } finally {
    if (originalSachetEnv === undefined) delete process.env.MAUSAM_SACHET_RSS_URL;
    else process.env.MAUSAM_SACHET_RSS_URL = originalSachetEnv;
    cycloneIngestionService.resetCache();
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});
