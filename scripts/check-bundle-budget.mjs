import fs from 'node:fs';
import path from 'node:path';

// Budgets set with ~15% headroom over the measured 2026-12-25 baseline:
//   Total JS: 5002.8 KB | Largest JS chunk: 1462.6 KB
//   Total CSS: 430.8 KB | Largest CSS chunk: 415.5 KB
const BUDGETS_KB = {
  totalJs: 5750,
  maxJsChunk: 1700,
  totalCss: 500,
  maxCssChunk: 480,
};

const distAssetsDir = path.join(process.cwd(), 'dist', 'assets');
if (!fs.existsSync(distAssetsDir)) {
  console.error('[bundle-budget] dist/assets not found. Run "npm run build" first.');
  process.exit(1);
}

const files = fs
  .readdirSync(distAssetsDir)
  .filter((name) => /\.(js|css)$/.test(name))
  .map((name) => ({
    name,
    sizeKb: fs.statSync(path.join(distAssetsDir, name)).size / 1024,
  }));

const jsFiles = files.filter((f) => f.name.endsWith('.js')).sort((a, b) => b.sizeKb - a.sizeKb);
const cssFiles = files.filter((f) => f.name.endsWith('.css')).sort((a, b) => b.sizeKb - a.sizeKb);

const totalJsKb = jsFiles.reduce((sum, f) => sum + f.sizeKb, 0);
const totalCssKb = cssFiles.reduce((sum, f) => sum + f.sizeKb, 0);
const largestJs = jsFiles[0] || { name: 'none', sizeKb: 0 };
const largestCss = cssFiles[0] || { name: 'none', sizeKb: 0 };

console.log(
  `[bundle-budget] JS: ${totalJsKb.toFixed(1)} KB / ${BUDGETS_KB.totalJs} KB (max chunk ${largestJs.name}: ${largestJs.sizeKb.toFixed(1)} KB / ${BUDGETS_KB.maxJsChunk} KB)`
);
console.log(
  `[bundle-budget] CSS: ${totalCssKb.toFixed(1)} KB / ${BUDGETS_KB.totalCss} KB (max chunk ${largestCss.name}: ${largestCss.sizeKb.toFixed(1)} KB / ${BUDGETS_KB.maxCssChunk} KB)`
);

const violations = [];
if (totalJsKb > BUDGETS_KB.totalJs) {
  violations.push(`Total JS ${totalJsKb.toFixed(1)} KB exceeds ${BUDGETS_KB.totalJs} KB`);
}
if (largestJs.sizeKb > BUDGETS_KB.maxJsChunk) {
  violations.push(`Largest JS chunk (${largestJs.name}) ${largestJs.sizeKb.toFixed(1)} KB exceeds ${BUDGETS_KB.maxJsChunk} KB`);
}
if (totalCssKb > BUDGETS_KB.totalCss) {
  violations.push(`Total CSS ${totalCssKb.toFixed(1)} KB exceeds ${BUDGETS_KB.totalCss} KB`);
}
if (largestCss.sizeKb > BUDGETS_KB.maxCssChunk) {
  violations.push(`Largest CSS chunk (${largestCss.name}) ${largestCss.sizeKb.toFixed(1)} KB exceeds ${BUDGETS_KB.maxCssChunk} KB`);
}

if (violations.length > 0) {
  console.error('[bundle-budget] FAILED:\n  - ' + violations.join('\n  - '));
  process.exit(1);
}

console.log('[bundle-budget] PASSED');
