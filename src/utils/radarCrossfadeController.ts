// ====================================================================
// MAUSAM - GSAP Timestamp-Synchronized Radar Crossfade Engine
// Double-buffered A/B raster layer crossfade controller for MapLibre GL
// (and pure timing helpers shared with Leaflet Doppler Radar previews).
// Guarantees:
// - Never destroys or recreates the map instance or raster layers.
// - Each active radar frame matches its displayed timestamp exactly.
// - Rapid scrubbing kills superseded GSAP tweens with zero visual drift.
// - Instant opacity swap when prefers-reduced-motion is enabled.
// ====================================================================

import type { Map as MapLibreMap, RasterTileSource } from 'maplibre-gl';
import { gsap } from '../motion/gsapRegistry';
import { isMapStyleReady } from '../components/map/mapStyleLifecycle';
import { RAINVIEWER_MAX_NATIVE_ZOOM } from '../services/radarService';

export const MAUSAM_RADAR_BUFFER_A_SOURCE = 'mausam-global-radar-src-a';
export const MAUSAM_RADAR_BUFFER_B_SOURCE = 'mausam-global-radar-src-b';
export const MAUSAM_RADAR_BUFFER_A_LAYER = 'mausam-global-radar-layer-a';
export const MAUSAM_RADAR_BUFFER_B_LAYER = 'mausam-global-radar-layer-b';

export type RadarBufferSlot = 'a' | 'b';

export interface RadarCrossfadeFrameRequest {
  visible: boolean;
  tileUrl: string | null;
  /** Authoritative epoch timestamp (seconds or ms) or canonical frame ID synced to UI readout */
  frameTimestamp: number | string | null;
  opacity: number;
  playbackSpeed?: number;
  reducedMotion?: boolean;
  beforeLayerId?: string;
  onFrameSynced?: (syncedTimestamp: number | string | null) => void;
}

export interface RadarCrossfadeState {
  activeBuffer: RadarBufferSlot;
  activeTimestamp: number | string | null;
  activeTileUrl: string | null;
  visible: boolean;
  isTransitioning: boolean;
}

export interface MapLibreRadarCrossfadeController {
  syncFrame: (request: RadarCrossfadeFrameRequest) => RadarCrossfadeState;
  getState: () => RadarCrossfadeState;
  resetStyleBuffers: () => void;
  dispose: () => void;
}

/**
 * Computes a deterministic crossfade duration scaled inversely to playback speed.
 * Always returns 0 when reducedMotion is active.
 */
export function computeRadarCrossfadeDuration(
  playbackSpeed: number = 1,
  reducedMotion: boolean = false
): number {
  if (reducedMotion) return 0;
  const safeSpeed = Number.isFinite(playbackSpeed) && playbackSpeed > 0 ? playbackSpeed : 1;
  // Base 0.28s at 1x, smoothly tighter at 1.5x/2x and gentler at 0.5x
  const raw = 0.28 / Math.sqrt(safeSpeed);
  return Math.round(Math.max(0.14, Math.min(0.38, raw)) * 1000) / 1000;
}

function getSlotIds(slot: RadarBufferSlot): { sourceId: string; layerId: string } {
  return slot === 'a'
    ? { sourceId: MAUSAM_RADAR_BUFFER_A_SOURCE, layerId: MAUSAM_RADAR_BUFFER_A_LAYER }
    : { sourceId: MAUSAM_RADAR_BUFFER_B_SOURCE, layerId: MAUSAM_RADAR_BUFFER_B_LAYER };
}

function isRadarStyleReady(map: MapLibreMap): boolean {
  // Support minimal mock maps in unit tests that omit isStyleLoaded()
  if (typeof map.isStyleLoaded !== 'function') return true;
  return isMapStyleReady(map);
}

function setLayerPaintSafe(map: MapLibreMap, layerId: string, opacity: number): void {
  if (!isRadarStyleReady(map) || !map.getLayer(layerId)) return;
  try {
    map.setPaintProperty(layerId, 'raster-opacity', Math.max(0, Math.min(1, opacity)));
  } catch {
    // Ignore if style is currently mid-reload
  }
}

function setLayerVisibilitySafe(
  map: MapLibreMap,
  layerId: string,
  visibility: 'visible' | 'none'
): void {
  if (!isRadarStyleReady(map) || !map.getLayer(layerId)) return;
  try {
    map.setLayoutProperty(layerId, 'visibility', visibility);
  } catch {
    // Ignore if style is currently mid-reload
  }
}

