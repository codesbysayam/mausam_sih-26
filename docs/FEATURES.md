# MAUSAM — Feature Flag Registry

Every substantial new capability must be registered in `src/config/featureFlags.ts` with a typed key, safe default, owner, purpose, and rollback step before merging.

## Active Flags

| Key | Env Override | Default | Owner | Purpose | Rollback |
|---|---|---|---|---|---|
| `devDiagnostics` | `VITE_FF_DEV_DIAGNOSTICS` | `false` | `observatory-platform` | Enables maintainer-only test bench and live endpoint probe suite in the Data Sources view. | Set `VITE_FF_DEV_DIAGNOSTICS=false` (or omit in production). |
| `threeJsAmbientHero` | `VITE_FF_THREEJS_AMBIENT_HERO` | `false` | `ui-experience` | Decorative Three.js orbital canvas behind `HomeAtmosphericHero` (disabled by default to reduce clutter and GPU use). | Set `VITE_FF_THREEJS_AMBIENT_HERO=false`. |
| `freeIndiaPostPinVerify` | `VITE_FF_FREE_PIN_VERIFY` | `true` | `location-domain` | Verifies OSM-derived Indian 6-digit PIN codes against India Post via `/api/pincode/verify` with zero paid API keys. | Set `VITE_FF_FREE_PIN_VERIFY=false`; UI preserves coordinates and address without PIN confirmation. |
| `offlineFreshnessStamps` | `VITE_FF_OFFLINE_FRESHNESS_STAMPS` | `true` | `offline-pwa` | Reads `X-Mausam-Cached-At` headers attached by `public/sw-freshness.js` to surface stale cache metadata honestly. | Set `VITE_FF_OFFLINE_FRESHNESS_STAMPS=false`. |

## Boolean Override Parsing

`parseFlagOverride()` accepts only `'true'`, `'false'`, `'1'`, or `'0'` (case-insensitive, trimmed). Invalid values return `null` and fall back to the safe registry default so typos cannot accidentally enable experimental features.

## Lifecycle Rules

1. **Add**: Default new risky or experimental flags to `false`.
2. **Rollout**: Enable in Preview/staging first, verify telemetry and regression tests, then flip default or production env.
3. **Retire**: Once a flag has been permanently `true` or `false` across a stable release cycle, remove the flag branch and update this table in a dedicated cleanup PR.
