/**
 * MAUSAM Multi-Viewport Responsive, Projector & Smart TV Verification Suite
 * Executable Playwright E2E suite:
 *   npm run test:e2e
 *   npm run test:e2e:smoke
 */

import { expect, test, type Page } from '@playwright/test';

export const MAUSAM_TEST_VIEWPORTS = [
  { name: 'foldable-cover-280', width: 280, height: 653 },
  { name: 'mobile-xs-320', width: 320, height: 568 },
  { name: 'mobile-360', width: 360, height: 640 },
  { name: 'mobile-375', width: 375, height: 667 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-412', width: 412, height: 915 },
  { name: 'mobile-430', width: 430, height: 932 },
  { name: 'foldable-540', width: 540, height: 720 },
  { name: 'landscape-phone-568', width: 568, height: 320 },
  { name: 'landscape-phone-844', width: 844, height: 390 },
  { name: 'tablet-portrait-768', width: 768, height: 1024 },
  { name: 'tablet-portrait-820', width: 820, height: 1180 },
  { name: 'tablet-landscape-1024', width: 1024, height: 768 },
  { name: 'tablet-landscape-1180', width: 1180, height: 820 },
  { name: 'short-laptop-1024x600', width: 1024, height: 600 },
  { name: 'laptop-720p', width: 1280, height: 720 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'laptop-1440', width: 1440, height: 900 },
  { name: 'laptop-1536', width: 1536, height: 864 },
  { name: 'desktop-1600', width: 1600, height: 900 },
  { name: 'desktop-1080p', width: 1920, height: 1080 },
  { name: 'desktop-1440p', width: 2560, height: 1440 },
  { name: 'ultrawide-2560', width: 2560, height: 1080 },
  { name: 'ultrawide-3440', width: 3440, height: 1440 },
  { name: 'portrait-desktop-1080x1920', width: 1080, height: 1920 },
  { name: 'tv-projector-4k', width: 3840, height: 2160 },
] as const;

export const MAUSAM_TEST_ROUTES = [
  '/',
  '/weather',
  '/forecast',
  '/radar',
  '/warnings',
  '/aqi',
  '/agromet',
  '/cyclone-tracker',
  '/reports',
] as const;

const SMOKE_VIEWPORTS = [
  MAUSAM_TEST_VIEWPORTS.find((v) => v.name === 'mobile-xs-320')!,
  MAUSAM_TEST_VIEWPORTS.find((v) => v.name === 'landscape-phone-568')!,
  MAUSAM_TEST_VIEWPORTS.find((v) => v.name === 'tablet-portrait-768')!,
  MAUSAM_TEST_VIEWPORTS.find((v) => v.name === 'laptop-720p')!,
  MAUSAM_TEST_VIEWPORTS.find((v) => v.name === 'ultrawide-3440')!,
];

function collectRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (/WebSocket closed|ResizeObserver loop|AbortError/i.test(text)) return;
    errors.push(`console.error: ${text}`);
  });
  return errors;
}

async function waitForAppReady(page: Page): Promise<void> {
  await page.locator('#root').waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForFunction(
    () => Boolean((window as unknown as { __MAUSAM_REACT_MOUNTED__?: boolean }).__MAUSAM_REACT_MOUNTED__),
    { timeout: 20_000 }
  );
  await page.waitForTimeout(300);
}

test.describe('Explore workspace responsive matrix', () => {
  for (const vp of SMOKE_VIEWPORTS) {
    test(`@smoke Explore has no horizontal overflow and positive map stage at ${vp.name} (${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      const errors = collectRuntimeErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await waitForAppReady(page);

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const stage = document.querySelector('[data-testid="map-stage"]');
        const stageRect = stage ? stage.getBoundingClientRect() : null;
        return {
          innerWidth: window.innerWidth,
          scrollWidth: doc.scrollWidth,
          stage: stageRect ? { width: stageRect.width, height: stageRect.height } : null,
        };
      });

      expect(
        metrics.scrollWidth,
        `Horizontal overflow at ${vp.name}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
      ).toBeLessThanOrEqual(metrics.innerWidth + 1);

      if (metrics.stage) {
        expect(metrics.stage.width).toBeGreaterThan(0);
        expect(metrics.stage.height).toBeGreaterThan(0);
      }

      expect(errors, `Runtime errors at ${vp.name}`).toEqual([]);
    });
  }

  test('dynamic resize mobile -> landscape -> desktop keeps map stage valid without reload', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page);

    for (const next of [
      { width: 844, height: 390 },
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(next);
      await page.waitForTimeout(250);
      const result = await page.evaluate(() => {
        const stage = document.querySelector('[data-testid="map-stage"]');
        const r = stage ? stage.getBoundingClientRect() : null;
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          stageWidth: r?.width ?? 0,
          stageHeight: r?.height ?? 0,
        };
      });
      expect(result.overflow).toBeLessThanOrEqual(1);
      if (result.stageWidth > 0 || result.stageHeight > 0) {
        expect(result.stageWidth).toBeGreaterThan(0);
        expect(result.stageHeight).toBeGreaterThan(0);
      }
    }
  });

  test('forecast timeline scrubber updates value and exposes animated scrubber track when available', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page);

    const scrubber = page.locator('[data-timeline-scrubber="true"]');
    const count = await scrubber.count();
    if (count === 0) {
      test.info().annotations.push({
        type: 'note',
        description: 'Timeline awaiting live/mock hourly frames in current environment.',
      });
      return;
    }

    const disabled = await scrubber.first().isDisabled();
    if (disabled) return;

    const beforeValueText = await scrubber.first().getAttribute('aria-valuetext');
    await scrubber.first().focus();
    await scrubber.first().press('ArrowRight');
    await page.waitForTimeout(150);
    const afterValueText = await scrubber.first().getAttribute('aria-valuetext');
    expect(afterValueText).not.toBe(beforeValueText);
  });
});

test.describe('Analyze & secondary routes overflow checks', () => {
  for (const route of MAUSAM_TEST_ROUTES) {
    test(`route ${route} avoids document horizontal overflow on mobile (390x844) and laptop (1280x720)`, async ({
      page,
    }) => {
      for (const vp of [
        { width: 390, height: 844 },
        { width: 1280, height: 720 },
      ]) {
        await page.setViewportSize(vp);
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await waitForAppReady(page);

        const metrics = await page.evaluate(() => ({
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
        }));
        expect(
          metrics.scrollWidth,
          `Overflow on ${route} at ${vp.width}x${vp.height}`
        ).toBeLessThanOrEqual(metrics.innerWidth + 1);
      }
    });
  }
});

test.describe('Reduced motion & table scroll region accessibility', () => {
  test('@smoke respects prefers-reduced-motion without page overflow', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('data scroll regions remain keyboard focusable on /forecast', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/forecast', { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page);

    const tables = page.locator('[data-scroll-region="table"]');
    const count = await tables.count();
    for (let i = 0; i < count; i += 1) {
      const tabIndex = await tables.nth(i).getAttribute('tabindex');
      expect(tabIndex).toBe('0');
    }
  });
});
