// ====================================================================
// MAUSAM - Persistent Double-Buffered GSAP Leaflet Radar Crossfade
// Mounts two reusable L.TileLayer buffers (A/B) once per Leaflet map
// instance and crossfades radar frames smoothly via GSAP synchronized
// to each frame's displayed timestamp without recreating the map.
// ====================================================================

import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { gsap } from '../../motion/gsapRegistry';
import { useMausamMotion } from '../../motion';
import { computeRadarCrossfadeDuration } from '../../utils/radarCrossfadeController';

export interface LeafletRadarCrossfadeLayerProps {
  visible?: boolean;
  tileUrl: string | null;
  frameTimestamp: number | string | null;
  opacity: number;
  filterClass?: string;
  playbackSpeed?: number;
  crossfadeEnabled?: boolean;
  maxNativeZoom?: number;
  maxZoom?: number;
  onLoadingChange?: (loading: boolean) => void;
  onTileError?: (message: string | null) => void;
  onFrameSynced?: (timestamp: number | string | null) => void;
}

export function LeafletRadarCrossfadeLayer({
  visible = true,
  tileUrl,
  frameTimestamp,
  opacity,
  filterClass = '',
  playbackSpeed = 1,
  crossfadeEnabled = true,
  maxNativeZoom = 7,
  maxZoom = 18,
  onLoadingChange,
  onTileError,
  onFrameSynced,
}: LeafletRadarCrossfadeLayerProps) {
  const map = useMap();
  const { reducedMotion } = useMausamMotion();

  const buffersRef = useRef<{ a: L.TileLayer; b: L.TileLayer } | null>(null);
  const activeSlotRef = useRef<'a' | 'b'>('a');
  const activeUrlRef = useRef<string | null>(null);
  const activeTsRef = useRef<number | string | null>(null);
  const currentOpacityRef = useRef<number>(0);
  const tweenRef = useRef<gsap.core.Tween | null>(null);
  const tokenRef = useRef<number>(0);

  const onLoadingChangeRef = useRef(onLoadingChange);
  const onTileErrorRef = useRef(onTileError);
  const onFrameSyncedRef = useRef(onFrameSynced);
  onLoadingChangeRef.current = onLoadingChange;
  onTileErrorRef.current = onTileError;
  onFrameSyncedRef.current = onFrameSynced;

  // Mount persistent A/B tile layers once per Leaflet map lifecycle
  useEffect(() => {
    const createBuffer = (slot: 'a' | 'b') => {
      const layer = L.tileLayer('', {
        opacity: 0,
        maxNativeZoom,
        maxZoom,
        zIndex: slot === 'a' ? 300 : 301,
        className: 'radar-tile-layer',
        attribution: 'Weather data &copy; RainViewer',
      });

      layer.on('loading', () => {
        if (activeSlotRef.current === slot) {
          onLoadingChangeRef.current?.(true);
        }
      });
      layer.on('load', () => {
        if (activeSlotRef.current === slot) {
          onLoadingChangeRef.current?.(false);
          onTileErrorRef.current?.(null);
        }
      });
      layer.on('tileerror', () => {
        if (activeSlotRef.current === slot) {
          onLoadingChangeRef.current?.(false);
          onTileErrorRef.current?.('Radar tile frame failed to load from upstream.');
        }
      });

      layer.addTo(map);
      return layer;
    };

    const a = createBuffer('a');
    const b = createBuffer('b');
    buffersRef.current = { a, b };

    return () => {
      tokenRef.current += 1;
      tweenRef.current?.kill();
      tweenRef.current = null;
      map.removeLayer(a);
      map.removeLayer(b);
      buffersRef.current = null;
      activeUrlRef.current = null;
      activeTsRef.current = null;
      currentOpacityRef.current = 0;
    };
  }, [map, maxNativeZoom, maxZoom]);

  // Keep precipitation intensity filter classes synchronized on both buffer containers
  useEffect(() => {
    const buffers = buffersRef.current;
    if (!buffers) return;
    const classes = ['radar-tile-layer', filterClass].filter(Boolean).join(' ');
    for (const layer of [buffers.a, buffers.b]) {
      const container = layer.getContainer();
      if (container) {
        container.className = `leaflet-layer ${classes}`;
      }
    }
  }, [filterClass]);

  // GSAP timestamp-synchronized crossfade on frame/URL change
  useEffect(() => {
    const buffers = buffersRef.current;
    if (!buffers) return;

    const targetOpacity = Math.max(0, Math.min(1, opacity));

    if (!visible || !tileUrl) {
      tweenRef.current?.kill();
      tweenRef.current = null;
      buffers.a.setOpacity(0);
      buffers.b.setOpacity(0);
      currentOpacityRef.current = 0;
      activeUrlRef.current = null;
      activeTsRef.current = null;
      return;
    }

    // Same frame & timestamp — only adjust active layer opacity cleanly
    if (activeUrlRef.current === tileUrl && activeTsRef.current === frameTimestamp) {
      if (!tweenRef.current) {
        const activeLayer = buffers[activeSlotRef.current];
        activeLayer.setOpacity(targetOpacity);
        currentOpacityRef.current = targetOpacity;
      }
      return;
    }

    const hadActiveFrame = activeUrlRef.current !== null;
    const outgoingSlot: 'a' | 'b' = activeSlotRef.current;
    const incomingSlot: 'a' | 'b' = hadActiveFrame ? (outgoingSlot === 'a' ? 'b' : 'a') : 'a';
    const outgoingLayer = buffers[outgoingSlot];
    const incomingLayer = buffers[incomingSlot];

    tweenRef.current?.kill();
    tweenRef.current = null;

    const startOutgoing = hadActiveFrame
      ? Math.max(0.01, currentOpacityRef.current || targetOpacity)
      : 0;
    activeSlotRef.current = incomingSlot;
    activeUrlRef.current = tileUrl;
    activeTsRef.current = frameTimestamp;

    // Elevate incoming layer above outgoing layer during crossfade
    incomingLayer.setZIndex(302);
    if (hadActiveFrame) {
      outgoingLayer.setZIndex(300);
    }

    incomingLayer.setUrl(tileUrl, false);

    const duration = computeRadarCrossfadeDuration(playbackSpeed, reducedMotion || !crossfadeEnabled);
    if (duration <= 0) {
      incomingLayer.setOpacity(targetOpacity);
      if (hadActiveFrame) outgoingLayer.setOpacity(0);
      currentOpacityRef.current = targetOpacity;
      onFrameSyncedRef.current?.(frameTimestamp);
      return;
    }

    incomingLayer.setOpacity(0);
    if (hadActiveFrame) {
      outgoingLayer.setOpacity(startOutgoing);
    }

    const token = ++tokenRef.current;
    const proxy = {
      outgoing: startOutgoing,
      incoming: 0,
    };

    tweenRef.current = gsap.to(proxy, {
      outgoing: 0,
      incoming: targetOpacity,
      duration,
      ease: hadActiveFrame ? 'power2.inOut' : 'power2.out',
      onUpdate: () => {
        if (token !== tokenRef.current) return;
        currentOpacityRef.current = proxy.incoming;
        incomingLayer.setOpacity(proxy.incoming);
        if (hadActiveFrame) {
          outgoingLayer.setOpacity(proxy.outgoing);
        }
      },
      onComplete: () => {
        if (token !== tokenRef.current) return;
        tweenRef.current = null;
        currentOpacityRef.current = targetOpacity;
        incomingLayer.setOpacity(targetOpacity);
        if (hadActiveFrame) {
          outgoingLayer.setOpacity(0);
        }
        onFrameSyncedRef.current?.(frameTimestamp);
      },
    });
  }, [visible, tileUrl, frameTimestamp, opacity, playbackSpeed, reducedMotion, crossfadeEnabled]);

  return null;
}
