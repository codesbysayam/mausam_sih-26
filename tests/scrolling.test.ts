import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('drawers and modals share the ref-counted scroll lock without forcing overflow: auto', () => {
  const hook = read('src/hooks/useModalA11y.ts');
  assert.match(hook, /export function acquireScrollLock/);
  assert.match(hook, /export function releaseScrollLock/);

  const navDrawer = read('src/components/layout/MobileNavDrawer.tsx');
  assert.match(navDrawer, /acquireScrollLock\(\)/);
  assert.match(navDrawer, /releaseScrollLock\(\)/);
  assert.doesNotMatch(navDrawer, /document\.body\.style\.overflow/);

  const navDrawer2 = read('src/components/layout/MobileNavigationDrawer.tsx');
  assert.match(navDrawer2, /acquireScrollLock\(\)/);
  assert.match(navDrawer2, /releaseScrollLock\(\)/);
  assert.doesNotMatch(navDrawer2, /document\.body\.style\.overflow/);
});

test('FloatingBrandBar scroll listener is passive, capture-safe, rAF-throttled, and bails out on sub-pixel equality', () => {
  const src = read('src/components/experience/FloatingBrandBar.tsx');
  assert.match(src, /requestAnimationFrame/);
  assert.match(src, /cancelAnimationFrame/);
  assert.match(src, /addEventListener\('scroll',\s*scheduleSync,\s*\{\s*passive:\s*true,\s*capture:\s*true\s*\}\)/);
  assert.match(src, /Math\.abs\(prev\.top - top\) < 0\.5/);
});

test('DynamicIndiaMap attaches a scoped non-passive wheel listener rather than synthetic passive onWheel', () => {
  const src = read('src/components/DynamicIndiaMap.tsx');
  assert.match(src, /el\.addEventListener\('wheel',\s*onNativeWheel,\s*\{\s*passive:\s*false\s*\}\)/);
  assert.doesNotMatch(src, /onWheel=\{handleWheel\}/);
});

test('CSS eliminates competing nested scroll containers and scopes smooth scrolling to reduced-motion preference', () => {
  const obsCss = read('src/styles/responsive-observatory.css');
  const layerRailBlock = obsCss.slice(obsCss.indexOf('.explore-layer-rail {'), obsCss.indexOf('.explore-layer-rail-scroll {'));
  assert.match(layerRailBlock, /display:\s*flex/);
  assert.match(layerRailBlock, /min-height:\s*0/);
  assert.match(layerRailBlock, /overflow:\s*hidden/);
  assert.doesNotMatch(layerRailBlock, /overflow-y:\s*auto/);

  const forceCss = read('src/styles/mausam-force-ui.css');
  const cardStart = forceCss.indexOf('#root .ms-force-app .explore-weather-hud-card {', forceCss.indexOf('@media (min-width: 768px) and (max-width: 1199px)'));
  const cardBlock = forceCss.slice(cardStart, forceCss.indexOf('}', cardStart));
  assert.doesNotMatch(cardBlock, /overflow-y:\s*auto/);

  const mausamCss = read('src/styles/mausam.css');
  const stripIdx = mausamCss.indexOf('.mausam-scroll-strip {');
  const stripBlock = mausamCss.slice(stripIdx, mausamCss.indexOf('}', stripIdx));
  assert.doesNotMatch(stripBlock, /scroll-behavior:\s*smooth/);
  assert.match(mausamCss, /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.mausam-scroll-strip\s*\{\s*scroll-behavior:\s*smooth;/);
});

test('AskMausamPanel and FirstVisitGuide prevent scroll chaining with overscroll-contain', () => {
  const ask = read('src/components/AskMausam/AskMausamPanel.tsx');
  assert.match(ask, /reducedMotion \? 'auto' : 'smooth'/);
  const scrollAreas = ask.match(/overflow-y-auto overscroll-contain/g) ?? [];
  assert.equal(scrollAreas.length, 3);

  const guide = read('src/components/experience/FirstVisitGuide.tsx');
  assert.match(guide, /overflow-y-auto overscroll-contain/);
});

test('App preserves per-tab scroll positions and avoids hardcoded third-party scrolling libraries', () => {
  const app = read('src/App.tsx');
  assert.match(app, /scrollPositionsRef/);
  assert.match(app, /scrollWindowToTop\(\)/);

  const pkg = read('package.json');
  assert.doesNotMatch(pkg, /"lenis"|"locomotive-scroll"/i);
});

test('no source page hardcodes unguarded behavior: smooth scroll calls', () => {
  const pages = [
    'src/App.tsx',
    'src/pages/Radar.tsx',
    'src/pages/Alerts.tsx',
    'src/pages/DocsPage.tsx',
    'src/pages/OpenDataApi.tsx',
    'src/pages/Reports.tsx',
    'src/pages/PrivacyPolicy.tsx',
    'src/pages/TermsOfObservation.tsx',
    'src/components/home/HomeAtmosphericHero.tsx',
    'src/components/agromet/AgriculturalWeatherStatusPanel.tsx',
    'src/hooks/useTvSpatialNavigation.ts',
  ];
  for (const rel of pages) {
    const src = read(rel);
    assert.doesNotMatch(src, /behavior:\s*'smooth'/, `${rel} should use scrollBehavior helper instead of hardcoded smooth`);
  }
});
