// ====================================================================
// MAUSAM — Typed Feature Flag Registry
// Every substantial new capability must register here with a safe
// default, owner, purpose, and rollback path documented in
// docs/FEATURES.md.
// ====================================================================

import { z } from 'zod';

export type FeatureFlagKey =
  | 'devDiagnostics'
  | 'threeJsAmbientHero'
  | 'freeIndiaPostPinVerify'
  | 'offlineFreshnessStamps';

export interface FeatureFlagDefinition {
  key: FeatureFlagKey;
  envVar?: string;
  defaultEnabled: boolean;
  owner: string;
  description: string;
  rollback: string;
}

export const FEATURE_FLAG_REGISTRY: Record<FeatureFlagKey, FeatureFlagDefinition> = {
  devDiagnostics: {
    key: 'devDiagnostics',
    envVar: 'VITE_FF_DEV_DIAGNOSTICS',
    defaultEnabled: false,
    owner: 'observatory-platform',
    description: 'Enables maintainer-only test bench and live endpoint probe suite in Data Sources view.',
    rollback: 'Set VITE_FF_DEV_DIAGNOSTICS=false (or omit in production).',
  },
  threeJsAmbientHero: {
    key: 'threeJsAmbientHero',
    envVar: 'VITE_FF_THREEJS_AMBIENT_HERO',
    defaultEnabled: false,
    owner: 'ui-experience',
    description: 'Decorative Three.js orbital canvas behind HomeAtmosphericHero (disabled by default to reduce clutter and GPU use).',
    rollback: 'Set VITE_FF_THREEJS_AMBIENT_HERO=false.',
  },
  freeIndiaPostPinVerify: {
    key: 'freeIndiaPostPinVerify',
    envVar: 'VITE_FF_FREE_PIN_VERIFY',
    defaultEnabled: true,
    owner: 'location-domain',
    description: 'Verifies OSM-derived Indian 6-digit PIN codes against India Post via /api/pincode/verify with zero paid keys.',
    rollback: 'Set VITE_FF_FREE_PIN_VERIFY=false; UI keeps coordinates and address without PIN confirmation.',
  },
  offlineFreshnessStamps: {
    key: 'offlineFreshnessStamps',
    envVar: 'VITE_FF_OFFLINE_FRESHNESS_STAMPS',
    defaultEnabled: true,
    owner: 'offline-pwa',
    description: 'Reads X-Mausam-Cached-At headers attached by public/sw-freshness.js to surface stale cache metadata honestly.',
    rollback: 'Set VITE_FF_OFFLINE_FRESHNESS_STAMPS=false.',
  },
};

const booleanEnvSchema = z.enum(['true', 'false', '1', '0']);

export function parseFlagOverride(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw !== 'string') return null;
  const parsed = booleanEnvSchema.safeParse(raw.trim().toLowerCase());
  if (!parsed.success) return null;
  return parsed.data === 'true' || parsed.data === '1';
}

export function isFeatureEnabled(
  key: FeatureFlagKey,
  envOverrides?: Record<string, unknown>
): boolean {
  const def = FEATURE_FLAG_REGISTRY[key];
  if (!def) return false;

  if (envOverrides && def.envVar && def.envVar in envOverrides) {
    const parsed = parseFlagOverride(envOverrides[def.envVar]);
    if (parsed !== null) return parsed;
  }

  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    if (metaEnv && def.envVar && def.envVar in metaEnv) {
      const parsed = parseFlagOverride(metaEnv[def.envVar]);
      if (parsed !== null) return parsed;
    }
  } catch {
    // Non-Vite test runtimes safely fall back to registry default
  }

  return def.defaultEnabled;
}
