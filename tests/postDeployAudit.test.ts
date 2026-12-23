import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildRainViewerTileUrl,
  RAINVIEWER_MAX_NATIVE_ZOOM,
} from '../src/services/radarService';
import { locationService } from '../src/services/locationService';

const ROOT = path.resolve(process.cwd());

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('RainViewer max native zoom is constrained to 7 across MapLibre raster sources', () => {
  assert.equal(RAINVIEWER_MAX_NATIVE_ZOOM, 7);

  const crossfade = read('src/utils/radarCrossfadeController.ts');
  assert.ok(!crossfade.includes('maxzoom: 10'), 'radarCrossfadeController must not use maxzoom: 10');
  assert.equal(
    (crossfade.match(/maxzoom:\s*RAINVIEWER_MAX_NATIVE_ZOOM/g) || []).length >= 2,
    true,
    'both radar buffer creation paths must use RAINVIEWER_MAX_NATIVE_ZOOM'
  );

  const camera = read('src/utils/globalMapCamera.ts');
  assert.ok(!camera.includes('maxzoom: 10'), 'globalMapCamera must not use maxzoom: 10');
  assert.equal(
    (camera.match(/maxzoom:\s*RAINVIEWER_MAX_NATIVE_ZOOM/g) || []).length >= 2,
    true,
    'syncGlobalRadarLayer must use RAINVIEWER_MAX_NATIVE_ZOOM'
  );
});

test('buildRainViewerTileUrl normalizes slashes and rejects empty inputs', () => {
  assert.equal(
    buildRainViewerTileUrl('https://tilecache.rainviewer.com/', '/v2/radar/12345/'),
    'https://tilecache.rainviewer.com/v2/radar/12345/256/{z}/{x}/{y}/2/1_1.png'
  );
  assert.equal(
    buildRainViewerTileUrl('https://tilecache.rainviewer.com', 'v2/radar/12345'),
    'https://tilecache.rainviewer.com/v2/radar/12345/256/{z}/{x}/{y}/2/1_1.png'
  );
  assert.equal(buildRainViewerTileUrl('', '/v2/radar/12345'), null);
  assert.equal(buildRainViewerTileUrl('https://tilecache.rainviewer.com', ''), null);
  assert.equal(
    buildRainViewerTileUrl('https://tilecache.rainviewer.com/', '//v2/radar/12345')!.includes('//v2'),
    false
  );
});

test('GlobalWorldMap displays radar resolution notice above z=7 and handles coarse markers honestly', () => {
  const mapSrc = read('src/components/map/GlobalWorldMap.tsx');
  assert.ok(mapSrc.includes('buildRainViewerTileUrl'));
  assert.ok(mapSrc.includes('cameraZoom > RAINVIEWER_MAX_NATIVE_ZOOM'));
  assert.ok(mapSrc.includes('Radar source resolution limited at this zoom'));
  assert.ok(mapSrc.includes('mausam-live-marker--approx'));
  assert.ok(mapSrc.includes('activeAccuracyMeters'));
  // Radar tile errors must hide broken radar overlay without breaking the basemap
  assert.ok(mapSrc.includes("radarCrossfadeRef.current?.syncFrame({\n          visible: false"));
});

test('Truthful location labels replace fake GPS locked / Re-lock GPS copy and never hardcode 712246', () => {
  const statusBar = read('src/components/mausam/LiveGpsStatusBar.tsx');
  assert.ok(!statusBar.includes('Live GPS locked'));
  assert.ok(!statusBar.includes('Re-lock GPS'));
  assert.ok(statusBar.includes('Refresh Location'));
  assert.ok(statusBar.includes('Device location'));
  assert.ok(statusBar.includes('break-words'), 'status message must wrap rather than truncate');

  const pinBadge = read('src/components/mausam/PinCodeBadge.tsx');
  assert.ok(!pinBadge.includes('712246'), 'PinCodeBadge must never hardcode 712246');
  assert.ok(pinBadge.includes('Drop pin for exact area'));
  assert.ok(pinBadge.includes('Not covered here'));
  assert.ok(pinBadge.includes('Lookup unavailable'));

  const pinHook = read('src/hooks/useGooglePinCode.ts');
  assert.ok(!pinHook.includes('712246'), 'useGooglePinCode must never hardcode 712246');
  assert.ok(pinHook.includes('approximate'));
  assert.ok(pinHook.includes('verifyIndianPinCode'));
  assert.ok(pinHook.includes('INDIA_POST'));

  const accPin = read('src/services/accurateLocationAndPin.ts');
  assert.ok(!accPin.includes('Live GPS locked'));
  const liveHook = read('src/hooks/useLiveAccurateLocation.ts');
  assert.ok(!liveHook.includes('Live GPS locked'));

  for (const rel of [
    'src/components/mausam/ForceRedesignedShell.tsx',
    'src/components/mausam/BentoTelemetryPanel.tsx',
    'src/components/mausam/MausamCompleteShell.tsx',
  ]) {
    assert.ok(!read(rel).includes('Re-lock GPS'), `${rel} must not contain Re-lock GPS`);
  }
});

test('WeatherHUD prevents radar index leakage into hourly forecast and wraps model-valid text', () => {
  const hud = read('src/components/experience/WeatherHUD.tsx');
  assert.ok(hud.includes('isRadarTimelineMode'));
  assert.ok(hud.includes('AQI (US EPA · Model)'));
  assert.ok(hud.includes('resolution: postalResolution'));
  assert.ok(!hud.includes('md-mono text-[9.5px] text-[var(--ink-muted)] tabular-nums truncate mt-0.5'));
});

test('LayerDock keeps lower legend/source footer pinned visibly and distinguishes wind units', () => {
  const dock = read('src/components/experience/LayerDock.tsx');
  assert.ok(dock.includes('flex-1 min-h-0 flex flex-col gap-2'));
  assert.ok(dock.includes('explore-layer-legend shrink-0 spatial-hud-surface rounded-[11px] overflow-hidden'));
  assert.ok(dock.includes('aria-expanded={isLegendExpanded}'));
  assert.ok(dock.includes('Global 10m field (kt) · right panel reports local wind (km/h)'));
  assert.ok(dock.includes('Source: {activeLayerDef.source}'));

  const css = read('src/styles/responsive-observatory.css');
  assert.ok(
    !css.includes('max-height: calc(100dvh - var(--explore-left-bottom) - 180px);'),
    'competing max-height subtraction must be removed from explore-layer-rail-scroll'
  );
});

test('locationService.searchLocations filters by city, district, and IMD code', () => {
  const byCode = locationService.searchLocations('DWR-DELHI-01');
  assert.ok(byCode.length >= 1, 'should find Delhi station by IMD code');
  assert.equal(byCode[0].imdStation, 'DWR-DELHI-01');

  const byWmo = locationService.searchLocations('42181');
  assert.ok(byWmo.length >= 1, 'should find Palam Airport station by WMO/IMD numeric code');
  assert.equal(byWmo[0].imdStation, '42181');

  const byCity = locationService.searchLocations('Kolkata');
  assert.ok(byCity.length >= 1 && byCity[0].city.toLowerCase().includes('kolkata'));

  const byDistrict = locationService.searchLocations('South West Delhi');
  assert.ok(byDistrict.length >= 1);

  const modal = read('src/components/location/LocationCenterModal.tsx');
  assert.ok(modal.includes('role="combobox"'));
  assert.ok(modal.includes('Quick Search — City, District, or IMD Code'));
  assert.ok(modal.includes('loc.imdStation'));
});
