// ====================================================================
// MAUSAM Unified Editorial & Spatial Top Bar
// Adapts seamlessly between warm editorial paper (Analyze / Classic)
// and high-contrast dark spatial HUD (Explore 3D/2D map workspace).
// ====================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  AlertTriangle,
  ShieldCheck,
  SlidersHorizontal,
  HelpCircle,
  Globe,
  Globe2,
  Compass,
  RotateCcw,
  Layers,
  X,
  WifiOff,
  Sun,
  Moon,
  Menu,
  Monitor,
  Presentation,
  Tv,
  Map as MapIcon,
  Loader2,
} from 'lucide-react';
import { CurrentLocationButton } from '../location/CurrentLocationButton';
import type { LocationRecord, WeatherAlert } from '../../types';
import {
  searchGlobalLocationsAsync,
  searchGlobalLocationsSync,
} from '../../services/globalGeocodingService';
import { GLOBAL_MAJOR_ANCHORS } from '../../config/globalMapConfig';
import { formatLocationShort, formatLocationTitle } from '../../utils/locationFormatter';
import { useLanguage } from '../../i18n/LanguageContext';
import { useProvider } from '../../store/providerStore';
import { getAlertFeedAvailability } from '../../services/providers/providerStatus';
import {
  DisplayProfile,
  ExperienceMode,
  QualityTier,
  useExperience,
} from '../../context/ExperienceContext';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { AnimatePresence, motion } from 'motion/react';
import { MOTION_DURATION, MOTION_EASE, MOTION_SPRING } from '../../motion';

interface FloatingBrandBarProps {
  selectedLocation: LocationRecord;
  onSelectLocation: (loc: LocationRecord) => void;
  onDetectLocation: (forceRefresh?: boolean) => Promise<any>;
  isLocating: boolean;
  onOpenLocationCenter: () => void;
  onOpenAskMausam: () => void;
  onOpenMobileMenu?: () => void;
  alerts: WeatherAlert[];
  onSwitchMode: (mode: ExperienceMode) => void;
}

