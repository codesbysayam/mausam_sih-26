import React, { useEffect, useMemo, useState } from 'react';
import { warningService } from '../../services/warnings/warningService';
import type { WeatherWarning } from '../../types/warnings';
import {
  buildLightningMarkers,
  summarizeLightningFeed,
  type IndiaLightningMarker,
} from './indiaLightningOverlay';

export interface IndiaLightningStatus {
  feedStatus: 'LOADING' | 'LIVE' | 'STALE' | 'UNAVAILABLE';
  count: number;
  capExactCount: number;
  label: string;
  lastUpdated: string | null;
}

interface IndiaLightningOverlayProps {
  enabled: boolean;
  onStatusChange?: (status: IndiaLightningStatus) => void;
  onSelectMarker?: (marker: IndiaLightningMarker) => void;
  selectedMarkerId?: string | null;
}

const REFRESH_INTERVAL_MS = 90_000;

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  if (document.documentElement.dataset.reducedMotion === 'true') return true;
  if (document.documentElement.classList.contains('is-reduced-motion')) return true;
  return false;
}

/**
 * SVG overlay rendering live IMD / NDMA SACHET CAP lightning & thunderstorm alerts
 * inside IndiaWeatherMap's viewBox="0 0 612 696" coordinate space.
 * Never fabricates strikes when the live CAP feed reports zero alerts or is unreachable.
 */
export const IndiaLightningOverlay: React.FC<IndiaLightningOverlayProps> = ({
  enabled,
  onStatusChange,
  onSelectMarker,
  selectedMarkerId = null,
}) => {
  const [warnings, setWarnings] = useState<WeatherWarning[]>([]);
  const [feedStatus, setFeedStatus] = useState<'LOADING' | 'LIVE' | 'STALE' | 'UNAVAILABLE'>('LOADING');
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => detectReducedMotion());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(detectReducedMotion());
    sync();
    media?.addEventListener?.('change', sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-reduced-motion', 'class'],
    });
    return () => {
      media?.removeEventListener?.('change', sync);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const load = async (force = false) => {
      try {
        const res = await warningService.fetchWarnings(force);
        if (!active) return;
        setWarnings(res.activeWarnings || []);
        setFeedStatus(res.diagnostics?.status || 'UNAVAILABLE');
        setLastUpdated(res.diagnostics?.lastSuccessfulFetchAt || null);
      } catch {
        if (!active) return;
        setFeedStatus('UNAVAILABLE');
      }
    };

    setFeedStatus('LOADING');
    void load(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void load(true);
      }
    }, REFRESH_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [enabled]);

  const markers = useMemo(() => buildLightningMarkers(warnings), [warnings]);
  const summary = useMemo(
    () => summarizeLightningFeed(markers, feedStatus),
    [markers, feedStatus]
  );

  useEffect(() => {
    if (!enabled || !onStatusChange) return;
    onStatusChange({
      feedStatus,
      count: summary.count,
      capExactCount: summary.capExactCount,
      label: summary.label,
      lastUpdated,
    });
  }, [enabled, onStatusChange, feedStatus, summary.count, summary.capExactCount, summary.label, lastUpdated]);

  if (!enabled || markers.length === 0) return null;

  return (
    <g id="india-lightning-cap-overlay" aria-label="Live IMD and SACHET CAP Lightning Alert Overlay">
      {markers.map((marker) => {
        const isSelected = marker.id === selectedMarkerId;
        const boltPath = `M ${marker.x + 1.5} ${marker.y - 6.5} L ${marker.x - 4} ${marker.y + 0.5} L ${marker.x} ${marker.y + 0.5} L ${marker.x - 1.5} ${marker.y + 6.5} L ${marker.x + 4} ${marker.y - 0.5} L ${marker.x} ${marker.y - 0.5} Z`;

        return (
          <g
            key={marker.id}
            data-lightning-marker={marker.id}
            data-precision={marker.precision}
            role="button"
            tabIndex={0}
            aria-label={`${marker.severity} ${marker.hazard} alert in ${marker.district || marker.state}`}
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectMarker?.(marker);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onSelectMarker?.(marker);
              }
            }}
          >
            {/* Discharge zone halo */}
            <circle
              cx={marker.x}
              cy={marker.y}
              r={marker.ringRadius}
              fill={marker.color}
              fillOpacity={marker.precision === 'cap-exact' ? 0.2 : 0.12}
              stroke={marker.color}
              strokeWidth={marker.precision === 'cap-exact' ? 1.4 : 1.0}
              strokeDasharray={marker.precision === 'cap-exact' ? undefined : '3 3'}
            >
              {!reducedMotion && (
                <>
                  <animate
                    attributeName="r"
                    values={`${marker.ringRadius * 0.7};${marker.ringRadius * 1.25};${marker.ringRadius * 0.7}`}
                    dur={marker.severity === 'RED' ? '1.8s' : '2.8s'}
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="stroke-opacity"
                    values="0.9;0.15;0.9"
                    dur={marker.severity === 'RED' ? '1.8s' : '2.8s'}
                    repeatCount="indefinite"
                  />
                </>
              )}
            </circle>

            {/* Core badge */}
            <circle
              cx={marker.x}
              cy={marker.y}
              r={isSelected ? 10.5 : 8.5}
              fill="#0B0F19"
              stroke={isSelected ? '#FFFFFF' : marker.color}
              strokeWidth={isSelected ? 2 : 1.5}
            />

            {/* Lightning bolt glyph */}
            <path d={boltPath} fill={marker.color} />

            <title>
              {`${marker.severity} ${marker.hazard} — ${marker.district ? `${marker.district}, ` : ''}${marker.state} (${marker.precision === 'cap-exact' ? 'CAP Coordinates' : 'State Bulletin Zone'})`}
            </title>
          </g>
        );
      })}
    </g>
  );
};
