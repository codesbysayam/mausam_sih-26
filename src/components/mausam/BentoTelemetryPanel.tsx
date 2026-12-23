import React, { useState } from 'react';
import { KineticCard } from '../ui/KineticCard';

export interface TelemetryData {
  placeLabel: string;
  subLabel: string;
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  tempC: number | null;
  feelsLikeC: number | null;
  condition: string;
  windKmh: number | null;
  windGustKmh: number | null;
  humidityPct: number | null;
  rainProbPct: number | null;
  pressureHpa: number | null;
  uvIndex: number | null;
  visibilityKm: number | null;
  aqiUsEpa: number | null;
  updatedAt: string;
}

export interface BentoTelemetryPanelProps {
  data: TelemetryData;
  onRelockGps: () => void;
  onToggleDropPin: () => void;
  dropPinActive: boolean;
  className?: string;
}

function formatHemisphereCoord(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}°${ns}, ${Math.abs(lon).toFixed(5)}°${ew}`;
}

export const BentoTelemetryPanel: React.FC<BentoTelemetryPanelProps> = ({
  data,
  onRelockGps,
  onToggleDropPin,
  dropPinActive,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(false);

  const hasCoords = Number.isFinite(data.lat) && Number.isFinite(data.lon);
  const coordText = hasCoords ? formatHemisphereCoord(data.lat, data.lon) : '—';
  const windValue =
    data.windKmh !== null && Number.isFinite(data.windKmh)
      ? data.windGustKmh !== null && Number.isFinite(data.windGustKmh)
        ? `${Math.round(data.windKmh)} / ${Math.round(data.windGustKmh)} km/h`
        : `${Math.round(data.windKmh)} km/h`
      : '—';
  const uvVisValue = `${
    data.uvIndex !== null && Number.isFinite(data.uvIndex) ? data.uvIndex.toFixed(1) : '—'
  } · ${
    data.visibilityKm !== null && Number.isFinite(data.visibilityKm)
      ? `${data.visibilityKm.toFixed(1)} km`
      : '—'
  }`;

  return (
    <KineticCard
      tiltStrength={2}
      className={`md-glass md-right-bento ${expanded ? 'md-expanded' : ''} ${className}`.trim()}
      aria-label="Live weather telemetry"
    >
      <button
        type="button"
        className="md-sheet-grab"
        aria-label={expanded ? 'Collapse weather panel' : 'Expand weather panel'}
        onClick={() => setExpanded((v) => !v)}
      >
        <span />
      </button>

      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="mo-display text-[20px] font-bold text-[#F8FAFC] break-words">
            {data.placeLabel}
          </h2>
          <div className="mo-mono text-[10.5px] text-[var(--ink-secondary)] mt-1 tabular-nums">
            {coordText}
            {data.accuracyMeters != null && Number.isFinite(data.accuracyMeters)
              ? ` · ±${Math.round(data.accuracyMeters)}m`
              : ''}
          </div>
          {data.subLabel && (
            <div className="text-[11px] text-[var(--ink-secondary)] mt-0.5 truncate">
              {data.subLabel}
            </div>
          )}
        </div>

        <div className="mo-mono text-[32px] font-bold leading-none text-[#F8FAFC] shrink-0 tabular-nums">
          {data.tempC !== null && Number.isFinite(data.tempC) ? `${Math.round(data.tempC)}°` : '—'}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[12.5px] text-[#E2E8F0]">
          {data.condition}
          {data.feelsLikeC !== null && Number.isFinite(data.feelsLikeC) ? (
            <>
              {' · Feels '}
              <strong className="mo-mono font-semibold">{Math.round(data.feelsLikeC)}°C</strong>
            </>
          ) : null}
        </span>
        <span className="mo-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
          {data.updatedAt}
        </span>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" className="mo-btn mo-btn--primary" onClick={onRelockGps}>
          Refresh Location
        </button>
        <button
          type="button"
          className={`mo-btn ${dropPinActive ? 'mo-btn--amber' : ''}`}
          aria-pressed={dropPinActive}
          onClick={onToggleDropPin}
        >
          {dropPinActive ? 'Click Map to Pin' : 'Drop Pin'}
        </button>
      </div>

      <div className="md-bento-grid">
        <div className="md-bento-tile">
          <span className="md-tile-label">Wind / Gusts</span>
          <span className="md-tile-value">{windValue}</span>
        </div>
        <div className="md-bento-tile">
          <span className="md-tile-label">Rain Prob</span>
          <span className="md-tile-value">
            {data.rainProbPct !== null && Number.isFinite(data.rainProbPct)
              ? `${Math.round(data.rainProbPct)}%`
              : '—'}
          </span>
        </div>
        <div className="md-bento-tile">
          <span className="md-tile-label">Humidity</span>
          <span className="md-tile-value">
            {data.humidityPct !== null && Number.isFinite(data.humidityPct)
              ? `${Math.round(data.humidityPct)}%`
              : '—'}
          </span>
        </div>
        <div className="md-bento-tile">
          <span className="md-tile-label">AQI (US EPA)</span>
          <span className="md-tile-value">
            {data.aqiUsEpa !== null && Number.isFinite(data.aqiUsEpa)
              ? Math.round(data.aqiUsEpa)
              : '--'}
          </span>
        </div>
        <div className="md-bento-tile">
          <span className="md-tile-label">Pressure</span>
          <span className="md-tile-value">
            {data.pressureHpa !== null && Number.isFinite(data.pressureHpa)
              ? `${Math.round(data.pressureHpa)} hPa`
              : '—'}
          </span>
        </div>
        <div className="md-bento-tile">
          <span className="md-tile-label">UV / Visibility</span>
          <span className="md-tile-value">{uvVisValue}</span>
        </div>
      </div>
    </KineticCard>
  );
};

export default BentoTelemetryPanel;
