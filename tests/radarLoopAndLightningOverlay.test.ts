import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRainViewerSatelliteTileUrl,
  validateRainViewerMetadata,
} from '../src/services/radarService';
import { computeRadarCrossfadeDuration } from '../src/utils/radarCrossfadeController';
import {
  extractCapAreaCoordinates,
  parseSachetFeed,
} from '../src/services/warnings/sachetCapParser';
import {
  buildLightningMarkers,
  isLightningOrConvectiveWarning,
  isSafeExternalAlertUrl,
  summarizeLightningFeed,
} from '../src/components/map/indiaLightningOverlay';
import type { WeatherWarning } from '../src/types/warnings';

const ROOT = path.resolve(process.cwd());

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('RainViewer Radar & Satellite IR Loop Validation', () => {
  it('validates and preserves satellite.infrared frames without fabricating data', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const meta = validateRainViewerMetadata({
      version: '2.0',
      generated: nowSec,
      host: 'https://tilecache.rainviewer.com',
      radar: {
        past: [{ time: nowSec - 600, path: '/v2/radar/past_1' }],
        nowcast: [{ time: nowSec + 600, path: '/v2/radar/now_1' }],
      },
      satellite: {
        infrared: [
          { time: nowSec - 1200, path: '/v2/satellite/ir_1' },
          { time: nowSec - 600, path: '/v2/satellite/ir_2' },
        ],
      },
    });

    assert.ok(meta !== null);
    assert.equal(meta.satellite.infrared.length, 2);
    assert.equal(
      buildRainViewerSatelliteTileUrl(meta.host, meta.satellite.infrared[0].path),
      'https://tilecache.rainviewer.com/v2/satellite/ir_1/256/{z}/{x}/{y}/0/0_0.png'
    );

    const noSat = validateRainViewerMetadata({
      version: '2.0',
      host: 'https://tilecache.rainviewer.com',
      radar: { past: [{ time: nowSec - 300, path: '/v2/radar/past_1' }], nowcast: [] },
    });
    assert.ok(noSat !== null);
    assert.deepEqual(noSat.satellite.infrared, []);
  });

  it('rejects untrusted RainViewer hosts and traversal paths in satellite URL builder', () => {
    assert.equal(
      buildRainViewerSatelliteTileUrl('https://evil.example.com', '/v2/satellite/ir_1'),
      null
    );
    assert.equal(
      buildRainViewerSatelliteTileUrl('https://tilecache.rainviewer.com', '/v2/../secret'),
      null
    );
    assert.equal(computeRadarCrossfadeDuration(1, true), 0);
    assert.ok(computeRadarCrossfadeDuration(1, false) > 0.2);
    assert.ok(
      computeRadarCrossfadeDuration(4, false) < computeRadarCrossfadeDuration(1, false)
    );
  });
});

