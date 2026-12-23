import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildGeodesicCircleRing,
  destinationPoint,
  isValidLatLng,
  normalizeLng,
  splitLineAtAntimeridian,
} from '../src/maps/core/geoUtils';

const ROOT = process.cwd();

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

describe('Universal Globe Geodesic Helpers (geoUtils)', () => {
  it('normalizes longitudes cleanly into [-180, 180]', () => {
    assert.equal(normalizeLng(0), 0);
    assert.equal(normalizeLng(180), 180);
    assert.equal(normalizeLng(-180), -180);
    assert.equal(normalizeLng(190), -170);
    assert.equal(normalizeLng(-190), 170);
    assert.equal(normalizeLng(540), 180);
  });

  it('validates finite latitude/longitude bounds', () => {
    assert.equal(isValidLatLng(22.5726, 88.3639), true);
    assert.equal(isValidLatLng(-90, -180), true);
    assert.equal(isValidLatLng(91, 80), false);
    assert.equal(isValidLatLng(22, 181), false);
    assert.equal(isValidLatLng(NaN, 80), false);
    assert.equal(isValidLatLng(22, Infinity), false);
    assert.equal(isValidLatLng('22', 80), false);
  });

  it('builds closed geodesic 250 km DWR range rings accurate to < 0.5 km', () => {
    const originLat = 22.5726;
    const originLng = 88.3639;
    const radiusKm = 250;
    const ring = buildGeodesicCircleRing(originLat, originLng, radiusKm, 72);

    assert.equal(ring.length, 73);
    assert.ok(Math.abs(ring[0][0] - ring[72][0]) < 1e-6);
    assert.ok(Math.abs(ring[0][1] - ring[72][1]) < 1e-6);

    for (const [lng, lat] of ring) {
      const dist = haversineKm(originLat, originLng, lat, lng);
      assert.ok(Math.abs(dist - radiusKm) < 0.5, `Expected ~${radiusKm}km, got ${dist.toFixed(2)}km`);
    }
  });

  it('computes accurate destination coordinates along cardinal bearings', () => {
    const [nLat, nLng] = destinationPoint(20, 80, 0, 111.195);
    assert.ok(Math.abs(nLat - 21) < 0.02);
    assert.ok(Math.abs(nLng - 80) < 0.01);
  });

  it('splits polylines crossing the antimeridian to prevent wrap streaks', () => {
    const track: [number, number][] = [
      [178, 12],
      [179.5, 13],
      [-179.2, 14],
      [-177.5, 15],
    ];
    const segments = splitLineAtAntimeridian(track);
    assert.equal(segments.length, 2);
    assert.equal(segments[0].length, 2);
    assert.equal(segments[1].length, 2);
  });
});

describe('UniversalGlobe Safety & Cross-Map Adoption', () => {
  const universalGlobeSource = fs.readFileSync(
    path.join(ROOT, 'src/maps/core/UniversalGlobe.tsx'),
    'utf8',
  );

  it('uses safe structured JSX popovers with zero dangerouslySetInnerHTML or innerHTML', () => {
    assert.equal(universalGlobeSource.includes('dangerouslySetInnerHTML'), false);
    assert.equal(universalGlobeSource.includes('.innerHTML'), false);
  });

  it('enforces real MapLibreRadarCrossfadeController API methods (syncFrame/dispose/resetStyleBuffers)', () => {
    assert.ok(universalGlobeSource.includes('controller.syncFrame('));
    assert.ok(universalGlobeSource.includes('radarController.dispose()'));
    assert.ok(universalGlobeSource.includes('radarController.resetStyleBuffers()'));
    assert.equal(universalGlobeSource.includes('controller.showFrame('), false);
    assert.equal(universalGlobeSource.includes('controller.hide('), false);
    assert.equal(universalGlobeSource.includes('radarController.destroy'), false);
  });

  it('keeps strictly non-green Observatory colors and defaults projection to globe', () => {
    const forbiddenHexes = ['#C7F36B', '#63D6A1', '#10B981', '#22C55E', '#34D399'];
    for (const hex of forbiddenHexes) {
      assert.equal(
        universalGlobeSource.toUpperCase().includes(hex),
        false,
        `Forbidden green hex ${hex} found in UniversalGlobe.tsx`,
      );
    }
    assert.ok(universalGlobeSource.includes("controlledProjection ?? 'globe'"));
  });

  it('wires UniversalGlobe as the default 3D globe renderer across every operational map', () => {
    const migratedFiles = [
      'src/components/home/HomeRadarPreview.tsx',
      'src/pages/Radar.tsx',
      'src/components/cyclone/CycloneTrackMap.tsx',
      'src/components/agromet/AgrometRegionalMap.tsx',
      'src/components/weather/CoastalMarineSection.tsx',
    ];

    for (const relPath of migratedFiles) {
      const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
      assert.ok(src.includes('<UniversalGlobe'), `${relPath} must render <UniversalGlobe`);
      assert.ok(
        src.includes("useState<GlobalMapProjection>('globe')"),
        `${relPath} must default mapProjection to 'globe'`,
      );
    }
  });
});
