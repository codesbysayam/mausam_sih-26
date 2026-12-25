# Contributing to MAUSAM

Follow this checklist for every new feature or bug fix so changes stay isolated, verifiable, and safe to roll back.

## New Feature Definition of Done

- [ ] **Isolated module**: New logic lives in its own focused module rather than adding bloat to shared shells or duplicating existing services.
- [ ] **Central API client & validation**: New client fetches use `apiFetchValidated` (`src/services/apiClient.ts`) with a Zod schema, explicit timeout, and honest stale/unavailable handling.
- [ ] **No fabricated data**: Missing or failed upstream data displays an explicit unavailable/stale state rather than synthetic defaults.
- [ ] **Feature flag (if substantial or risky)**: Registered in `src/config/featureFlags.ts` with a safe default and documented in `docs/FEATURES.md`.
- [ ] **Regression tests**: Added unit/contract tests in `tests/` verifying both the new behavior and affected existing contracts.
- [ ] **Documentation updated**: Updated relevant docs in `docs/` if APIs, flags, caching TTLs, or env vars changed.

## Pull Request Checklist

- [ ] `npm run typecheck` passes with 0 errors.
- [ ] `npm test` passes with no skipped/weakened existing tests.
- [ ] `npm run build` and `npm run check:bundle` pass within configured budgets.
- [ ] Checked `npm audit --omit=dev --audit-level=high` output and did not introduce new high/critical advisories.
- [ ] No secrets or private API keys added to code, `.env.example`, or `VITE_*` variables.
- [ ] UI changes manually checked across narrow phone (`360–390px`), tablet (`768px`), laptop (`1280px`), and desktop (`1440px+`) viewports.
- [ ] Cleanup verified for any added timers, listeners, `AbortController`s, or MapLibre/Leaflet/WebGL instances.
- [ ] Rollback path noted in the PR description (flag toggle, revert commit, or hosting rollback).

See `docs/ENGINEERING_GUARDRAILS.md`, `docs/TESTING.md`, `docs/FEATURES.md`, and `docs/RELEASE_AND_ROLLBACK.md` for details.
