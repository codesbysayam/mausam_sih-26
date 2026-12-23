// ====================================================================
// MAUSAM Color Scale Customizer Modal
// Allows editing weather overlay numeric stops and colors for Wind,
// Temperature, and Rain with live preview, persistence, and defaults reset.
// ====================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Palette, RotateCcw, Save, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useModalA11y } from '../../hooks/useModalA11y';
import {
  buildGradientCss,
  cloneStops,
  CUSTOMIZABLE_OVERLAY_IDS,
  DEFAULT_OVERLAY_SCALES,
  getEffectiveOverlayScale,
  isValidHexColor,
  resetOverlayScale,
  saveCustomOverlayScale,
  type ColorScaleStop,
  type CustomizableOverlayId,
  type CustomOverlayScaleMap,
} from '../../utils/overlayColorScales';
import { MAUSAM_MOTION, useMausamMotion } from '../../motion';

interface ColorScaleCustomizerModalProps {
  isOpen: boolean;
  initialOverlayId: CustomizableOverlayId;
  customScales: CustomOverlayScaleMap;
  onClose: () => void;
  onChangeScales: (next: CustomOverlayScaleMap) => void;
}

export const ColorScaleCustomizerModal: React.FC<ColorScaleCustomizerModalProps> = ({
  isOpen,
  initialOverlayId,
  customScales,
  onClose,
  onChangeScales,
}) => {
  const { reducedMotion } = useMausamMotion();
  const [selectedId, setSelectedId] = useState<CustomizableOverlayId>(initialOverlayId);
  const [draftStops, setDraftStops] = useState<ColorScaleStop[]>(() =>
    getEffectiveOverlayScale(initialOverlayId, customScales)
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedId(initialOverlayId);
    setDraftStops(getEffectiveOverlayScale(initialOverlayId, customScales));
    setFeedback(null);
  }, [isOpen, initialOverlayId, customScales]);

  const dialogRef = useRef<HTMLDivElement>(null);

  useModalA11y({
    isOpen,
    onClose,
    containerRef: dialogRef,
    lockScroll: true,
  });

  const activeDef = DEFAULT_OVERLAY_SCALES[selectedId];
  const isCustomActive = Boolean(customScales[selectedId]);

  const previewGradient = useMemo(() => buildGradientCss(draftStops), [draftStops]);

  const handleSelectOverlay = (nextId: CustomizableOverlayId) => {
    setSelectedId(nextId);
    setDraftStops(getEffectiveOverlayScale(nextId, customScales));
    setFeedback(null);
  };

  const handleUpdateValue = (index: number, raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    setDraftStops((prev) =>
      prev.map((stop, idx) => (idx === index ? { ...stop, value: parsed } : stop))
    );
    setFeedback(null);
  };

  const handleUpdateColor = (index: number, nextColor: string) => {
    setDraftStops((prev) =>
      prev.map((stop, idx) => (idx === index ? { ...stop, color: nextColor } : stop))
    );
    setFeedback(null);
  };

  const handleSave = () => {
    const hasInvalidHex = draftStops.some((stop) => !isValidHexColor(stop.color));
    if (hasInvalidHex) {
      setFeedback('Use valid 6-digit hex colors (e.g. #2563eb).');
      return;
    }
    const nextMap = saveCustomOverlayScale(selectedId, draftStops, customScales);
    onChangeScales(nextMap);
    setDraftStops(getEffectiveOverlayScale(selectedId, nextMap));
    setFeedback(`Saved custom ${activeDef.label.toLowerCase()} scale.`);
  };

  const handleLoadDefaults = () => {
    const nextMap = resetOverlayScale(selectedId, customScales);
    onChangeScales(nextMap);
    setDraftStops(cloneStops(DEFAULT_OVERLAY_SCALES[selectedId].stops));
    setFeedback(`Reset ${activeDef.label.toLowerCase()} scale to defaults.`);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="mausam-dialog-backdrop"
          role="presentation"
        >
          <motion.div
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : MAUSAM_MOTION.duration.fast }}
            className="absolute inset-0"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mausam-color-scale-title"
            tabIndex={-1}
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{
              duration: reducedMotion ? 0 : MAUSAM_MOTION.duration.normal,
              ease: MAUSAM_MOTION.ease.out,
            }}
            className="mausam-dialog-panel relative z-10 w-[min(460px,100%)] rounded-2xl border border-[#94A3B8]/20 bg-[#0C1220]/96 backdrop-blur-xl shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-[#94A3B8]/16 flex items-center justify-between gap-3 bg-[#131B2E]/65">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#2563EB]/20 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
                  <Palette className="w-4 h-4 text-[#60A5FA]" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="mausam-color-scale-title"
                    className="text-sm font-semibold text-[#F8FAFC] tracking-[-0.02em] truncate"
                  >
                    Customize Overlay Scale
                  </h2>
                  <p className="text-[11px] text-[#A6B0C3] truncate">
                    Tune numeric legend stops and palette colors
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close color scale customizer"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#A6B0C3] hover:text-[#F8FAFC] hover:bg-[#1E293B]/70 transition-colors cursor-pointer m-focus-ring shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 flex flex-col gap-3.5 overflow-y-auto scrollbar-thin">
              {/* Overlay Selector */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="mausam-overlay-scale-select"
                  className="text-[11px] font-medium text-[#A6B0C3] flex items-center justify-between"
                >
                  <span>Active Overlay</span>
                  {isCustomActive && (
                    <span className="font-mono text-[9.5px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#2563EB]/20 text-[#93C5FD] border border-[#3B82F6]/35">
                      Custom
                    </span>
                  )}
                </label>
                <select
                  id="mausam-overlay-scale-select"
                  value={selectedId}
                  onChange={(e) => handleSelectOverlay(e.target.value as CustomizableOverlayId)}
                  className="w-full min-h-[38px] px-3 rounded-lg bg-[#060A14] border border-[#94A3B8]/20 text-xs font-medium text-[#F8FAFC] focus:outline-none focus:border-[#3B82F6] cursor-pointer"
                >
                  {CUSTOMIZABLE_OVERLAY_IDS.map((id) => {
                    const def = DEFAULT_OVERLAY_SCALES[id];
                    return (
                      <option key={id} value={id} className="bg-[#0C1220] text-[#F8FAFC]">
                        {def.label} ({def.unit})
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Live Gradient Preview */}
              <div className="rounded-xl bg-[#060A14] border border-[#94A3B8]/16 p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#A6B0C3]">Live Gradient Preview</span>
                  <span className="font-mono text-[10.5px] text-[#60A5FA] tabular-nums">
                    {activeDef.unit}
                  </span>
                </div>
                <div
                  className="h-3 w-full rounded-md border border-[#94A3B8]/18"
                  style={{ background: previewGradient }}
                />
                <div className="flex items-center justify-between text-[10px] font-mono text-[#6B768D] tabular-nums">
                  {draftStops
                    .slice()
                    .sort((a, b) => a.value - b.value)
                    .filter((_, i, arr) => i === 0 || i === Math.floor((arr.length - 1) / 2) || i === arr.length - 1)
                    .map((stop, idx) => (
                      <span key={`${stop.value}-${idx}`}>
                        {stop.value} {activeDef.unit}
                      </span>
                    ))}
                </div>
              </div>

              {/* Two-Column Editable Stop Table */}
              <div className="rounded-xl border border-[#94A3B8]/16 overflow-hidden bg-[#060A14]/80">
                <div className="grid grid-cols-[1fr_1.25fr] px-3 py-2 border-b border-[#94A3B8]/14 bg-[#131B2E]/55 text-[10.5px] font-mono uppercase tracking-wider text-[#A6B0C3]">
                  <span>Value ({activeDef.unit})</span>
                  <span>Color</span>
                </div>
                <div className="divide-y divide-[#94A3B8]/10">
                  {draftStops.map((stop, idx) => {
                    const validHex = isValidHexColor(stop.color);
                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-[1fr_1.25fr] items-center gap-2.5 px-3 py-2"
                      >
                        <input
                          type="number"
                          step={activeDef.step}
                          min={activeDef.minLimit}
                          max={activeDef.maxLimit}
                          value={stop.value}
                          onChange={(e) => handleUpdateValue(idx, e.target.value)}
                          aria-label={`${activeDef.label} stop ${idx + 1} value`}
                          className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0C1220] border border-[#94A3B8]/18 text-xs font-mono tabular-nums text-[#F8FAFC] focus:outline-none focus:border-[#3B82F6]"
                        />
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="color"
                            value={validHex ? stop.color : '#2563eb'}
                            onChange={(e) => handleUpdateColor(idx, e.target.value)}
                            aria-label={`${activeDef.label} stop ${idx + 1} color picker`}
                            className="w-9 h-[34px] rounded-md border border-[#94A3B8]/25 bg-transparent cursor-pointer shrink-0 p-0.5"
                          />
                          <input
                            type="text"
                            value={stop.color}
                            onChange={(e) => handleUpdateColor(idx, e.target.value)}
                            aria-label={`${activeDef.label} stop ${idx + 1} hex code`}
                            spellCheck={false}
                            className={`w-full min-h-[34px] px-2.5 rounded-lg bg-[#0C1220] border text-xs font-mono tabular-nums text-[#F8FAFC] focus:outline-none ${
                              validHex
                                ? 'border-[#94A3B8]/18 focus:border-[#3B82F6]'
                                : 'border-[#EF4444]/70 focus:border-[#EF4444]'
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {feedback && (
                <p
                  role="status"
                  className={`text-[11px] font-mono px-2.5 py-1.5 rounded-lg border ${
                    feedback.startsWith('Use valid')
                      ? 'bg-[#EF4444]/12 text-[#FCA5A5] border-[#EF4444]/35'
                      : 'bg-[#2563EB]/14 text-[#93C5FD] border-[#3B82F6]/35'
                  }`}
                >
                  {feedback}
                </p>
              )}
            </div>

            {/* Footer Actions */}
            <div className="px-4 py-3 border-t border-[#94A3B8]/16 bg-[#131B2E]/55 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleLoadDefaults}
                className="min-h-[36px] px-3 rounded-lg bg-[#060A14] hover:bg-[#1E293B] border border-[#94A3B8]/22 text-xs font-medium text-[#FBBF24] flex items-center gap-1.5 cursor-pointer transition-colors m-focus-ring"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Load defaults</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-[#A6B0C3] hover:text-[#F8FAFC] hover:bg-[#1E293B]/65 cursor-pointer transition-colors m-focus-ring"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-xs font-semibold text-[#F8FAFC] flex items-center gap-1.5 cursor-pointer transition-colors m-focus-ring"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save custom scale</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export default ColorScaleCustomizerModal;
