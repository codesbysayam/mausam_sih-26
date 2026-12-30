// ====================================================================
// MAUSAM — Quick-Action Theme Selector
// Accessible 3-mode switcher for:
//   - Dark Atmospheric (deep navy observatory console)
//   - Classic Paper (crisp daylight editorial light surface)
//   - High-Contrast (pure black / white AAA accessibility mode)
// Supports both a compact header popover trigger and an inline
// segmented radiogroup for drawers & settings panels.
// ====================================================================

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Contrast, Moon, Sun } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useExperience } from '../../context/ExperienceContext';
import {
  getThemeOptionMeta,
  THEME_OPTIONS,
  type SurfaceTheme,
} from '../../utils/themePreference';
import { MOTION_DURATION, MOTION_EASE } from '../../motion';

export interface ThemeSelectorProps {
  /** `popover` renders a compact quick-action menu button; `segmented` renders an inline 3-way radiogroup. */
  variant?: 'popover' | 'segmented';
  /** Applies Explore's floating HUD glass/contrast chrome when mounted inside the Explore top bar. */
  isExplore?: boolean;
  /** Optional extra class name on the outer wrapper. */
  className?: string;
}

function ThemeModeIcon({ theme, className = 'w-4 h-4' }: { theme: SurfaceTheme; className?: string }) {
  if (theme === 'paper') return <Sun className={className} aria-hidden="true" />;
  if (theme === 'high-contrast') return <Contrast className={className} aria-hidden="true" />;
  return <Moon className={className} aria-hidden="true" />;
}