export const FloatingBrandBar: React.FC<FloatingBrandBarProps> = ({
  selectedLocation,
  onSelectLocation,
  onDetectLocation,
  isLocating,
  onOpenLocationCenter,
  onOpenAskMausam,
  onOpenMobileMenu,
  alerts = [],
  onSwitchMode,
}) => {
  const {
    mode,
    surfaceTheme,
    setSurfaceTheme,
    displayProfile,
    setDisplayProfile,
    rendererMode,
    setRendererMode,
    mapProjection,
    setMapProjection,
    qualityTier,
    setQualityTier,
    reducedMotion,
    setReducedMotion,
    recenterWorld,
    flyCameraTo,
    openControlsGuide,
    setIsAlertDrawerOpen,
  } = useExperience();

  const { language, setLanguage, availableLanguages } = useLanguage();
  const { state: sachetState } = useProvider('SACHET');
  const sachetAvailability = getAlertFeedAvailability(sachetState);

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [remoteSearchResults, setRemoteSearchResults] = useState<LocationRecord[]>([]);
  const [isSearchingGlobal, setIsSearchingGlobal] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsAnchor, setSettingsAnchor] = useState<{ top: number; left: number } | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const leftZoneRef = useRef<HTMLDivElement>(null);
  const actionsZoneRef = useRef<HTMLDivElement>(null);
  const centerZoneRef = useRef<HTMLDivElement>(null);
  const rightZoneRef = useRef<HTMLDivElement>(null);
  const searchWrapperRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsPopoverRef = useRef<HTMLDivElement>(null);

  const syncSettingsAnchor = useCallback(() => {
    if (typeof window === 'undefined' || !settingsTriggerRef.current) return;
    const rect = settingsTriggerRef.current.getBoundingClientRect();
    const popoverWidth = Math.min(300, window.innerWidth - 24);
    const maxLeft = Math.max(12, window.innerWidth - popoverWidth - 12);
    const left = Math.min(Math.max(12, rect.left), maxLeft);
    const top = Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - 120));
    setSettingsAnchor((prev) =>
      prev && Math.abs(prev.top - top) < 0.5 && Math.abs(prev.left - left) < 0.5
        ? prev
        : { top, left }
    );
  }, []);

  const isLiveGpsMode =
    Boolean(selectedLocation.id?.startsWith('gps-')) ||
    Boolean(selectedLocation.id?.startsWith('live-'));

  const localSearchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) {
      return isLiveGpsMode ? [selectedLocation] : GLOBAL_MAJOR_ANCHORS.slice(0, 8);
    }
    return searchGlobalLocationsSync(q).slice(0, 8);
  }, [searchQuery, isLiveGpsMode, selectedLocation]);

  // Debounced live global OSM/Photon + Open-Meteo geocoding search
  // (countries, states, districts, cities, towns, villages, airports, hospitals, landmarks)
  useEffect(() => {
    const q = searchQuery.trim();
    if (!isSearchOpen || q.length < 2) {
      setRemoteSearchResults([]);
      setIsSearchingGlobal(false);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setIsSearchingGlobal(true);
    setSearchError(null);

    const timer = window.setTimeout(async () => {
      try {
        const merged = await searchGlobalLocationsAsync(q, controller.signal);
        if (!cancelled) {
          setRemoteSearchResults(merged.slice(0, 10));
          setSearchError(null);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setSearchError('Global place search is temporarily unavailable. Showing local matches.');
      } finally {
        if (!cancelled) setIsSearchingGlobal(false);
      }
    }, 240);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchQuery, isSearchOpen]);

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return localSearchResults;
    if (remoteSearchResults.length > 0) return remoteSearchResults;
    return localSearchResults;
  }, [searchQuery, localSearchResults, remoteSearchResults]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery, searchResults.length]);

  // Keep portaled Explore settings popover anchored cleanly via rAF-throttled passive listeners
  useEffect(() => {
    if (!isSettingsOpen || mode !== 'explore') return;
    syncSettingsAnchor();
    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncSettingsAnchor();
      });
    };
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('scroll', scheduleSync, { passive: true, capture: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, { capture: true });
    };
  }, [isSettingsOpen, mode, syncSettingsAnchor]);

  // Close popovers on outside click or Escape
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(target)) {
        setIsSearchOpen(false);
      }
      const inTrigger = settingsRef.current?.contains(target);
      const inPortal = settingsPopoverRef.current?.contains(target);
      if (!inTrigger && !inPortal) {
        setIsSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSearchOpen(false);
        setIsSettingsOpen((wasOpen) => {
          if (wasOpen) {
            window.requestAnimationFrame(() => settingsTriggerRef.current?.focus());
          }
          return false;
        });
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Clear stale search text whenever a live GPS/IP fix updates the active location
  useEffect(() => {
    const onLiveSync = () => {
      setSearchQuery('');
      setRemoteSearchResults([]);
      setHighlightedIndex(0);
      setIsSearchOpen(false);
    };
    window.addEventListener('mausam_live_location_synced', onLiveSync);
    return () => window.removeEventListener('mausam_live_location_synced', onLiveSync);
  }, []);

  // Derive truthful SACHET / Warning trigger state (strictly distinguish UNAVAILABLE vs VERIFIED ZERO)
  const alertSummary = useMemo(() => {
    const safeAlerts = Array.isArray(alerts) ? alerts : [];
    if (sachetAvailability === 'LOADING') {
      return {
        label: 'Checking Alerts…',
        tone: 'text-[var(--m-text-secondary)] border-[var(--m-border)] bg-[var(--m-surface-inset)]',
        kind: 'offline' as const,
        hasSevere: false,
      };
    }
    if (sachetAvailability === 'UNAVAILABLE') {
      return {
        label: 'Alert Feed Offline',
        tone: 'text-[var(--m-watch)] border-[var(--m-watch)]/40 bg-[var(--m-watch-soft)]',
        kind: 'offline' as const,
        hasSevere: false,
      };
    }
    const activeCount = safeAlerts.length;
    if (activeCount > 0) {
      const hasSevere = safeAlerts.some((a) =>
        ['severe', 'extreme', 'red', 'orange', 'high'].includes(String(a?.severity || '').toLowerCase())
      );
      return {
        label: `${activeCount} Alert${activeCount > 1 ? 's' : ''}`,
        tone: hasSevere
          ? 'text-[var(--m-danger)] border-[var(--m-danger)]/55 bg-[var(--m-danger-soft)] shadow-[0_0_12px_rgba(239,68,68,0.28)]'
          : 'text-[var(--m-alert)] border-[var(--m-alert)]/45 bg-[var(--m-alert-soft)]',
        kind: 'warning' as const,
        hasSevere,
      };
    }
    return {
      label: 'No Active Alerts',
      tone: 'text-[var(--m-ok)] border-[var(--m-ok)]/35 bg-[var(--m-ok-soft)]',
      kind: 'clear' as const,
      hasSevere: false,
    };
  }, [sachetAvailability, alerts]);

  const handleSelectCity = (loc: LocationRecord) => {
    onSelectLocation(loc);
    const targetZoom =
      typeof loc.recommendedZoom === 'number' && Number.isFinite(loc.recommendedZoom)
        ? loc.recommendedZoom
        : 10.2;
    flyCameraTo(loc.lat, loc.lng, 2.95, targetZoom);
    setSearchQuery('');
    setRemoteSearchResults([]);
    setHighlightedIndex(0);
    setIsSearchOpen(false);
  };

  const isExplore = mode === 'explore';
  const locationPlaceholder = formatLocationShort(selectedLocation);

  // Measure actual rendered Explore header zone bottom edges so LayerDock, WeatherHUD,
  // and map status badges anchor precisely beneath their own zone at every viewport & aspect ratio.
  useEffect(() => {
    if (typeof document === 'undefined' || !isExplore) return;
    const headerEl = headerRef.current;
    if (!headerEl) return;

    const syncZoneHeights = () => {
      const rootStyle = document.documentElement.style;
      const setIfChanged = (name: string, nextValue: string) => {
        if (rootStyle.getPropertyValue(name) !== nextValue) {
          rootStyle.setProperty(name, nextValue);
        }
      };

      const leftRect = leftZoneRef.current?.getBoundingClientRect();
      const actionsRect = actionsZoneRef.current?.getBoundingClientRect();
      const centerRect = centerZoneRef.current?.getBoundingClientRect();
      const rightRect = rightZoneRef.current?.getBoundingClientRect();

      const headerBottom = Math.max(
        48,
        Math.ceil(headerEl.getBoundingClientRect().bottom),
        actionsRect && actionsRect.height > 0 ? Math.ceil(actionsRect.bottom) : 0
      );
      setIfChanged('--explore-header-height', `${headerBottom}px`);

      if (leftRect && leftRect.height > 0) {
        setIfChanged('--explore-left-bottom', `${Math.ceil(leftRect.bottom)}px`);
      }
      if (centerRect && centerRect.height > 0) {
        setIfChanged('--explore-center-bottom', `${Math.ceil(centerRect.bottom)}px`);
      }
      if (rightRect && rightRect.height > 0) {
        setIfChanged('--explore-right-bottom', `${Math.ceil(rightRect.bottom)}px`);
      }
    };

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncZoneHeights();
      });
    };

    syncZoneHeights();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleSync) : null;
    ro?.observe(headerEl);
    if (leftZoneRef.current) ro?.observe(leftZoneRef.current);
    if (actionsZoneRef.current) ro?.observe(actionsZoneRef.current);
    if (centerZoneRef.current) ro?.observe(centerZoneRef.current);
    if (rightZoneRef.current) ro?.observe(rightZoneRef.current);
    const appRoot = headerEl.closest('.mausam-app');
    const mo =
      typeof MutationObserver !== 'undefined' && appRoot
        ? new MutationObserver(scheduleSync)
        : null;
    if (mo && appRoot) {
      mo.observe(appRoot, { childList: true });
    }
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    vv?.addEventListener('resize', scheduleSync, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
      vv?.removeEventListener('resize', scheduleSync);
    };
  }, [isExplore, mapProjection, mode, alerts.length]);

  return (
    <header
      ref={headerRef}
      data-experience={mode}
      style={{ zIndex: 'var(--z-header)' }}
      className={
        isExplore
          ? 'explore-brand-bar fixed pointer-events-none safe-area-top'
          : 'sticky top-0 w-full bg-[var(--m-surface-1)]/95 backdrop-blur-md border-b border-[var(--m-border)] safe-area-top'
      }
      role="banner"
    >
      <div
        className={
          isExplore
            ? 'explore-obs-grid w-full'
            : 'mausam-page min-h-[60px] py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2'
        }
      >
        {/* Top-Left Zone: Brand Card (+ Mobile Menu) and Action Pills Row */}
        <div
          ref={leftZoneRef}
          className={
            isExplore
              ? 'explore-zone-left pointer-events-auto flex flex-col items-start gap-1.5 min-w-0'
              : 'explore-brand-cluster pointer-events-auto flex items-center gap-2 sm:gap-2.5 min-w-0 max-w-full'
          }
        >
          <div className="flex items-center gap-2 min-w-0 max-w-full">
            {onOpenMobileMenu && (
              <button
                type="button"
                id="header-mobile-menu-button"
                onClick={onOpenMobileMenu}
                aria-label="Open navigation menu"
                className={`md:hidden ${
                  isExplore
                    ? 'spatial-hud-surface'
                    : 'bg-[var(--m-surface-2)] border border-[var(--m-border)]'
                } rounded-[11px] min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--m-text-primary)] transition-colors cursor-pointer shrink-0 m-focus-ring`}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isExplore) {
                  recenterWorld();
                } else {
                  onSwitchMode('analyze');
                  if (window.location.pathname !== '/') {
                    window.history.pushState({ tab: 'home' }, '', '/');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }
                }
              }}
              className={`${
                isExplore ? 'spatial-hud-surface rounded-[14px] px-3' : 'rounded-[7px] px-1.5 hover:bg-[var(--m-surface-2)]'
              } min-h-[40px] flex items-center gap-2.5 transition-colors cursor-pointer m-focus-ring shrink-0`}
              title={isExplore ? 'Reset Global World Map view (R)' : 'Return to MAUSAM Overview'}
            >
              <span className="w-7 h-7 rounded-full bg-[#2563EB]/20 border-[1.5px] border-[#3B82F6] flex items-center justify-center text-[#60A5FA] shrink-0">
                {isExplore ? <Globe className="w-4 h-4" /> : <Compass className="w-4 h-4" />}
              </span>
              <span className="flex flex-col text-left leading-none">
                <span
                  className="text-[13px] font-bold tracking-[0.06em] text-[var(--m-text-primary)]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  MAUSAM
                </span>
                <span className="obs-brand-sub-label text-[9.5px] font-semibold font-mono uppercase tracking-[0.08em] text-[var(--m-text-secondary)] hidden sm:block mt-0.5">
                  Atmospheric Observatory
                </span>
              </span>
            </button>
          </div>

          {!isExplore && (
          /* Quick Search + Location Anchor (inline for Analyze / Classic) */
          <div ref={searchWrapperRef} className="relative flex items-center flex-1 sm:flex-initial min-w-0">
            <div
              className={`${
                isExplore
                  ? 'spatial-hud-surface explore-search-box rounded-full px-3.5'
                  : 'bg-[var(--m-surface-2)]/75 border border-[var(--m-border)] focus-within:border-[var(--m-accent)] focus-within:bg-[var(--m-surface-1)] explore-search-box rounded-[11px] px-2.5'
              } flex items-center min-h-[44px] sm:min-h-[38px] gap-2 transition-colors`}
            >
              <Search className="w-3.5 h-3.5 text-[var(--m-text-muted)] shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setIsSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && searchResults.length > 0) {
                    e.preventDefault();
                    setIsSearchOpen(true);
                    setHighlightedIndex((prev) => (prev + 1) % searchResults.length);
                  } else if (e.key === 'ArrowUp' && searchResults.length > 0) {
                    e.preventDefault();
                    setIsSearchOpen(true);
                    setHighlightedIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
                  } else if (e.key === 'Enter' && searchResults.length > 0) {
                    e.preventDefault();
                    const picked = searchResults[highlightedIndex] || searchResults[0];
                    if (picked) handleSelectCity(picked);
                  } else if (e.key === 'Escape') {
                    setIsSearchOpen(false);
                  }
                }}
                placeholder={`${locationPlaceholder} · Search world…`}
                role="combobox"
                aria-controls="inline-search-listbox"
                aria-activedescendant={
                  isSearchOpen && searchResults[highlightedIndex]
                    ? `inline-search-option-${searchResults[highlightedIndex].id}`
                    : undefined
                }
                aria-label="Search any country, state, district, city, town, village, airport, hospital, landmark, or coordinates worldwide"
                aria-expanded={isSearchOpen}
                aria-autocomplete="list"
                className="w-full min-w-0 bg-transparent text-xs font-medium text-[var(--m-text-primary)] placeholder:text-[var(--m-text-secondary)] focus:outline-none truncate"
              />
              {searchQuery.length > 0 && !isSearchingGlobal && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setRemoteSearchResults([]);
                    setSearchError(null);
                  }}
                  aria-label="Clear search query"
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer shrink-0 m-focus-ring"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
              {isSearchingGlobal && (
                <Loader2 className="w-3.5 h-3.5 text-[var(--m-accent)] animate-spin shrink-0" />
              )}
              <CurrentLocationButton
                variant="inline"
                onLocated={(res) => {
                  setSearchQuery('');
                  setRemoteSearchResults([]);
                  setIsSearchOpen(false);
                  if (typeof res.lat === 'number' && typeof res.lng === 'number') {
                    flyCameraTo(res.lat, res.lng, 2.9, 10.5);
                  }
                }}
              />
            </div>

            <AnimatePresence>
              {isSearchOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
                  className="absolute top-12 left-0 w-[min(360px,calc(100vw-24px))] max-h-[min(70dvh,420px)] overflow-hidden spatial-hud-surface-elevated rounded-[11px] p-1.5 z-50"
                >
                  <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-[var(--m-border)]">
                    <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--m-text-muted)]">
                      {searchQuery.trim()
                        ? isSearchingGlobal
                          ? 'Searching Worldwide…'
                          : 'Global Places & Landmarks'
                        : isLiveGpsMode
                        ? 'Active Live Location'
                        : 'Global Observatory Hubs'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsSearchOpen(false);
                        onOpenLocationCenter();
                      }}
                      className="text-[11px] font-semibold text-[var(--m-accent)] hover:underline cursor-pointer min-h-[32px] px-1"
                    >
                      Directory →
                    </button>
                  </div>
                  <div
                    id="inline-search-listbox"
                    role="listbox"
                    aria-label="Search location suggestions"
                    className="max-h-72 overflow-y-auto overscroll-contain py-1 scrollbar-thin"
                  >
                    {searchError && (
                      <div role="status" className="px-3 py-1.5 text-[11px] text-[var(--m-watch)] border-b border-[var(--m-border)]">
                        {searchError}
                      </div>
                    )}
                    {searchResults.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-[var(--m-text-muted)]">
                        {isSearchingGlobal
                          ? 'Searching OpenStreetMap & global geocoder…'
                          : searchError
                          ? 'Could not reach the search provider. Try again shortly.'
                          : 'No matching place found. Try a city, village, airport, hospital, landmark, or coordinates.'}
                      </div>
                    ) : (
                      searchResults.map((loc, idx) => {
                        const isActive = idx === highlightedIndex;
                        const hierarchy = [
                          loc.district && loc.district !== loc.city ? loc.district : '',
                          loc.state && loc.state !== loc.city && loc.state !== loc.district ? loc.state : '',
                          loc.country && loc.country !== loc.city && loc.country !== loc.state ? loc.country : '',
                        ]
                          .filter(Boolean)
                          .join(' · ');

                        return (
                          <button
                            key={loc.id}
                            id={`inline-search-option-${loc.id}`}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            onMouseEnter={() => setHighlightedIndex(idx)}
                            onClick={() => handleSelectCity(loc)}
                            className={`w-full text-left px-2.5 min-h-[44px] sm:min-h-[42px] py-1.5 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer m-focus-ring ${
                              isActive ? 'bg-[var(--m-surface-2)]' : 'hover:bg-[var(--m-surface-2)]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-semibold text-[var(--m-text-primary)] truncate">
                                  {loc.city || loc.name || formatLocationShort(loc)}
                                </span>
                                {loc.category && (
                                  <span className="text-[9px] font-mono uppercase tracking-wide text-[var(--m-accent)] bg-[var(--m-accent-soft)] px-1.5 py-0.5 rounded shrink-0">
                                    {loc.category}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[var(--m-text-muted)] truncate mt-0.5">
                                {hierarchy || formatLocationTitle(loc)}
                              </div>
                            </div>
                            <span className="text-[10px] font-mono text-[var(--m-text-muted)] shrink-0 tabular-nums">
                              {Math.abs(loc.lat).toFixed(isLiveGpsMode && !searchQuery.trim() ? 5 : 1)}°{loc.lat >= 0 ? 'N' : 'S'},{' '}
                              {Math.abs(loc.lng).toFixed(isLiveGpsMode && !searchQuery.trim() ? 5 : 1)}°{loc.lng >= 0 ? 'E' : 'W'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          )}
        </div>

        {isExplore && (
          /* Explore Action Pills — independent grid-area so desktop can render 1 row (>=1440px) or slim 2nd strip (900-1439px) */
          <div
            ref={actionsZoneRef}
            className="explore-zone-actions explore-actions-cluster pointer-events-auto flex flex-wrap items-center gap-1.5 min-w-0 max-w-full"
          >
              <button
                type="button"
                onClick={recenterWorld}
                title="Reset Global World Map view (Shortcut: R)"
                aria-label="Reset Global World Map view"
                className="spatial-hud-surface rounded-full min-h-[34px] px-2.5 hidden sm:inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#F8FAFC] hover:border-[var(--m-border-strong)] transition-colors cursor-pointer m-focus-ring whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#60A5FA]" />
                <span>World</span>
              </button>

              <button
                type="button"
                onClick={() => setIsAlertDrawerOpen(true)}
                className={`explore-alert-btn rounded-full min-h-[34px] px-2.5 inline-flex items-center gap-1.5 text-[11.5px] font-semibold border transition-colors cursor-pointer m-focus-ring shrink-0 ${alertSummary.tone} ${
                  alertSummary.hasSevere ? 'motion-safe:animate-pulse' : ''
                }`}
                title="Open SACHET / IMD Hazard Alerts"
              >
                {alertSummary.kind === 'warning' ? (
                  <>
                    {alertSummary.hasSevere && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-current shrink-0 motion-safe:animate-ping"
                        aria-hidden="true"
                      />
                    )}
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  </>
                ) : alertSummary.kind === 'offline' ? (
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="tabular-nums whitespace-nowrap">
                  <span className="hidden md:inline">{alertSummary.label}</span>
                  <span className="md:hidden">
                    {alertSummary.kind === 'warning'
                      ? alertSummary.label
                      : alertSummary.kind === 'offline'
                      ? 'Offline'
                      : 'No Alerts'}
                  </span>
                </span>
              </button>

              <button
                type="button"
                id="header-ask-mausam-button"
                onClick={onOpenAskMausam}
                className="spatial-hud-surface text-[#F8FAFC] rounded-full min-h-[34px] px-2.5 inline-flex items-center gap-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer m-focus-ring shrink-0"
                title="Open Ask MAUSAM Brief"
              >
                <span className="text-[#60A5FA] whitespace-nowrap">Ask MAUSAM</span>
              </button>

              <div ref={settingsRef} className="relative shrink-0">
                <button
                  ref={settingsTriggerRef}
                  type="button"
                  onClick={() => {
                    syncSettingsAnchor();
                    setIsSettingsOpen((v) => !v);
                  }}
                  aria-expanded={isSettingsOpen}
                  aria-label="Visual quality, theme, screen display mode, 2D map fallback, and language settings"
                  title="Display & Accessibility Settings"
                  className="spatial-hud-surface rounded-full !w-[34px] !h-[34px] !min-w-[34px] !min-h-[34px] shrink-0 flex items-center justify-center text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors cursor-pointer m-focus-ring"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                </button>
                {typeof document !== 'undefined' &&
                  createPortal(
                    <AnimatePresence>
                      {isSettingsOpen && settingsAnchor && (
                        <motion.div
                          ref={settingsPopoverRef}
                          role="dialog"
                          data-popover="true"
                          aria-label="Display and Accessibility Settings"
                          initial={{ opacity: 0, y: -6, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -4, scale: 0.97 }}
                          transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
                          style={{
                            position: 'fixed',
                            top: `${settingsAnchor.top}px`,
                            left: `${settingsAnchor.left}px`,
                            zIndex: 'var(--z-popover)',
                          }}
                          className="w-[min(300px,calc(100vw-24px))] max-h-[calc(100dvh-96px)] overflow-y-auto overscroll-contain spatial-hud-surface-elevated rounded-[12px] p-3.5 flex flex-col gap-3 text-xs border border-[#60A5FA]/35 bg-[#0C1220]/96 backdrop-blur-xl shadow-2xl pointer-events-auto"
                        >
                          <div className="flex items-center justify-between border-b border-[var(--m-border)] pb-2">
                            <span className="font-semibold text-[var(--m-text-primary)]">
                              Display &amp; Accessibility
                            </span>
                        <button
                          type="button"
                          onClick={() => setIsSettingsOpen(false)}
                          aria-label="Close display settings"
                          className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer m-focus-ring"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-mono text-[var(--m-text-muted)] uppercase tracking-wider font-semibold">
                          Global Map Projection
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRendererMode('3d');
                              setMapProjection('globe');
                            }}
                            aria-pressed={rendererMode === '3d' && mapProjection === 'globe'}
                            className={`min-h-[38px] px-2 rounded-lg font-medium border flex flex-col items-center justify-center gap-0.5 cursor-pointer m-focus-ring ${
                              rendererMode === '3d' && mapProjection === 'globe'
                                ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                                : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                            }`}
                          >
                            <Globe className="w-3.5 h-3.5" />
                            <span className="text-[10px]">Globe</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRendererMode('3d');
                              setMapProjection('mercator');
                            }}
                            aria-pressed={rendererMode === '3d' && mapProjection === 'mercator'}
                            className={`min-h-[38px] px-2 rounded-lg font-medium border flex flex-col items-center justify-center gap-0.5 cursor-pointer m-focus-ring ${
                              rendererMode === '3d' && mapProjection === 'mercator'
                                ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                                : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                            }`}
                          >
                            <MapIcon className="w-3.5 h-3.5" />
                            <span className="text-[10px]">Flat Map</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRendererMode('2d')}
                            aria-pressed={rendererMode === '2d'}
                            className={`min-h-[38px] px-2 rounded-lg font-medium border flex flex-col items-center justify-center gap-0.5 cursor-pointer m-focus-ring ${
                              rendererMode === '2d'
                                ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                                : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                            }`}
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span className="text-[10px]">2D</span>
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-mono text-[var(--m-text-muted)] uppercase tracking-wider font-semibold">
                          3D Quality Tier
                        </span>
                        <div className="grid grid-cols-4 gap-1">
                          {(['auto', 'high', 'balanced', 'low'] as QualityTier[]).map((qt) => (
                            <button
                              key={qt}
                              type="button"
                              aria-pressed={qualityTier === qt}
                              onClick={() => setQualityTier(qt)}
                              className={`min-h-[32px] rounded text-[11px] capitalize font-medium border cursor-pointer m-focus-ring ${
                                qualityTier === qt
                                  ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                                  : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)]'
                              }`}
                            >
                              {qt}
                            </button>
                          ))}
                        </div>
                      </div>
                      <label className="flex items-center justify-between gap-2 cursor-pointer pt-1 min-h-[34px]">
                        <span className="text-[var(--m-text-secondary)] font-medium">Reduced Motion</span>
                        <input
                          type="checkbox"
                          checked={reducedMotion}
                          onChange={(e) => setReducedMotion(e.target.checked)}
                          className="accent-[var(--m-accent)] w-4 h-4 cursor-pointer"
                        />
                      </label>
                      <div className="flex flex-col gap-1 pt-2 border-t border-[var(--m-border)]">
                        <label
                          htmlFor="spatial-lang-select-explore"
                          className="text-[11px] font-mono text-[var(--m-text-muted)] uppercase tracking-wider font-semibold"
                        >
                          Language
                        </label>
                        <select
                          id="spatial-lang-select-explore"
                          value={language}
                          onChange={(e) => setLanguage(e.target.value as any)}
                          className="bg-[var(--m-surface-inset)] border border-[var(--m-border)] rounded-lg px-2.5 min-h-[36px] text-xs text-[var(--m-text-primary)] focus:outline-none focus:border-[var(--m-accent)]"
                        >
                          {availableLanguages.map((lang) => (
                            <option key={lang.code} value={lang.code}>
                              {lang.nativeName} ({lang.name})
                            </option>
                          ))}
                        </select>
                      </div>
                        </motion.div>
                      )}
                    </AnimatePresence>,
                    document.body
                  )}
              </div>

              <button
                type="button"
                onClick={openControlsGuide}
                title="Observatory controls & guided tours (Shortcut: ?)"
                aria-label="Open controls guide and guided tours"
                className="spatial-hud-surface rounded-full !w-[34px] !h-[34px] !min-w-[34px] !min-h-[34px] shrink-0 flex items-center justify-center text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[var(--m-border-strong)] transition-colors cursor-pointer m-focus-ring"
              >
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
        )}

        {/* Top-Center Zone (Explore): Search Bar + Globe / Flat Map Segmented Toggle */}
        {isExplore && (
          <div
            ref={centerZoneRef}
            className="explore-zone-center pointer-events-auto flex items-center gap-1.5 min-w-0"
          >
            <div ref={searchWrapperRef} className="explore-search-wrapper relative flex-1 min-w-0">
              <div className="spatial-hud-surface rounded-full px-3.5 flex items-center min-h-[38px] gap-2 transition-colors w-full">
                <Search className="w-3.5 h-3.5 text-[var(--m-text-muted)] shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setIsSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setIsSearchOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' && searchResults.length > 0) {
                      e.preventDefault();
                      setIsSearchOpen(true);
                      setHighlightedIndex((prev) => (prev + 1) % searchResults.length);
                    } else if (e.key === 'ArrowUp' && searchResults.length > 0) {
                      e.preventDefault();
                      setIsSearchOpen(true);
                      setHighlightedIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
                    } else if (e.key === 'Enter' && searchResults.length > 0) {
                      e.preventDefault();
                      const picked = searchResults[highlightedIndex] || searchResults[0];
                      if (picked) handleSelectCity(picked);
                    } else if (e.key === 'Escape') {
                      setIsSearchOpen(false);
                    }
                  }}
                  placeholder={`${locationPlaceholder} · Search world…`}
                  role="combobox"
                  aria-controls="explore-search-listbox"
                  aria-activedescendant={
                    isSearchOpen && searchResults[highlightedIndex]
                      ? `explore-search-option-${searchResults[highlightedIndex].id}`
                      : undefined
                  }
                  aria-label="Search any country, state, district, city, town, village, airport, hospital, landmark, or coordinates worldwide"
                  aria-expanded={isSearchOpen}
                  aria-autocomplete="list"
                  className="w-full min-w-0 bg-transparent text-xs font-medium text-[var(--m-text-primary)] placeholder:text-[var(--m-text-secondary)] focus:outline-none truncate"
                />
                {searchQuery.length > 0 && !isSearchingGlobal && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setRemoteSearchResults([]);
                      setSearchError(null);
                    }}
                    aria-label="Clear search query"
                    className="w-5 h-5 rounded-full flex items-center justify-center text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer shrink-0 m-focus-ring"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
                {isSearchingGlobal && (
                  <Loader2 className="w-3.5 h-3.5 text-[#60A5FA] animate-spin shrink-0" />
                )}
                <CurrentLocationButton
                  variant="inline"
                  onLocated={(res) => {
                    setSearchQuery('');
                    setRemoteSearchResults([]);
                    setIsSearchOpen(false);
                    if (typeof res.lat === 'number' && typeof res.lng === 'number') {
                      flyCameraTo(res.lat, res.lng, 2.9, 10.5);
                    }
                  }}
                />
              </div>

              <AnimatePresence>
                {isSearchOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
                    className="absolute top-11 left-1/2 -translate-x-1/2 w-[min(360px,calc(100vw-24px))] max-h-[min(65dvh,400px)] overflow-hidden spatial-hud-surface-elevated rounded-[11px] p-1.5 z-50"
                  >
                    <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-[var(--m-border)]">
                      <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--m-text-muted)]">
                        {searchQuery.trim()
                          ? isSearchingGlobal
                            ? 'Searching Worldwide…'
                            : 'Global Places & Landmarks'
                          : isLiveGpsMode
                          ? 'Active Live Location'
                          : 'Global Observatory Hubs'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsSearchOpen(false);
                          onOpenLocationCenter();
                        }}
                        className="text-[11px] font-semibold text-[#60A5FA] hover:underline cursor-pointer min-h-[30px] px-1"
                      >
                        Directory →
                      </button>
                    </div>
                    <div
                      id="explore-search-listbox"
                      role="listbox"
                      aria-label="Global location suggestions"
                      className="max-h-72 overflow-y-auto overscroll-contain py-1 scrollbar-thin"
                    >
                      {searchError && (
                        <div role="status" className="px-3 py-1.5 text-[11px] text-[var(--m-watch)] border-b border-[var(--m-border)]">
                          {searchError}
                        </div>
                      )}
                      {searchResults.length === 0 ? (
                        <div className="px-3 py-3 text-xs text-[var(--m-text-muted)]">
                          {isSearchingGlobal
                            ? 'Searching OpenStreetMap & global geocoder…'
                            : searchError
                            ? 'Could not reach the search provider. Try again shortly.'
                            : 'No matching place found. Try a city, village, airport, landmark, or coordinates.'}
                        </div>
                      ) : (
                        searchResults.map((loc, idx) => {
                          const isActive = idx === highlightedIndex;
                          const hierarchy = [
                            loc.district && loc.district !== loc.city ? loc.district : '',
                            loc.state && loc.state !== loc.city && loc.state !== loc.district ? loc.state : '',
                            loc.country && loc.country !== loc.city && loc.country !== loc.state ? loc.country : '',
                          ]
                            .filter(Boolean)
                            .join(' · ');

                          return (
                            <button
                              key={loc.id}
                              id={`explore-search-option-${loc.id}`}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              onMouseEnter={() => setHighlightedIndex(idx)}
                              onClick={() => handleSelectCity(loc)}
                              className={`w-full text-left px-2.5 min-h-[42px] py-1.5 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer m-focus-ring ${
                                isActive ? 'bg-[var(--m-surface-2)]' : 'hover:bg-[var(--m-surface-2)]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-xs font-semibold text-[var(--m-text-primary)] truncate">
                                    {loc.city || loc.name || formatLocationShort(loc)}
                                  </span>
                                  {loc.category && (
                                    <span className="text-[9px] font-mono uppercase tracking-wide text-[#93C5FD] bg-[#2563EB]/20 px-1.5 py-0.5 rounded shrink-0">
                                      {loc.category}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[var(--m-text-muted)] truncate mt-0.5">
                                  {hierarchy || formatLocationTitle(loc)}
                                </div>
                              </div>
                              <span className="text-[10px] font-mono text-[var(--m-text-muted)] shrink-0 tabular-nums">
                                {Math.abs(loc.lat).toFixed(isLiveGpsMode && !searchQuery.trim() ? 5 : 1)}°{loc.lat >= 0 ? 'N' : 'S'},{' '}
                                {Math.abs(loc.lng).toFixed(isLiveGpsMode && !searchQuery.trim() ? 5 : 1)}°{loc.lng >= 0 ? 'E' : 'W'}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Projection Toggle sits inline beside Search pill on desktop — compact header height */}
            <div
              role="group"
              aria-label="Map projection mode"
              className="explore-projection-group spatial-hud-surface rounded-full p-0.5 inline-flex items-center gap-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  setRendererMode('3d');
                  setMapProjection('globe');
                }}
                aria-pressed={rendererMode === '3d' && mapProjection === 'globe'}
                className={`min-h-[28px] px-3 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap transition-colors ${
                  rendererMode === '3d' && mapProjection === 'globe'
                    ? 'bg-[var(--mausam-accent-strong)] text-[var(--mausam-on-accent)]'
                    : 'text-[var(--mausam-text-secondary)] hover:text-[var(--mausam-text)]'
                }`}
              >
                <Globe2 className="w-3.5 h-3.5" />
                <span>Globe</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRendererMode('3d');
                  setMapProjection('mercator');
                }}
                aria-pressed={rendererMode === '3d' && mapProjection === 'mercator'}
                className={`min-h-[28px] px-3 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer m-focus-ring whitespace-nowrap transition-colors ${
                  rendererMode === '3d' && mapProjection === 'mercator'
                    ? 'bg-[var(--mausam-accent-strong)] text-[var(--mausam-on-accent)]'
                    : 'text-[var(--mausam-text-secondary)] hover:text-[var(--mausam-text)]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Flat Map</span>
              </button>
            </div>
          </div>
        )}

        {/* Top-Right Zone: Segmented Mode Switcher: Explore / Analyze / Classic */}
        <div
          ref={rightZoneRef}
          className={isExplore ? 'explore-zone-right pointer-events-auto flex justify-end' : 'pointer-events-auto flex items-center shrink-0'}
        >
        <nav
          aria-label="MAUSAM Experience Mode"
          className={`${
            isExplore
              ? 'spatial-hud-surface rounded-full'
              : 'bg-[var(--m-surface-2)] border border-[var(--m-border)] rounded-[11px]'
          } explore-mode-switcher pointer-events-auto p-1 flex items-center gap-0.5`}
        >
          {(
            [
              { id: 'explore', label: 'Explore' },
              { id: 'analyze', label: 'Analyze' },
              { id: 'classic', label: 'Classic' },
            ] as Array<{ id: ExperienceMode; label: string }>
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSwitchMode(item.id)}
                aria-pressed={active}
                className={`relative px-3.5 min-h-[36px] sm:min-h-[30px] rounded-full text-xs font-semibold transition-colors cursor-pointer m-focus-ring ${
                  active
                    ? 'text-[#F8FAFC]'
                    : 'text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-1)]/60'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mausam-mode-pill"
                    transition={MOTION_SPRING.INDICATOR}
                    aria-hidden="true"
                    className={`absolute inset-0 rounded-full z-0 ${
                      isExplore ? 'bg-[var(--mausam-accent-strong)]' : 'bg-[var(--mausam-accent)]'
                    }`}
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>
        </div>

        {/* Right Cluster (Analyze / Classic modes only): Warnings Status, Ask MAUSAM & Settings */}
        {!isExplore && (
        <div className="explore-actions-cluster pointer-events-auto flex flex-wrap items-center justify-end gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setIsAlertDrawerOpen(true)}
            className={`explore-alert-btn rounded-[11px] min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold border transition-colors cursor-pointer m-focus-ring shrink-0 ${alertSummary.tone} ${
              alertSummary.hasSevere ? 'motion-safe:animate-pulse' : ''
            }`}
            title="Open SACHET / IMD Hazard Alerts"
          >
            {alertSummary.kind === 'warning' ? (
              <>
                {alertSummary.hasSevere && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-current shrink-0 motion-safe:animate-ping"
                    aria-hidden="true"
                  />
                )}
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              </>
            ) : alertSummary.kind === 'offline' ? (
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="tabular-nums whitespace-nowrap">
              <span className="hidden sm:inline">{alertSummary.label}</span>
              <span className="sm:hidden">
                {alertSummary.kind === 'warning'
                  ? alertSummary.label
                  : alertSummary.kind === 'offline'
                  ? 'Offline'
                  : 'No Alerts'}
              </span>
            </span>
          </button>

          <button
            type="button"
            id="header-ask-mausam-button"
            onClick={onOpenAskMausam}
            className="bg-[var(--m-surface-1)] border border-[var(--m-border-strong)] text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] rounded-[11px] min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer m-focus-ring shrink-0"
            title="Open Ask MAUSAM Brief"
          >
            <span className="text-[#60A5FA] whitespace-nowrap">Ask MAUSAM</span>
          </button>

          <PWAInstallButton isExplore={false} />

          {/* Render & Accessibility Settings Popover (includes Projector / Smart TV modes) */}
          <div ref={settingsRef} className="relative shrink-0">
            <button
              ref={settingsTriggerRef}
              type="button"
              onClick={() => setIsSettingsOpen((v) => !v)}
              aria-expanded={isSettingsOpen}
              aria-label="Visual quality, theme, screen display mode, 2D map fallback, and language settings"
              className="bg-[var(--m-surface-1)] border border-[var(--m-border)] hover:border-[var(--m-border-strong)] hover:bg-[var(--m-surface-2)] rounded-[11px] min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors cursor-pointer m-focus-ring"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <AnimatePresence>
              {isSettingsOpen && (
                <motion.div
                  ref={settingsPopoverRef}
                  role="dialog"
                  data-popover="true"
                  aria-label="Display and Accessibility Settings"
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.97 }}
                  transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.ENTRANCE }}
                  className="absolute right-0 top-12 w-[min(300px,calc(100vw-16px))] max-h-[calc(100dvh-84px)] overflow-y-auto overscroll-contain spatial-hud-surface-elevated rounded-[11px] p-3.5 z-50 flex flex-col gap-3 text-xs"
                >
                  <div className="flex items-center justify-between border-b border-[var(--m-border)] pb-2">
                    <span className="font-semibold text-[var(--m-text-primary)]">
                      Display &amp; Accessibility
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsSettingsOpen(false)}
                      aria-label="Close display settings"
                      className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] cursor-pointer m-focus-ring"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Workspace Surface Theme Switcher (Observatory Dark default vs Warm Paper) */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-mono text-[var(--m-text-muted)] uppercase tracking-wider font-semibold">
                      Workspace Surface Theme
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSurfaceTheme('dark')}
                        aria-pressed={surfaceTheme === 'dark'}
                        className={`min-h-[36px] px-2.5 rounded-lg font-medium border flex items-center justify-center gap-1.5 cursor-pointer m-focus-ring ${
                          surfaceTheme === 'dark'
                            ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                            : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)]'
                        }`}
                      >
                        <Moon className="w-3.5 h-3.5" />
                        <span>Observatory Dark</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSurfaceTheme('paper')}
                        aria-pressed={surfaceTheme === 'paper'}
                        className={`min-h-[36px] px-2.5 rounded-lg font-medium border flex items-center justify-center gap-1.5 cursor-pointer m-focus-ring ${
                          surfaceTheme === 'paper'
                            ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                            : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)]'
                        }`}
                      >
                        <Sun className="w-3.5 h-3.5" />
                        <span>Warm Paper</span>
                      </button>
                    </div>
                  </div>

                  {/* Screen & Display Profile: Standard / Projector / Smart TV */}
                  <div className="flex flex-col gap-1.5 pt-2 border-t border-[var(--m-border)]">
                    <span className="text-[11px] font-mono text-[var(--m-text-muted)] uppercase tracking-wider font-semibold">
                      Screen &amp; Display Mode
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'standard', label: 'Standard', icon: Monitor },
                          { id: 'projector', label: 'Projector', icon: Presentation },
                          { id: 'tv', label: 'Smart TV', icon: Tv },
                        ] as Array<{
                          id: DisplayProfile;
                          label: string;
                          icon: React.ComponentType<{ className?: string }>;
                        }>
                      ).map(({ id, label, icon: Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setDisplayProfile(id);
                            if (id === 'projector') setIsSettingsOpen(false);
                          }}
                          aria-pressed={displayProfile === id}
                          className={`min-h-[40px] px-2 rounded-lg font-medium border flex flex-col items-center justify-center gap-0.5 cursor-pointer m-focus-ring ${
                            displayProfile === id
                              ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                              : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span className="text-[11px]">{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Global Projection & Map Renderer */}
                  <div className="flex flex-col gap-1.5 pt-2 border-t border-[var(--m-border)]">
                    <span className="text-[11px] font-mono text-[var(--m-text-muted)] uppercase tracking-wider font-semibold">
                      Global Map Projection
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRendererMode('3d');
                          setMapProjection('globe');
                        }}
                        aria-pressed={rendererMode === '3d' && mapProjection === 'globe'}
                        className={`min-h-[40px] px-2 rounded-lg font-medium border flex flex-col items-center justify-center gap-0.5 cursor-pointer m-focus-ring ${
                          rendererMode === '3d' && mapProjection === 'globe'
                            ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                            : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)]'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span className="text-[10px]">Globe</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRendererMode('3d');
                          setMapProjection('mercator');
                        }}
                        aria-pressed={rendererMode === '3d' && mapProjection === 'mercator'}
                        className={`min-h-[40px] px-2 rounded-lg font-medium border flex flex-col items-center justify-center gap-0.5 cursor-pointer m-focus-ring ${
                          rendererMode === '3d' && mapProjection === 'mercator'
                            ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                            : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)]'
                        }`}
                      >
                        <MapIcon className="w-3.5 h-3.5" />
                        <span className="text-[10px]">Flat Map</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRendererMode('2d')}
                        aria-pressed={rendererMode === '2d'}
                        className={`min-h-[40px] px-2 rounded-lg font-medium border flex flex-col items-center justify-center gap-0.5 cursor-pointer m-focus-ring ${
                          rendererMode === '2d'
                            ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                            : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)]'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span className="text-[10px]">2D Fallback</span>
                      </button>
                    </div>
                  </div>

                  {/* Render Quality */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-mono text-[var(--m-text-muted)] uppercase tracking-wider font-semibold">
                      3D Quality Tier
                    </span>
                    <div className="grid grid-cols-4 gap-1">
                      {(['auto', 'high', 'balanced', 'low'] as QualityTier[]).map((qt) => (
                        <button
                          key={qt}
                          type="button"
                          aria-pressed={qualityTier === qt}
                          onClick={() => setQualityTier(qt)}
                          className={`min-h-[36px] sm:min-h-[32px] rounded text-[11px] capitalize font-medium border cursor-pointer m-focus-ring ${
                            qualityTier === qt
                              ? 'bg-[var(--m-accent-soft)] border-[var(--m-accent)] text-[var(--m-text-primary)] font-semibold'
                              : 'bg-[var(--m-surface-2)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:border-[var(--m-border-strong)]'
                          }`}
                        >
                          {qt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Reduced Motion Toggle */}
                  <label className="flex items-center justify-between gap-2 cursor-pointer pt-1 min-h-[36px]">
                    <span className="text-[var(--m-text-secondary)] font-medium">Reduced Motion</span>
                    <input
                      type="checkbox"
                      checked={reducedMotion}
                      onChange={(e) => setReducedMotion(e.target.checked)}
                      className="accent-[var(--m-accent)] w-4 h-4 cursor-pointer"
                    />
                  </label>

                  {/* Language Switcher */}
                  <div className="flex flex-col gap-1 pt-2 border-t border-[var(--m-border)]">
                    <label
                      htmlFor="spatial-lang-select"
                      className="text-[11px] font-mono text-[var(--m-text-muted)] uppercase tracking-wider font-semibold"
                    >
                      Language
                    </label>
                    <select
                      id="spatial-lang-select"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as any)}
                      className="bg-[var(--m-surface-inset)] border border-[var(--m-border)] rounded-lg px-2.5 min-h-[40px] sm:min-h-[36px] text-xs text-[var(--m-text-primary)] focus:outline-none focus:border-[var(--m-accent)]"
                    >
                      {availableLanguages.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.nativeName} ({lang.name})
                        </option>
                      ))}
                    </select>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
        )}
      </div>
    </header>
  );
};
