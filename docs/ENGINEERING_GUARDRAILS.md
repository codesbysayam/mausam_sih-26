# MAUSAM — Engineering Guardrails

These guardrails keep new features isolated, honest about data freshness, and safe against silent regressions. All metrics below reflect the measured baseline on **2026-12-25**.

## 1. Non-Negotiable Principles

- **Feature isolation**: Put new domain logic in dedicated modules under `src/`, `shared/`, or `server/` instead of crowding shared shells (`FloatingBrandBar.tsx`, `ExploreWorkspace.tsx`, `server.ts`).
- **No fabricated weather or location data**: On upstream failure, return explicit unavailable/stale status with timestamps. Never invent temperature, rainfall, NWP model run times, or unverified PIN codes.
- **Central API layer**: Use `apiFetchValidated(url, zodSchema, options)` from `src/services/apiClient.ts` for new client fetches. It enforces timeouts, composed `AbortSignal` handling, bounded caching (`200` entries max), `Retry-After` cooldowns (clamped `1s–120s`), and strict Zod runtime validation returning `{ data, fetchedAt, stale, status: 'FRESH' | 'STALE' }`.
  - Do **not** serve stale cache on `INVALID_RESPONSE` schema errors or explicit caller aborts.
  - Legacy `apiFetch<T>` remains exported for backwards compatibility.
- **Shared server verification**: Reuse `shared/pincodeVerifier.ts` across both Express (`server/routes/pincodeRoutes.ts`) and Vercel serverless (`api/pincode/verify.ts`) handlers rather than duplicating logic.

## 2. TypeScript Strictness Plan (Measured Baseline)

- `npm run typecheck` (`tsc --noEmit`): **0 errors** (blocking CI gate).
- `npx tsc --noEmit --strict`: **126 baseline errors** (primarily nullable weather/observation fields in legacy services such as `mausamContextBuilder.ts`, `observationHistoryService.ts`, `providerStore.ts`, `precipitationChart.ts`, and `tests/globalWorldMap.test.ts`).
- **Policy**: Do not flip `strict: true` globally in one PR. Enable strict checks incrementally per new or touched module, and reduce the 126-error backlog in focused PRs until global strict mode passes.
- **Linter transparency**: `package.json`'s `"lint"` script currently aliases `tsc --noEmit`. ESLint or Biome is **not** installed yet; adding dedicated static lint rules is a tracked follow-up.

## 3. Caching & Data Freshness

Service Worker caches are split by data volatility:
- `mausam-warnings-api-v2`: 10 min TTL
- `mausam-radar-frames-v2`: 30 min TTL
- `mausam-meteorology-api-v2` & `mausam-open-meteo-v2`: 2 h TTL
- `/api/pincode/*`: `NetworkOnly`
- Freshness headers are stamped by `public/sw-freshness.js`.

## 4. Map, WebGL & Cleanup Discipline

- Always clear timers, abort pending fetches, and destroy MapLibre/Leaflet instances on unmount or retry.
- Guard all style-dependent `addSource`/`addLayer` calls with readiness checks and a generation counter so rapid `setStyle` transitions cannot race.
- Keep optional overlays (wind, radar, clouds) non-blocking relative to basemap initialization.

## 5. Bundle Budgets

Measured baseline on **2026-12-25** (`dist/assets`):
- **Total JS**: `5002.8 KB` (largest chunk: `index-*.js` at `1462.6 KB`)
- **Total CSS**: `430.8 KB` (largest chunk: `index-*.css` at `415.5 KB`)

Enforced ceilings in `scripts/check-bundle-budget.mjs` (~15% headroom above baseline):
- `totalJs`: `5750 KB`
- `maxJsChunk`: `1700 KB`
- `totalCss`: `500 KB`
- `maxCssChunk`: `480 KB`

Heavy optional tools (e.g. `WeatherConditionTestBench`, Three.js scenes) must stay lazy-loaded or gated behind `import.meta.env.DEV` / feature flags so they tree-shake out of production bundles.

## 6. Security & Dependency Hygiene

- Keep all provider secrets server-side (`server.ts`, `api/*`, `server/*`). Only public non-secret configuration belongs in `VITE_*` variables.
- Validate query parameters and request payloads at route boundaries with explicit bounds/schemas.
- **Measured `npm audit --omit=dev` baseline (2026-12-25)**: **8 advisories** (`2 critical`, `4 high`, `2 moderate`, `0 low`, `0 info`).
- CI runs `npm audit --omit=dev --audit-level=high` as **report-only** (`continue-on-error: true`) until these 8 baseline advisories are triaged and upgraded safely without forcing breaking dependency jumps.

## 7. Known Architectural Debt

- Both `backend/` and `src/server/` exist and remain actively coupled (`server.ts` dynamically imports `./backend/database/db`, and `src/server/services/weatherService.ts` imports from `backend/`). Consolidating them requires a dedicated migration with full contract tests.
