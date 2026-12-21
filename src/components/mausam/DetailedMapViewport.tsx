import React, { useEffect, useRef } from 'react';
import { Map as MapLibreMap } from 'maplibre-gl';
import {
  focusMapCoordinate,
  installGlobeEaseGuard,
} from '../../utils/mapGlobeCameraGuard';

export interface DetailedMapViewportProps {
  /** Target center coordinate as [lon, lat]. */
  center: [number, number] | null;
  zoom?: number;
  styleUrl: string;
  className?: string;
}

/**
 * Reusable MapLibre viewport pre-wired with the globe-safe camera guard so
 * coordinate focus uses `flyTo` under globe projection and `easeTo` (without
 * `around`) on flat map projections.
 */
export const DetailedMapViewport: React.FC<DetailedMapViewportProps> = ({
  center,
  zoom = 12,
  styleUrl,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const initialCenterRef = useRef<[number, number]>(center ?? [88.3416, 22.7121]);
  const initialZoomRef = useRef<number>(zoom);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new MapLibreMap({
      container,
      style: styleUrl,
      center: initialCenterRef.current,
      zoom: initialZoomRef.current,
    });

    installGlobeEaseGuard(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [styleUrl]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !center) return;

    const lon = center[0];
    const lat = center[1];
    const moveCamera = () => {
      focusMapCoordinate(map, lon, lat, zoom);
    };

    if (map.isStyleLoaded()) {
      moveCamera();
      return;
    }

    map.once('load', moveCamera);
    return () => {
      map.off('load', moveCamera);
    };
  }, [center, zoom]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full bg-[#050811] ${className}`.trim()}
    />
  );
};

export default DetailedMapViewport;
