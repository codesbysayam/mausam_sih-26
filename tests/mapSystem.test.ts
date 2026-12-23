import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { MAP_COLORS, MAP_MOTION, MAP_TOKENS } from '../src/maps/core/mapTokens';
import {
  MAUSAM_MAP_REGISTRY,
  MAUSAM_MAP_REGISTRY_BY_ID,
  getMapConfig,
} from '../src/maps/configs/mapRegistry';

const FORBIDDEN_GREEN_PATTERNS = [
  /#c7f36b/i,
  /#63d6a1/i,
  /#10b981/i,
  /#22c55e/i,
  /#34d399/i,
  /#36c995/i,
  /#4ade80/i,
  /#16a34a/i,
  /#059669/i,
  /#00e676/i,
  /emerald/i,
  /\blime\b/i,
];

test('MAUSAM_MAP_REGISTRY defines all 8 distinct map experiences with unique IDs', () => {
  assert.equal(MAUSAM_MAP_REGISTRY.length, 8);
  const ids = new Set(MAUSAM_MAP_REGISTRY.map((m) => m.mapId));
  assert.equal(ids.size, MAUSAM_MAP_REGISTRY.length);
  assert.ok(getMapConfig('world-explorer-globe'));
  assert.equal(MAUSAM_MAP_REGISTRY_BY_ID['home-radar-preview']?.renderer, 'maplibre');
  assert.equal(MAUSAM_MAP_REGISTRY_BY_ID['home-radar-preview']?.initialMode, 'globe');
  assert.equal(MAUSAM_MAP_REGISTRY_BY_ID['cyclone-basin-surveillance']?.renderer, 'maplibre');
  assert.equal(MAUSAM_MAP_REGISTRY_BY_ID['agromet-regional-map']?.renderer, 'maplibre');
  assert.equal(MAUSAM_MAP_REGISTRY_BY_ID['coastal-marine-map']?.renderer, 'maplibre');
  assert.equal(MAUSAM_MAP_REGISTRY_BY_ID['india-state-index-svg']?.renderer, 'svg');
  assert.equal(MAUSAM_MAP_REGISTRY_BY_ID['terrain-globe-geometry']?.renderer, 'threejs');
});

test('every registry entry has valid modes, attribution, data source, and accessibility label', () => {
  for (const cfg of MAUSAM_MAP_REGISTRY) {
    assert.ok(cfg.title.trim().length > 0, `missing title for ${cfg.mapId}`);
    assert.ok(cfg.purpose.trim().length > 10, `missing purpose for ${cfg.mapId}`);
    assert.ok(cfg.dataSource.trim().length > 0, `missing dataSource for ${cfg.mapId}`);
    assert.ok(cfg.attribution.trim().length > 0, `missing attribution for ${cfg.mapId}`);
    assert.ok(cfg.accessibilityLabel.trim().length > 0, `missing a11y label for ${cfg.mapId}`);
    assert.ok(
      cfg.supportedModes.includes(cfg.initialMode),
      `initialMode ${cfg.initialMode} not in supportedModes for ${cfg.mapId}`,
    );
    const absolutePath = path.resolve(process.cwd(), cfg.componentPath);
    assert.ok(fs.existsSync(absolutePath), `componentPath does not exist: ${cfg.componentPath}`);
  }
});

test('MAP_TOKENS enforces strictly non-green Observatory palette and positive motion timings', () => {
  const colorValues = Object.values(MAP_COLORS).join(' ');
  for (const pattern of FORBIDDEN_GREEN_PATTERNS) {
    assert.equal(pattern.test(colorValues), false, `Forbidden green token matched ${pattern}`);
  }
  assert.equal(MAP_TOKENS.colors.void, '#050811');
  assert.equal(MAP_TOKENS.colors.selected, '#F97316');
  assert.ok(MAP_MOTION.fastMs > 0 && MAP_MOTION.standardMs >= MAP_MOTION.fastMs);
  assert.ok(MAP_MOTION.cameraMs >= MAP_MOTION.standardMs);
});

test('map-system.css defines --map-* tokens, reduced-motion overrides, and zero green hex colors', () => {
  const cssPath = path.resolve(process.cwd(), 'src/styles/map-system.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.match(css, /--map-void:\s*#050811/i);
  assert.match(css, /--map-cobalt:\s*#2563EB/i);
  assert.match(css, /--map-selected:\s*#F97316/i);
  assert.match(css, /prefers-reduced-motion:\s*reduce/i);
  assert.match(css, /\[data-reduced-motion='true'\]/i);
  assert.match(css, /\.mausam-map-surface/);
  assert.match(css, /\.mausam-map-mode-switch/);
  assert.match(css, /\.mausam-map-selected-pulse/);
  for (const pattern of FORBIDDEN_GREEN_PATTERNS) {
    assert.equal(pattern.test(css), false, `Forbidden green pattern in map-system.css: ${pattern}`);
  }
});

test('index.css imports map-system.css after Leaflet and MapLibre base stylesheets', () => {
  const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  const leafletIdx = indexCss.indexOf('leaflet/dist/leaflet.css');
  const maplibreIdx = indexCss.indexOf('maplibre-gl/dist/maplibre-gl.css');
  const mapSystemIdx = indexCss.indexOf('./styles/map-system.css');
  assert.ok(leafletIdx !== -1 && maplibreIdx !== -1 && mapSystemIdx !== -1);
  assert.ok(mapSystemIdx > leafletIdx && mapSystemIdx > maplibreIdx);
});

test('shared map primitives do not contain hardcoded Konnagar coordinates or green palette classes', () => {
  const files = [
    'src/components/maps/MapModeSwitch.tsx',
    'src/components/maps/MapStatusBadge.tsx',
    'src/components/maps/MapErrorBoundary.tsx',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(/konnagar/i.test(src), false, `hardcoded Konnagar found in ${rel}`);
    for (const pattern of FORBIDDEN_GREEN_PATTERNS) {
      assert.equal(pattern.test(src), false, `forbidden green pattern ${pattern} in ${rel}`);
    }
  }
});
