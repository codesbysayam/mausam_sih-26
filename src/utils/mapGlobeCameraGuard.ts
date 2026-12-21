import type {
  EaseToOptions,
  LngLatLike,
  Map as MapLibreMap,
} from 'maplibre-gl';

export type GlobeSafeEaseOptions = EaseToOptions & {
  around?: LngLatLike;
};

type GuardedEaseTarget = {
  easeTo?: (options: GlobeSafeEaseOptions, eventData?: unknown) => unknown;
};

type GuardedMapLibreMap = MapLibreMap & {
  __globeEaseGuardInstalled?: boolean;
  _camera?: GuardedEaseTarget;
};

/**
 * Returns true when the given MapLibre instance is currently rendering under
 * the `globe` projection. Safe against uninitialized or mock map instances.
 */
export function isGlobeProjectionActive(map: MapLibreMap): boolean {
  try {
    const projection = map.getProjection?.();
    if (projection?.type) {
      return projection.type === 'globe';
    }
    const styleProjection = (
      map.getStyle?.() as { projection?: { type?: string } } | undefined
    )?.projection;
    return styleProjection?.type === 'globe';
  } catch {
    return false;
  }
}

/**
 * Strips the `around` option when in globe projection because MapLibre GL JS
 * does not support easing around a screen/coordinate anchor in globe mode.
 */
function stripAroundIfGlobe(
  map: MapLibreMap,
  options: GlobeSafeEaseOptions
): GlobeSafeEaseOptions {
  if (!isGlobeProjectionActive(map) || !('around' in options)) {
    return options;
  }
  const rest = { ...options };
  delete rest.around;
  return rest;
}

/**
 * Performs a globe-safe `easeTo`, automatically removing `around` when the
 * active projection is `globe`.
 */
export function safeEaseTo(
  map: MapLibreMap,
  options: GlobeSafeEaseOptions,
  eventData?: unknown
): MapLibreMap {
  const sanitized = stripAroundIfGlobe(map, options);
  return eventData !== undefined
    ? map.easeTo(sanitized, eventData)
    : map.easeTo(sanitized);
}

/**
 * Wraps `map.easeTo` and (on MapLibre v5+) internal `map._camera.easeTo` once
 * per MapLibre instance so even MapLibre's internal gesture handlers (scroll
 * zoom inertia, double-click zoom, touch pinch-zoom) never trigger
 * "Easing around a point is not supported under globe projection."
 */
export function installGlobeEaseGuard(map: MapLibreMap): void {
  const guarded = map as GuardedMapLibreMap;
  if (guarded.__globeEaseGuardInstalled) return;

  if (typeof map.easeTo === 'function') {
    const originalEaseTo = map.easeTo.bind(map);
    guarded.easeTo = ((options: GlobeSafeEaseOptions, eventData?: unknown) => {
      const sanitized =
        options && typeof options === 'object'
          ? stripAroundIfGlobe(map, options)
          : options;
      return eventData !== undefined
        ? originalEaseTo(sanitized, eventData)
        : originalEaseTo(sanitized);
    }) as MapLibreMap['easeTo'];
  }

  const camera = guarded._camera;
  if (camera && typeof camera.easeTo === 'function') {
    const originalCameraEaseTo = camera.easeTo.bind(camera);
    camera.easeTo = (options: GlobeSafeEaseOptions, eventData?: unknown) => {
      const sanitized =
        options && typeof options === 'object'
          ? stripAroundIfGlobe(map, options)
          : options;
      return eventData !== undefined
        ? originalCameraEaseTo(sanitized, eventData)
        : originalCameraEaseTo(sanitized);
    };
  }

  guarded.__globeEaseGuardInstalled = true;
}

/**
 * Focuses the map on a target coordinate using `flyTo` in globe projection
 * and `easeTo` on flat projections, never passing `around`.
 */
export function focusMapCoordinate(
  map: MapLibreMap,
  lon: number,
  lat: number,
  zoom = 13,
  duration = 900
): void {
  const target: [number, number] = [lon, lat];
  if (isGlobeProjectionActive(map)) {
    map.flyTo({
      center: target,
      zoom,
      duration,
      essential: true,
    });
    return;
  }

  safeEaseTo(map, {
    center: target,
    zoom,
    duration,
    essential: true,
  });
}
