import React, { useState } from 'react';
// mausam-complete-ui.css is loaded once globally in src/main.tsx

export type WeatherLayerId = 'surface' | 'wind' | 'rain' | 'radar' | 'clouds' | 'mosdac';

export interface MausamStationTelemetry {
  placeName: string;
  subLabel: string;
  coordText: string;
  tempC: number;
  feelsLikeC: number;
  condition: string;
  windKmh: number;
  windGustKmh: number;
  rainProbPct: number;
  humidityPct: number;
  pressureHpa: number;
  uvIndex: number;
  visibilityKm: number;
  aqiUsEpa: number | null;
  validLabel: string;
}

export interface MausamCompleteShellProps {
  mapSlot: React.ReactNode;
  telemetry: MausamStationTelemetry;
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  onSearchSubmit: (e: React.FormEvent) => void;
  projection: 'globe' | 'flat';
  onProjectionChange: (p: 'globe' | 'flat') => void;
  viewMode: 'Explore' | 'Analyze' | 'Classic';
  onViewModeChange: (m: 'Explore' | 'Analyze' | 'Classic') => void;
  activeLayer: WeatherLayerId;
  onLayerChange: (layer: WeatherLayerId) => void;
  onRelockGps: () => void;
  onDropPin: () => void;
  dropPinActive: boolean;
  isPlaying: boolean;
  onTogglePlay: () => void;
  timelineStep: number;
  onTimelineStepChange: (step: number) => void;
}

const LAYERS: Array<{ id: WeatherLayerId; label: string; group: 'ATMOS' | 'PRECIP' }> = [
  { id: 'surface', label: 'Surface', group: 'ATMOS' },
  { id: 'wind', label: 'Wind', group: 'ATMOS' },
  { id: 'rain', label: 'Rain', group: 'PRECIP' },
  { id: 'radar', label: 'Radar', group: 'PRECIP' },
  { id: 'clouds', label: 'Clouds', group: 'PRECIP' },
  { id: 'mosdac', label: 'MOSDAC', group: 'PRECIP' },
];

