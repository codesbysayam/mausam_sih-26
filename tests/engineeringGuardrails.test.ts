import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  apiFetchValidated,
  clearApiClientCache,
  getApiClientCacheSize,
  isApiError,
  parseRetryAfterMs,
} from '../src/services/apiClient';
import {
  FEATURE_FLAG_REGISTRY,
  isFeatureEnabled,
  parseFlagOverride,
} from '../src/config/featureFlags';

const SampleSchema = z.object({
  station: z.string(),
  tempC: z.number(),
});

describe('apiClient engineering guardrails', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearApiClientCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearApiClientCache();
  });

  it('parses Retry-After numeric seconds and HTTP dates with safe bounds', () => {
    const now = Date.UTC(2026, 11, 25, 12, 0, 0);
    assert.equal(parseRetryAfterMs('5', now), 5000);
    assert.equal(parseRetryAfterMs('0', now), 1000); // clamped lower bound
    assert.equal(parseRetryAfterMs('999', now), 120_000); // clamped upper bound
    assert.equal(parseRetryAfterMs(new Date(now + 12_000).toUTCString(), now), 12_000);
    assert.equal(parseRetryAfterMs('not-a-header', now), 30_000);
    assert.equal(parseRetryAfterMs(null, now), 30_000);
  });

  it('returns FRESH envelope when response matches Zod schema', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ station: 'Kolkata', tempC: 24.5 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const env = await apiFetchValidated('/api/test/valid', SampleSchema);
    assert.equal(env.stale, false);
    assert.equal(env.status, 'FRESH');
    assert.deepEqual(env.data, { station: 'Kolkata', tempC: 24.5 });
    assert.ok(Number.isFinite(Date.parse(env.fetchedAt)));
  });

  it('throws INVALID_RESPONSE on schema mismatch and never returns stale cache', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ station: 'Kolkata', tempC: 25 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const first = await apiFetchValidated('/api/test/schema-check', SampleSchema);
    assert.equal(first.status, 'FRESH');

    // Return malformed payload bypassing fresh TTL
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ station: 'Kolkata', tempC: 'invalid-string' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await assert.rejects(
      () => apiFetchValidated('/api/test/schema-check', SampleSchema, { skipCache: true }),
      (err: unknown) => {
        assert.ok(isApiError(err));
        assert.equal(err.code, 'INVALID_RESPONSE');
        return true;
      }
    );
  });

  it('returns STALE envelope when upstream returns 503 and cache exists', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ station: 'Delhi', tempC: 19 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await apiFetchValidated('/api/test/stale-503', SampleSchema);

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: 'Upstream unavailable' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });

    const fallback = await apiFetchValidated('/api/test/stale-503', SampleSchema, {
      skipCache: true,
    });
    assert.equal(fallback.stale, true);
    assert.equal(fallback.status, 'STALE');
    assert.deepEqual(fallback.data, { station: 'Delhi', tempC: 19 });
  });

  it('propagates caller AbortSignal without returning stale cache', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ station: 'Mumbai', tempC: 28 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await apiFetchValidated('/api/test/abort-check', SampleSchema);

    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      () =>
        apiFetchValidated('/api/test/abort-check', SampleSchema, {
          skipCache: true,
          signal: controller.signal,
        }),
      (err: unknown) => {
        assert.ok(isApiError(err));
        assert.equal(err.code, 'TIMEOUT');
        assert.equal(err.isTimeout, true);
        return true;
      }
    );
  });

  it('bounds in-memory GET cache at 200 entries', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ station: 'Grid', tempC: 20 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    for (let i = 0; i < 210; i++) {
      await apiFetchValidated(`/api/test/bound/${i}`, SampleSchema);
    }

    assert.ok(getApiClientCacheSize() <= 200, `Expected <= 200, got ${getApiClientCacheSize()}`);
  });
});

describe('feature flag registry guardrails', () => {
  it('enforces safe default states for registered flags', () => {
    assert.equal(FEATURE_FLAG_REGISTRY.devDiagnostics.defaultEnabled, false);
    assert.equal(FEATURE_FLAG_REGISTRY.threeJsAmbientHero.defaultEnabled, false);
    assert.equal(FEATURE_FLAG_REGISTRY.freeIndiaPostPinVerify.defaultEnabled, true);
    assert.equal(FEATURE_FLAG_REGISTRY.offlineFreshnessStamps.defaultEnabled, true);
  });

  it('parses only valid boolean env overrides', () => {
    assert.equal(parseFlagOverride('true'), true);
    assert.equal(parseFlagOverride(' TRUE '), true);
    assert.equal(parseFlagOverride('1'), true);
    assert.equal(parseFlagOverride('false'), false);
    assert.equal(parseFlagOverride('0'), false);
    assert.equal(parseFlagOverride('yes'), null);
    assert.equal(parseFlagOverride('maybe'), null);
    assert.equal(parseFlagOverride(''), null);
  });

  it('respects valid envOverrides and falls back on invalid overrides', () => {
    assert.equal(
      isFeatureEnabled('devDiagnostics', { VITE_FF_DEV_DIAGNOSTICS: 'true' }),
      true
    );
    assert.equal(
      isFeatureEnabled('devDiagnostics', { VITE_FF_DEV_DIAGNOSTICS: 'invalid' }),
      false
    );
    assert.equal(
      isFeatureEnabled('freeIndiaPostPinVerify', { VITE_FF_FREE_PIN_VERIFY: '0' }),
      false
    );
  });
});

describe('repository guardrail contracts', () => {
  const root = process.cwd();

  it('defines honest verification scripts in package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts.typecheck, 'tsc --noEmit');
    assert.equal(pkg.scripts['check:bundle'], 'node scripts/check-bundle-budget.mjs');
    assert.ok(typeof pkg.scripts.check === 'string' && pkg.scripts.check.includes('check:bundle'));
  });

  it('configures CI workflow with real blocking gates', () => {
    const ci = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
    for (const expected of [
      'npm ci',
      'npm run typecheck',
      'npm test',
      'npm run build',
      'npm run check:bundle',
    ]) {
      assert.ok(ci.includes(expected), `CI workflow missing "${expected}"`);
    }
  });

  it('ships bundle budget script and governance documentation', () => {
    const requiredFiles = [
      'scripts/check-bundle-budget.mjs',
      'docs/FEATURES.md',
      'docs/ENGINEERING_GUARDRAILS.md',
      'docs/TESTING.md',
      'docs/RELEASE_AND_ROLLBACK.md',
      'CONTRIBUTING.md',
    ];
    for (const rel of requiredFiles) {
      assert.ok(fs.existsSync(path.join(root, rel)), `Missing required guardrail file: ${rel}`);
    }
  });
});
