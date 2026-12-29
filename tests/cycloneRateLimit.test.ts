import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { parseUpstreamRetryAfterMs, cycloneIngestionService } from '../api/cyclone';
import { CycloneLiveDataService } from '../src/services/CycloneLiveDataService';
import type { CyclonePayload } from '../src/types/cyclone';

function createVerifiedPayload(lastSync = '2026-12-28T10:00:00.000Z'): CyclonePayload {
  return {
    systems: [],
    activeCount: 0,
    selectedSystemId: null,
    regionalWarnings: [],
    stateCount: 28,
    utCount: 8,
    totalRegions: 36,
    lastSync,
    fetchedAt: lastSync,
    dataStatus: 'LIVE',
    dataState: 'LIVE',
    verifiedCycloneStatus: 'LIVE',
    providerHealth: {
      imdCyclone: {
        status: 'LIVE',
        latencyMs: 110,
        lastFetch: lastSync,
        httpStatus: 200,
      },
      imdWarnings: {
        status: 'LIVE',
        latencyMs: 95,
        lastFetch: lastSync,
        httpStatus: 200,
      },
      sachet: {
        status: 'LIVE',
        latencyMs: 85,
        lastFetch: lastSync,
        httpStatus: 200,
      },
    },
  };
}

function createFreshClientService(): CycloneLiveDataService {
  // Construct isolated instance without touching the global singleton or localStorage.
  const service = new (CycloneLiveDataService as unknown as new () => CycloneLiveDataService)();
  return service;
}

test('parseUpstreamRetryAfterMs parses seconds, HTTP dates, backoff, and 60m cap', () => {
  const now = Date.parse('2026-12-28T10:00:00.000Z');

  // Explicit numeric Retry-After seconds honored verbatim (never shortened)
  assert.equal(parseUpstreamRetryAfterMs('900', 1, now, 0), 900_000);
  // Capped at 60m (3,600,000 ms)
  assert.equal(parseUpstreamRetryAfterMs('7200', 1, now, 0), 3_600_000);

  // HTTP-date Retry-After honored
  const futureHttpDate = new Date(now + 12 * 60 * 1000).toUTCString();
  assert.equal(parseUpstreamRetryAfterMs(futureHttpDate, 1, now, 0), 12 * 60 * 1000);

  // Missing/invalid Retry-After falls back to bounded exponential backoff: 10m -> 20m -> 40m -> 60m
  assert.equal(parseUpstreamRetryAfterMs(null, 1, now, 0), 10 * 60 * 1000);
  assert.equal(parseUpstreamRetryAfterMs('invalid-value', 2, now, 0), 20 * 60 * 1000);
  assert.equal(parseUpstreamRetryAfterMs('', 3, now, 0), 40 * 60 * 1000);
  assert.equal(parseUpstreamRetryAfterMs(undefined, 4, now, 0), 60 * 60 * 1000);
  assert.equal(parseUpstreamRetryAfterMs(undefined, 8, now, 0), 60 * 60 * 1000);

  // Bounded jitter added only when header is absent/invalid
  assert.equal(parseUpstreamRetryAfterMs(null, 1, now, 15_000), 10 * 60 * 1000 + 15_000);
  assert.equal(parseUpstreamRetryAfterMs(null, 1, now, 999_999), 10 * 60 * 1000 + 30_000);
});

