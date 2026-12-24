import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import express from 'express';
import { clearPinVerificationCache } from '../src/services/accurateLocationAndPin';
import { resolveFreePinCode } from '../src/hooks/useFreePinCode';
import { pincodeRouter } from '../server/routes/pincodeRoutes';

const originalFetch = globalThis.fetch;
const originalGoogleKey = process.env.GOOGLE_MAPS_API_KEY;
const originalLocationIqKey = process.env.LOCATIONIQ_API_KEY;

const ROOT = path.resolve(process.cwd());
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function mockIndiaPost(offices: Array<{ Name: string; District: string; State: string; Block?: string; Division?: string }>) {
  return async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    assert.ok(!url.includes('maps.googleapis.com'), 'PIN verification must never call maps.googleapis.com');
    assert.ok(!url.includes('locationiq.com'), 'PIN verification must never call LocationIQ');
    return new Response(
      JSON.stringify([{ Status: offices.length ? 'Success' : 'Error', PostOffice: offices }]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalGoogleKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
  else process.env.GOOGLE_MAPS_API_KEY = originalGoogleKey;
  if (originalLocationIqKey === undefined) delete process.env.LOCATIONIQ_API_KEY;
  else process.env.LOCATIONIQ_API_KEY = originalLocationIqKey;
  clearPinVerificationCache();
});

describe('zero-cost OSM + India Post PIN resolution', () => {
  it('verifies a valid Indian PIN in West Bengal with zero API keys configured', async () => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.LOCATIONIQ_API_KEY;

    globalThis.fetch = mockIndiaPost([
      { Name: 'Konnagar', District: 'Hooghly', State: 'West Bengal' },
    ]) as typeof fetch;

    const result = await resolveFreePinCode({
      candidatePostalCode: '712235',
      hasGeocoderResponse: true,
      locality: 'Konnagar',
      district: 'Hooghly',
      state: 'West Bengal',
      country: 'India',
    });

    assert.equal(result.status, 'resolved');
    assert.equal(result.pinCode, '712235');
    assert.equal(result.verified, true);
    assert.equal(result.source, 'INDIA_POST');
    assert.equal(result.postOfficeMatch, 'Konnagar');
  });

  it('rejects a PIN whose India Post state mismatches the coordinate context', async () => {
    globalThis.fetch = mockIndiaPost([
      { Name: 'Connaught Place', District: 'New Delhi', State: 'Delhi' },
    ]) as typeof fetch;

    const result = await resolveFreePinCode({
      candidatePostalCode: '110001',
      hasGeocoderResponse: true,
      locality: 'Konnagar',
      district: 'Hooghly',
      state: 'West Bengal',
      country: 'India',
    });

    assert.equal(result.status, 'not-covered');
    assert.equal(result.pinCode, null);
    assert.equal(result.verified, false);
  });

  it('never fabricates a PIN when OSM returns no postcode', async () => {
    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      throw new Error('should not fetch');
    }) as typeof fetch;

    const noPostcodeWithGeo = await resolveFreePinCode({
      candidatePostalCode: null,
      hasGeocoderResponse: true,
    });
    assert.equal(noPostcodeWithGeo.pinCode, null);
    assert.equal(noPostcodeWithGeo.verified, false);
    assert.equal(noPostcodeWithGeo.status, 'not-covered');

    const noPostcodeNoGeo = await resolveFreePinCode({
      candidatePostalCode: '',
      hasGeocoderResponse: false,
    });
    assert.equal(noPostcodeNoGeo.pinCode, null);
    assert.equal(noPostcodeNoGeo.status, 'unavailable');
    assert.equal(fetchCalled, false);
  });

  it('suppresses street-level PIN lookup for coarse/approximate locations', async () => {
    const result = await resolveFreePinCode({
      candidatePostalCode: '712235',
      hasGeocoderResponse: true,
      isApproximate: true,
      state: 'West Bengal',
      country: 'India',
    });
    assert.equal(result.status, 'approximate');
    assert.equal(result.pinCode, null);
    assert.equal(result.verified, false);
  });

  it('handles India Post timeout/failure without falsely marking PIN verified', async () => {
    globalThis.fetch = (async () => {
      throw new Error('ETIMEDOUT');
    }) as typeof fetch;

    const result = await resolveFreePinCode({
      candidatePostalCode: '712235',
      hasGeocoderResponse: true,
      locality: 'Konnagar',
      district: 'Hooghly',
      state: 'West Bengal',
      country: 'India',
    });

    assert.equal(result.verified, false);
    assert.equal(result.source, 'OSM_NOMINATIM');
    assert.equal(result.pinCode, '712235');
  });

  it('aborts obsolete India Post verification when coordinates change rapidly', async () => {
    const controller = new AbortController();
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      return await new Promise<Response>((_resolve, reject) => {
        const sig = init?.signal;
        if (sig?.aborted) {
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          return;
        }
        sig?.addEventListener('abort', () => {
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        });
      });
    }) as typeof fetch;

    const pending = resolveFreePinCode(
      {
        candidatePostalCode: '700001',
        hasGeocoderResponse: true,
        locality: 'Kolkata',
        state: 'West Bengal',
        country: 'India',
      },
      controller.signal
    );

    controller.abort();
    await assert.rejects(pending, (err: unknown) => (err as Error)?.name === 'AbortError');
  });

  it('contains zero Google quota banner, LocationIQ, or maps.googleapis.com calls in PIN UI path', () => {
    const hud = read('src/components/experience/WeatherHUD.tsx');
    const badge = read('src/components/mausam/PinCodeBadge.tsx');
    const hook = read('src/hooks/useFreePinCode.ts');
    const app = read('src/App.tsx');
    const envExample = read('.env.example');

    assert.ok(!hud.includes('useGooglePinCode'));
    assert.ok(!hud.includes('maps.googleapis.com'));
    assert.ok(!badge.includes('LOCATIONIQ'));
    assert.ok(!badge.includes('GOOGLE_GEOCODE'));
    assert.ok(badge.includes('PIN: Not available'));
    assert.ok(!hook.includes('LOCATIONIQ'));
    assert.ok(!hook.includes('gmp-quota-exceeded'));
    assert.ok(!app.includes('gmp-quota-exceeded'));
    assert.ok(!app.includes('gmpQuotaExceeded'));
    assert.ok(!/^GOOGLE_MAPS_API_KEY=/m.test(envExample));
    assert.ok(!/^LOCATIONIQ_API_KEY=/m.test(envExample));
  });

  it('/api/pincode/verify returns JSON (never HTML fallback)', async () => {
    const mockUpstream = mockIndiaPost([
      { Name: 'Konnagar', District: 'Hooghly', State: 'West Bengal' },
    ]);
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://api.postalpincode.in/')) {
        return mockUpstream(input);
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const testApp = express();
    testApp.use('/api/pincode', pincodeRouter);

    const server = await new Promise<ReturnType<typeof testApp.listen>>((resolve) => {
      const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const res = await fetch(
        `http://127.0.0.1:${addr.port}/api/pincode/verify?pincode=712235&locality=Konnagar&district=Hooghly&state=West%20Bengal`
      );
      assert.equal(res.status, 200);
      assert.ok((res.headers.get('content-type') || '').includes('application/json'));
      const body = (await res.json()) as { ok?: boolean; verified?: boolean; pin?: string; postOfficeMatch?: string };
      assert.equal(body.ok, true);
      assert.equal(body.verified, true);
      assert.equal(body.pin, '712235');
      assert.equal(body.postOfficeMatch, 'Konnagar');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
