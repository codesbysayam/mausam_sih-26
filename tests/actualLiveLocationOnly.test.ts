import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LIVE_GEOCODE_KM,
  MAX_LIVE_JUMP_KM,
  distanceKm,
  formatLiveCoords,
  isWithinLiveGeocodeRadius,
  shouldAcceptLiveFix,
} from '../src/hooks/useActualLiveLocationOnly';

test('MAX_LIVE_JUMP_KM is 2 km and MAX_LIVE_GEOCODE_KM is 1.5 km', () => {
  assert.equal(MAX_LIVE_JUMP_KM, 2);
  assert.equal(MAX_LIVE_GEOCODE_KM, 1.5);
});

test('distanceKm returns ~0 for identical coords and accurate km for separated points', () => {
  assert.ok(distanceKm(22.5643, 88.3693, 22.5643, 88.3693) < 0.0001);
  // ~1 degree latitude ≈ 111.19 km
  const degKm = distanceKm(22.0, 88.0, 23.0, 88.0);
  assert.ok(degKm > 110 && degKm < 112.5, `Expected ~111.2 km, got ${degKm}`);
});

test('formatLiveCoords renders 5-decimal N/S and E/W coordinates', () => {
  assert.equal(formatLiveCoords(22.564321, 88.369312), '22.56432°N, 88.36931°E');
  assert.equal(formatLiveCoords(-33.86882, -151.20929), '33.86882°S, 151.20929°W');
});

test('shouldAcceptLiveFix always accepts initial fix when prevAnchor is null', () => {
  assert.equal(shouldAcceptLiveFix(null, 22.5643, 88.3693, 50), true);
  assert.equal(shouldAcceptLiveFix(null, Number.NaN, 88.3693, 50), false);
});

test('shouldAcceptLiveFix rejects > 2 km jumps with equal or worse accuracy', () => {
  const anchor = { lat: 22.5643, lon: 88.3693, accuracy: 25 };
  // ~350 km jump (Kolkata -> Bhubaneswar) with worse accuracy
  assert.equal(shouldAcceptLiveFix(anchor, 20.352, 85.8174, 178), false);
  // ~5 km jump with equal accuracy
  assert.equal(shouldAcceptLiveFix(anchor, 22.61, 88.3693, 25), false);
});

test('shouldAcceptLiveFix accepts > 2 km jump only when accuracy genuinely improves', () => {
  const coarseAnchor = { lat: 22.5643, lon: 88.3693, accuracy: 5000 };
  // ~3.5 km refinement with dramatically tighter GPS lock
  assert.equal(shouldAcceptLiveFix(coarseAnchor, 22.596, 88.3693, 18), true);
});

test('shouldAcceptLiveFix accepts normal movement/drift <= 2 km', () => {
  const anchor = { lat: 22.5643, lon: 88.3693, accuracy: 20 };
  // ~0.5 km drift
  assert.equal(shouldAcceptLiveFix(anchor, 22.5685, 88.3693, 35), true);
});

test('isWithinLiveGeocodeRadius enforces strict 1.5 km limit and rejects invalid coords', () => {
  // ~0.5 km away -> accepted
  assert.equal(isWithinLiveGeocodeRadius(22.5643, 88.3693, 22.5685, 88.3693), true);
  // ~2.2 km away -> rejected (even though < old 3 km threshold)
  assert.equal(isWithinLiveGeocodeRadius(22.5643, 88.3693, 22.5843, 88.3693), false);
  // Cross-state mismatch -> rejected
  assert.equal(isWithinLiveGeocodeRadius(22.5643, 88.3693, 20.35206, 85.81742), false);
  // Invalid values -> rejected
  assert.equal(isWithinLiveGeocodeRadius(22.5643, 88.3693, undefined, 88.3693), false);
  assert.equal(isWithinLiveGeocodeRadius(22.5643, 88.3693, 'bad', 'coords'), false);
});