test('CycloneIngestionService enforces per-source 429 cooldown and clears on success', async () => {
  cycloneIngestionService.resetCache();
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const fetchedUrls: string[] = [];
  let rsmcStatus = 429;
  const warnings: unknown[][] = [];

  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    fetchedUrls.push(url);
    if (url.includes('rsmcnewdelhi')) {
      return new Response('Too Many Requests', {
        status: rsmcStatus,
        headers: rsmcStatus === 429 ? { 'retry-after': '600' } : { 'content-type': 'text/plain' },
      });
    }
    return new Response('ok', {
      status: 200,
      headers: { 'content-type': 'text/plain' },
    });
  }) as typeof fetch;

  try {
    const svc = cycloneIngestionService as unknown as {
      fetchWithTimeout: (
        url: string,
        timeoutMs: number,
        options?: { sourceKey?: string; allowHtml?: boolean }
      ) => Promise<{
        ok: boolean;
        status: number;
        errorCode?: string;
        retryAfterMs?: number | null;
      }>;
    };

    // 1. First request to rsmc hits upstream and receives HTTP 429
    const first = await svc.fetchWithTimeout('https://rsmcnewdelhi.imd.gov.in/test.xml', 2000, {
      sourceKey: 'rsmc',
    });
    assert.equal(first.ok, false);
    assert.equal(first.status, 429);
    assert.equal(first.errorCode, 'RATE_LIMITED');
    assert.equal(first.retryAfterMs, 600_000);
    assert.equal(fetchedUrls.length, 1);

    // 2. Second request to rsmc during active cooldown does NOT hit upstream
    const second = await svc.fetchWithTimeout('https://rsmcnewdelhi.imd.gov.in/test.xml', 2000, {
      sourceKey: 'rsmc',
    });
    assert.equal(second.ok, false);
    assert.equal(second.status, 429);
    assert.equal(second.errorCode, 'RATE_LIMITED');
    assert.equal(fetchedUrls.length, 1, 'must not call upstream during active cooldown');

    // 3. Different source (imdInfo) is NOT blocked by rsmc cooldown
    const other = await svc.fetchWithTimeout('https://mausam.imd.gov.in/info.php', 2000, {
      sourceKey: 'imdInfo',
      allowHtml: true,
    });
    assert.equal(other.ok, true);
    assert.equal(other.status, 200);
    assert.equal(fetchedUrls.length, 2);

    // 4. Warning logs deduplicated during cooldown
    const rateLimitWarnings = warnings.filter((w) =>
      String(w[0] ?? '').includes('RATE_LIMITED') || String(w[0] ?? '').includes('429')
    );
    assert.equal(rateLimitWarnings.length, 1);

    // 5. HTTP 404 on a separate source is NOT treated as HTTP 429 rate limiting
    const origFetch2 = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response('Not Found', { status: 404 })) as typeof fetch;
    const notFound = await svc.fetchWithTimeout('https://sachet.ndma.gov.in/missing.xml', 2000, {
      sourceKey: 'sachet',
    });
    assert.equal(notFound.ok, false);
    assert.equal(notFound.status, 404);
    assert.notEqual(notFound.errorCode, 'RATE_LIMITED');
    const sachetCooldown = (
      cycloneIngestionService as unknown as {
        sourceCooldowns: Map<string, { cooldownUntilMs: number }>;
      }
    ).sourceCooldowns.get('sachet');
    assert.equal(sachetCooldown, undefined, 'HTTP 404 must not register a 429 cooldown');
    globalThis.fetch = origFetch2;

    // 6. Successful HTTP 200 after cooldown expires clears the source cooldown entry
    const cooldowns = (
      cycloneIngestionService as unknown as {
        sourceCooldowns: Map<string, { cooldownUntilMs: number }>;
      }
    ).sourceCooldowns;
    const rsmcEntry = cooldowns.get('rsmc');
    assert.ok(rsmcEntry, 'rsmc cooldown entry should exist after 429');
    rsmcEntry.cooldownUntilMs = Date.now() - 1;
    rsmcStatus = 200;
    const recovered = await svc.fetchWithTimeout('https://rsmcnewdelhi.imd.gov.in/test.xml', 2000, {
      sourceKey: 'rsmc',
    });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.status, 200);
    assert.equal(cooldowns.has('rsmc'), false, 'HTTP 200 must clear rsmc cooldown');
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    cycloneIngestionService.resetCache();
  }
});

