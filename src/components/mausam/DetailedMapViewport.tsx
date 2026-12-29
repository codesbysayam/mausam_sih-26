import React, { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap } from 'maplibre-gl';
import {
  focusMapCoordinate,
  installGlobeEaseGuard,
} from '../../utils/mapGlobeCameraGuard';
import { MAUSAM_GEO_ATTRIBUTION_TEXT } from '../../config/geographicDetailConfig';
import type { GeographicFeature } from '../../services/map/geographicDetailService';
import {
  attachMapLibreGeographicDetail,
  type GeographicDetailController,
} from '../map/GeographicDetailOverlay';
import { GeographicFeatureInspector } from '../map/GeographicFeatureInspector';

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
  const geoCtrlRef = useRef<GeographicDetailController | null>(null);
  const initialCenterRef = useRef<[number, number]>(center ?? [88.3416, 22.7121]);
  const initialZoomRef = useRef<number>(zoom);
  const [inspectedFeature, setInspectedFeature] = useState<GeographicFeature | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new MapLibreMap({
      container,
      style: styleUrl,
      center: initialCenterRef.current,
      zoom: initialZoomRef.current,
      maxZoom: 18,
    });

    installGlobeEaseGuard(map);
    const geoCtrl = attachMapLibreGeographicDetail(map, {
      theme: 'dark',
      onFeatureSelect: (feat) => setInspectedFeature(feat),
    });

    mapRef.current = map;
    geoCtrlRef.current = geoCtrl;

    return () => {
      geoCtrl.destroy();
      geoCtrlRef.current = null;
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
    <div className={`relative w-full h-full bg-[#050811] ${className}`.trim()}>
      <div ref={containerRef} className="w-full h-full" />
      {inspectedFeature && (
        <div className="absolute top-3 right-3 z-20">
          <GeographicFeatureInspector
            feature={inspectedFeature}
            onClose={() => setInspectedFeature(null)}
          />
        </div>
      )}
      <div className="pointer-events-none absolute bottom-1.5 right-2 z-10 rounded bg-[#050811]/75 px-1.5 py-0.5 text-[9.5px] font-mono text-slate-400">
        {MAUSAM_GEO_ATTRIBUTION_TEXT}
      </div>
    </div>
  );
};

export default DetailedMapViewport;
