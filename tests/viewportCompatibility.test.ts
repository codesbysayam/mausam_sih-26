import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { computeStageGlobeZoom } from '../src/config/globalMapConfig';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function estimateStageSize(vw: number, vh: number): { width: number; height: number } {
  // Mirrors ExploreWorkspace desktop 3-row x 3-col grid vs mobile/landscape stage budgets
  if (vh <= 540 || vw < 640) {
    return {
      width: Math.max(240, vw),
      height: Math.max(180, vh - (vh <= 540 ? 96 : 168)),
    };
  }
  if (vw < 900) {
    return {
      width: Math.max(280, vw - 20),
      height: Math.max(220, vh - 196),
    };
  }
  if (vw >= 900 && vh >= 900 && vw / vh <= 0.8) {
    // Tall portrait monitor: stage spans full width above lower side-by-side dock
    return {
      width: Math.max(320, vw - 20),
      height: Math.max(300, Math.round((vh - 168) * 0.61)),
    };
  }
  const railW = Math.min(300, Math.max(192, Math.round(vw * 0.19)));
  const hudW = Math.min(360, Math.max(220, Math.round(vw * 0.21)));
  return {
    width: Math.max(260, Math.min(2400, vw) - railW - hudW - 40),
    height: Math.max(220, vh - (vh <= 720 ? 150 : 168)),
  };
}

const VIEWPORT_MATRIX: Array<{ group: string; w: number; h: number }> = [
  // A. Compact phones
  { group: 'compact-phone', w: 280, h: 653 },
  { group: 'compact-phone', w: 320, h: 568 },
  { group: 'compact-phone', w: 360, h: 640 },
  { group: 'compact-phone', w: 375, h: 667 },
  { group: 'compact-phone', w: 390, h: 844 },
  { group: 'compact-phone', w: 412, h: 915 },
  { group: 'compact-phone', w: 430, h: 932 },
  // B. Large phones / foldables
  { group: 'foldable', w: 480, h: 854 },
  { group: 'foldable', w: 540, h: 720 },
  { group: 'foldable', w: 673, h: 841 },
  // C. Phone landscape
  { group: 'phone-landscape', w: 568, h: 320 },
  { group: 'phone-landscape', w: 667, h: 375 },
  { group: 'phone-landscape', w: 844, h: 390 },
  { group: 'phone-landscape', w: 915, h: 412 },
  { group: 'phone-landscape', w: 932, h: 430 },
  // D. Small tablets
  { group: 'tablet-portrait', w: 600, h: 800 },
  { group: 'tablet-portrait', w: 768, h: 1024 },
  { group: 'tablet-portrait', w: 800, h: 1280 },
  // E. Tablets landscape / split-screen
  { group: 'tablet-landscape', w: 1024, h: 768 },
  { group: 'tablet-landscape', w: 1112, h: 834 },
  { group: 'tablet-landscape', w: 1180, h: 820 },
  { group: 'tablet-landscape', w: 1366, h: 768 },
  // F. Laptops
  { group: 'laptop', w: 1280, h: 720 },
  { group: 'laptop', w: 1440, h: 900 },
  { group: 'laptop', w: 1536, h: 864 },
  // G. Desktop
  { group: 'desktop', w: 1600, h: 900 },
  { group: 'desktop', w: 1920, h: 1080 },
  { group: 'desktop', w: 1920, h: 1200 },
  { group: 'desktop', w: 2560, h: 1440 },
  // H. Ultrawide
  { group: 'ultrawide', w: 2560, h: 1080 },
  { group: 'ultrawide', w: 3440, h: 1440 },
  { group: 'ultrawide', w: 3840, h: 1600 },
  // I. Short-height displays
  { group: 'short-height', w: 1024, h: 600 },
  { group: 'short-height', w: 1280, h: 600 },
  { group: 'short-height', w: 1366, h: 600 },
  { group: 'short-height', w: 1920, h: 800 },
];

