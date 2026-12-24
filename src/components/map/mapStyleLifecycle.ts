// ====================================================================
// MAUSAM — MapLibre Style Lifecycle Gate & Idempotent Mutation Helpers
// Prevents "Error: Style is not done loading." crashes during initial
// mount, setStyle() switches, projection changes, resize/moveend races,
// and React Strict Mode / unmount teardown.
// ====================================================================

import type {
  LayerSpecification,
  Map as MapLibreMap,
  SourceSpecification,
} from 'maplibre-gl';

type MapWithRemovedFlag = MapLibreMap & {
  isRemoved?: () => boolean;
  _removed?: boolean;
};

/**
 * Safely checks whether a MapLibre instance has been removed/disposed across
 * MapLibre GL JS v4–v6 (some builds expose `isRemoved()`, others `_removed`).
 */
export function isMapRemoved(
  map: MapLibreMap | null | undefined,
  isDisposed?: () => boolean
): boolean {
  if (!map) return true;
  if (isDisposed?.()) return true;

  const candidate = map as MapWithRemovedFlag;
  try {
    if (typeof candidate.isRemoved === 'function') {
      return Boolean(candidate.isRemoved());
    }
    if (typeof candidate._removed === 'boolean') {
      return candidate._removed;
    }
    return false;
  } catch {
    return true;
  }
}

type MapWithInternalStyle = MapLibreMap & {
  style?: { _loaded?: boolean } | null;
};

/**
 * Returns true ONLY when the map is alive AND its active style has finished
 * parsing (`style._loaded === true`, matching MapLibre's own `_checkLoaded()`
 * contract so `addSource`/`addLayer` succeed cleanly even while individual
 * vector/raster tiles or sprites are still downloading).
 *
 * Falls back to `map.isStyleLoaded()` when `style._loaded` is not exposed
 * (e.g., minimal unit-test mocks).
 */
export function isMapStyleReady(
  map: MapLibreMap | null | undefined,
  isDisposed?: () => boolean
): boolean {
  if (!map || isMapRemoved(map, isDisposed)) return false;
  try {
    const candidate = map as MapWithInternalStyle;
    if (candidate.style && typeof candidate.style._loaded === 'boolean') {
      return candidate.style._loaded;
    }
    if (typeof map.isStyleLoaded !== 'function') {
      return false;
    }
    return Boolean(map.isStyleLoaded());
  } catch {
    return false;
  }
}

/**
 * Waits for the currently active MapLibre style to finish loading.
 * Resolves `false` if the map is removed, disposed, or times out.
 * Never rejects on transient tile errors; closes the race between the initial
 * readiness check and event subscription via `queueMicrotask`.
 */
export function waitForMapStyle(
  map: MapLibreMap,
  timeoutMs = 12_000,
  isDisposed?: () => boolean
): Promise<boolean> {
  if (isMapRemoved(map, isDisposed)) return Promise.resolve(false);
  if (isMapStyleReady(map, isDisposed)) return Promise.resolve(true);

  return new Promise<boolean>((resolve) => {
    let settled = false;

    const cleanup = () => {
      try {
        map.off('style.load', onStyleLoad);
        map.off('error', onError);
        map.off('remove', onRemove);
      } catch {
        // Ignore if map was already torn down
      }
    };

    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      cleanup();
      resolve(ready);
    };

    const onStyleLoad = () => {
      if (isMapRemoved(map, isDisposed)) {
        finish(false);
        return;
      }
      if (isMapStyleReady(map, isDisposed)) {
        finish(true);
      }
    };

    const onError = () => {
      // Do not abort on individual tile/glyph errors; a subsequent style.load may succeed.
      if (isMapRemoved(map, isDisposed)) {
        finish(false);
      }
    };

    const onRemove = () => finish(false);

    const timeout = setTimeout(() => finish(false), Math.max(0, timeoutMs));

    try {
      map.on('style.load', onStyleLoad);
      map.on('error', onError);
      map.on('remove', onRemove);
    } catch {
      finish(false);
      return;
    }

    // Close the window where style finished loading between check and subscription
    queueMicrotask(onStyleLoad);
  });
}

export interface WithReadyMapStyleOptions {
  timeoutMs?: number;
  isDisposed?: () => boolean;
  isCurrent?: (map: MapLibreMap) => boolean;
}

/**
 * Runs a style mutation strictly after the active style is ready and only if
 * the map instance and optional style-generation guard are still current.
 */
export async function withReadyMapStyle(
  map: MapLibreMap | null | undefined,
  mutate: (readyMap: MapLibreMap) => void,
  options: WithReadyMapStyleOptions = {}
): Promise<boolean> {
  const { timeoutMs = 12_000, isDisposed, isCurrent } = options;
  if (!map || isMapRemoved(map, isDisposed)) return false;
  if (isCurrent && !isCurrent(map)) return false;

  const ready = await waitForMapStyle(map, timeoutMs, isDisposed);
  if (!ready || isMapRemoved(map, isDisposed) || !isMapStyleReady(map, isDisposed)) {
    return false;
  }
  if (isCurrent && !isCurrent(map)) return false;

  mutate(map);
  return true;
}

/**
 * Idempotently installs a MapLibre source only when the style is ready and the
 * source ID does not already exist. Returns `true` if newly added.
 */
export function ensureMapSource(
  map: MapLibreMap,
  id: string,
  definition: SourceSpecification,
  isDisposed?: () => boolean
): boolean {
  if (!isMapStyleReady(map, isDisposed)) return false;
  if (map.getSource(id)) return false;
  map.addSource(id, definition);
  return true;
}

/**
 * Idempotently installs a MapLibre layer only when the style is ready and the
 * layer ID does not already exist. Returns `true` if newly added.
 */
export function ensureMapLayer(
  map: MapLibreMap,
  layer: LayerSpecification,
  beforeId?: string,
  isDisposed?: () => boolean
): boolean {
  if (!isMapStyleReady(map, isDisposed)) return false;
  if (map.getLayer(layer.id)) return false;
  const resolvedBefore = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
  map.addLayer(layer, resolvedBefore);
  return true;
}
