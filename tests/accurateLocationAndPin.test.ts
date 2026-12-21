import assert from 'node:assert/strict';
import { describe, it, afterEach } from 'node:test';
import {
  clearPinVerificationCache,
  formatAccuracyText,
  formatGpsStatusMessage,
  isCoarseAccuracy,
  isValidGlobalPostalCode,
  isValidIndianPin,
  resolveAccurateLocation,
  verifyIndianPinCode,
} from '../src/services/accurateLocationAndPin';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearPinVerificationCache();
});

describe('accurateLocationAndPin', () => {
  it('validates 6-digit Indian PIN format strictly', () => {
    assert.equal(isValidIndianPin('700008'), true);
    assert.equal(isValidIndianPin('751 024'), true);
    assert.equal(isValidIndianPin('000001'), false);
    assert.equal(isValidIndianPin('70000'), false);
    assert.equal(isValidIndianPin('7000000'), false);
    assert.equal(isValidIndianPin('AB1234'), false);
    assert.equal(isValidIndianPin(null), false);
  });

  it('validates global postal codes per country format without guessing', () => {
    assert.equal(isValidGlobalPostalCode('10001', 'us'), '10001');
    assert.equal(isValidGlobalPostalCode('10001-1234', 'us'), '10001-1234');
    assert.equal(isValidGlobalPostalCode('SW1A 1AA', 'gb'), 'SW1A 1AA');
    assert.equal(isValidGlobalPostalCode('INVALID!!', 'us'), null);
    assert.equal(isValidGlobalPostalCode('12345', 'in'), null);
    assert.equal(isValidGlobalPostalCode('', 'us'), null);
  });

  it('marks coarse fixes (>1km) as Approximate (±Xkm) instead of locked', () => {
    assert.equal(isCoarseAccuracy(10000), true);
    assert.equal(isCoarseAccuracy(1500), true);
    assert.equal(isCoarseAccuracy(25), false);
    assert.equal(formatAccuracyText(10000), '±10km');
    assert.equal(formatAccuracyText(250), '±250m');
    assert.match(formatGpsStatusMessage('gps', 10000), /Approximate \(±10km\)/);
    assert.doesNotMatch(formatGpsStatusMessage('gps', 10000), /locked/i);
    assert.equal(formatGpsStatusMessage('gps', 25), 'Live GPS locked (±25m)');
  });

  it('verifies matching Indian PIN code via India Post directory', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify([
          {
            Status: 'Success',
            PostOffice: [
              {
                Name: 'Thakurpukur',
                Block: 'Thakurpukur Maheshtala',
                District: 'South 24 Parganas',
                Division: 'Kolkata South',
                State: 'West Bengal',
              },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const result = await verifyIndianPinCode('700063', {
      locality: 'Thakurpukur',
      district: 'South 24 Parganas',
      state: 'West Bengal',
    });

    assert.equal(result.pin, '700063');
    assert.equal(result.verified, true);
    assert.equal(result.postOfficeMatch, 'Thakurpukur');
  });

  it('rejects mismatched Indian PIN code belonging to another district/state', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify([
          {
            Status: 'Success',
            PostOffice: [
              {
                Name: 'Bhubaneswar',
                District: 'Khordha',
                Division: 'Bhubaneswar',
                State: 'Odisha',
              },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const result = await verifyIndianPinCode('751024', {
      locality: 'Thakurpukur',
      district: 'Kolkata',
      state: 'West Bengal',
    });

    assert.equal(result.pin, null);
    assert.equal(result.verified, false);
    assert.equal(result.reason, 'MISMATCH');
  });

  it('keeps syntactically valid PIN marked unverified on network failure', async () => {
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;

    const result = await verifyIndianPinCode('700008', {
      locality: 'Thakurpukur',
      district: 'Kolkata',
      state: 'West Bengal',
    });

    assert.equal(result.pin, '700008');
    assert.equal(result.verified, false);
    assert.equal(result.reason, 'UNAVAILABLE');
  });

  it('rejects reverse-geocode results further than 1.5 km from target coordinates', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          lat: '20.35206',
          lon: '85.81742',
          address: {
            suburb: 'North Zone',
            state: 'Odisha',
            country: 'India',
            country_code: 'in',
            postcode: '751024',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const resolved = await resolveAccurateLocation(1, 22.4793, 88.3106, 10000, 'gps');
    assert.equal(resolved.isCoarse, true);
    assert.equal(resolved.pinCode, null);
    assert.equal(resolved.pinVerified, false);
    assert.match(resolved.placeTitle, /22\.47930°N/);
  });
});