export const ThemeSelector: React.FC<ThemeSelectorProps> = ({
  variant = 'popover',
  isExplore = false,
  className = '',
}) => {
  const { surfaceTheme, setSurfaceTheme } = useExperience();
  const [isOpen, setIsOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const activeMeta = getThemeOptionMeta(surfaceTheme);

  const syncMenuAnchor = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuWidth = Math.min(256, window.innerWidth - 24);
    const maxLeft = Math.max(12, window.innerWidth - menuWidth - 12);
    const preferredLeft = rect.right - menuWidth;
    const left = Math.min(Math.max(12, preferredLeft), maxLeft);
    const top = Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - 210));
    setMenuAnchor((prev) =>
      prev && Math.abs(prev.top - top) < 0.5 && Math.abs(prev.left - left) < 0.5
        ? prev
        : { top, left }
    );
  }, []);

  useEffect(() => {
    if (!isOpen || variant !== 'popover') return;
    syncMenuAnchor();

    const onDocPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };

    const onDocKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        window.requestAnimationFrame(() => triggerRef.current?.focus());
      }
    };

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncMenuAnchor();
      });
    };

    document.addEventListener('mousedown', onDocPointerDown);
    document.addEventListener('keydown', onDocKeyDown);
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('scroll', scheduleSync, { passive: true, capture: true });

    // Move focus to the currently selected radio option when opened
    const activeIdx = Math.max(
      0,
      THEME_OPTIONS.findIndex((o) => o.id === surfaceTheme)
    );
    window.requestAnimationFrame(() => itemRefs.current[activeIdx]?.focus());

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', onDocPointerDown);
      document.removeEventListener('keydown', onDocKeyDown);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, { capture: true });
    };
  }, [isOpen, variant, syncMenuAnchor, surfaceTheme]);

  const handleSelect = (next: SurfaceTheme) => {
    setSurfaceTheme(next);
    setIsOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const count = THEME_OPTIONS.length;
    const focusedIndex = itemRefs.current.findIndex((el) => el === document.activeElement);
    const currentIndex = focusedIndex >= 0 ? focusedIndex : 0;

    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      itemRefs.current[(currentIndex + 1) % count]?.focus();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      itemRefs.current[(currentIndex - 1 + count) % count]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      itemRefs.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      itemRefs.current[count - 1]?.focus();
    }
  };

  if (variant === 'segmented') {
    return (
      <div
        role="radiogroup"
        aria-label="Color theme mode"
        className={`grid grid-cols-3 gap-1.5 ${className}`}
      >
        {THEME_OPTIONS.map((option) => {
          const isSelected = surfaceTheme === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              title={`${option.label}: ${option.description}`}
              onClick={() => setSurfaceTheme(option.id)}
              className={`min-h-[38px] px-2 rounded-lg text-[11px] font-semibold border flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer m-focus-ring ${
                isSelected
                  ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)]'
                  : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)] hover:text-[var(--m-text-primary)]'
              }`}
            >
              <ThemeModeIcon theme={option.id} className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-full">{option.shortLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const menuContent = (
    <AnimatePresence>
      {isOpen && menuAnchor && (
        <motion.div
          ref={menuRef}
          id={menuId}
          role="menu"
          data-popover="true"
          aria-label="Select display theme"
          initial={{ opacity: 0, y: -6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.97 }}
          transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
          onKeyDown={handleMenuKeyDown}
          style={{
            position: 'fixed',
            top: `${menuAnchor.top}px`,
            left: `${menuAnchor.left}px`,
            zIndex: 'var(--z-popover)',
          }}
          className="w-[min(256px,calc(100vw-24px))] spatial-hud-surface-elevated rounded-[12px] p-1.5 flex flex-col gap-1 pointer-events-auto"
        >
          <div className="px-2.5 py-1.5 border-b border-[var(--m-border)] flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-mono uppercase tracking-wider font-semibold text-[var(--m-text-muted)]">
              Display Theme
            </span>
            <span className="text-[10px] font-mono text-[var(--m-text-secondary)]">
              {activeMeta.shortLabel}
            </span>
          </div>

          {THEME_OPTIONS.map((option, idx) => {
            const isSelected = surfaceTheme === option.id;
            return (
              <button
                key={option.id}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => handleSelect(option.id)}
                className={`w-full text-left px-2.5 py-2 rounded-[9px] flex items-center gap-2.5 transition-colors cursor-pointer m-focus-ring border ${
                  isSelected
                    ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)]'
                    : 'border-transparent text-[var(--m-text-secondary)] hover:bg-[var(--m-surface-2)] hover:text-[var(--m-text-primary)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: option.swatchBg,
                    borderColor: option.swatchBorder,
                    color: option.swatchAccent,
                  }}
                >
                  <ThemeModeIcon theme={option.id} className="w-3.5 h-3.5" />
                </span>

                <span className="min-w-0 flex-1 flex flex-col">
                  <span className="text-xs font-semibold leading-tight text-[var(--m-text-primary)]">
                    {option.label}
                  </span>
                  <span className="text-[11px] leading-snug text-[var(--m-text-muted)] mt-0.5 line-clamp-2">
                    {option.description}
                  </span>
                </span>

                {isSelected && (
                  <Check
                    className="w-3.5 h-3.5 text-[var(--m-accent)] shrink-0"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={wrapperRef} className={`relative shrink-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        id={isExplore ? 'explore-theme-selector-btn' : 'header-theme-selector-btn'}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={`Change display theme (current: ${activeMeta.label})`}
        title={`Theme: ${activeMeta.label}`}
        onClick={() => {
          syncMenuAnchor();
          setIsOpen((prev) => !prev);
        }}
        className={
          isExplore
            ? 'spatial-hud-surface rounded-full !w-[34px] !h-[34px] !min-w-[34px] !min-h-[34px] shrink-0 flex items-center justify-center text-[var(--m-text-primary)] hover:border-[var(--m-border-strong)] transition-colors cursor-pointer m-focus-ring'
            : 'bg-[var(--m-surface-1)] border border-[var(--m-border)] hover:border-[var(--m-border-strong)] hover:bg-[var(--m-surface-2)] rounded-[11px] min-h-[40px] min-w-[40px] px-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--m-text-primary)] transition-colors cursor-pointer m-focus-ring whitespace-nowrap'
        }
      >
        <ThemeModeIcon theme={surfaceTheme} className="w-3.5 h-3.5 shrink-0" />
        {!isExplore && (
          <span className="hidden lg:inline">{activeMeta.shortLabel}</span>
        )}
      </button>

      {typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
    </div>
  );
};
