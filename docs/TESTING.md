# MAUSAM — Testing & Verification Guide

## Local Commands

| Command | What It Checks | Blocking in CI |
|---|---|---|
| `npm run typecheck` | TypeScript compilation (`tsc --noEmit`) | Yes |
| `npm test` | Node/tsx test runner across `tests/*.test.ts` | Yes |
| `npm run build` | Production Vite client build + esbuild server bundle (`dist/server.cjs`) | Yes |
| `npm run check:bundle` | Measures `dist/assets/*.{js,css}` against `scripts/check-bundle-budget.mjs` | Yes |
| `npm run check` | Runs `typecheck`, `test`, `build`, and `check:bundle` in sequence | Convenience |
| `npm audit --omit=dev --audit-level=high` | Production dependency advisory scan | Report-only until 8 baseline advisories are triaged |

Note: `npm run lint` currently aliases `tsc --noEmit`. ESLint/Biome is not yet configured.

## Test Pyramid

1. **Unit & Contract Tests (`tests/*.test.ts`)**:
   - API client resilience, cache bounds, `Retry-After` parsing, Zod validation, and stale/abort semantics (`tests/engineeringGuardrails.test.ts`).
   - Feature flag defaults and env override parsing (`tests/engineeringGuardrails.test.ts`).
   - Data integrity, timezone parsing, and PIN verification contracts (`tests/auditRepairRegression.test.ts`, `tests/googlePincodeResolver.test.ts`).
   - Map lifecycle and layout contracts (`tests/globalWorldMap.test.ts`, `tests/mapSystem.test.ts`, `tests/workspaceLayout.test.ts`, `tests/scrolling.test.ts`, `tests/viewportCompatibility.test.ts`).
2. **Build & Bundle Verification**:
   - Ensures Vite tree-shaking and esbuild server bundling succeed and stay inside JS/CSS size ceilings.
3. **Responsive & Visual Verification (Playwright E2E + Manual Matrix)**:
   - `@playwright/test` is installed in `devDependencies` with `playwright.config.ts` and executable tests in `tests/e2e/responsiveViewports.spec.ts`.
   - Browser binaries are installed in CI (`npx playwright install --with-deps chromium`) and locally with:
     ```bash
     npx playwright install chromium
     npm run test:e2e:smoke   # fast smoke matrix (320, 568x320, 768, 1280, 3440)
     npm run test:e2e         # full route & resize suite
     ```
   - Assertions check `document.documentElement.scrollWidth <= window.innerWidth + 1`, `[data-testid="map-stage"]`, dynamic resize without reload, `[data-timeline-scrubber="true"]` scrubbing, `prefers-reduced-motion`, and `[data-scroll-region="table"]`.
   - Note: Chromium binaries are not pre-installed in this container; CI runs `npm run test:e2e:smoke` on GitHub Actions.
   - Before releasing UI/layout changes, manually verify at:
     - `280x653`–`430x932` (compact phones & narrow foldables)
     - `480x854`–`673x841` (large phones / foldables)
     - `568x320`–`932x430` (phone landscape / short height)
     - `600x800`–`800x1280` (tablet portrait)
     - `1024x768`–`1366x768` (tablet landscape / split-screen / laptop)
     - `1280x720`–`1536x864` (laptop)
     - `1600x900`–`2560x1440` (desktop)
     - `2560x1080`–`3840x1600` (ultrawide)
     - `1024x600`, `1280x600`, `1366x600`, `1920x800` (short-height displays)
     - `200%` browser zoom
   - Confirm no overlapping header controls, clipped timeline, horizontal overflow, or blocked map loading/recovery flow.

## Rules for Adding Tests

- Every bug fix gets a targeted regression test reproducing the failure path.
- Never weaken assertions, skip failing tests, or delete existing coverage just to make CI green.
- Use deterministic stubs for network calls and clocks; never rely on live external weather APIs in unit tests.
