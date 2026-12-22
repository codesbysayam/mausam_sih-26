import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGradientCss,
  CUSTOMIZABLE_OVERLAY_IDS,
  DEFAULT_OVERLAY_SCALES,
  getEffectiveOverlayScale,
  getScaleLegendLabels,
  isValidHexColor,
  normalizeScaleStops,
} from '../src/utils/overlayColorScales';

function hexToHslHue(hex: string): { h: number; s: number; l: number } {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h: h * 360, s, l };
}

test('default overlay scales contain valid non-green hex stops', () => {
  for (const id of CUSTOMIZABLE_OVERLAY_IDS) {
    const def = DEFAULT_OVERLAY_SCALES[id];
    assert.ok(def.stops.length >= 5, `${id} should have at least 5 stops`);
    for (const stop of def.stops) {
      assert.ok(isValidHexColor(stop.color), `Invalid hex ${stop.color} in ${id}`);
      const { h, s } = hexToHslHue(stop.color);
      // Reject saturated green/emerald/teal/lime hues (85°–175°)
      const isGreenHue = s > 0.2 && h >= 85 && h <= 175;
      assert.equal(isGreenHue, false, `Stop ${stop.color} in ${id} is green-hued (h=${h.toFixed(1)})`);
    }
  }
});

test('buildGradientCss sorts stops numerically and builds linear-gradient', () => {
  const css = buildGradientCss([
    { value: 40, color: '#f97316' },
    { value: 0, color: '#1e293b' },
    { value: 20, color: '#60a5fa' },
  ]);
  assert.equal(css, 'linear-gradient(90deg, #1e293b 0%, #60a5fa 50%, #f97316 100%)');
});

test('normalizeScaleStops filters invalid entries and sorts ascending', () => {
  const normalized = normalizeScaleStops([
    { value: 30, color: '#F59E0B' },
    { value: Number.NaN, color: '#2563eb' },
    { value: 10, color: 'not-a-hex' },
    { value: 5, color: '#2563EB' },
  ]);
  assert.deepEqual(normalized, [
    { value: 5, color: '#2563eb' },
    { value: 30, color: '#f59e0b' },
  ]);
});

test('getEffectiveOverlayScale and getScaleLegendLabels reflect custom overrides', () => {
  const customMap = {
    wind: [
      { value: 0, color: '#0c1220' },
      { value: 25, color: '#3b82f6' },
      { value: 50, color: '#ef4444' },
    ],
  };
  const stops = getEffectiveOverlayScale('wind', customMap);
  assert.equal(stops.length, 3);
  const legend = getScaleLegendLabels('wind', customMap);
  assert.equal(legend.isCustom, true);
  assert.equal(legend.min, '0 kt');
  assert.equal(legend.mid, '25 kt');
  assert.equal(legend.max, '50 kt');
  assert.equal(legend.gradientCss, 'linear-gradient(90deg, #0c1220 0%, #3b82f6 50%, #ef4444 100%)');

  const defaultLegend = getScaleLegendLabels('rain', customMap);
  assert.equal(defaultLegend.isCustom, false);
  assert.equal(defaultLegend.unit, 'mm/3h');
});
