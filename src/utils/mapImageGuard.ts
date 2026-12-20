import type { Map as MapLibreMap } from 'maplibre-gl';

export interface ProceduralImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const WOOD_PATTERN_FALLBACK_COLOR = 'rgba(15, 23, 42, 0.55)';

/**
 * Generates a solid dark-slate RGBA buffer (compatible with both browsers and Node tests)
 * matching MAUSAM's deep-space observatory palette with zero green hues.
 */
export function createFallbackPatternImage(size = 16): ProceduralImageData {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    data[idx] = 15;      // R (#0F172A)
    data[idx + 1] = 23;  // G
    data[idx + 2] = 42;  // B
    data[idx + 3] = 140; // Subtle semi-transparent slate fill
  }
  return { width: size, height: size, data };
}

/**
 * Generates a transparent 1x1 pixel buffer for unknown symbol/icon sprite IDs so
 * MapLibre never emits console warnings or draws solid placeholder squares.
 */
export function createTransparentFallbackImage(): ProceduralImageData {
  return { width: 1, height: 1, data: new Uint8ClampedArray(4) };
}

/**
 * Replaces any base-style fill layer referencing `"wood-pattern"` with a clean
 * dark-slate observatory fill color so no missing-pattern warning or green woodland
 * texture appears on the map.
 */
export function sanitizeWoodPatternLayers(map: MapLibreMap): void {
  try {
    const layers = map.getStyle?.()?.layers ?? [];
    for (const layer of layers) {
      if (layer.type !== 'fill') continue;
      const pattern = map.getPaintProperty(layer.id, 'fill-pattern');
      const referencesWood =
        pattern === 'wood-pattern' ||
        (typeof pattern === 'string' && pattern.toLowerCase().includes('wood-pattern')) ||
        (Array.isArray(pattern) && JSON.stringify(pattern).includes('wood-pattern'));
      if (referencesWood) {
        map.setPaintProperty(layer.id, 'fill-pattern', undefined);
        map.setPaintProperty(layer.id, 'fill-color', WOOD_PATTERN_FALLBACK_COLOR);
      }
    }
  } catch {
    // Ignore transient style-reload races
  }
}

/**
 * Registers the `"wood-pattern"` fallback image and attaches both
 * `setMissingStyleImageResolver` and `styleimagemissing` guards to a MapLibre map.
 * Returns a cleanup callback to detach listeners on unmount.
 */
export function installMapMissingImageGuard(map: MapLibreMap): () => void {
  const patternFallback = createFallbackPatternImage(16);
  const transparentFallback = createTransparentFallbackImage();

  const registerFallback = (id: string) => {
    if (!id || typeof id !== 'string') return;
    try {
      if (typeof map.hasImage === 'function' && map.hasImage(id)) return;
      const isPattern = id.toLowerCase().includes('pattern');
      map.addImage(id, isPattern ? patternFallback : transparentFallback);
    } catch {
      // Ignore if style is still loading or tearing down
    }
  };

  const ensureWoodPattern = () => {
    registerFallback('wood-pattern');
    sanitizeWoodPatternLayers(map);
  };

  const mapWithResolver = map as MapLibreMap & {
    setMissingStyleImageResolver?: (resolver: ((id: string) => void) | null) => void;
  };

  if (typeof mapWithResolver.setMissingStyleImageResolver === 'function') {
    mapWithResolver.setMissingStyleImageResolver(registerFallback);
  }

  const onStyleImageMissing = (e: { id?: string }) => {
    registerFallback(e?.id || 'wood-pattern');
  };

  map.on('styleimagemissing', onStyleImageMissing);
  map.on('style.load', ensureWoodPattern);
  ensureWoodPattern();

  return () => {
    try {
      if (typeof mapWithResolver.setMissingStyleImageResolver === 'function') {
        mapWithResolver.setMissingStyleImageResolver(null);
      }
      map.off('styleimagemissing', onStyleImageMissing);
      map.off('style.load', ensureWoodPattern);
    } catch {
      // Ignore if map is already removed
    }
  };
}
