#!/usr/bin/env node
/**
 * MAUSAM Cyclone Gateway Smoke Check
 * Verifies /api/cyclone?mode=health (<1s) and /api/cyclone?mode=bundle (<11s)
 * without sending force=1 so normal caching protects upstream feeds.
 *
 * Usage:
 *   node scripts/smoke-cyclone-gateway.mjs http://127.0.0.1:3000
 *   node scripts/smoke-cyclone-gateway.mjs https://mausamgovt.vercel.app
 */

const baseUrl = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/+$/, '');

async function probe(path, maxMs, label) {
  const reqId = `smoke-${label}-${Date.now().toString(36)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), maxMs);
  const start = Date.now();
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-MAUSAM-Request-ID': reqId,
      },
      signal: controller.signal,
    });
    const text = await res.text();
    const durationMs = Date.now() - start;
    const contentType = res.headers.get('content-type') || '';
    const echoedReqId = res.headers.get('x-mausam-request-id');
    const serverTiming = res.headers.get('server-timing');

    if (res.status !== 200) {
      throw new Error(`Expected HTTP 200, got ${res.status}`);
    }
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new Error(`Expected application/json, got ${contentType || 'missing'}`);
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('Response body is not valid JSON');
    }
    if (echoedReqId !== reqId) {
      throw new Error(`Expected X-MAUSAM-Request-ID=${reqId}, got ${echoedReqId || 'missing'}`);
    }
    if (!serverTiming) {
      throw new Error('Missing Server-Timing header');
    }
    if (durationMs > maxMs) {
      throw new Error(`Duration ${durationMs}ms exceeded ${maxMs}ms limit`);
    }

    console.log(
      JSON.stringify({
        ok: true,
        label,
        path,
        status: res.status,
        durationMs,
        requestId: echoedReqId,
        serverTiming,
        dataStatus: json.dataStatus || json.status || null,
      })
    );
  } finally {
    clearTimeout(timer);
  }
}

try {
  await probe('/api/cyclone?mode=health', 1000, 'health');
  await probe('/api/cyclone?mode=bundle', 11000, 'bundle');
} catch (err) {
  console.error(`[smoke-cyclone-gateway] FAILED: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
