import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('MAUSAM Design Token System & Calm Console Contract', () => {
  const tokensCss = read('src/styles/mausam-tokens.css');
  const designSystemCss = read('src/styles/mausam-design-system.css');
  const overhaulCss = read('src/styles/mausam-overhaul.css');
  const completeUiCss = read('src/styles/mausam-complete-ui.css');
  const forceUiCss = read('src/styles/mausam-force-ui.css');

  it('defines all canonical --mausam-* tokens and legacy aliases in mausam-tokens.css', () => {
    const requiredTokens = [
      '--mausam-canvas:',
      '--mausam-surface-1:',
      '--mausam-surface-2:',
      '--mausam-surface-3:',
      '--mausam-surface-inset:',
      '--mausam-border:',
      '--mausam-border-strong:',
      '--mausam-border-active:',
      '--mausam-text:',
      '--mausam-text-secondary:',
      '--mausam-text-muted:',
      '--mausam-accent:',
      '--mausam-accent-strong:',
      '--mausam-warning:',
      '--mausam-alert:',
      '--mausam-danger:',
      '--mausam-success:',
      '--mausam-shadow-panel:',
      '--mausam-shadow-dialog:',
      '--mausam-radius-dialog:',
      // Legacy aliases must continue mapping to canonical tokens
      '--m-canvas:',
      '--ms-bg-canvas:',
      '--bg-void:',
    ];
    for (const token of requiredTokens) {
      assert.ok(tokensCss.includes(token), `mausam-tokens.css must define ${token}`);
    }
  });

  it('preserves the [data-theme="paper"] light theme scope without !important inversion hacks', () => {
    const paperMatch = tokensCss.match(/\[data-theme="paper"\]\s*\{([\s\S]*?)\}/);
    assert.ok(paperMatch, 'mausam-tokens.css must define [data-theme="paper"]');
    assert.ok(
      paperMatch[1].includes('--mausam-canvas:'),
      '[data-theme="paper"] must override --mausam-canvas'
    );
    assert.ok(
      !paperMatch[1].includes('!important'),
      '[data-theme="paper"] should not rely on !important inversion hacks'
    );
  });

  it('keeps downstream stylesheets free of competing :root palette definitions', () => {
    const downstream = [
      ['src/styles/mausam-design-system.css', designSystemCss],
      ['src/styles/mausam-overhaul.css', overhaulCss],
      ['src/styles/mausam-complete-ui.css', completeUiCss],
      ['src/styles/mausam-force-ui.css', forceUiCss],
    ] as const;

    for (const [file, css] of downstream) {
      assert.ok(!/^\s*--bg-void\s*:/m.test(css), `${file} must not redefine --bg-void`);
      assert.ok(!/^\s*--mausam-canvas\s*:/m.test(css), `${file} must not redefine --mausam-canvas`);
      assert.ok(!/^\s*--ms-void\s*:/m.test(css), `${file} must not redefine --ms-void`);
    }
  });

  it('removes competing body radial gradients and infinite neon pulse keyframes', () => {
    const bodyMatch = tokensCss.match(/body\.mausam-body,\s*body\s*\{([\s\S]*?)\}/);
    assert.ok(bodyMatch, 'mausam-tokens.css must style body');
    assert.ok(
      !bodyMatch[1].includes('radial-gradient('),
      'body in mausam-tokens.css must use a calm solid background without radial gradients'
    );
    assert.ok(
      !overhaulCss.includes('mo-float-glow'),
      'mausam-overhaul.css must not include infinite mo-float-glow pulse keyframes'
    );
    assert.ok(
      !completeUiCss.includes('mc-pulse-cobalt'),
      'mausam-complete-ui.css must not include infinite mc-pulse-cobalt pulse keyframes'
    );
  });

  it('removes obs-glow-active and static provenance animate-ping from Explore chrome', () => {
    const hud = read('src/components/experience/WeatherHUD.tsx');
    const timeline = read('src/components/experience/ForecastTimeline.tsx');
    const brandBar = read('src/components/experience/FloatingBrandBar.tsx');

    assert.ok(!hud.includes('obs-glow-active'), 'WeatherHUD must not use obs-glow-active');
    assert.ok(!hud.includes('animate-ping'), 'WeatherHUD provenance badge must not use animate-ping');
    assert.ok(!timeline.includes('obs-glow-active'), 'ForecastTimeline must not use obs-glow-active');
    assert.ok(
      !brandBar.includes('obs-glow-active'),
      'FloatingBrandBar Explore pills must not use obs-glow-active'
    );
  });

  it('unifies modal/drawer containers onto --mausam-surface-2 and --mausam-shadow-dialog', () => {
    const modals = [
      'src/components/experience/AlertCenterModal.tsx',
      'src/components/experience/ColorScaleCustomizerModal.tsx',
      'src/components/experience/FirstVisitGuide.tsx',
      'src/components/AskMausamDrawer.tsx',
    ];
    for (const rel of modals) {
      const src = read(rel);
      assert.ok(
        src.includes('bg-[var(--mausam-surface-2)]'),
        `${rel} must use unified bg-[var(--mausam-surface-2)]`
      );
      assert.ok(
        src.includes('shadow-[var(--mausam-shadow-dialog)]'),
        `${rel} must use unified shadow-[var(--mausam-shadow-dialog)]`
      );
    }
  });
});