test('CycloneLiveDataService deduplicates concurrent callers, blocks forceRefresh during 429 cooldown, and preserves cached timestamps', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  let fetchCount = 0;
  let mode: 'live' | '429' = 'live';
  const warningLogs: string[] = [];

  console.warn = (...args: unknown[]) => {
    warningLogs.push(args.map(String).join(' '));
  };

  const originalSync = '2026-12-28T08:15:00.000Z';
  globalThis.fetch = (async () => {
    fetchCount += 1;
    await new Promise((r) => setTimeout(r, 15));
    if (mode === 'live') {
      return new Response(JSON.stringify(createVerifiedPayload(originalSync)), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Rate limited' }), {
      status: 429,
      headers: {
        'content-type': 'application/json',
        'retry-after': '900',
      },
    });
  }) as typeof fetch;

  try {
    const svc = createFreshClientService();

    // Simultaneous callers share a single in-flight request
    const [a, b] = await Promise.all([svc.fetchCycloneData(false), svc.fetchCycloneData(false)]);
    assert.equal(fetchCount, 1);
    assert.equal(a.dataStatus, 'LIVE');
    assert.equal(b.lastSync, originalSync);

    // Trigger HTTP 429 on forced refresh
    mode = '429';
    const cachedFallback = await svc.fetchCycloneData(true);
    assert.equal(fetchCount, 2);
    assert.equal(cachedFallback.dataStatus, 'CACHED');
    assert.equal(cachedFallback.staleReason, 'rate_limited');
    assert.equal(cachedFallback.lastSync, originalSync);
    assert.equal(cachedFallback.fetchedAt, originalSync);
    assert.ok((cachedFallback.retryAfterSeconds ?? 0) >= 850);

    // Forced retry during active HTTP 429 cooldown must NOT call fetch again
    const blockedRetry = await svc.fetchCycloneData(true);
    assert.equal(fetchCount, 2, 'forceRefresh must not bypass active HTTP 429 cooldown');
    assert.equal(blockedRetry.dataStatus, 'CACHED');
    assert.equal(blockedRetry.staleReason, 'rate_limited');

    const info = svc.getCooldownInfo();
    assert.equal(info.active, true);
    assert.equal(info.isRateLimited, true);
    assert.equal(info.reason, 'rate_limited');

    // Warning logged only once across the active cooldown window
    assert.equal(warningLogs.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('CycloneLiveDataService returns UNAVAILABLE (never all-clear) on 429 with no cache', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => {};

  globalThis.fetch = (async () =>
    new Response('Too Many Requests', {
      status: 429,
      headers: { 'retry-after': '600' },
    })) as typeof fetch;

  try {
    const svc = createFreshClientService();
    const res = await svc.fetchCycloneData(false);
    assert.equal(res.dataStatus, 'UNAVAILABLE');
    assert.equal(res.staleReason, 'rate_limited');
    assert.equal(res.verifiedCycloneStatus, 'UNAVAILABLE');
    assert.equal(res.providerHealth.imdCyclone.status, 'UNAVAILABLE');
    assert.ok((res.retryAfterSeconds ?? 0) >= 590);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('CycloneLiveDataService honors HTTP 200 structured rate_limited staleReason', async () => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => {};

  const sync = '2026-12-28T07:30:00.000Z';
  const body: CyclonePayload = {
    ...createVerifiedPayload(sync),
    dataStatus: 'CACHED',
    dataState: 'CACHED',
    stale: true,
    staleReason: 'rate_limited',
    retryAfterSeconds: 420,
    cooldownUntil: new Date(Date.now() + 420_000).toISOString(),
    lastError: { code: 'RATE_LIMITED', httpStatus: 429, message: 'Upstream 429' },
  };

  globalThis.fetch = (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;

  try {
    const svc = createFreshClientService();
    const res = await svc.fetchCycloneData(false);
    assert.equal(res.staleReason, 'rate_limited');
    const info = svc.getCooldownInfo();
    assert.equal(info.isRateLimited, true);
    assert.ok(info.retryAfterSeconds >= 400);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});

test('UI and CSS contracts cover rate-limited cyclone copy, 7-day trend chart, and reduced-motion warning pulse', () => {
  const root = process.cwd();
  const tracker = fs.readFileSync(path.join(root, 'src/pages/CycloneTracker.tsx'), 'utf8');
  const header = fs.readFileSync(path.join(root, 'src/components/cyclone/CycloneHeader.tsx'), 'utf8');
  const classic = fs.readFileSync(path.join(root, 'src/components/experience/ClassicWorkspace.tsx'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/styles/mausam.css'), 'utf8');
  const primitives = fs.readFileSync(path.join(root, 'src/components/ui/ObservatoryPrimitives.tsx'), 'utf8');

  assert.match(tracker, /Cached · Live refresh rate-limited/);
  assert.match(tracker, /Live cyclone feed temporarily rate-limited/);
  assert.match(tracker, /This is not an all-clear/);
  assert.match(header, /CACHED · RATE-LIMITED/);
  assert.match(header, /Try again in/);
  assert.match(header, /10m cache TTL/);

  assert.match(classic, /ClassicSevenDayTrendChart/);
  assert.match(classic, /Rain %/);
  assert.match(classic, /Precip mm/);
  assert.match(classic, /mausam-warning-card--severe/);
  assert.match(classic, /mausam-warning-dot--severe/);

  assert.match(primitives, /mausam-warning-card--severe/);
  assert.match(primitives, /mausam-warning-dot--alert/);

  assert.match(css, /@keyframes mausamWarningPulse/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(css, /\[data-reduced-motion='true'\] \.mausam-warning-dot--severe/);
});
