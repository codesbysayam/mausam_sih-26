// ====================================================================
// MAUSAM Mobile & Short-Landscape Observatory Bottom Dock
// Unified 5-action thumb-friendly navigation for phones (portrait and
// short landscape): Map · Weather · Layers · Timeline · More.
// Keeps ~80% of the viewport clear for the live map/globe canvas while
// keeping every MAUSAM control one tap away with >= 40px touch targets.
// ====================================================================

import React from 'react';
import {
  Map as MapIcon,
  Thermometer,
  Layers,
  Clock,
  MoreHorizontal,
  Globe2,
  RotateCcw,
  AlertTriangle,
  ShieldCheck,
  Sparkles,
  HelpCircle,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MOTION_DURATION, MOTION_EASE } from '../../motion';

export type MobilePanelId = 'map' | 'weather' | 'layers' | 'timeline' | 'more';

interface MobileObservatoryDockProps {
  activePanel: MobilePanelId;
  onSelectPanel: (panel: MobilePanelId) => void;
  tempLabel: string;
  alertCount: number;
  rendererMode: '2d' | '3d';
  mapProjection: 'globe' | 'mercator';
  onSetProjection: (renderer: '2d' | '3d', projection: 'globe' | 'mercator') => void;
  onRecenterWorld: () => void;
  onOpenAlerts: () => void;
  onOpenAskMausam: () => void;
  onOpenControlsGuide: () => void;
}