describe('IMD / SACHET CAP Lightning Geometry & Overlay Helpers', () => {
  it('parses CAP <circle> and <polygon> area coordinates safely', () => {
    const circle = extractCapAreaCoordinates('<cap:area><cap:circle>22.71,88.34 25.0</cap:circle></cap:area>');
    assert.ok(circle !== null);
    assert.ok(Math.abs(circle.lat - 22.71) < 0.001);
    assert.ok(Math.abs(circle.lng - 88.34) < 0.001);

    const poly = extractCapAreaCoordinates(
      '<area><polygon>20.0,85.0 20.0,86.0 21.0,86.0 21.0,85.0</polygon></area>'
    );
    assert.ok(poly !== null);
    assert.ok(Math.abs(poly.lat - 20.5) < 0.001);
    assert.ok(Math.abs(poly.lng - 85.5) < 0.001);

    assert.equal(extractCapAreaCoordinates('<area><circle>999,200 10</circle></area>'), null);
    assert.equal(extractCapAreaCoordinates('<area><areaDesc>Odisha</areaDesc></area>'), null);
  });

  it('extracts latitude and longitude on CAP XML lightning alerts', () => {
    const futureExpiry = new Date(Date.now() + 2 * 3600_000).toISOString();
    const xml = `
      <cap:alert>
        <cap:identifier>IMD-LTG-TEST-001</cap:identifier>
        <cap:sender>IMD Kolkata</cap:sender>
        <cap:sent>${new Date().toISOString()}</cap:sent>
        <cap:info>
          <cap:event>Thunderstorm and Lightning</cap:event>
          <cap:severity>Severe</cap:severity>
          <cap:headline>Orange alert for lightning over Hooghly</cap:headline>
          <cap:description>Cloud-to-ground lightning activity expected.</cap:description>
          <cap:expires>${futureExpiry}</cap:expires>
          <cap:area>
            <cap:areaDesc>Hooghly, West Bengal</cap:areaDesc>
            <cap:circle>22.90,88.39 30</cap:circle>
          </cap:area>
        </cap:info>
      </cap:alert>
    `;
    const parsed = parseSachetFeed(xml);
    assert.equal(parsed.warnings.length, 1);
    assert.equal(parsed.warnings[0].latitude, 22.9);
    assert.equal(parsed.warnings[0].longitude, 88.39);
  });

  it('distinguishes CAP exact coordinates from state centroids, skips expired/non-lightning alerts, and validates URLs', () => {
    const base: WeatherWarning = {
      id: 'w-exact',
      source: 'IMD',
      sourceUrl: 'https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?id=1',
      title: 'Severe Lightning Strike Warning',
      description: 'Active thunderstorm and lightning expected',
      hazard: 'LIGHTNING',
      severity: 'RED',
      status: 'ACTIVE',
      issuedAt: new Date().toISOString(),
      state: 'West Bengal',
      district: 'Hooghly',
      affectedRegions: ['West Bengal'],
      fetchedAt: new Date().toISOString(),
      latitude: 22.71,
      longitude: 88.34,
    };

    const stateOnly: WeatherWarning = {
      ...base,
      id: 'w-state',
      severity: 'ORANGE',
      latitude: undefined,
      longitude: undefined,
      state: 'Odisha',
      district: '',
      sourceUrl: 'javascript:alert(1)',
    };

    const expired: WeatherWarning = {
      ...base,
      id: 'w-expired',
      status: 'EXPIRED',
    };

    const heatwave: WeatherWarning = {
      ...base,
      id: 'w-heat',
      hazard: 'HEAT_WAVE',
      title: 'Severe Heatwave Alert',
      description: 'Day temperatures above 45C',
    };

    assert.equal(isLightningOrConvectiveWarning(base), true);
    assert.equal(isLightningOrConvectiveWarning(heatwave), false);
    assert.equal(isSafeExternalAlertUrl('https://mausam.imd.gov.in/'), 'https://mausam.imd.gov.in/');
    assert.equal(isSafeExternalAlertUrl('javascript:alert(1)'), null);
    assert.equal(isSafeExternalAlertUrl('http://insecure.example.com'), null);

    const markers = buildLightningMarkers([base, stateOnly, expired, heatwave]);
    assert.equal(markers.length, 2);

    const exact = markers.find((m) => m.id === 'w-exact');
    const state = markers.find((m) => m.id === 'w-state');
    assert.ok(exact);
    assert.equal(exact.precision, 'cap-exact');
    assert.equal(exact.color, '#EF4444');
    assert.ok(exact.sourceUrl !== null);

    assert.ok(state);
    assert.equal(state.precision, 'state-area');
    assert.equal(state.sourceUrl, null);

    const summary = summarizeLightningFeed(markers, 'LIVE');
    assert.equal(summary.count, 2);
    assert.equal(summary.capExactCount, 1);
    assert.equal(summary.highestSeverity, 'RED');

    const offlineSummary = summarizeLightningFeed([], 'UNAVAILABLE');
    assert.equal(offlineSummary.label, 'CAP feed unavailable');

    const clearSummary = summarizeLightningFeed([], 'LIVE');
    assert.equal(clearSummary.label, '0 Active Lightning Alerts');
  });
});

describe('Wiring contracts for Radar/Satellite loop and Lightning overlay', () => {
  it('wires Satellite IR switching, scrubbing preview, crossfade toggle, and Lightning overlay cleanly', () => {
    const controller = readWorkspaceFile('src/components/radar/RadarTimeLapseController.tsx');
    assert.ok(controller.includes('btn-loop-source-radar'));
    assert.ok(controller.includes('btn-loop-source-satellite'));
    assert.ok(controller.includes('btn-toggle-loop-crossfade'));
    assert.ok(controller.includes('radar-frame-scrubber'));
    assert.ok(controller.includes('aria-valuetext'));

    const radarPage = readWorkspaceFile('src/pages/Radar.tsx');
    assert.ok(radarPage.includes('buildRainViewerSatelliteTileUrl'));
    assert.ok(radarPage.includes('radarCrossfadeEnabled={crossfadeEnabled}'));
    assert.ok(radarPage.includes('loopSource={loopSource}'));

    const apiRadar = readWorkspaceFile('api/radar.ts');
    assert.ok(apiRadar.includes('normalizeFrames(raw.satellite?.infrared)'));

    const indiaMap = readWorkspaceFile('src/components/map/IndiaWeatherMap.tsx');
    assert.ok(indiaMap.includes('<IndiaLightningOverlay'));
    assert.ok(indiaMap.includes('btn-toggle-lightning-overlay'));
    assert.ok(indiaMap.includes('india-lightning-status-pill'));
    assert.ok(indiaMap.includes('india-lightning-inspector-card'));

    const lightningOverlay = readWorkspaceFile('src/components/map/IndiaLightningOverlay.tsx');
    assert.ok(lightningOverlay.includes('prefers-reduced-motion: reduce'));
    assert.ok(lightningOverlay.includes('!reducedMotion &&'));
  });
});
