import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('responsive-observatory.css defines strictly ascending central z-index tokens', () => {
  const css = read('src/styles/responsive-observatory.css');
  const orderedTokens = [
    '--z-map-base',
    '--z-map-data',
    '--z-map-controls',
    '--z-floating-panels',
    '--z-timeline',
    '--z-header',
    '--z-popover',
    '--z-backdrop',
    '--z-dialog',
    '--z-toast',
    '--z-critical-notice',
  ];

  const values = orderedTokens.map((token) => {
    const match = css.match(new RegExp(`${token}:\\s*(\\d+)`));
    assert.ok(match, `Missing z-index token ${token}`);
    return Number(match[1]);
  });

  for (let i = 1; i < values.length; i += 1) {
    assert.ok(
      values[i] > values[i - 1],
      `Expected ${orderedTokens[i]} (${values[i]}) > ${orderedTokens[i - 1]} (${values[i - 1]})`,
    );
  }
});

test('shared dialog classes support dynamic viewport height, internal scroll, and safe areas', () => {
  const css = read('src/styles/responsive-observatory.css');
  assert.match(css, /\.mausam-dialog-backdrop\s*\{[\s\S]*z-index:\s*var\(--z-backdrop\)/);
  assert.match(css, /\.mausam-dialog-backdrop\s*\{[\s\S]*env\(safe-area-inset-top/);
  assert.match(css, /\.mausam-dialog-panel\s*\{[\s\S]*z-index:\s*var\(--z-dialog\)/);
  assert.match(css, /\.mausam-dialog-panel\s*\{[\s\S]*100dvh/);
  assert.match(css, /\.mausam-dialog-content\s*\{[\s\S]*min-height:\s*0/);
  assert.match(css, /\.mausam-dialog-content\s*\{[\s\S]*overscroll-behavior:\s*contain/);
  assert.match(css, /\.mausam-dialog-footer\s*\{[\s\S]*flex:\s*0 0 auto/);
});

test('all major Explore modals/drawers portal to document.body and use useModalA11y', () => {
  const modalFiles = [
    'src/components/experience/FirstVisitGuide.tsx',
    'src/components/experience/ColorScaleCustomizerModal.tsx',
    'src/components/experience/AlertCenterModal.tsx',
    'src/components/AskMausamDrawer.tsx',
  ];

  for (const rel of modalFiles) {
    const src = read(rel);
    assert.match(src, /createPortal\(/, `${rel} must portal to document.body`);
    assert.match(src, /document\.body/, `${rel} must target document.body`);
    assert.match(src, /useModalA11y\(/, `${rel} must use shared useModalA11y hook`);
    assert.match(src, /aria-modal="true"/, `${rel} must expose aria-modal="true"`);
  }
});

test('useModalA11y implements ref-counted scroll lock, focus trap, Escape, and focus restoration', () => {
  const src = read('src/hooks/useModalA11y.ts');
  assert.match(src, /activeScrollLockCount/);
  assert.match(src, /acquireScrollLock/);
  assert.match(src, /releaseScrollLock/);
  assert.match(src, /event\.key === 'Escape'/);
  assert.match(src, /event\.key !== 'Tab'/);
  assert.match(src, /previouslyFocused\.focus/);
});

test('FloatingBrandBar uses central --z-header and --z-popover tokens strictly below backdrop/dialog', () => {
  const src = read('src/components/experience/FloatingBrandBar.tsx');
  assert.match(src, /zIndex:\s*'var\(--z-header\)'/);
  assert.match(src, /zIndex:\s*'var\(--z-popover\)'/);
});

test('mausam-responsive-all-devices.css harmonizes WeatherHUD card width with responsive-observatory.css', () => {
  const allDevices = read('src/styles/mausam-responsive-all-devices.css');
  assert.match(allDevices, /clamp\(238px,\s*20\.5vw,\s*304px\)/);
});

test('responsive-observatory.css covers short-height, landscape-phone, tablet, and ultrawide viewports', () => {
  const css = read('src/styles/responsive-observatory.css');
  assert.match(css, /@media\s*\(max-height:\s*740px\)/);
  assert.match(css, /@media\s*\(max-height:\s*520px\)\s*and\s*\(orientation:\s*landscape\)/);
  assert.match(css, /@media\s*\(min-width:\s*1200px\)\s*and\s*\(max-width:\s*1360px\)/);
  assert.match(css, /@media\s*\(max-width:\s*639px\)/);
  assert.match(css, /@media\s*\(min-width:\s*1920px\)/);
});