export const MobileObservatoryDock: React.FC<MobileObservatoryDockProps> = ({
  activePanel,
  onSelectPanel,
  tempLabel,
  alertCount,
  rendererMode,
  mapProjection,
  onSetProjection,
  onRecenterWorld,
  onOpenAlerts,
  onOpenAskMausam,
  onOpenControlsGuide,
}) => {
  const toggle = (id: MobilePanelId) => {
    if (id === 'map') {
      onSelectPanel('map');
      return;
    }
    onSelectPanel(activePanel === id ? 'map' : id);
  };

  return (
    <>
      {/* More Quick-Actions Sheet */}
      <AnimatePresence>
        {activePanel === 'more' && (
          <>
            <motion.div
              key="more-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: MOTION_DURATION.FAST }}
              onClick={() => onSelectPanel('map')}
              className="ms-mobile-sheet-backdrop"
              aria-hidden="true"
            />
            <motion.div
              key="more-sheet"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
              role="dialog"
              aria-label="Observatory quick actions"
              className="ms-mobile-sheet spatial-hud-surface-elevated p-3.5 flex flex-col gap-3"
            >
              <div className="ms-mobile-sheet-handle" aria-hidden="true" />
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--m-border)]">
                <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--m-text-secondary)]">
                  Observatory Controls
                </span>
                <button
                  type="button"
                  onClick={() => onSelectPanel('map')}
                  aria-label="Close controls menu"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[var(--m-text-muted)] hover:text-[#F8FAFC] hover:bg-[var(--m-surface-2)] cursor-pointer m-focus-ring"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Map Projection Switcher */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[10.5px] font-mono uppercase tracking-wider text-[var(--m-text-muted)]">
                  Map View
                </span>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSetProjection('3d', 'globe');
                      onSelectPanel('map');
                    }}
                    aria-pressed={rendererMode === '3d' && mapProjection === 'globe'}
                    className={`min-h-[44px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer m-focus-ring ${
                      rendererMode === '3d' && mapProjection === 'globe'
                        ? 'bg-[#2563EB]/25 border-[#3B82F6] text-[#F8FAFC]'
                        : 'bg-[#070B14] border-[var(--m-border)] text-[#94A3B8]'
                    }`}
                  >
                    <Globe2 className="w-4 h-4" />
                    <span>Globe</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSetProjection('3d', 'mercator');
                      onSelectPanel('map');
                    }}
                    aria-pressed={rendererMode === '3d' && mapProjection === 'mercator'}
                    className={`min-h-[44px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer m-focus-ring ${
                      rendererMode === '3d' && mapProjection === 'mercator'
                        ? 'bg-[#2563EB]/25 border-[#3B82F6] text-[#F8FAFC]'
                        : 'bg-[#070B14] border-[var(--m-border)] text-[#94A3B8]'
                    }`}
                  >
                    <MapIcon className="w-4 h-4" />
                    <span>Flat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSetProjection('2d', mapProjection);
                      onSelectPanel('map');
                    }}
                    aria-pressed={rendererMode === '2d'}
                    className={`min-h-[44px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer m-focus-ring ${
                      rendererMode === '2d'
                        ? 'bg-[#2563EB]/25 border-[#3B82F6] text-[#F8FAFC]'
                        : 'bg-[#070B14] border-[var(--m-border)] text-[#94A3B8]'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                    <span>2D</span>
                  </button>
                </div>
              </div>

              {/* Primary Quick Actions */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onRecenterWorld();
                    onSelectPanel('map');
                  }}
                  className="min-h-[46px] px-3 rounded-xl bg-[#070B14] border border-[var(--m-border)] text-xs font-semibold text-[#F8FAFC] flex items-center gap-2 cursor-pointer m-focus-ring"
                >
                  <RotateCcw className="w-4 h-4 text-[#60A5FA] shrink-0" />
                  <span className="truncate">Reset World</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectPanel('map');
                    onOpenAlerts();
                  }}
                  className={`min-h-[46px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer m-focus-ring ${
                    alertCount > 0
                      ? 'bg-[#F59E0B]/15 border-[#F59E0B]/45 text-[#FCD34D]'
                      : 'bg-[#070B14] border-[var(--m-border)] text-[#F8FAFC]'
                  }`}
                >
                  {alertCount > 0 ? (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#60A5FA] shrink-0" />
                  )}
                  <span className="truncate">
                    {alertCount > 0 ? `${alertCount} Alert${alertCount > 1 ? 's' : ''}` : 'Alerts'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectPanel('map');
                    onOpenAskMausam();
                  }}
                  className="min-h-[46px] px-3 rounded-xl bg-[#2563EB]/20 border border-[#3B82F6]/45 text-xs font-semibold text-[#F8FAFC] flex items-center gap-2 cursor-pointer m-focus-ring"
                >
                  <Sparkles className="w-4 h-4 text-[#60A5FA] shrink-0" />
                  <span className="truncate">Ask MAUSAM</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectPanel('map');
                    onOpenControlsGuide();
                  }}
                  className="min-h-[46px] px-3 rounded-xl bg-[#070B14] border border-[var(--m-border)] text-xs font-semibold text-[#F8FAFC] flex items-center gap-2 cursor-pointer m-focus-ring"
                >
                  <HelpCircle className="w-4 h-4 text-[#94A3B8] shrink-0" />
                  <span className="truncate">Map Guide</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Bottom 5-Item Mobile Dock */}
      <nav aria-label="Mobile Observatory Controls" className="ms-mobile-dock">
        <button
          type="button"
          onClick={() => toggle('map')}
          aria-pressed={activePanel === 'map'}
          className={`ms-mobile-dock-btn ${activePanel === 'map' ? 'is-active' : ''}`}
        >
          <MapIcon className="w-4 h-4 shrink-0" />
          <span>Map</span>
        </button>

        <button
          type="button"
          onClick={() => toggle('weather')}
          aria-pressed={activePanel === 'weather'}
          className={`ms-mobile-dock-btn ${activePanel === 'weather' ? 'is-active' : ''}`}
        >
          <Thermometer className="w-4 h-4 shrink-0" />
          <span className="tabular-nums">{tempLabel || 'Weather'}</span>
        </button>

        <button
          type="button"
          onClick={() => toggle('layers')}
          aria-pressed={activePanel === 'layers'}
          className={`ms-mobile-dock-btn ${activePanel === 'layers' ? 'is-active' : ''}`}
        >
          <Layers className="w-4 h-4 shrink-0" />
          <span>Layers</span>
        </button>

        <button
          type="button"
          onClick={() => toggle('timeline')}
          aria-pressed={activePanel === 'timeline'}
          className={`ms-mobile-dock-btn ${activePanel === 'timeline' ? 'is-active' : ''}`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span>Timeline</span>
        </button>

        <button
          type="button"
          onClick={() => toggle('more')}
          aria-pressed={activePanel === 'more'}
          className={`ms-mobile-dock-btn ${activePanel === 'more' ? 'is-active' : ''}`}
        >
          <MoreHorizontal className="w-4 h-4 shrink-0" />
          <span>More</span>
          {alertCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute top-2 right-3 w-2 h-2 rounded-full bg-[#F59E0B]"
            />
          )}
        </button>
      </nav>
    </>
  );
};
