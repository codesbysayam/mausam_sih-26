// ====================================================================
// MAUSAM - MapLibre / OpenFreeMap Glyph Font Normalizer
// OpenFreeMap Dark & Fiord styles serve Noto Sans Regular glyphs at:
//   https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf
// If any text-bearing symbol layer omits `text-font` (or specifies
// Open Sans / Arial Unicode MS), MapLibre requests a nonexistent
// combined fontstack and logs repeated HTTP 404 glyph errors.
// This utility audits every symbol layer and enforces Noto Sans Regular.
// ====================================================================

import type { Map as MapLibreMap } from 'maplibre-gl';

export const OPENFREEMAP_GLYPHS_URL =
  'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/** Verified OpenFreeMap-supported SDF font stack (single stack, no missing Arial fallback). */
export const MAP_LABEL_FONT_STACK = ['Noto Sans Regular'] as const;

export const MAUSAM_MAP_FONT: string[] = [...MAP_LABEL_FONT_STACK];

const REPORTED_GLYPH_URLS = new Set<string>();
const MAX_GLYPH_DIAGNOSTICS = 12;

export function hasValidGlyphUrlTemplate(url: unknown): boolean {
  return (
    typeof url === 'string' &&
    url.length > 0 &&
    url.includes('{fontstack}') &&
    url.includes('{range}')
  );
}

export function isValidMausamFontStack(textFont: unknown): boolean {
  return (
    Array.isArray(textFont) &&
    textFont.length === 1 &&
    textFont[0] === MAP_LABEL_FONT_STACK[0]
  );
}

/**
 * Deduplicated, bounded dev diagnostic for permanent glyph range 404s.
 * Never monkey-patches console methods or retries failed glyph PBFs infinitely.
 */
export function logGlyphDiagnostic(context: {
  styleId?: string;
  fontStack?: string;
  url: string;
}): void {
  const key = context.url.trim();
  if (!key || REPORTED_GLYPH_URLS.has(key)) return;
  if (REPORTED_GLYPH_URLS.size >= MAX_GLYPH_DIAGNOSTICS) return;
  REPORTED_GLYPH_URLS.add(key);

  if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') {
    return;
  }
  console.info('[MAUSAM glyph diagnostic]', {
    styleId: context.styleId ?? 'default',
    fontStack: context.fontStack ?? MAP_LABEL_FONT_STACK[0],
    url: key,
  });
}

/**
 * Inspects all symbol layers currently loaded in a MapLibre style and
 * normalizes `text-font` to `["Noto Sans Regular"]` for every text-bearing
 * layer. Skips icon-only symbol layers and layers already correctly configured.
 *
 * Returns the number of layers updated (useful for diagnostics & unit tests).
 */
export function fixMapGlyphFonts(map: MapLibreMap): number {
  const style = map.getStyle();
  if (!style || !Array.isArray(style.layers)) return 0;

  let updatedCount = 0;

  for (const layer of style.layers) {
    if (layer.type !== 'symbol') continue;

    const layout = (layer as { layout?: Record<string, unknown> }).layout;
    // Icon-only symbol layers do not request text glyph ranges.
    if (!layout || !('text-field' in layout) || layout['text-field'] == null) {
      continue;
    }

    const currentFont = layout['text-font'];
    if (isValidMausamFontStack(currentFont)) continue;

    try {
      map.setLayoutProperty(layer.id, 'text-font', [...MAP_LABEL_FONT_STACK]);
      updatedCount += 1;
    } catch {
      // Ignore if a transient style mutation removed the layer mid-iteration
    }
  }

  return updatedCount;
}
