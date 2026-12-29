// ====================================================================
// MAUSAM — Hyperlocal Geographic Feature Inspector
// Renders a compact, truthful click-inspection card for any map feature
// (vector tile feature, Overpass locality/POI, verified IMD station, or
// DWR radar site) with zero fabricated fields, copyable coordinates,
// nearest verified observatory/radar distance, and source attribution.
// ====================================================================

import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Info,
  MapPin,
  Radio,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  INCOMPLETE_COVERAGE_NOTICE,
  getCategoryColor,
  getCategoryLabel,
} from '../../config/geographicDetailConfig';
import {
  resolveNearestVerifiedStations,
  type GeographicFeature,
} from '../../services/map/geographicDetailService';

export interface GeographicFeatureInspectorProps {
  feature: GeographicFeature | null;
  onClose: () => void;
  className?: string;
  /** Optional subtitle warning when data is incomplete or offline */
  coverageNote?: string;
}

const CONFIDENCE_LABELS: Record<GeographicFeature['confidence'], string> = {
  'source-verified': 'Source Verified',
  'reverse-geocoded': 'Reverse Geocoded',
  'user-provided': 'User Provided',
};

function formatCoordPair(lon: number, lat: number): string {
  const latLabel = `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}`;
  const lonLabel = `${Math.abs(lon).toFixed(5)}°${lon >= 0 ? 'E' : 'W'}`;
  return `${latLabel}, ${lonLabel}`;
}

