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
   - Map lifecycle and layout contracts (`tests/globalWorldMap.test.ts`, `tests/mapSystem.test.ts`, `tests/workspaceLayout.test.ts`, `tests/scrolling.test.ts`).
2. **Build & Bundle Verification**:
   - Ensures Vite tree-shaking and esbuild server bundling succeed and stay inside JS/CSS size ceilings.
3. **Responsive & Visual Verification (Manual Matrix)**:
   - Automated headless browser E2E testing (Playwright/Cypress) is **not** currently configured in this repository or container.
   - Before releasing UI/layout changes, manually verify at:
     - `360x800` (narrow phone)
     - `390x844` (standard phone)
     - `768x1024` (tablet portrait)
     - `1024x768` (tablet landscape / compact laptop)
     - `1280x720` (laptop)
     - `1440x900` (desktop)
     - `2560x1440` (wide display)
   - Confirm no overlapping header controls, clipped timeline, horizontal overflow, or blocked map loading/recovery flow.

## Rules for Adding Tests

- Every bug fix gets a targeted regression test reproducing the failure path.
- Never weaken assertions, skip failing tests, or delete existing coverage just to make CI green.
- Use deterministic stubs for network calls and clocks; never rely on live external weather APIs in unit tests.
