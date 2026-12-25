// ====================================================================
// MAUSAM Observatory Controls Guide, Keyboard Hint & Guided Tours
// Portaled modal escaping workspace stacking contexts with full-viewport
// backdrop, internal scroll, focus trap, scroll lock, and safe-area margins.
// ====================================================================

import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Compass,
  MousePointerClick,
  Keyboard,
  Smartphone,
  ArrowRight,
  X,
  HelpCircle,
} from 'lucide-react';
import { GUIDED_TOURS, useExperience } from '../../context/ExperienceContext';
import { useModalA11y } from '../../hooks/useModalA11y';

export const FirstVisitGuide: React.FC = () => {
  const {
    showControlsGuide,
    openControlsGuide,
    dismissControlsGuide,
    setMode,
    rendererMode,
    qualityTier,
    activeTourId,
    tourStepIndex,
    startTour,
    nextTourStep,
    stopTour,
  } = useExperience();

  const [controlsTab, setControlsTab] = useState<'desktop' | 'touch'>('desktop');
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const isGuideOpen = showControlsGuide && !activeTourId;

  useModalA11y({
    isOpen: isGuideOpen,
    onClose: dismissControlsGuide,
    containerRef: dialogRef,
    initialFocusRef: closeBtnRef,
    lockScroll: true,
  });

  const activeTour = activeTourId ? GUIDED_TOURS.find((t) => t.id === activeTourId) : null;
  const activeStep = activeTour?.steps[tourStepIndex] || null;

  return (
    <>
      {/* Active Guided Tour Narration Banner (anchored below measured header zone) */}
      {activeTour && activeStep && (
        <div
          style={{ top: 'calc(var(--explore-center-bottom, 84px) + 8px)', zIndex: 'var(--z-header)' }}
          className="fixed left-1/2 -translate-x-1/2 w-[min(460px,calc(100vw-24px))] max-h-[calc(100dvh-140px)] overflow-y-auto overscroll-contain spatial-hud-surface-elevated rounded-[11px] px-4 py-3 pointer-events-auto"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--m-accent)] tabular-nums">
                Guided Tour · Step {tourStepIndex + 1}/{activeTour.steps.length}
              </div>
              <h3 className="text-sm font-bold text-[var(--m-text-primary)] mt-0.5">
                {activeStep.title}
              </h3>
              <p className="text-xs text-[var(--m-text-secondary)] mt-1 leading-relaxed">
                {activeStep.summary}
              </p>
            </div>
            <button
              type="button"
              onClick={stopTour}
              aria-label="Exit guided tour"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer shrink-0 m-focus-ring"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={stopTour}
              className="px-3 min-h-[36px] sm:min-h-[32px] rounded-lg text-xs text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] cursor-pointer m-focus-ring"
            >
              Exit Tour
            </button>
            <button
              type="button"
              onClick={nextTourStep}
              className="px-3.5 min-h-[36px] sm:min-h-[32px] rounded-[7px] bg-[var(--m-accent)] text-[var(--m-on-accent)] text-xs font-semibold flex items-center gap-1 cursor-pointer m-focus-ring"
            >
              <span>
                {tourStepIndex + 1 >= activeTour.steps.length ? 'Finish' : 'Next Sector'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle Non-Blocking Desktop Control Hint (bottom-left, cleanly clear of bottom-right telemetry pill & WeatherHUD) */}
      {!showControlsGuide && !activeTour && (
        <button
          type="button"
          onClick={openControlsGuide}
          className="explore-controls-hint hidden xl:inline-flex fixed left-3 bottom-2.5 z-[var(--z-map-controls)] h-[28px] spatial-hud-surface rounded-full px-2.5 items-center gap-1.5 text-[10px] font-mono text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:border-[var(--m-border-strong)] transition-colors cursor-pointer pointer-events-auto whitespace-nowrap m-focus-ring"
          title="Open Observatory Controls & Guided Tours (?)"
        >
          <HelpCircle className="w-3 h-3 text-[var(--m-accent)] shrink-0" />
          <span className="2xl:hidden">R Reset · ? Help</span>
          <span className="hidden 2xl:inline">Orbit · Zoom · Click · R Reset · ? Help</span>
        </button>
      )}

      {/* Portaled On-Demand Observatory Controls & Guided Tours Modal */}
      {isGuideOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="mausam-dialog-backdrop"
            onClick={dismissControlsGuide}
            role="presentation"
          >
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="mausam-controls-guide-title"
              tabIndex={-1}
              className="mausam-dialog-panel rounded-[18px] border border-[var(--mausam-border)] bg-[var(--mausam-surface-2)] text-[var(--mausam-text)] shadow-[var(--mausam-shadow-dialog)]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Fixed Dialog Header */}
              <div className="mausam-dialog-header px-4 sm:px-5 pt-4 pb-3 border-b border-[var(--m-border)] flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--m-accent)]">
                    <span>MAUSAM Global Atmospheric Observatory</span>
                    <span className="text-[var(--m-text-muted)]" aria-hidden="true">·</span>
                    <span className="text-[var(--m-text-secondary)]">
                      {rendererMode === '3d' ? 'Global Map' : '2D Fallback'} ({qualityTier})
                    </span>
                  </div>
                  <h2
                    id="mausam-controls-guide-title"
                    className="text-[clamp(1rem,2vw,1.25rem)] font-bold text-[var(--m-text-primary)] mt-0.5 leading-snug"
                  >
                    Global Navigation &amp; Guided Atmospheric Tours
                  </h2>
                </div>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={dismissControlsGuide}
                  aria-label="Close controls guide"
                  className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-lg text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer shrink-0 m-focus-ring"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Internally Scrollable Dialog Body */}
              <div className="mausam-dialog-content px-4 sm:px-5 py-3.5">
                {/* Desktop vs Touch Controls Tabs */}
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Control mode">
                  <button
                    type="button"
                    onClick={() => setControlsTab('desktop')}
                    aria-pressed={controlsTab === 'desktop'}
                    className={`px-3 min-h-[38px] sm:min-h-[34px] rounded-lg text-xs font-semibold flex items-center gap-1.5 border cursor-pointer m-focus-ring ${
                      controlsTab === 'desktop'
                        ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)]/45 text-[var(--m-text-primary)]'
                        : 'bg-[var(--m-surface-inset)] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                    }`}
                  >
                    <Keyboard className="w-3.5 h-3.5 shrink-0" />
                    <span>Mouse &amp; Keyboard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setControlsTab('touch')}
                    aria-pressed={controlsTab === 'touch'}
                    className={`px-3 min-h-[38px] sm:min-h-[34px] rounded-lg text-xs font-semibold flex items-center gap-1.5 border cursor-pointer m-focus-ring ${
                      controlsTab === 'touch'
                        ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)]/45 text-[var(--m-text-primary)]'
                        : 'bg-[var(--m-surface-inset)] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                    <span>Touch &amp; Mobile</span>
                  </button>
                </div>

                {controlsTab === 'desktop' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3 text-xs">
                    <div className="bg-[var(--m-surface-inset)] rounded-lg p-3 border border-[var(--m-border)] flex items-start gap-2 min-w-0">
                      <Compass className="w-4 h-4 text-[var(--m-accent)] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--m-text-primary)]">Globe &amp; Flat Map</div>
                        <div className="text-[11px] text-[var(--m-text-muted)] mt-0.5 leading-relaxed">
                          Drag to pan the world, right-drag to tilt, scroll to zoom any continent or city.
                        </div>
                      </div>
                    </div>
                    <div className="bg-[var(--m-surface-inset)] rounded-lg p-3 border border-[var(--m-border)] flex items-start gap-2 min-w-0">
                      <MousePointerClick className="w-4 h-4 text-[var(--m-ok)] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--m-text-primary)]">Inspect Anywhere</div>
                        <div className="text-[11px] text-[var(--m-text-muted)] mt-0.5 leading-relaxed">
                          Click any country, city hub, or ocean coordinate to load live global weather.
                        </div>
                      </div>
                    </div>
                    <div className="bg-[var(--m-surface-inset)] rounded-lg p-3 border border-[var(--m-border)] flex items-start gap-2 min-w-0">
                      <Keyboard className="w-4 h-4 text-[var(--m-watch)] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--m-text-primary)]">Shortcuts</div>
                        <div className="text-[11px] text-[var(--m-text-muted)] mt-0.5 leading-relaxed">
                          Drag/scroll pan · +/- zoom · R resets World view · ? toggles guide · Esc closes.
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3 text-xs">
                    <div className="bg-[var(--m-surface-inset)] rounded-lg p-3 border border-[var(--m-border)] min-w-0">
                      <div className="font-semibold text-[var(--m-text-primary)]">
                        One-Finger Pan &amp; Pinch Zoom
                      </div>
                      <div className="text-[11px] text-[var(--m-text-muted)] mt-0.5 leading-relaxed">
                        Drag with one finger to explore continents and oceans; pinch with two fingers to
                        zoom into any country or city.
                      </div>
                    </div>
                    <div className="bg-[var(--m-surface-inset)] rounded-lg p-3 border border-[var(--m-border)] min-w-0">
                      <div className="font-semibold text-[var(--m-text-primary)]">
                        Tap Stations or Open Classic
                      </div>
                      <div className="text-[11px] text-[var(--m-text-muted)] mt-0.5 leading-relaxed">
                        Tap any marker to inspect regional telemetry, or switch to Classic for a low-GPU
                        text-first briefing.
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick Guided Tours */}
                <div className="mt-3.5 pt-3 border-t border-[var(--m-border)]">
                  <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--m-text-muted)] mb-2">
                    Guided Tours
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {GUIDED_TOURS.map((tour) => (
                      <button
                        key={tour.id}
                        type="button"
                        onClick={() => startTour(tour.id)}
                        className="px-3 min-h-[38px] sm:min-h-[34px] rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] hover:border-[var(--m-accent)]/50 text-[11.5px] text-[var(--m-text-primary)] transition-colors cursor-pointer m-focus-ring"
                      >
                        {tour.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sticky/Reachable Dialog Footer */}
              <div className="mausam-dialog-footer px-4 sm:px-5 py-3 border-t border-[var(--mausam-border)] bg-[var(--mausam-surface-1)] items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    dismissControlsGuide();
                    setMode('classic');
                  }}
                  className="text-xs text-[var(--mausam-text-muted)] hover:text-[var(--mausam-text)] underline cursor-pointer min-h-[40px] sm:min-h-[34px] m-focus-ring rounded px-1"
                >
                  Switch to Classic Accessible View
                </button>
                <button
                  type="button"
                  onClick={dismissControlsGuide}
                  className="px-4 min-h-[42px] sm:min-h-[36px] rounded-[10px] bg-[var(--mausam-accent-strong)] hover:bg-[var(--mausam-accent-hover)] text-[var(--mausam-on-accent)] text-xs font-bold transition-colors cursor-pointer m-focus-ring"
                >
                  Resume Exploring
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
