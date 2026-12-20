# Contributing to MAUSAM

MAUSAM is an atmospheric-intelligence project for India. Contributions should preserve its central reliability rule: every displayed observation must have an identifiable source and status.

## Development setup

Requirements: Node.js 22 or newer (as declared by the project).

```bash
npm install
npm run dev
```

The development command starts the TypeScript server. Use the terminal output to confirm the local URL and any required configuration.

## Validation

```bash
npm run lint
npm run build
```

The lint script runs TypeScript type-checking. The build script builds the Vite client and bundles the server. Report any command that was not run or could not complete.

## Data integrity rules

- Never invent current conditions, forecasts, AQI readings, alerts, marine conditions, or agricultural measurements.
- Preserve provider attribution and timestamps through normalization and caching.
- Distinguish observed, modelled, cached, fallback, unavailable, and not-configured data.
- A provider failure must not silently become a plausible-looking synthetic value.
- Validate external payloads at ingestion boundaries before using them in UI components.
- Keep coordinates, units, time zones, and forecast horizons explicit.
- Avoid presenting a model forecast as an official station observation.

## Pull request checklist

- [ ] State the affected capability and user impact.
- [ ] Identify upstream providers and data fields involved.
- [ ] Include a representative payload or fixture with sensitive values removed.
- [ ] Cover unavailable, malformed, stale, and fallback provider responses.
- [ ] Verify units, coordinate handling, and timestamp semantics.
- [ ] Run type-checking and production build.
- [ ] Update provider, API, or environment documentation when contracts change.

## Secrets and data handling

Keep credentials in untracked local environment files or deployment secret stores. Never commit provider tokens, database credentials, user location histories, or private operational data. Use synthetic fixtures for tests, clearly labelled as fixtures.

Prefer small, reviewable changes that strengthen provenance, resilience, accessibility, or the usefulness of weather and environmental information.
