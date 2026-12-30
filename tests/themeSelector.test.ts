import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  THEME_OPTIONS,
  SURFACE_THEME_STORAGE_KEY,
  normalizeSurfaceTheme,
  cycleSurfaceTheme,
  getThemeOptionMeta,
  resolveActiveDataTheme,
} from '../src/utils/themePreference.js';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('themePreference utility', () => {
  it('defines all three canonical theme modes with metadata', () => {
    const ids = THEME_OPTIONS.map((o) => o.id);
    assert.deepEqual(ids, ['dark', 'paper', 'high-contrast']);
    for (const opt of THEME_OPTIONS) {
      assert.ok(opt.label.length > 0);
      assert.ok(opt.shortLabel.length > 0);
      assert.match(opt.metaThemeColor, /^#[0-9A-Fa-f]{6}$/);
    }
    assert.equal(SURFACE_THEME_STORAGE_KEY, 'mausam_surface_theme_v3');
  });

  it('normalizes valid, legacy, and invalid theme values safely', () => {
    assert.equal(normalizeSurfaceTheme('dark'), 'dark');
    assert.equal(normalizeSurfaceTheme('paper'), 'paper');
    assert.equal(normalizeSurfaceTheme('light'), 'paper');
    assert.equal(normalizeSurfaceTheme('high-contrast'), 'high-contrast');
    assert.equal(normalizeSurfaceTheme('contrast'), 'high-contrast');
    assert.equal(normalizeSurfaceTheme('unknown'), 'dark');
    assert.equal(normalizeSurfaceTheme(null), 'dark');
    assert.equal(normalizeSurfaceTheme(undefined), 'dark');
  });

  it('cycles deterministically through dark -> paper -> high-contrast -> dark', () => {
    assert.equal(cycleSurfaceTheme('dark'), 'paper');
    assert.equal(cycleSurfaceTheme('paper'), 'high-contrast');
    assert.equal(cycleSurfaceTheme('high-contrast'), 'dark');
  });

  it('resolves active data-theme across Explore, Analyze, and Classic workspaces', () => {
    assert.equal(resolveActiveDataTheme('explore', 'dark'), 'dark-workspace');
    assert.equal(resolveActiveDataTheme('analyze', 'dark'), 'dark');
    assert.equal(resolveActiveDataTheme('classic', 'dark'), 'dark');

    assert.equal(resolveActiveDataTheme('explore', 'paper'), 'paper');
    assert.equal(resolveActiveDataTheme('analyze', 'paper'), 'paper');
    assert.equal(resolveActiveDataTheme('classic', 'paper'), 'paper');

    assert.equal(resolveActiveDataTheme('explore', 'high-contrast'), 'high-contrast');
    assert.equal(resolveActiveDataTheme('analyze', 'high-contrast'), 'high-contrast');
    assert.equal(resolveActiveDataTheme('classic', 'high-contrast'), 'high-contrast');
  });

  it('returns matching metadata for each mode', () => {
    assert.equal(getThemeOptionMeta('dark').label, 'Dark Atmospheric');
    assert.equal(getThemeOptionMeta('paper').label, 'Classic Paper');
    assert.equal(getThemeOptionMeta('high-contrast').label, 'High-Contrast');
  });
});

describe('Theme CSS tokens & workspace integration', () => {
  it('defines paper and high-contrast token scopes in mausam-tokens.css', () => {
    const tokens = readProjectFile('src/styles/mausam-tokens.css');
    assert.match(tokens, /\[data-theme="paper"\]/);
    assert.match(tokens, /\[data-theme="high-contrast"\]/);
    assert.match(tokens, /html\[data-theme="high-contrast"\]\s+\[data-theme="dark-workspace"\]/);
    assert.match(tokens, /html\[data-theme="paper"\]\s+\[data-theme="dark-workspace"\]/);
    assert.match(tokens, /--mausam-on-accent:\s*#000000;/);
  });

  it('exposes spatial HUD and alert center styles for high-contrast mode', () => {
    const mausamCss = readProjectFile('src/styles/mausam.css');
    assert.match(mausamCss, /\[data-theme="high-contrast"\]\s+\.spatial-hud-surface/);
    assert.match(mausamCss, /\[data-theme="paper"\]\s+\.spatial-hud-surface/);
    assert.match(mausamCss, /\[data-theme="high-contrast"\]\s+\.weather-alert-center/);
  });

  it('bootstraps saved theme before first paint in index.html', () => {
    const html = readProjectFile('index.html');
    assert.match(html, /mausam_surface_theme_v3/);
    assert.match(html, /data-surface-theme/);
    assert.match(html, /high-contrast/);
  });

  it('mounts ThemeSelector with accessible menu & radiogroup semantics in top bars and drawers', () => {
    const selector = readProjectFile('src/components/common/ThemeSelector.tsx');
    assert.match(selector, /role="menu"/);
    assert.match(selector, /role="menuitemradio"/);
    assert.match(selector, /role="radiogroup"/);
    assert.match(selector, /aria-haspopup="menu"/);
    assert.match(selector, /Escape/);
    assert.match(selector, /ArrowDown/);

    const brandBar = readProjectFile('src/components/experience/FloatingBrandBar.tsx');
    assert.match(brandBar, /<ThemeSelector variant="popover" isExplore \/>/);
    assert.match(brandBar, /<ThemeSelector variant="popover" \/>/);
    assert.match(brandBar, /<ThemeSelector variant="segmented" \/>/);

    const drawer = readProjectFile('src/components/layout/MobileNavigationDrawer.tsx');
    assert.match(drawer, /<ThemeSelector variant="segmented" \/>/);
    assert.doesNotMatch(drawer, /text-\[#090A0F\]/);
  });

  it('eliminates leftover legacy brass colors from static 404, API docs, and PWAUpdatePrompt', () => {
    const html404 = readProjectFile('public/404.html');
    assert.doesNotMatch(html404, /#C5A46D|#E0C18A/i);

    const apiDocs = readProjectFile('public/css/api_docs.css');
    assert.doesNotMatch(apiDocs, /#C5A46D|#5C9A79/i);

    const pwaPrompt = readProjectFile('src/components/common/PWAUpdatePrompt.tsx');
    assert.doesNotMatch(pwaPrompt, /#D5B57D|#E6B96B|text-\[#090A0F\]/i);

    const mainTsx = readProjectFile('src/main.tsx');
    assert.doesNotMatch(mainTsx, /color:#090A0F/i);
    assert.match(mainTsx, /import '\.\/styles\/mausam-viewport-compatibility\.css';\s*$/m);
  });
});
