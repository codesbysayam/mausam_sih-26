import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Severe weather warning card pulsing background glow', () => {
  it('defines compositor-safe glow keyframes and reduced-motion safeguards in mausam.css', () => {
    const css = readProjectFile('src/styles/mausam.css');
    assert.match(css, /@keyframes mausamSevereGlowBreathe/);
    assert.match(css, /@keyframes mausamAlertGlowBreathe/);
    assert.match(css, /@keyframes mausamSevereHalo/);
    assert.match(css, /\.mausam-warning-card--severe::before/);
    assert.match(css, /\.weather-alert-center\[data-severity="red"\]::before/);
    assert.match(css, /@media \(prefers-reduced-motion: no-preference\)/);
    assert.match(css, /\[data-reduced-motion='true'\] \.mausam-warning-card--severe::before/);
    assert.match(css, /\[data-theme="paper"\] \.mausam-warning-card--severe/);
    assert.match(css, /\[data-theme="high-contrast"\] \.mausam-warning-card--severe/);
  });

  it('applies pulsing severe/alert classes and indicator dots to WarningCard and AlertCenterModal', () => {
    const warningCard = readProjectFile('src/components/warnings/WarningCard.tsx');
    assert.match(warningCard, /mausam-warning-card--severe/);
    assert.match(warningCard, /mausam-warning-card--alert/);
    assert.match(warningCard, /mausam-warning-dot--severe/);
    assert.match(warningCard, /data-severity=\{warning\.severity\}/);

    const alertModal = readProjectFile('src/components/experience/AlertCenterModal.tsx');
    assert.match(alertModal, /mausam-warning-card--severe/);
    assert.match(alertModal, /mausam-warning-card--alert/);
    assert.match(alertModal, /mausam-warning-dot--severe/);
  });
});
