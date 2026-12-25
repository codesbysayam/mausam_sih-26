// ====================================================================
// MAUSAM - Map Proximity Alert Controls & Severe Echo Toast
// Allows users to draw a geofence circle around their selected location,
// adjust radius & dBZ threshold, and receive an immediate toast alert
// if severe radar echo intensity enters the drawn radius.
// ====================================================================

import React, { useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  Radar,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MOTION_DURATION, MOTION_EASE } from '../../motion';
import type { ProximityScanResult } from '../../utils/radarProximityAlert';

export interface ProximityAlertControlsProps {
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  radiusKm: number;
  onChangeRadiusKm: (km: number) => void;
  thresholdDbz: number;
  onChangeThresholdDbz: (dbz: number) => void;
  isDrawMode: boolean;
  onToggleDrawMode: (next: boolean) => void;
  onRecenterToSelectedLocation: () => void;
  onRunTestDrill: () => void;
  locationLabel: string;
  scanResult: ProximityScanResult | null;
  frameTimestampLabel?: string | null;
  activeToast: ProximityScanResult | null;
  onDismissToast: () => void;
  className?: string;
}

const RADIUS_PRESETS = [25, 50, 100, 150, 250] as const;
const THRESHOLD_OPTIONS = [
  { dbz: 40, label: '40+ dBZ (Heavy)' },
  { dbz: 48, label: '48+ dBZ (Severe)' },
  { dbz: 55, label: '55+ dBZ (Extreme)' },
] as const;

