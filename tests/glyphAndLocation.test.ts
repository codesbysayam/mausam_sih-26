import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fixGlyphFonts exports verified Noto Sans Regular stack, URL validation, and bounded diagnostics', () => {
  const src = read('src/utils/map/fixGlyphFonts.ts');
  assert.match(src, /MAP_LABEL_FONT_STACK\s*=\s*\['Noto Sans Regular'\]/);
  assert.match(src, /hasValidGlyphUrlTemplate/);
  assert.match(src, /logGlyphDiagnostic/);
  assert.doesNotMatch(src, /console\.(warn|error)\s*=/, 'Must not monkey-patch console');
});

test('UniversalGlobe explicitly sets text-font on MARKERS_LABEL_LAYER_ID and normalizes glyphs after overlay layers', () => {
  const src = read('src/maps/core/UniversalGlobe.tsx');
  const layerIdx = src.indexOf('id: MARKERS_LABEL_LAYER_ID');
  const markerLabelBlock = src.slice(layerIdx, layerIdx + 500);
  assert.match(markerLabelBlock, /'text-font':\s*\[\.\.\.MAP_LABEL_FONT_STACK\]/);

  const ensureIdx = src.indexOf('ensureOverlayLayers(map);');
  const normalizeIdx = src.indexOf('ensureNormalizedGlyphFonts();', ensureIdx);
  assert.ok(ensureIdx > 0 && normalizeIdx > ensureIdx, 'fixMapGlyphFonts must run after ensureOverlayLayers');
  assert.match(src, /map\.on\('styledata',\s*handleStyleData\)/);
  assert.match(src, /logGlyphDiagnostic/);
});

test('no code layer requests Open Sans Regular or Arial Unicode MS', () => {
  const targets = [
    'src/maps/core/UniversalGlobe.tsx',
    'src/components/map/GlobalWorldMap.tsx',
    'src/components/map/layers/installGlobalGeographicLabels.ts',
    'src/utils/mapLocalLabels.ts',
    'src/utils/globalMapCamera.ts',
  ];
  for (const rel of targets) {
    const src = read(rel);
    assert.doesNotMatch(src, /Open Sans Regular/i, `${rel} must not reference Open Sans Regular`);
    assert.doesNotMatch(src, /Arial Unicode MS/i, `${rel} must not reference Arial Unicode MS`);
  }
});

test('shared CurrentLocationButton uses Navigation icon, accessible 44px target, and delegates to LocationContext', () => {
  const src = read('src/components/location/CurrentLocationButton.tsx');
  assert.match(src, /Navigation/);
  assert.match(src, /aria-label="Use my current location"/);
  assert.match(src, /min-w-\[44px\] min-h-\[44px\]/);
  assert.match(src, /useLocationSafe\(\)/);
  assert.doesNotMatch(src, /navigator\.geolocation\./, 'Button must never call navigator.geolocation directly');
});

test('UniversalGlobe and FloatingBrandBar both reuse the single shared CurrentLocationButton', () => {
  const globe = read('src/maps/core/UniversalGlobe.tsx');
  const brandBar = read('src/components/experience/FloatingBrandBar.tsx');
  assert.match(globe, /<CurrentLocationButton/);
  assert.match(brandBar, /<CurrentLocationButton/);
});

test('geolocationService enforces fresh high-accuracy fix, bounded watchPosition refinement, error mapping, and cancellation', () => {
  const src = read('src/services/geolocationService.ts');
  assert.match(src, /enableHighAccuracy:\s*true/);
  assert.match(src, /maximumAge:\s*0/);
  assert.match(src, /timeout:\s*30000/);
  assert.match(src, /watchPosition/);
  assert.match(src, /clearWatch/);
  assert.match(src, /INSECURE_CONTEXT/);
  assert.match(src, /PERMISSIONS_POLICY/);
  assert.match(src, /cancelActiveRequest/);
  assert.doesNotMatch(src, /accuracy\s*>\s*500\s*.*reject/is, 'Must not hard-reject fixes > 500m');
});

test('AtmosphereScene and globalMapCamera apply low-power mobile optimizations', () => {
  const scene = read('src/components/scene/AtmosphereScene.tsx');
  const camera = read('src/utils/globalMapCamera.ts');
  assert.match(scene, /detectLowPowerMobile/);
  assert.match(scene, /createSoftCloudFieldTexture\(constrainQuality \? 512 : 1024\)/);
  assert.match(scene, /powerPreference:\s*isLowPowerMobile/);
  assert.match(camera, /lowPowerMobile/);
  assert.match(camera, /prefers-reduced-motion/);
});
