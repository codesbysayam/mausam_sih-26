# MAUSAM — Release & Rollback Guide

## Rollout Sequence

1. Develop on a feature branch (avoid direct pushes to `main`).
2. Run `npm run check` locally and confirm all blocking gates pass.
3. Open a pull request and confirm GitHub Actions CI passes (`typecheck`, `test`, `build`, `check:bundle`).
4. Review changes in a Preview environment with non-production credentials.
5. Verify critical flows manually: map load/fallback, location/PIN lookup (zero paid keys), weather HUD freshness labels, warnings/alerts, and responsive layout across phone/tablet/desktop widths.
6. Promote to Production once reviewed and approved.

## Manual Dashboard Steps Required (GitHub & Vercel)

This repository includes `.github/workflows/ci.yml`, but branch protection and hosting policies must be configured manually in your dashboards:

### GitHub Repository Settings → Branches
1. Add a branch protection rule for `main`.
2. Enable **Require a pull request before merging** (minimum 1 approval recommended).
3. Enable **Require status checks to pass before merging** and select the CI job (`build`).
4. Block force pushes and branch deletions on `main`.
5. Keep `npm audit` report-only until the 8 baseline advisories (`2 critical`, `4 high`, `2 moderate`) are resolved; then promote it to a blocking check.

### Vercel / Cloud Run Environment Settings
1. Separate **Preview** and **Production** environment variables.
2. Verify server-only secrets (`GEMINI_API_KEY`, `IMD_API_KEY`, `IMD_API_TOKEN`, `DATABASE_URL`, `UPSTASH_REDIS_REST_TOKEN`) are never exposed with a `VITE_` prefix.
3. Confirm optional feature flag overrides (`VITE_FF_*`) match `docs/FEATURES.md`.
4. Confirm paid geocoding keys (`GOOGLE_MAPS_API_KEY`, `LOCATIONIQ_API_KEY`) are not required for the default OSM + India Post PIN verification flow.

## Rollback Procedure

### Fast Mitigation (Feature Flags)
If the regression is behind a flag in `src/config/featureFlags.ts`:
1. Set the corresponding `VITE_FF_*` variable to `false` in the hosting environment (see `docs/FEATURES.md`).
2. Trigger a redeploy so the client bundle reflects the updated env flag.

### Code Rollback (Git)
1. Identify the offending commit on `main`.
2. Create a clean revert commit:
   ```bash
   git revert <commit-sha>
   ```
3. Push via PR (or emergency hotfix per branch policy) and let CI validate `npm run check`.

### Hosting Rollback (Vercel / Cloud Run)
- **Vercel**: Open *Deployments*, select the last known good Production deployment, and choose **Promote to Production / Instant Rollback**.
- **Cloud Run**: Shift 100% traffic back to the previous healthy revision.

### Post-Rollback
- Add a regression test in `tests/` capturing the failure condition before attempting a second rollout.
