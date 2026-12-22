import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  classifyRainViewerPixelDbz,
  createSimulatedSevereCellResult,
  evaluateRadarPixelsInRadius,
  haversineDistanceKm,
  latLngToTileCoords,
} from '../src/utils/radarProximityAlert';
import {
  NATIONAL_CLIMATE_DATASET,
  STATE_CLIMATE_DATASETS,
  computeClimateSummary,
  resolveClimateStateDataset,
} from '../src/data/climateAnomaliesData';
import { GUIDED_TOURS, SPATIAL_LAYERS } from '../src/context/ExperienceContext';

test('Radar Proximity Alert: Haversine distance and pixel dBZ classifier work accurately', () => {
  // Delhi to Mumbai ~ 1148 km
  const dist = haversineDistanceKm(28.6139, 77.209, 19.076, 72.8777);
  assert.ok(dist > 1100 && dist < 1200, `Expected ~1148km, got ${dist}`);

  // Transparent pixel -> 0 dBZ
  assert.equal(classifyRainViewerPixelDbz(255, 0, 0, 10), 0);
  // Crimson / intense core -> >= 50 dBZ
  assert.ok(classifyRainViewerPixelDbz(220, 20, 30, 230) >= 50);
  // Magenta extreme echo -> >= 56 dBZ
  assert.ok(classifyRainViewerPixelDbz(210, 40, 210, 240) >= 56);
});

test('Radar Proximity Alert: Detects severe echo entering geofence radius and ignores empty tiles', () => {
  const centerLat = 28.6139;
  const centerLng = 77.209;
  const zoom = 6;
  const tile = latLngToTileCoords(centerLat, centerLng, zoom);
  const size = 256;
  const pixels = new Uint8ClampedArray(size * size * 4);

  // Clear tile -> CLEAR
  const clearResult = evaluateRadarPixelsInRadius(
    pixels,
    size,
    size,
    tile.x,
    tile.y,
    zoom,
    centerLat,
    centerLng,
    60,
    48
  );
  assert.equal(clearResult.status, 'CLEAR');
  assert.equal(clearResult.severePixelCount, 0);

  // Fill tile with severe red convective pixels -> ALERT inside radius
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 230;
    pixels[i + 1] = 25;
    pixels[i + 2] = 25;
    pixels[i + 3] = 235;
  }

  const alertResult = evaluateRadarPixelsInRadius(
    pixels,
    size,
    size,
    tile.x,
    tile.y,
    zoom,
    centerLat,
    centerLng,
    60,
    48
  );
  assert.equal(alertResult.status, 'ALERT');
  assert.ok(alertResult.peakDbz >= 48);
  assert.ok(alertResult.severePixelCount > 0);
  assert.ok(alertResult.cellDistanceKm !== null && alertResult.cellDistanceKm <= 60);

  // Drill simulator produces consistent ALERT payload
  const drill = createSimulatedSevereCellResult(centerLat, centerLng, 75, 48);
  assert.equal(drill.status, 'ALERT');
  assert.ok(drill.peakDbz >= 48);
  assert.ok(drill.cellDistanceKm !== null && drill.cellDistanceKm < 75);
});

test('Climate Anomalies Data: Enforces provenance gate with zero synthetic records and accurate OLS math', () => {
  assert.equal(NATIONAL_CLIMATE_DATASET.dataStatus, 'UNAVAILABLE');
  assert.equal(NATIONAL_CLIMATE_DATASET.verified, false);
  assert.equal(NATIONAL_CLIMATE_DATASET.records.length, 0);
  assert.ok(STATE_CLIMATE_DATASETS.length >= 12);
  assert.ok(STATE_CLIMATE_DATASETS.every((s) => s.records.length === 0 && !s.verified));

  const emptySummary = computeClimateSummary([]);
  assert.equal(emptySummary.decadalTempTrendC, null);
  assert.equal(emptySummary.warmestYear, null);
  assert.equal(emptySummary.wettestYear, null);

  const syntheticCheck = computeClimateSummary([
    { year: 2000, tempAnomalyC: 0.1, tempRolling10C: null, rainfallDeparturePct: -12, rainfallRolling10Pct: null, monsoonDeparturePct: -10 },
    { year: 2010, tempAnomalyC: 0.3, tempRolling10C: null, rainfallDeparturePct: 14, rainfallRolling10Pct: null, monsoonDeparturePct: 12 },
  ]);
  assert.equal(syntheticCheck.decadalTempTrendC, 0.2);
  assert.equal(syntheticCheck.deficitYearsCount, 1);
  assert.equal(syntheticCheck.excessYearsCount, 1);

  const rajasthan = resolveClimateStateDataset('Rajasthan');
  assert.equal(rajasthan.id, 'rajasthan');
  assert.equal(rajasthan.records.length, 0);

  const fallback = resolveClimateStateDataset('Unknown Region');
  assert.equal(fallback.id, STATE_CLIMATE_DATASETS[0].id);
});

test('Atmospheric Observatory: Core scientific layers, guided tours, and removal of game/driving modules', () => {
  const layerIds = new Set(SPATIAL_LAYERS.map((l) => l.id));
  for (const required of [
    'conditions',
    'wind',
    'rain',
    'radar',
    'satellite',
    'aqi',
    'warnings',
    'cyclones',
    'agromet',
  ] as const) {
    assert.ok(layerIds.has(required), `Missing required Observatory layer: ${required}`);
  }
  assert.ok(GUIDED_TOURS.length >= 3, 'Expected scientific guided tours');

  // Verify game/vehicle/driving directories and mode switcher have been cleanly removed
  const root = process.cwd();
  assert.equal(fs.existsSync(path.join(root, 'src/world')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/components/world')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/components/vehicle')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/components/world-ui')), false);
  assert.equal(
    fs.existsSync(path.join(root, 'src/components/experience/WorldModeSwitcher.tsx')),
    false
  );
  assert.equal(
    fs.existsSync(path.join(root, 'src/components/experience/AtmosphericWorldWorkspace.tsx')),
    false
  );
});