function ensureRasterBuffer(
  map: MapLibreMap,
  slot: RadarBufferSlot,
  tileUrl: string,
  initialOpacity: number,
  initialVisibility: 'visible' | 'none',
  beforeLayerId?: string
): boolean {
  if (!isRadarStyleReady(map)) return false;
  const { sourceId, layerId } = getSlotIds(slot);
  const existingSource = map.getSource(sourceId) as RasterTileSource | undefined;

  let created = false;
  if (!existingSource) {
    map.addSource(sourceId, {
      type: 'raster',
      tiles: [tileUrl],
      tileSize: 256,
      maxzoom: RAINVIEWER_MAX_NATIVE_ZOOM,
    });
    created = true;
  }

  if (!map.getLayer(layerId)) {
    const targetBeforeId =
      beforeLayerId && map.getLayer(beforeLayerId) ? beforeLayerId : undefined;
    map.addLayer(
      {
        id: layerId,
        type: 'raster',
        source: sourceId,
        layout: { visibility: initialVisibility },
        paint: {
          'raster-opacity': initialOpacity,
          // Disable MapLibre's internal tile fade so GSAP controls exact crossfade curve
          'raster-fade-duration': 0,
        },
      },
      targetBeforeId
    );
  }

  return created;
}

function updateRasterBufferTiles(map: MapLibreMap, slot: RadarBufferSlot, tileUrl: string): void {
  if (!isRadarStyleReady(map)) return;
  const { sourceId, layerId } = getSlotIds(slot);
  const existingSource = map.getSource(sourceId) as RasterTileSource | undefined;
  if (!existingSource) return;

  if (typeof existingSource.setTiles === 'function') {
    existingSource.setTiles([tileUrl]);
  } else {
    // Fallback only for engines lacking RasterTileSource.setTiles
    if (map.getLayer(layerId)) map.removeLayer(layerId);
    map.removeSource(sourceId);
    map.addSource(sourceId, {
      type: 'raster',
      tiles: [tileUrl],
      tileSize: 256,
      maxzoom: RAINVIEWER_MAX_NATIVE_ZOOM,
    });
  }
}

/**
 * Creates a persistent GSAP-driven double-buffered radar crossfade controller bound
 * to a single MapLibre instance. Supports continuous timeline playback and manual
 * scrubbing without recreating the map or removing/recreating layers.
 */
