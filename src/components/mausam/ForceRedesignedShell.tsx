import React from 'react';
import {
  Crosshair,
  Globe,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wind,
  Droplets,
  Gauge,
  CloudRain,
} from 'lucide-react';
import '../../styles/mausam-force-ui.css';
import { KineticCard } from '../ui/KineticCard';

export interface ForceRedesignedShellProps {
  locationLabel: string;
  subLabel?: string;
  lat: number;
  lon: number;
  accuracyMeters?: number | null;
  temperatureC: number | null;
  conditionLabel?: string;
  windKmh?: number | null;
  rainProbability?: number | null;
  humidityPercent?: number | null;
  aqi?: number | null;
  pressureHpa?: number | null;
  alertText?: string;
  projection?: 'globe' | 'mercator';
  activeMode?: 'explore' | 'analyze' | 'classic';
  onProjectionChange?: (projection: 'globe' | 'mercator') => void;
  onModeChange?: (mode: 'explore' | 'analyze' | 'classic') => void;
  onRelockGps?: () => void;
  onToggleDropPin?: () => void;
  onAnalyze?: () => void;
}

const fmtCoord = (value: number, pos: string, neg: string): string =>
  `${Math.abs(value).toFixed(4)}°${value >= 0 ? pos : neg}`;

export const ForceRedesignedShell: React.FC<ForceRedesignedShellProps> = ({
  locationLabel,
  subLabel,
  lat,
  lon,
  accuracyMeters,
  temperatureC,
  conditionLabel = 'Observed',
  windKmh,
  rainProbability,
  humidityPercent,
  aqi,
  pressureHpa,
  alertText = 'No Active Alerts',
  projection = 'globe',
  activeMode = 'explore',
  onProjectionChange,
  onModeChange,
  onRelockGps,
  onToggleDropPin,
  onAnalyze,
}) => {
  return (
    <div className="ms-force-app ms-force-shell fixed inset-0 z-30 flex flex-col justify-between p-3">
      {/* Top Bar */}
      <header className="ms-force-shell-topbar">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 pr-2">
            <span className="w-7 h-7 rounded-full bg-[#2563EB]/25 border border-[#3B82F6] flex items-center justify-center text-[#60A5FA]">
              <Globe className="w-4 h-4" />
            </span>
            <span
              className="text-sm font-extrabold tracking-[0.05em] text-[#F8FAFC]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              MAUSAM
            </span>
          </div>

          <span className="ms-force-shell-btn">
            <ShieldCheck className="w-3.5 h-3.5 text-[#60A5FA]" />
            <span>{alertText}</span>
          </span>

          <span className="ms-force-shell-btn">
            <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>Ask MAUSAM</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[rgba(148,163,184,0.18)] bg-[#060A14] p-0.5">
            <button
              type="button"
              onClick={() => onProjectionChange?.('globe')}
              className={`ms-force-shell-btn !min-h-[30px] !border-0 ${
                projection === 'globe' ? 'ms-force-shell-btn--primary' : '!bg-transparent'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Globe</span>
            </button>
            <button
              type="button"
              onClick={() => onProjectionChange?.('mercator')}
              className={`ms-force-shell-btn !min-h-[30px] !border-0 ${
                projection === 'mercator' ? 'ms-force-shell-btn--primary' : '!bg-transparent'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Flat Map</span>
            </button>
          </div>

          <div className="inline-flex rounded-xl border border-[rgba(148,163,184,0.18)] bg-[#060A14] p-0.5">
            {(['explore', 'analyze', 'classic'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onModeChange?.(mode)}
                className={`ms-force-shell-btn !min-h-[30px] !border-0 capitalize ${
                  activeMode === mode ? 'ms-force-shell-btn--primary' : '!bg-transparent'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Station & Bento Telemetry Card */}
      <div className="flex justify-end items-end mt-auto">
        <KineticCard tiltStrength={2} className="ms-force-shell-card flex flex-col gap-3" aria-label="Active station telemetry">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#60A5FA]">
                <MapPin className="w-3 h-3 text-[#F59E0B]" />
                <span className="truncate">{subLabel || 'Live GPS Station'}</span>
              </div>
              <h2
                className="text-lg font-extrabold tracking-tight text-[#F8FAFC] truncate mt-0.5"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {locationLabel}
              </h2>
              <div className="text-[10.5px] font-mono tabular-nums text-[#A1A8B9] mt-0.5">
                {fmtCoord(lat, 'N', 'S')}, {fmtCoord(lon, 'E', 'W')}
                {typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters)
                  ? ` · ±${Math.round(accuracyMeters)}m`
                  : ''}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div
                className="text-3xl font-extrabold tracking-tight text-[#F8FAFC] tabular-nums leading-none"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {typeof temperatureC === 'number' ? `${Math.round(temperatureC)}°C` : '—'}
              </div>
              <div className="text-[11px] text-[#A1A8B9] mt-1">{conditionLabel}</div>
            </div>
          </div>

          <div className="md-bento-grid">
            <div className="md-bento-tile">
              <div className="md-bento-label flex items-center gap-1">
                <Wind className="w-3 h-3 text-[#60A5FA]" /> Wind
              </div>
              <div className="md-bento-value text-sm mt-1">
                {typeof windKmh === 'number' ? `${Math.round(windKmh)} km/h` : '—'}
              </div>
            </div>
            <div className="md-bento-tile">
              <div className="md-bento-label flex items-center gap-1">
                <CloudRain className="w-3 h-3 text-[#60A5FA]" /> Rain
              </div>
              <div className="md-bento-value text-sm mt-1">
                {typeof rainProbability === 'number' ? `${Math.round(rainProbability)}%` : '—'}
              </div>
            </div>
            <div className="md-bento-tile">
              <div className="md-bento-label flex items-center gap-1">
                <Droplets className="w-3 h-3 text-[#60A5FA]" /> Humidity
              </div>
              <div className="md-bento-value text-sm mt-1">
                {typeof humidityPercent === 'number' ? `${Math.round(humidityPercent)}%` : '—'}
              </div>
            </div>
            <div className="md-bento-tile">
              <div className="md-bento-label flex items-center gap-1">
                <Gauge className="w-3 h-3 text-[#F59E0B]" /> AQI / hPa
              </div>
              <div className="md-bento-value text-sm mt-1">
                {typeof aqi === 'number' ? aqi : '—'}
                {typeof pressureHpa === 'number' ? ` · ${Math.round(pressureHpa)}` : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={onRelockGps} className="ms-force-shell-btn ms-force-shell-btn--primary flex-1">
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh Location</span>
            </button>
            <button type="button" onClick={onToggleDropPin} className="ms-force-shell-btn flex-1">
              <Crosshair className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Drop Pin</span>
            </button>
            {onAnalyze && (
              <button type="button" onClick={onAnalyze} className="ms-force-shell-btn w-full">
                <span>Analyze Forecast &amp; AQI</span>
              </button>
            )}
          </div>
        </KineticCard>
      </div>
    </div>
  );
};

export default ForceRedesignedShell;