export const GeographicFeatureInspector: React.FC<GeographicFeatureInspectorProps> = ({
  feature,
  onClose,
  className = '',
  coverageNote,
}) => {
  const [copied, setCopied] = useState(false);

  const nearestStations = useMemo(() => {
    if (!feature) return null;
    const [lon, lat] = feature.center;
    return resolveNearestVerifiedStations(lat, lon);
  }, [feature]);

  if (!feature) return null;

  const [lon, lat] = feature.center;
  const categoryColor = getCategoryColor(feature.category);
  const categoryTitle = getCategoryLabel(feature.category);
  const addr = feature.address;

  const hierarchyEntries: Array<{ label: string; value?: string }> = [
    { label: 'Address / No.', value: [addr?.houseNumber, addr?.road].filter(Boolean).join(' ') || undefined },
    { label: 'Neighbourhood / Para', value: addr?.neighbourhood || addr?.suburb },
    { label: 'City / Town', value: addr?.city },
    { label: 'Block / Tehsil', value: addr?.block },
    { label: 'District', value: addr?.district },
    { label: 'State / Region', value: addr?.state },
    { label: 'PIN / Postcode', value: addr?.postcode },
    { label: 'Country', value: addr?.country },
  ].filter((entry) => Boolean(entry.value && entry.value.trim()));

  const handleCopyCoords = async () => {
    try {
      const text = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // Clipboard may be restricted in sandboxed frames
    }
  };

  return (
    <aside
      role="dialog"
      aria-label={`Geographic details for ${feature.name}`}
      className={`w-[280px] sm:w-[308px] max-w-[calc(100%-24px)] rounded-xl bg-[#0b1019]/96 border border-[var(--m-border-strong,#334155)] text-[#f1f5f9] shadow-2xl backdrop-blur-md p-3.5 flex flex-col gap-2.5 text-xs ${className}`}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-white/10">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap mb-1">
            <span
              className="inline-block w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: categoryColor }}
            />
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 font-semibold">
              {feature.subcategory || categoryTitle}
            </span>
          </div>
          <h4 className="text-sm font-bold text-white leading-snug break-words">
            {feature.name}
          </h4>
          {feature.nameLocal && feature.nameLocal !== feature.name && (
            <div className="text-[11px] text-slate-400 mt-0.5 break-words">
              {feature.nameLocal}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close feature inspector"
          className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/12 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Coordinates + Copy */}
      <div className="flex items-center justify-between gap-2 bg-white/5 rounded-lg px-2.5 py-1.5 font-mono text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <MapPin className="w-3.5 h-3.5 text-[#60a5fa] shrink-0" />
          <span className="tabular-nums truncate text-slate-200">
            {formatCoordPair(lon, lat)}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopyCoords}
          aria-label="Copy coordinates"
          className="inline-flex items-center gap-1 text-[10px] text-[#93c5fd] hover:text-white cursor-pointer shrink-0"
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {/* Verified Station Metadata (when clicking an IMD/DWR node) */}
      {feature.stationMeta && (
        <div className="rounded-lg bg-[#1d4ed8]/15 border border-[#60a5fa]/30 px-2.5 py-2 flex flex-col gap-1 text-[11px] font-mono">
          <div className="flex items-center gap-1.5 text-[#93c5fd] font-semibold">
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span>
              {feature.stationMeta.stationType === 'IMD_DWR'
                ? 'Official IMD Doppler Radar'
                : 'Official IMD Observatory'}
            </span>
          </div>
          {feature.stationMeta.stationId && (
            <div className="flex justify-between gap-2 text-slate-200">
              <span className="text-slate-400">Station ID</span>
              <span>{feature.stationMeta.stationId}</span>
            </div>
          )}
          {feature.stationMeta.band && (
            <div className="flex justify-between gap-2 text-slate-200">
              <span className="text-slate-400">Band</span>
              <span className="text-right">{feature.stationMeta.band}</span>
            </div>
          )}
          {typeof feature.stationMeta.rangeKm === 'number' && (
            <div className="flex justify-between gap-2 text-slate-200">
              <span className="text-slate-400">Nominal Range</span>
              <span>{feature.stationMeta.rangeKm} km</span>
            </div>
          )}
          {typeof feature.stationMeta.elevationM === 'number' && (
            <div className="flex justify-between gap-2 text-slate-200">
              <span className="text-slate-400">Elevation</span>
              <span>{feature.stationMeta.elevationM} m</span>
            </div>
          )}
        </div>
      )}

      {/* Administrative Hierarchy (truthful only; never invents missing fields) */}
      <div className="flex flex-col gap-1 text-[11px]">
        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
          Administrative Hierarchy
        </span>
        {hierarchyEntries.length > 0 ? (
          <div className="rounded-lg bg-white/[0.03] border border-white/10 divide-y divide-white/5">
            {hierarchyEntries.map((item) => (
              <div key={item.label} className="flex justify-between gap-2 px-2.5 py-1">
                <span className="text-slate-400 shrink-0">{item.label}</span>
                <span className="text-slate-100 text-right break-words">{item.value}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-slate-400 italic px-1">
            Data not available in source feature tags.
          </p>
        )}
      </div>

      {/* Nearest Verified IMD Observatory & Radar (clearly separated from address) */}
      {!feature.stationMeta && nearestStations && (nearestStations.observatory || nearestStations.radar) && (
        <div className="flex flex-col gap-1 text-[11px]">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
            Nearest Verified Stations
          </span>
          <div className="rounded-lg bg-white/[0.03] border border-white/10 px-2.5 py-1.5 flex flex-col gap-1 font-mono text-[10.5px]">
            {nearestStations.observatory && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-300 truncate">{nearestStations.observatory.name}</span>
                <span className="text-[#93c5fd] shrink-0 tabular-nums">
                  {nearestStations.observatory.distanceKm} km
                </span>
              </div>
            )}
            {nearestStations.radar && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-300 truncate">{nearestStations.radar.name}</span>
                <span className="text-[#93c5fd] shrink-0 tabular-nums">
                  {nearestStations.radar.distanceKm} km
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Provenance & Attribution */}
      <div className="pt-2 border-t border-white/10 flex flex-col gap-1 text-[10.5px]">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[#93c5fd] font-mono font-semibold">
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span>{CONFIDENCE_LABELS[feature.confidence]}</span>
          </span>
          {feature.sourceUrl && (
            <a
              href={feature.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-slate-300 hover:text-white underline"
            >
              <span>OSM Source</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
        <div className="text-slate-400 leading-snug">
          Source: <span className="text-slate-200">{feature.source}</span>
        </div>
        {feature.updatedAt && (
          <div className="text-slate-400 font-mono text-[10px]">
            Source timestamp: {feature.updatedAt}
          </div>
        )}
        <div className="flex items-start gap-1 text-[10px] text-slate-400/90 mt-0.5 leading-snug">
          <Info className="w-3 h-3 shrink-0 mt-0.5" />
          <span>{coverageNote || INCOMPLETE_COVERAGE_NOTICE}</span>
        </div>
      </div>
    </aside>
  );
};

export default GeographicFeatureInspector;
