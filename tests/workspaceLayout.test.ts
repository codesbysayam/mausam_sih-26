import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { computeStageGlobeZoom } from '../src/config/globalMapConfig';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function estimateGlobeDiameterPx(zoom: number): number {
  return (512 * Math.pow(2, zoom)) / Math.PI;
}

test('computeStageGlobeZoom fits the full 3D globe inside unobstructed map stages across viewports', () => {
  const cases = [
    { name: 'compact desktop 1243x781 stage (~710x616)', w: 710, h: 616 },
    { name: 'laptop 1366x768 stage (~810x606)', w: 810, h: 606 },
    { name: 'narrow laptop 1024x768 stage (~520x606)', w: 520, h: 606 },
    { name: 'wide desktop 1920x1080 stage (~1310x940)', w: 1310, h: 940 },
    { name: 'tablet portrait 768x1024 stage (~748x820)', w: 748, h: 820 },
    { name: 'mobile portrait 390x844 stage (~390x660)', w: 390, h: 660 },
  ];

  for (const c of cases) {
    const z = computeStageGlobeZoom(c.w, c.h);
    const diameter = estimateGlobeDiameterPx(z);
    const limiting = Math.min(c.w, c.h);

    assert.ok(z >= 0.95 && z <= 2.32, `${c.name}: zoom ${z} out of bounds`);
    assert.ok(
      diameter <= limiting * 0.88,
      `${c.name}: estimated globe diameter ${diameter.toFixed(1)}px leaves insufficient margin inside ${limiting}px`,
    );
    assert.ok(
      diameter >= limiting * 0.55,
      `${c.name}: estimated globe diameter ${diameter.toFixed(1)}px is too small for ${limiting}px`,
    );
  }
});

test('ExploreWorkspace uses a coordinated header-spacer + 3-column body + reserved timeline dock shell with ResizeObserver stage sizing', () => {
  const src = read('src/components/experience/ExploreWorkspace.tsx');
  assert.match(src, /className="explore-header-spacer"/);
  assert.match(src, /className="explore-workspace-body"/);
  assert.match(src, /className="explore-map-stage"/);
  assert.match(src, /className="explore-timeline-dock"/);
  assert.match(src, /stageBounded=\{true\}/);
  assert.match(src, /new ResizeObserver\(scheduleSync\)/);
  assert.match(src, /ro\.observe\(stageEl\)/);
  assert.match(src, /stageSize=\{stageSize\}/);
  assert.match(src, /\buseRef\b/);

  const mapSrc = read('src/components/map/GlobalWorldMap.tsx');
  assert.match(mapSrc, /stageSize\?:\s*\{\s*width:\s*number;\s*height:\s*number\s*\}\s*\|\s*null/);
  assert.match(mapSrc, /computeStageGlobeZoom/);
});

test('responsive-observatory.css defines the 3-row shell and 3-column CSS Grid template with reserved timeline row', () => {
  const css = read('src/styles/responsive-observatory.css');
  assert.match(css, /--explore-left-rail-w:\s*clamp\(/);
  assert.match(css, /--explore-right-hud-w:\s*clamp\(/);
  assert.match(css, /grid-template-rows:\s*auto minmax\(0, 1fr\) auto;/);
  assert.match(css, /grid-template-columns:\s*var\(--explore-left-rail-w\) minmax\(0, 1fr\) var\(--explore-right-hud-w\);/);
  assert.match(css, /grid-template-areas:\s*'layers stage weather';/);
  assert.match(css, /\.explore-timeline-dock\s*\{[\s\S]*grid-area:\s*timeline;/);
});

test('explore-workspace.css aligns with the CSS Grid shell on desktop without transform: scale() hacks', () => {
  const css = read('src/styles/explore-workspace.css');
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(cssNoComments, /transform:\s*scale\(/, 'must never fake responsiveness with transform: scale()');
  assert.match(css, /@media\s*\(min-width:\s*900px\)\s*and\s*\(min-height:\s*541px\)/);
  assert.match(css, /\.explore-workspace-body\s*\{[\s\S]*display:\s*grid/);
  assert.match(css, /grid-template-columns:\s*var\(--explore-left-rail-w\) minmax\(0, 1fr\) var\(--explore-right-hud-w\);/);
  assert.match(css, /\.explore-timeline-dock\s*\{[\s\S]*position:\s*relative/);
  assert.match(css, /\.explore-forecast-timeline\s*\{[\s\S]*position:\s*relative\s*!important/);
  assert.match(css, /\.explore-weather-hud-body\s*\{[\s\S]*overflow-y:\s*auto/);
  assert.match(css, /@container\s*\(max-width:\s*226px\)/);
  assert.match(css, /grid-template-areas:\s*'left center actions right'/);
});

test('LayerDock renders a compact collapsible legend footer that protects vertical layer list space', () => {
  const src = read('src/components/experience/LayerDock.tsx');
  assert.match(src, /const \[isLegendExpanded, setIsLegendExpanded\] = useState<boolean>/);
  assert.match(src, /window\.innerWidth >= 1500 && window\.innerHeight >= 850/);
  assert.match(src, /className="explore-layer-legend shrink-0/);
  assert.match(src, /aria-expanded=\{isLegendExpanded\}/);
  assert.match(src, /explore-layer-legend-body/);
  assert.match(src, /max-h-\[min\(30dvh,196px\)\]/);
  assert.match(src, /data-collapsed=\{isDesktopCollapsed \? 'true' : 'false'\}/);
});

test('WeatherHUD keeps its header fixed and makes only the lower metrics body independently scrollable', () => {
  const src = read('src/components/experience/WeatherHUD.tsx');
  assert.match(src, /data-collapsed=\{isCollapsed \? 'true' : 'false'\}/);
  assert.match(src, /className="explore-weather-hud-header shrink-0/);
  assert.match(src, /className="explore-weather-hud-body flex-1 min-h-0 overflow-y-auto overscroll-contain/);
  assert.doesNotMatch(src, /className="explore-weather-hud hidden md:flex fixed/);
});

test('ForecastTimeline no longer forces fixed positioning in TSX so desktop dock reserves its own row', () => {
  const src = read('src/components/experience/ForecastTimeline.tsx');
  assert.doesNotMatch(src, /className="explore-forecast-timeline fixed/);
});