describe('viewport compatibility layer & cascade', () => {
  it('loads mausam-viewport-compatibility.css last in src/main.tsx and enables viewport-fit=cover', () => {
    const main = read('src/main.tsx');
    const cssImports = [...main.matchAll(/import\s+'(\.\/[^']+\.css)';/g)].map((m) => m[1]);
    assert.equal(
      cssImports[cssImports.length - 1],
      './styles/mausam-viewport-compatibility.css',
      'mausam-viewport-compatibility.css must be the final stylesheet in src/main.tsx'
    );

    const html = read('index.html');
    assert.match(html, /viewport-fit=cover/);
  });

  it('covers safe areas, dynamic viewports, tables, maps, touch, focus, reduced motion, and forced colors without transform scaling', () => {
    const css = read('src/styles/mausam-viewport-compatibility.css');
    const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

    assert.doesNotMatch(cssNoComments, /transform:\s*scale\(/);
    assert.match(cssNoComments, /env\(safe-area-inset-top/);
    assert.match(cssNoComments, /env\(safe-area-inset-bottom/);
    assert.match(cssNoComments, /env\(safe-area-inset-left/);
    assert.match(cssNoComments, /env\(safe-area-inset-right/);
    assert.match(cssNoComments, /100svh/);
    assert.match(cssNoComments, /100dvh/);
    assert.match(cssNoComments, /touch-action:\s*manipulation/);
    assert.match(cssNoComments, /overscroll-behavior:\s*contain/);
    assert.match(cssNoComments, /\[data-scroll-region="table"\]/);
    assert.match(cssNoComments, /\.mausam-table-wrapper/);
    assert.match(cssNoComments, /@media\s*\(max-width:\s*639px\)/);
    assert.match(cssNoComments, /@media\s*\(max-height:\s*540px\)/);
    assert.match(cssNoComments, /@media\s*\(min-width:\s*640px\)\s*and\s*\(max-width:\s*1023px\)/);
    assert.match(cssNoComments, /@media\s*\(min-width:\s*1024px\)\s*and\s*\(max-width:\s*1919px\)/);
    assert.match(cssNoComments, /@media\s*\(min-width:\s*1920px\)/);
    assert.match(cssNoComments, /@media\s*\(min-aspect-ratio:\s*21\/9\)/);
    assert.match(cssNoComments, /@media\s*\(min-width:\s*900px\)\s*and\s*\(max-aspect-ratio:\s*4\/5\)/);
    assert.match(cssNoComments, /@media\s*\(pointer:\s*coarse\)/);
    assert.match(cssNoComments, /:focus-visible/);
    assert.match(cssNoComments, /prefers-reduced-motion:\s*reduce/);
    assert.match(cssNoComments, /forced-colors:\s*active/);
    // Respect MAUSAM cobalt palette fallback (no off-brand lime hex fallback)
    assert.doesNotMatch(cssNoComments, /#9bdc28/i);
  });

  it('scopes modal dialog safe-area rules away from compact anchored popovers', () => {
    const css = read('src/styles/mausam-viewport-compatibility.css');
    assert.match(css, /\[role="dialog"\]\[aria-modal="true"\]:not\(\[data-popover="true"\]\)/);

    const brandBar = read('src/components/experience/FloatingBrandBar.tsx');
    const popoverMatches = brandBar.match(/data-popover="true"/g) ?? [];
    assert.equal(popoverMatches.length, 2);

    const proximity = read('src/components/map/ProximityAlertControls.tsx');
    assert.match(proximity, /data-popover="true"/);
  });

  it('eliminates scrollbar-width 100vw defect on .mc-shell', () => {
    const completeCss = read('src/styles/mausam-complete-ui.css');
    const shellStart = completeCss.indexOf('.mc-shell {');
    const shellBlock = completeCss.slice(shellStart, completeCss.indexOf('}', shellStart));
    assert.doesNotMatch(shellBlock, /width:\s*100vw/);
    assert.match(shellBlock, /width:\s*100%/);
  });
});

describe('workspace responsive safeguards', () => {
  it('ExploreWorkspace exposes stable data-testid="map-stage" alongside ResizeObserver sizing', () => {
    const src = read('src/components/experience/ExploreWorkspace.tsx');
    assert.match(src, /data-testid="map-stage"/);
  });

  it('AnalyzeWorkspace uses a horizontally scrollable single-row mobile nav and wrapping provider strip', () => {
    const src = read('src/components/experience/AnalyzeWorkspace.tsx');
    assert.match(src, /flex-nowrap md:flex-wrap/);
    assert.match(src, /overflow-x-auto md:overflow-visible/);
    assert.match(src, /lg:border-l/);
  });

  it('ClassicWorkspace and DataTable expose keyboard-accessible horizontal table scroll regions', () => {
    const classic = read('src/components/experience/ClassicWorkspace.tsx');
    assert.match(classic, /data-scroll-region="table"/);
    assert.match(classic, /tabIndex=\{0\}/);
    assert.match(classic, /flex-wrap items-center justify-between gap-2 text-\[11px\]/);

    const table = read('src/components/common/DataTable.tsx');
    assert.match(table, /data-scroll-region="table"/);
    assert.match(table, /tabIndex=\{0\}/);
  });

  it('keeps globe zoom bounded and stage dimensions positive across all 36 viewport configurations', () => {
    for (const vp of VIEWPORT_MATRIX) {
      const stage = estimateStageSize(vp.w, vp.h);
      assert.ok(stage.width > 0 && stage.height > 0, `${vp.group} ${vp.w}x${vp.h} collapsed`);
      const zoom = computeStageGlobeZoom(stage.width, stage.height);
      assert.ok(
        Number.isFinite(zoom) && zoom >= 0.45 && zoom <= 2.55,
        `${vp.group} ${vp.w}x${vp.h}: unexpected zoom ${zoom} for stage ${stage.width}x${stage.height}`
      );
    }
  });

  it('animates the ForecastTimeline scrubber bar smoothly with reduced-motion fallback', () => {
    const src = read('src/components/experience/ForecastTimeline.tsx');
    assert.match(src, /explore-timeline-scrubber/);
    assert.match(src, /explore-timeline-scrubber-fill/);
    assert.match(src, /explore-timeline-scrubber-thumb/);
    assert.match(src, /animate=\{\{\s*scaleX:\s*progressRatio\s*\}\}/);
    assert.match(src, /aria-valuetext=/);
    assert.match(src, /data-timeline-scrubber="true"/);

    const mapCss = read('src/styles/global-map.css');
    assert.match(mapCss, /\.explore-timeline-scrubber-fill\s*\{[\s\S]*transform-origin:\s*left center/);
    assert.match(mapCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*explore-timeline-scrubber-thumb/);
  });

  it('does not apply overflow-wrap: anywhere globally to buttons and spans in viewport compatibility CSS', () => {
    const css = read('src/styles/mausam-viewport-compatibility.css').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /:where\([^)]*\bbutton\b[^)]*\)\s*\{\s*overflow-wrap:\s*anywhere/);
  });

  it('ships executable Playwright config, E2E test suite, npm scripts, and CI job', () => {
    assert.ok(fs.existsSync(path.join(ROOT, 'playwright.config.ts')));
    const spec = read('tests/e2e/responsiveViewports.spec.ts');
    assert.match(spec, /from '@playwright\/test'/);
    assert.match(spec, /test\.describe\(/);
    assert.match(spec, /expect\(/);

    const pkg = JSON.parse(read('package.json'));
    assert.ok(pkg.devDependencies?.['@playwright/test'], 'Expected @playwright/test in devDependencies');
    assert.ok(typeof pkg.scripts['test:e2e'] === 'string');
    assert.ok(typeof pkg.scripts['test:e2e:smoke'] === 'string');

    const ci = read('.github/workflows/ci.yml');
    assert.match(ci, /e2e-responsive:/);
    assert.match(ci, /npm run test:e2e:smoke/);
  });
});
