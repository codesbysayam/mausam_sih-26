// ====================================================================
// MAUSAM — Theme Preference & Document Synchronization Utilities
// Supports three canonical visual modes across all workspaces:
//   - dark          (Dark Atmospheric observatory default)
//   - paper         (Classic Paper crisp editorial light mode)
//   - high-contrast (Pure black / white AAA accessibility mode)
// ====================================================================

export type SurfaceTheme = 'dark' | 'paper' | 'high-contrast';
export type ActiveDataTheme = 'dark-workspace' | 'dark' | 'paper' | 'high-contrast';

export const SURFACE_THEME_STORAGE_KEY = 'mausam_surface_theme_v3';

export interface ThemeOptionMeta {
  id: SurfaceTheme;
  label: string;
  shortLabel: string;
  description: string;
  metaThemeColor: string;
  swatchBg: string;
  swatchBorder: string;
  swatchAccent: string;
}

export const THEME_OPTIONS: ReadonlyArray<ThemeOptionMeta> = [
  {
    id: 'dark',
    label: 'Dark Atmospheric',
    shortLabel: 'Dark',
    description: 'Deep navy observatory console with cobalt accents',
    metaThemeColor: '#070B14',
    swatchBg: '#0D1422',
    swatchBorder: 'rgba(148, 163, 184, 0.36)',
    swatchAccent: '#5B9CFF',
  },
  {
    id: 'paper',
    label: 'Classic Paper',
    shortLabel: 'Paper',
    description: 'Crisp high-legibility light surface for daylight reading',
    metaThemeColor: '#F5F7FB',
    swatchBg: '#F5F7FB',
    swatchBorder: 'rgba(15, 23, 42, 0.28)',
    swatchAccent: '#2563EB',
  },
  {
    id: 'high-contrast',
    label: 'High-Contrast',
    shortLabel: 'Contrast',
    description: 'Pure black & white surfaces with strong borders and focus rings',
    metaThemeColor: '#000000',
    swatchBg: '#000000',
    swatchBorder: '#FFFFFF',
    swatchAccent: '#FACC15',
  },
];

/**
 * Safely normalizes any stored or external theme identifier to a valid SurfaceTheme.
 */
export function normalizeSurfaceTheme(raw: string | null | undefined): SurfaceTheme {
  if (raw === 'paper' || raw === 'light') return 'paper';
  if (raw === 'high-contrast' || raw === 'contrast') return 'high-contrast';
  return 'dark';
}

/**
 * Cycles deterministically through Dark Atmospheric -> Classic Paper -> High-Contrast.
 */
export function cycleSurfaceTheme(current: SurfaceTheme): SurfaceTheme {
  if (current === 'dark') return 'paper';
  if (current === 'paper') return 'high-contrast';
  return 'dark';
}

/**
 * Returns metadata for a given SurfaceTheme.
 */
export function getThemeOptionMeta(theme: SurfaceTheme): ThemeOptionMeta {
  return THEME_OPTIONS.find((opt) => opt.id === theme) ?? THEME_OPTIONS[0];
}

/**
 * Resolves the effective `data-theme` attribute value for the active workspace mode.
 * Selecting `paper` or `high-contrast` overrides Explore's default `dark-workspace`
 * chrome so the quick-action theme toggle always produces immediate visual feedback.
 */
export function resolveActiveDataTheme(
  mode: 'explore' | 'analyze' | 'classic',
  surfaceTheme: SurfaceTheme
): ActiveDataTheme {
  if (surfaceTheme === 'high-contrast') return 'high-contrast';
  if (surfaceTheme === 'paper') return 'paper';
  return mode === 'explore' ? 'dark-workspace' : 'dark';
}

/**
 * Applies the active theme attributes, dark utility class, and theme-color meta tag.
 * Safe to call in SSR / Node test environments where `document` may be undefined.
 */
export function applySurfaceThemeToDocument(
  activeTheme: ActiveDataTheme,
  surfaceTheme: SurfaceTheme
): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  root.setAttribute('data-theme', activeTheme);
  root.setAttribute('data-surface-theme', surfaceTheme);

  const isDarkSurface =
    activeTheme === 'dark' ||
    activeTheme === 'dark-workspace' ||
    activeTheme === 'high-contrast';
  root.classList.toggle('dark', isDarkSurface);
  root.classList.toggle('high-contrast', activeTheme === 'high-contrast');

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', getThemeOptionMeta(surfaceTheme).metaThemeColor);
  }
}