export function createMapLibreRadarCrossfadeController(
  map: MapLibreMap
): MapLibreRadarCrossfadeController {
  let activeBuffer: RadarBufferSlot = 'a';
  let bufferUrls: Record<RadarBufferSlot, string | null> = { a: null, b: null };
  let activeTimestamp: number | string | null = null;
  let visible = false;
  let isTransitioning = false;
  let currentOpacity = 0;
  let activeTween: gsap.core.Tween | null = null;
  let transitionToken = 0;

  const killTween = () => {
    if (activeTween) {
      activeTween.kill();
      activeTween = null;
    }
    isTransitioning = false;
  };

  const getState = (): RadarCrossfadeState => ({
    activeBuffer,
    activeTimestamp,
    activeTileUrl: bufferUrls[activeBuffer],
    visible,
    isTransitioning,
  });

  const resetStyleBuffers = () => {
    killTween();
    bufferUrls = { a: null, b: null };
    activeTimestamp = null;
    visible = false;
    currentOpacity = 0;
    activeBuffer = 'a';
  };

  const syncFrame = (request: RadarCrossfadeFrameRequest): RadarCrossfadeState => {
    const {
      visible: wantVisible,
      tileUrl,
      frameTimestamp,
      opacity,
      playbackSpeed = 1,
      reducedMotion = false,
      beforeLayerId,
      onFrameSynced,
    } = request;

    const targetOpacity = Math.max(0, Math.min(1, opacity));

    if (!isRadarStyleReady(map)) {
      return getState();
    }

    // Hide both buffers cleanly when radar is inactive or frame URL is absent
    if (!wantVisible || !tileUrl) {
      killTween();
      visible = false;
      currentOpacity = 0;
      setLayerVisibilitySafe(map, MAUSAM_RADAR_BUFFER_A_LAYER, 'none');
      setLayerVisibilitySafe(map, MAUSAM_RADAR_BUFFER_B_LAYER, 'none');
      setLayerPaintSafe(map, MAUSAM_RADAR_BUFFER_A_LAYER, 0);
      setLayerPaintSafe(map, MAUSAM_RADAR_BUFFER_B_LAYER, 0);
      return getState();
    }

    const currentActiveUrl = bufferUrls[activeBuffer];
    const currentLayerId = getSlotIds(activeBuffer).layerId;

    // 1. Initial frame hydration (no outgoing layer yet): mount Buffer A and fade in gently
    if (!currentActiveUrl || !map.getLayer(currentLayerId)) {
      killTween();
      activeBuffer = 'a';
      const initialOp = reducedMotion ? targetOpacity : 0;
      ensureRasterBuffer(map, 'a', tileUrl, initialOp, 'visible', beforeLayerId);
      if (bufferUrls.a && bufferUrls.a !== tileUrl) {
        updateRasterBufferTiles(map, 'a', tileUrl);
      }
      bufferUrls.a = tileUrl;
      activeTimestamp = frameTimestamp;
      visible = true;
      setLayerVisibilitySafe(map, MAUSAM_RADAR_BUFFER_A_LAYER, 'visible');
      setLayerVisibilitySafe(map, MAUSAM_RADAR_BUFFER_B_LAYER, 'none');
      setLayerPaintSafe(map, MAUSAM_RADAR_BUFFER_B_LAYER, 0);

      const duration = computeRadarCrossfadeDuration(playbackSpeed, reducedMotion);
      if (duration <= 0) {
        currentOpacity = targetOpacity;
        setLayerPaintSafe(map, MAUSAM_RADAR_BUFFER_A_LAYER, targetOpacity);
        onFrameSynced?.(frameTimestamp);
        return getState();
      }

      const token = ++transitionToken;
      const proxy = { opacity: 0 };
      isTransitioning = true;
      activeTween = gsap.to(proxy, {
        opacity: targetOpacity,
        duration,
        ease: 'power2.out',
        onUpdate: () => {
          if (token !== transitionToken) return;
          currentOpacity = proxy.opacity;
          setLayerPaintSafe(map, MAUSAM_RADAR_BUFFER_A_LAYER, proxy.opacity);
        },
        onComplete: () => {
          if (token !== transitionToken) return;
          activeTween = null;
          isTransitioning = false;
          currentOpacity = targetOpacity;
          setLayerPaintSafe(map, MAUSAM_RADAR_BUFFER_A_LAYER, targetOpacity);
          onFrameSynced?.(frameTimestamp);
        },
      });
      return getState();
    }

    // 2. Same frame URL & timestamp (e.g., layer opacity tweak or re-showing hidden radar): update opacity only
    if (currentActiveUrl === tileUrl && activeTimestamp === frameTimestamp) {
      if (!visible) {
        visible = true;
        setLayerVisibilitySafe(map, currentLayerId, 'visible');
      }
      if (!isTransitioning && Math.abs(currentOpacity - targetOpacity) > 0.001) {
        currentOpacity = targetOpacity;
        setLayerPaintSafe(map, currentLayerId, targetOpacity);
      }
      onFrameSynced?.(frameTimestamp);
      return getState();
    }

    // 3. New timestamped radar frame: prepare standby buffer and crossfade via GSAP
    const outgoingSlot: RadarBufferSlot = activeBuffer;
    const incomingSlot: RadarBufferSlot = activeBuffer === 'a' ? 'b' : 'a';
    const { layerId: outgoingLayerId } = getSlotIds(outgoingSlot);
    const { layerId: incomingLayerId } = getSlotIds(incomingSlot);

    const startOutgoingOpacity = visible ? Math.max(0.01, currentOpacity || targetOpacity) : 0;
    killTween();

    // Ensure incoming standby buffer exists once; update its tile URL in-place without recreating layer
    const createdIncoming = ensureRasterBuffer(
      map,
      incomingSlot,
      tileUrl,
      0,
      'visible',
      beforeLayerId
    );
    if (!createdIncoming && bufferUrls[incomingSlot] !== tileUrl) {
      updateRasterBufferTiles(map, incomingSlot, tileUrl);
    }

    bufferUrls[incomingSlot] = tileUrl;
    activeBuffer = incomingSlot;
    activeTimestamp = frameTimestamp;
    visible = true;

    const duration = computeRadarCrossfadeDuration(playbackSpeed, reducedMotion);

    // Instant deterministic swap under reduced motion
    if (duration <= 0) {
      setLayerVisibilitySafe(map, incomingLayerId, 'visible');
      setLayerPaintSafe(map, incomingLayerId, targetOpacity);
      setLayerPaintSafe(map, outgoingLayerId, 0);
      setLayerVisibilitySafe(map, outgoingLayerId, 'none');
      currentOpacity = targetOpacity;
      onFrameSynced?.(frameTimestamp);
      return getState();
    }

    setLayerVisibilitySafe(map, outgoingLayerId, 'visible');
    setLayerVisibilitySafe(map, incomingLayerId, 'visible');
    setLayerPaintSafe(map, outgoingLayerId, startOutgoingOpacity);
    setLayerPaintSafe(map, incomingLayerId, 0);

    const token = ++transitionToken;
    const crossfadeProxy = {
      outgoing: startOutgoingOpacity,
      incoming: 0,
    };

    isTransitioning = true;
    activeTween = gsap.to(crossfadeProxy, {
      outgoing: 0,
      incoming: targetOpacity,
      duration,
      ease: 'power2.inOut',
      onUpdate: () => {
        if (token !== transitionToken) return;
        currentOpacity = crossfadeProxy.incoming;
        setLayerPaintSafe(map, outgoingLayerId, crossfadeProxy.outgoing);
        setLayerPaintSafe(map, incomingLayerId, crossfadeProxy.incoming);
      },
      onComplete: () => {
        if (token !== transitionToken) return;
        activeTween = null;
        isTransitioning = false;
        currentOpacity = targetOpacity;
        setLayerPaintSafe(map, incomingLayerId, targetOpacity);
        setLayerPaintSafe(map, outgoingLayerId, 0);
        setLayerVisibilitySafe(map, outgoingLayerId, 'none');
        onFrameSynced?.(frameTimestamp);
      },
    });

    return getState();
  };

  const dispose = () => {
    killTween();
    transitionToken += 1;
    bufferUrls = { a: null, b: null };
    activeTimestamp = null;
    visible = false;
  };

  return {
    syncFrame,
    getState,
    resetStyleBuffers,
    dispose,
  };
}