export const MausamCompleteShell: React.FC<MausamCompleteShellProps> = ({
  mapSlot,
  telemetry,
  searchQuery,
  onSearchQueryChange,
  onSearchSubmit,
  projection,
  onProjectionChange,
  viewMode,
  onViewModeChange,
  activeLayer,
  onLayerChange,
  onRelockGps,
  onDropPin,
  dropPinActive,
  isPlaying,
  onTogglePlay,
  timelineStep,
  onTimelineStepChange,
}) => {
  const [mobileTab, setMobileTab] = useState<'weather' | 'layers' | 'timeline' | 'map'>('weather');
  const [sheetExpanded, setSheetExpanded] = useState(false);

  const showWeatherOnMobile = mobileTab === 'weather' || mobileTab === 'map';

  return (
    <div className="mc-shell">
      <div className="mc-map-layer">{mapSlot}</div>

      <header className="mc-topbar">
        <div className="flex flex-col gap-2 items-start">
          <div className="mc-glass px-3.5 py-2 flex items-center gap-2.5">
            <span className="mc-display text-sm font-extrabold text-[#F8FAFC]">MAUSAM</span>
            <span className="mc-mono text-[10px] text-[#93C5FD] tracking-[0.07em]">
              ATMOSPHERIC OBSERVATORY
            </span>
          </div>

          <div className="flex gap-1.5 flex-wrap">
            <button type="button" className="mc-pill" onClick={() => onProjectionChange('globe')}>
              World
            </button>
            <button type="button" className="mc-pill" onClick={() => onViewModeChange('Analyze')}>
              Alerts
            </button>
          </div>
        </div>

        <div className="mc-topbar-center flex flex-col items-center gap-2">
          <form
            onSubmit={onSearchSubmit}
            className="mc-glass w-full px-3.5 py-[7px] flex items-center gap-2"
          >
            <span className="mc-mono text-xs text-[var(--ink-secondary)]">/</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              aria-label="Search any place worldwide"
              placeholder="Search city, town, area, coordinates..."
              className="flex-1 min-w-0 bg-transparent border-none outline-none text-[12.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
            />
          </form>

          <div className="mc-glass p-[3px] inline-flex gap-1">
            <button
              type="button"
              className={`mc-pill border-none px-3 py-[5px] ${projection === 'globe' ? 'mc-pill--active' : ''}`}
              onClick={() => onProjectionChange('globe')}
            >
              Globe
            </button>
            <button
              type="button"
              className={`mc-pill border-none px-3 py-[5px] ${projection === 'flat' ? 'mc-pill--active' : ''}`}
              onClick={() => onProjectionChange('flat')}
            >
              Flat Map
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          <div className="mc-glass p-[3px] inline-flex gap-1">
            {(['Explore', 'Analyze', 'Classic'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`mc-pill border-none px-3 py-1.5 ${viewMode === m ? 'mc-pill--active' : ''}`}
                onClick={() => onViewModeChange(m)}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </header>

      <aside
        className={`mc-glass mc-layers-rail ${mobileTab === 'layers' ? 'mc-mobile-visible' : ''}`}
        aria-label="Atmospheric layers"
      >
        <div className="mc-mono text-[10px] text-[var(--ink-muted)] tracking-[0.08em]">
          LAYERS
        </div>
        {LAYERS.map((lyr) => {
          const active = activeLayer === lyr.id;
          return (
            <button
              key={lyr.id}
              type="button"
              className={`mc-pill w-full justify-between rounded-[10px] px-[11px] py-2 ${active ? 'mc-pill--active' : ''}`}
              onClick={() => onLayerChange(lyr.id)}
            >
              <span>{lyr.label}</span>
              <span className="mc-mono text-[9.5px] opacity-80">{lyr.group}</span>
            </button>
          );
        })}
      </aside>

      <aside
        className={`mc-glass mc-telemetry-panel ${sheetExpanded ? 'mc-expanded' : ''} ${showWeatherOnMobile ? '' : 'mc-mobile-hidden'}`}
        aria-label="Station weather telemetry"
      >
        <button
          type="button"
          className="mc-sheet-handle"
          aria-label={sheetExpanded ? 'Collapse telemetry' : 'Expand telemetry'}
          onClick={() => setSheetExpanded((v) => !v)}
        >
          <span />
        </button>

        <div className="flex justify-between items-start gap-2.5">
          <div className="min-w-0">
            <h2 className="mc-display m-0 text-[20px] font-bold text-[#F8FAFC] truncate">
              {telemetry.placeName}
            </h2>
            <div className="mc-mono text-[10.5px] text-[var(--ink-secondary)] mt-[3px]">
              {telemetry.coordText}
            </div>
            {telemetry.subLabel && (
              <div className="text-[11px] text-[var(--ink-secondary)] mt-0.5">
                {telemetry.subLabel}
              </div>
            )}
          </div>

          <div className="mc-mono text-[32px] font-bold leading-none text-[#F8FAFC]">
            {Math.round(telemetry.tempC)}°
          </div>
        </div>

        <div className="flex justify-between items-center gap-2 flex-wrap">
          <span className="text-xs text-[#E2E8F0]">
            {telemetry.condition} · Feels{' '}
            <strong className="mc-mono">{Math.round(telemetry.feelsLikeC)}°</strong>
          </span>
          <span className="mc-mono text-[10px] text-[var(--ink-muted)]">
            {telemetry.validLabel}
          </span>
        </div>

        <div className="flex gap-2 flex-wrap">
          <button type="button" className="mc-pill mc-pill--active" onClick={onRelockGps}>
            Refresh Location
          </button>
          <button
            type="button"
            className={`mc-pill ${dropPinActive ? 'mc-pill--amber' : ''}`}
            onClick={onDropPin}
          >
            {dropPinActive ? 'Click Map to Pin' : 'Drop Pin'}
          </button>
        </div>

        <div className="mc-bento-grid">
          <div className="mc-bento-cell">
            <span className="mc-mono text-[10px] text-[var(--ink-secondary)]">WIND / GUSTS</span>
            <span className="mc-mono text-sm font-bold text-[#F8FAFC]">
              {Math.round(telemetry.windKmh)} / {Math.round(telemetry.windGustKmh)} km/h
            </span>
          </div>

          <div className="mc-bento-cell">
            <span className="mc-mono text-[10px] text-[var(--ink-secondary)]">RAIN PROB</span>
            <span className="mc-mono text-sm font-bold text-[#F8FAFC]">
              {Math.round(telemetry.rainProbPct)}%
            </span>
          </div>

          <div className="mc-bento-cell">
            <span className="mc-mono text-[10px] text-[var(--ink-secondary)]">HUMIDITY</span>
            <span className="mc-mono text-sm font-bold text-[#F8FAFC]">
              {Math.round(telemetry.humidityPct)}%
            </span>
          </div>

          <div className="mc-bento-cell">
            <span className="mc-mono text-[10px] text-[var(--ink-secondary)]">AQI (US EPA)</span>
            <span className="mc-mono text-sm font-bold text-[#F8FAFC]">
              {telemetry.aqiUsEpa ?? '--'}
            </span>
          </div>

          <div className="mc-bento-cell">
            <span className="mc-mono text-[10px] text-[var(--ink-secondary)]">PRESSURE</span>
            <span className="mc-mono text-sm font-bold text-[#F8FAFC]">
              {Math.round(telemetry.pressureHpa)} hPa
            </span>
          </div>

          <div className="mc-bento-cell">
            <span className="mc-mono text-[10px] text-[var(--ink-secondary)]">UV / VISIBILITY</span>
            <span className="mc-mono text-sm font-bold text-[#F8FAFC]">
              {telemetry.uvIndex.toFixed(1)} · {telemetry.visibilityKm.toFixed(1)} km
            </span>
          </div>
        </div>
      </aside>

      <div
        className={`mc-glass mc-timeline-dock ${mobileTab === 'timeline' ? 'mc-mobile-visible' : ''}`}
        aria-label="Forecast timeline"
      >
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            className="mc-pill mc-pill--active mc-mono px-[11px] py-[5px] text-[11px]"
            onClick={onTogglePlay}
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>

          <span className="mc-mono text-[11px] text-[#E2E8F0]">
            Now · {Math.round(telemetry.tempC)}°C · Rain {Math.round(telemetry.rainProbPct)}% ·{' '}
            {Math.round(telemetry.windKmh)} km/h
          </span>

          <span className="mc-mono text-[11px] text-[var(--ink-secondary)]">
            {timelineStep}/24
          </span>
        </div>

        <input
          type="range"
          min={1}
          max={24}
          value={timelineStep}
          onChange={(e) => onTimelineStepChange(Number(e.target.value))}
          aria-label="Forecast timeline step"
          className="w-full mt-1.5 accent-[#3B82F6]"
        />
      </div>

      <nav className="mc-mobile-nav" aria-label="Mobile navigation">
        {(['map', 'weather', 'layers', 'timeline'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`mc-mobile-tab ${mobileTab === tab ? 'mc-mobile-tab--active' : ''}`}
            onClick={() => {
              setMobileTab(tab);
              if (tab !== 'weather') setSheetExpanded(false);
            }}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </nav>
    </div>
  );
};

export default MausamCompleteShell;
