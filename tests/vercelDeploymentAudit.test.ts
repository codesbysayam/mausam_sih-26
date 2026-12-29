import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      results.push(full);
    }
  }
  return results;
}

describe('Vercel deployment & ESM serverless contract audit', () => {
  it('ensures all relative imports in api/**/*.ts use explicit .js ESM extensions', () => {
    const apiFiles = walkTsFiles(path.join(ROOT, 'api'));
    const offenders: string[] = [];
    const importRe = /(?:from|export\s+\*\s+from)\s+['"](\.\.?\/[^'"]+)['"]/g;

    for (const file of apiFiles) {
      const content = fs.readFileSync(file, 'utf8');
      let match: RegExpExecArray | null;
      while ((match = importRe.exec(content)) !== null) {
        const spec = match[1];
        if (!spec.endsWith('.js') && !spec.endsWith('.mjs') && !spec.endsWith('.json')) {
          offenders.push(`${path.relative(ROOT, file)} -> ${spec}`);
        }
      }
    }

    assert.deepEqual(offenders, []);
  });

  it('configures vercel.json with capabilities rewrite, non-SW SPA fallback, and no-store shell headers', () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    const rewrites: Array<{ source: string; destination: string }> = vercel.rewrites || [];
    const headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> =
      vercel.headers || [];

    assert.ok(
      rewrites.some(
        (r) => r.source === '/api/health' && r.destination === '/api/system?mode=capabilities'
      )
    );
    assert.ok(
      rewrites.some(
        (r) => r.source === '/api/system/capabilities' && r.destination === '/api/system?mode=capabilities'
      )
    );

    const spaRewrite = rewrites.find((r) => r.destination === '/index.html');
    assert.ok(spaRewrite);
    const spaRe = new RegExp(`^${spaRewrite.source}$`);
    assert.equal(spaRe.test('/analyze'), true);
    assert.equal(spaRe.test('/classic'), true);
    assert.equal(spaRe.test('/api/system/health'), false);
    assert.equal(spaRe.test('/registerSW.js'), false);
    assert.equal(spaRe.test('/sw.js'), false);
    assert.equal(spaRe.test('/assets/index-abc.js'), false);

    const shellHeader = headers.find((h) => h.source.includes('index.html') && h.source.includes('sw.js'));
    assert.ok(shellHeader);
    const cc = shellHeader.headers.find((h) => h.key.toLowerCase() === 'cache-control');
    assert.ok(cc && cc.value.includes('no-store'));
  });

  it('prevents guaranteed Vercel 404 storms from globalWindService and CPCB provider', () => {
    const windSrc = fs.readFileSync(path.join(ROOT, 'src/services/globalWindService.ts'), 'utf8');
    const directIdx = windSrc.indexOf('https://api.open-meteo.com/v1/forecast?');
    const proxyIdx = windSrc.indexOf('/api/proxy/open-meteo?');
    assert.ok(directIdx > -1 && proxyIdx > -1 && directIdx < proxyIdx);

    const cpcbSrc = fs.readFileSync(
      path.join(ROOT, 'src/services/providers/cpcbAirQualityProvider.ts'),
      'utf8'
    );
    assert.ok(cpcbSrc.includes('isWithinIndiaBounds'));
    assert.ok(cpcbSrc.includes('res.status === 404'));
    assert.ok(cpcbSrc.includes('cpcbEndpointCooldownUntil'));
  });

  it('backs off Overpass after CORS/network failure and preserves spaces in MausamMaskHeadline', async () => {
    const { fetchOverpassSafe, resetOverpassCooldownForTest } = await import(
      '../src/services/rateSafeGeo'
    );
    resetOverpassCooldownForTest();

    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    try {
      const first = await fetchOverpassSafe('[out:json];node(0);out;', 'test_cors_key_1');
      const second = await fetchOverpassSafe('[out:json];node(0);out;', 'test_cors_key_2');
      assert.deepEqual(first, { elements: [] });
      assert.deepEqual(second, { elements: [] });
      assert.equal(calls, 1);

      await assert.rejects(
        () =>
          fetchOverpassSafe('[out:json];node(0);out;', 'test_cors_key_3', undefined, 1000, {
            throwOnError: true,
          }),
        /paused after network\/CORS failure/i
      );
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = originalFetch;
      resetOverpassCooldownForTest();
    }

    const revealSrc = fs.readFileSync(path.join(ROOT, 'src/motion/MausamReveal.tsx'), 'utf8');
    assert.ok(revealSrc.includes("idx < words.length - 1 ? <span aria-hidden=\"true\"> </span> : null"));
  });
});