export const ProximityAlertControls: React.FC<ProximityAlertControlsProps> = ({
  enabled,
  onToggleEnabled,
  radiusKm,
  onChangeRadiusKm,
  thresholdDbz,
  onChangeThresholdDbz,
  isDrawMode,
  onToggleDrawMode,
  onRecenterToSelectedLocation,
  onRunTestDrill,
  locationLabel,
  scanResult,
  frameTimestampLabel,
  activeToast,
  onDismissToast,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const isAlertActive = enabled && scanResult?.status === 'ALERT';

  return (
    <>
      {/* Compact Trigger & Collapsible Geofence Configurator */}
      <div className={`relative z-[470] ${className}`}>
        <button
          type="button"
          id="map-proximity-alert-toggle"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={isOpen}
          className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer m-focus-ring whitespace-nowrap shadow-md ${
            isAlertActive
              ? 'bg-[#2A1416]/95 border-[var(--m-danger)] text-[#FCA5A5]'
              : enabled
              ? 'bg-[#101820]/95 border-[var(--m-accent)] text-[var(--m-accent)]'
              : 'bg-[#101820]/92 border-[#354653] text-[#F5F3ED] hover:border-[var(--m-accent)]'
          }`}
          title="Configure Radar Proximity Alert Geofence"
        >
          {isAlertActive ? (
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Radar className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {enabled ? `Proximity ${radiusKm} km` : 'Proximity Alert'}
          </span>
        </button>

        <AnimatePresence>
          {isOpen && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
              className="mt-2 w-[min(310px,calc(100vw-32px))] bg-[#101820]/96 border border-[#354653] rounded-xl p-3.5 shadow-2xl text-[#F5F3ED] flex flex-col gap-3"
              role="dialog"
              data-popover="true"
              aria-label="Radar Proximity Alert Settings"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--m-accent)]" />
                  <span className="text-xs font-semibold">Radar Proximity Geofence</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close proximity alert settings"
                  className="min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center text-[#A6B0B9] hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Arm / Disarm Toggle */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{locationLabel}</div>
                  <div className="text-[11px] text-[#A6B0B9]">
                    {enabled ? 'Monitoring active radar sweeps' : 'Geofence paused'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleEnabled(!enabled)}
                  aria-pressed={enabled}
                  className={`px-3 min-h-[32px] rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    enabled
                      ? 'bg-[var(--m-accent)] text-[#090A0F] border-[var(--m-accent)]'
                      : 'bg-white/5 text-[#D1D5DB] border-white/15 hover:border-white/30'
                  }`}
                >
                  {enabled ? 'Armed' : 'Enable'}
                </button>
              </div>

              {/* Draw / Adjust Circle Controls */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#A6B0B9] font-medium">Alert Radius</span>
                  <span className="font-mono font-semibold text-[var(--m-accent)] tabular-nums">
                    {radiusKm} km
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={300}
                  step={5}
                  value={radiusKm}
                  onChange={(e) => {
                    if (!enabled) onToggleEnabled(true);
                    onChangeRadiusKm(Number(e.target.value));
                  }}
                  aria-label="Proximity alert radius in kilometers"
                  className="w-full accent-[var(--m-accent)] cursor-pointer"
                />
                <div className="grid grid-cols-5 gap-1">
                  {RADIUS_PRESETS.map((km) => (
                    <button
                      key={km}
                      type="button"
                      onClick={() => {
                        if (!enabled) onToggleEnabled(true);
                        onChangeRadiusKm(km);
                      }}
                      className={`py-1 rounded text-[10px] font-mono tabular-nums border cursor-pointer transition-colors ${
                        radiusKm === km
                          ? 'bg-[var(--m-accent)]/20 border-[var(--m-accent)] text-[var(--m-accent)] font-bold'
                          : 'bg-white/5 border-white/10 text-[#A6B0B9] hover:text-white'
                      }`}
                    >
                      {km}k
                    </button>
                  ))}
                </div>
              </div>

              {/* Interactive Map Drawing & Recenter */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!enabled) onToggleEnabled(true);
                    onToggleDrawMode(!isDrawMode);
                  }}
                  aria-pressed={isDrawMode}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    isDrawMode
                      ? 'bg-[var(--m-accent)] text-[#090A0F] border-[var(--m-accent)]'
                      : 'bg-white/5 text-[#E5E7EB] border-white/15 hover:border-[var(--m-accent)]/60'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5 shrink-0" />
                  <span>{isDrawMode ? 'Click Map Edge' : 'Draw Radius'}</span>
                </button>
                <button
                  type="button"
                  onClick={onRecenterToSelectedLocation}
                  className="min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium border border-white/15 bg-white/5 hover:bg-white/10 text-[#D1D5DB] cursor-pointer transition-colors"
                >
                  Snap to Location
                </button>
              </div>
              {isDrawMode && (
                <p className="text-[10px] text-[var(--m-accent)] leading-snug">
                  Click anywhere on the map to set the circle outer boundary from your selected location.
                </p>
              )}

              {/* Reflectivity Trigger Threshold */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <span className="text-[11px] text-[#A6B0B9] font-medium block">
                  Severe Echo Trigger
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {THRESHOLD_OPTIONS.map((opt) => (
                    <button
                      key={opt.dbz}
                      type="button"
                      onClick={() => onChangeThresholdDbz(opt.dbz)}
                      className={`py-1.5 px-1 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
                        thresholdDbz === opt.dbz
                          ? 'bg-[var(--m-danger)]/20 border-[var(--m-danger)] text-[#FCA5A5] font-bold'
                          : 'bg-white/5 border-white/10 text-[#A6B0B9] hover:text-white'
                      }`}
                    >
                      {opt.dbz}+ dBZ
                    </button>
                  ))}
                </div>
              </div>

              {/* Honest Live Scan Readout + Drill Test */}
              <div className="pt-2 border-t border-white/10 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#A6B0B9]">Status</span>
                  {enabled ? (
                    scanResult?.status === 'ALERT' ? (
                      <span className="font-mono font-semibold text-[#FCA5A5] inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        {scanResult.peakDbz} dBZ · {scanResult.cellDistanceKm} km {scanResult.cellCompass}
                      </span>
                    ) : scanResult?.status === 'UNAVAILABLE' ? (
                      <span className="font-mono text-[#FCD34D]">Awaiting tile scan</span>
                    ) : (
                      <span className="font-mono text-[#93C5FD] inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" />
                        Clear ({scanResult?.peakDbz ?? 0} dBZ peak)
                      </span>
                    )
                  ) : (
                    <span className="font-mono text-[#9CA3AF]">Disabled</span>
                  )}
                </div>

                <button
                  type="button"
                  id="proximity-alert-test-drill"
                  onClick={() => {
                    if (!enabled) onToggleEnabled(true);
                    onRunTestDrill();
                  }}
                  className="w-full min-h-[34px] rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-[#E5E7EB] cursor-pointer transition-colors"
                >
                  Test Severe Echo Toast (Drill)
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* High-Contrast Severe Radar Proximity Toast Notification */}
      <AnimatePresence>
        {activeToast && (
          <motion.div
            id="radar-proximity-alert-toast"
            role="alert"
            aria-live="assertive"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: MOTION_DURATION.STANDARD, ease: MOTION_EASE.ENTRANCE }}
            className="fixed bottom-6 right-4 sm:right-6 z-[900] w-[min(370px,calc(100vw-32px))] bg-[#191113] border border-[#DC4A4A]/70 text-[#F5F3ED] rounded-xl p-4 shadow-2xl flex flex-col gap-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-[#FCA5A5]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider">
                  {activeToast.isSimulated
                    ? 'Proximity Alert Drill (Simulated)'
                    : 'Severe Radar Echo Proximity Alert'}
                </span>
              </div>
              <button
                type="button"
                onClick={onDismissToast}
                aria-label="Dismiss proximity alert notification"
                className="w-7 h-7 rounded-md flex items-center justify-center text-[#A6B0B9] hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="text-xs text-[#E5E7EB] leading-relaxed">
              <span className="font-mono font-bold text-[#FCA5A5] tabular-nums">
                {activeToast.peakDbz} dBZ ({activeToast.severity})
              </span>{' '}
              reflectivity cell detected inside your{' '}
              <span className="font-mono font-semibold tabular-nums">{radiusKm} km</span> radius
              around <span className="font-semibold text-white">{locationLabel}</span>.
            </p>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px] font-mono text-[#A6B0B9] tabular-nums">
              <span>
                {activeToast.cellDistanceKm !== null
                  ? `Range ${activeToast.cellDistanceKm} km ${activeToast.cellCompass || ''}`
                  : `Radius ≤ ${radiusKm} km`}
              </span>
              <span>{frameTimestampLabel || 'Active Sweep'}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
