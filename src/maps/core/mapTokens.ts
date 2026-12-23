/**
 * MAUSAM Unified 3D Map System — Central Design Tokens
 * Strictly non-green dark-navy Observatory palette aligned with global tokens.
 */

export const MAP_COLORS = {
  // Surfaces & Canvas
  void: '#050811',
  canvas: '#090D1A',
  oceanDeep: '#040914',
  land: '#142638',
  landMuted: '#0F1D2C',
  glass: 'rgba(8, 19, 32, 0.86)',
  glassElevated: 'rgba(13, 19, 34, 0.94)',
  glassHover: 'rgba(20, 34, 56, 0.94)',

  // Borders & Dividers
  border: 'rgba(148, 163, 184, 0.18)',
  borderStrong: 'rgba(148, 163, 184, 0.32)',
  borderActive: 'rgba(59, 130, 246, 0.55)',
  graticule: 'rgba(96, 165, 250, 0.16)',
  boundary: 'rgba(148, 163, 184, 0.28)',

  // Typography
  textPrimary: '#F8FAFC',
  textSecondary: '#A6B0C3',
  textMuted: '#6B768D',

  // Brand & Active Accents (Cobalt)
  cobalt: '#2563EB',
  cobaltBright: '#3B82F6',
  cobaltGlow: '#60A5FA',
  cobaltSoft: 'rgba(37, 99, 235, 0.22)',

  // Selected / Alert Accents (Warm Amber & Coral — zero green/lime)
  selected: '#F97316',
  selectedCore: '#FBBF24',
  selectedHalo: 'rgba(249, 115, 22, 0.30)',

  // Severity & Data Status
  critical: '#EF4444',
  criticalSoft: 'rgba(239, 68, 68, 0.18)',
  warning: '#F97316',
  warningSoft: 'rgba(249, 115, 22, 0.18)',
  watch: '#FBBF24',
  watchSoft: 'rgba(251, 191, 36, 0.16)',
  info: '#3B82F6',
  infoSoft: 'rgba(59, 130, 246, 0.18)',
  neutral: '#94A3B8',
  unavailable: '#475569',
  unavailableSurface: '#1E293B',
  focusRing: '#60A5FA',
} as const;

export const MAP_MOTION = {
  fastMs: 140,
  standardMs: 240,
  cameraMs: 650,
  pulseMs: 2400,
  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
} as const;

export const MAP_RADII = {
  panel: 16,
  control: 12,
  pill: 999,
  tooltip: 10,
} as const;

export const MAP_TOKENS = {
  colors: MAP_COLORS,
  motion: MAP_MOTION,
  radii: MAP_RADII,
} as const;

export type MapTokens = typeof MAP_TOKENS;
