// ====================================================================
// MAUSAM Persistent Forecast & Radar Timeline Dock
// Synchronizes bottom scrubber across real hourly model slots
// (or Doppler radar past/nowcast frames when Radar layer is active)
// with 1x / 2x / 4x radar playback (0.5x–4x forecast), Reset, Loop ON/OFF,
// and React 19 concurrent-safe single-timer stepping.
// ====================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, Repeat } from 'lucide-react';
import type { CurrentWeather, HourlyForecastItem } from '../../types';
import type { RadarApiResponse } from '../../services/radarService';
import {
  FORECAST_MODEL_OPTIONS,
  UNINTEGRATED_FORECAST_SOURCE_OPTIONS,
  useExperience,
  type ForecastModelId,
} from '../../context/ExperienceContext';
import {
  buildTimelineSeries,
  getPlaybackIntervalMs,
  reconcileIndexOnRefresh,
  stepTimelineIndex,
  type SupportedPlaybackSpeed,
  type TimelineFrame,
  type TimelineSeriesKind,
} from '../../utils/playbackController';
import { AnimatePresence, motion } from 'motion/react';
import { MAUSAM_MOTION, MOTION_SPRING, useMausamMotion } from '../../motion';

interface ForecastTimelineProps {
  hourly: HourlyForecastItem[];
  current?: CurrentWeather | null;
  radarData?: RadarApiResponse | null;
  locationKey?: string;
}

const FORECAST_SPEED_OPTIONS: readonly SupportedPlaybackSpeed[] = [0.5, 1, 1.5, 2, 4];
const RADAR_SPEED_OPTIONS: readonly SupportedPlaybackSpeed[] = [1, 2, 4];

export const ForecastTimeline: React.FC<ForecastTimelineProps> = ({
  hourly,
  current,
  radarData,
  locationKey,
}) => {
  const {
    activeLayer,
    timelineIndex,
    setTimelineIndex,
    isTimelinePlaying,
    setIsTimelinePlaying,
    isTimelineLooping,
    setIsTimelineLooping,
    playbackSpeed,
    setPlaybackSpeed,
    forecastModel,
    setForecastModel,
    useUtcClock,
    setUseUtcClock,
  } = useExperience();
  const { reducedMotion } = useMausamMotion();
  const [isScrubbing, setIsScrubbing] = useState(false);

  const activeModelMeta =
    FORECAST_MODEL_OPTIONS.find((m) => m.id === forecastModel) || FORECAST_MODEL_OPTIONS[1];

  const series = useMemo(
    () => buildTimelineSeries(activeLayer, hourly, radarData, current, activeModelMeta.label),
    [activeLayer, hourly, radarData, current, activeModelMeta.label]
  );

  const totalSlots = series.frames.length;
  const canPlay = totalSlots > 1;
  const safeIdx = totalSlots > 0 ? Math.max(0, Math.min(timelineIndex, totalSlots - 1)) : 0;

  const prevModeRef = useRef<TimelineSeriesKind>(series.modeKey);
  const prevLocationRef = useRef<string | undefined>(locationKey);
  const prevModelRef = useRef<ForecastModelId>(forecastModel);
  const prevFramesRef = useRef<TimelineFrame[]>(series.frames);
  const timelineIndexRef = useRef<number>(safeIdx);
  const loopingRef = useRef<boolean>(isTimelineLooping);
  const totalSlotsRef = useRef<number>(totalSlots);

  timelineIndexRef.current = safeIdx;
  loopingRef.current = isTimelineLooping;
  totalSlotsRef.current = totalSlots;

  // Reset timeline index & pause cleanly on location, model, or series mode switch;
  // preserve active timestamp slot across background refreshes within the same series.
  useEffect(() => {
    const modeChanged = prevModeRef.current !== series.modeKey;
    const locationChanged = prevLocationRef.current !== locationKey;
    const modelChanged = prevModelRef.current !== forecastModel;

    if (modeChanged || locationChanged || modelChanged) {
      prevModeRef.current = series.modeKey;
      prevLocationRef.current = locationKey;
      prevModelRef.current = forecastModel;
      prevFramesRef.current = series.frames;
      setIsTimelinePlaying(false);
      setTimelineIndex(0);
      return;
    }

    if (prevFramesRef.current !== series.frames) {
      const reconciled = reconcileIndexOnRefresh(
        prevFramesRef.current,
        timelineIndexRef.current,
        series.frames
      );
      prevFramesRef.current = series.frames;
      if (reconciled !== timelineIndexRef.current) {
        setTimelineIndex(reconciled);
      }
      if (series.frames.length <= 1) {
        setIsTimelinePlaying(false);
      }
    }
  }, [series, locationKey, setIsTimelinePlaying, setTimelineIndex]);

  // Pause playback automatically when browser tab becomes hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.hidden) {
        setIsTimelinePlaying(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [setIsTimelinePlaying]);

  // Single cleanup-safe timer without React 19 state-updater side-effect mutations
  useEffect(() => {
    if (!isTimelinePlaying || !canPlay) return;

    const intervalMs = getPlaybackIntervalMs(playbackSpeed);
    const timer = setInterval(() => {
      const res = stepTimelineIndex(
        timelineIndexRef.current,
        totalSlotsRef.current,
        loopingRef.current
      );
      timelineIndexRef.current = res.nextIndex;
      setTimelineIndex(res.nextIndex);
      if (res.shouldStop) {
        setIsTimelinePlaying(false);
      }
    }, intervalMs);

    return () => clearInterval(timer);
  }, [isTimelinePlaying, canPlay, playbackSpeed, setTimelineIndex, setIsTimelinePlaying]);

  const activeFrame = series.frames[safeIdx];
  const firstFrame = series.frames[0];
  const lastFrame = series.frames[totalSlots - 1];

  const formatFrameClock = (frame?: TimelineFrame): string => {
    if (!frame) return 'Unavailable';
    if (!useUtcClock) return frame.timeLabel;
    // Use radar unix timestamp or hourly ISO time when available
    const unixSec = frame.radarFrame?.time;
    if (typeof unixSec === 'number' && Number.isFinite(unixSec) && unixSec > 0) {
      return `${new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'UTC',
      }).format(new Date(unixSec * 1000))} UTC`;
    }
    const iso = frame.hourlyItem?.time;
    if (typeof iso === 'string' && iso.trim().length > 0) {
      const parsed = Date.parse(iso);
      if (Number.isFinite(parsed)) {
        return `${new Intl.DateTimeFormat('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'UTC',
        }).format(new Date(parsed))} UTC`;
      }
    }
    return frame.timeLabel.includes('UTC') ? frame.timeLabel : `${frame.timeLabel} UTC`;
  };

  const activeLabel = activeFrame
    ? {
        time: formatFrameClock(activeFrame),
        kind: activeFrame.kind,
        detail: activeFrame.detail,
        source: series.modeKey === 'radar' ? activeFrame.source : activeModelMeta.label,
      }
    : {
        time: 'Unavailable',
        kind: 'UNAVAILABLE' as const,
        detail: 'No verified hourly or radar time series loaded',
        source: series.source,
      };

  const progressRatio = totalSlots > 1 ? safeIdx / (totalSlots - 1) : 1;
  const progressPercent = Math.round(progressRatio * 1000) / 10;
  const scrubberTransition = reducedMotion
    ? { duration: 0 }
    : isScrubbing
    ? { type: 'tween' as const, duration: 0.08, ease: 'linear' as const }
    : { type: 'spring' as const, stiffness: 360, damping: 34, mass: 0.7 };

  if (totalSlots === 0) {
    return (
      <div
        role="status"
        className="explore-forecast-timeline spatial-hud-surface rounded-[11px] px-4 py-2 text-xs text-[var(--m-text-muted)] font-mono max-w-[calc(100vw-20px)] text-center flex flex-wrap items-center justify-center gap-3"
      >
        <span>
          {activeLayer === 'radar'
            ? 'Radar timeline unavailable — no verified radar frames loaded (forecast hours are never substituted as radar).'
            : `Timeline unavailable — awaiting verified hourly series for ${activeModelMeta.label}.`}
        </span>
        <select
          value={forecastModel}
          onChange={(e) => setForecastModel(e.target.value as ForecastModelId)}
          aria-label="External forecast source"
          title={`${activeModelMeta.label} — ${activeModelMeta.description}`}
          className="min-h-[24px] max-w-[210px] px-1.5 rounded-md bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] text-[10px] font-mono font-medium text-[var(--mausam-text)] cursor-pointer m-focus-ring"
        >
          <optgroup label="Integrated Sources">
            {FORECAST_MODEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} title={opt.description}>
                {opt.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Not Integrated (Direct GRIB2)">
            {UNINTEGRATED_FORECAST_SOURCE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} disabled title={opt.description}>
                {opt.label}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
    );
  }

  return (
    <section
      aria-label="Atmospheric Time Progression"
      style={{ zIndex: 'var(--z-timeline)' }}
      className="explore-forecast-timeline pointer-events-auto safe-area-bottom"
    >
      <div className="spatial-hud-surface rounded-[14px] px-3 py-1.5 flex flex-col gap-1">
        {/* Row 1: Transport + Speed (left) & Provenance + Active Telemetry (right) */}
        <div className="flex items-center justify-between gap-x-3 gap-y-1.5 flex-wrap sm:flex-nowrap min-w-0">
          {/* Playback Transport & Speed Switcher */}
          <div className="flex items-center gap-1 flex-wrap sm:flex-nowrap min-w-0 sm:shrink-0">
            <button
              type="button"
              onClick={() => {
                setIsTimelinePlaying(false);
                setTimelineIndex(0);
              }}
              disabled={safeIdx === 0 && !isTimelinePlaying}
              title="Reset to first frame"
              aria-label="Reset to first frame"
              className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-md text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer m-focus-ring"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setIsTimelinePlaying(false);
                setTimelineIndex((p) => (p > 0 ? p - 1 : totalSlots - 1));
              }}
              disabled={!canPlay}
              aria-label="Previous time step"
              className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-md text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer m-focus-ring"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <motion.button
              type="button"
              whileTap={reducedMotion || !canPlay ? undefined : { scale: 0.94 }}
              transition={MOTION_SPRING.TACTILE}
              onClick={() => {
                if (!canPlay) return;
                if (!isTimelinePlaying && safeIdx >= totalSlots - 1 && !isTimelineLooping) {
                  timelineIndexRef.current = 0;
                  setTimelineIndex(0);
                }
                setIsTimelinePlaying((v) => !v);
              }}
              disabled={!canPlay}
              aria-label={
                isTimelinePlaying ? 'Pause atmospheric playback' : 'Play atmospheric playback'
              }
              className={`ms-kinetic-trigger w-9 h-8 sm:w-8 sm:h-7 rounded-md flex items-center justify-center hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer m-focus-ring ${
                isTimelinePlaying
                  ? 'bg-[var(--mausam-warning)] text-[#070b14]'
                  : 'bg-[var(--mausam-accent-strong)] hover:bg-[var(--mausam-accent-hover)] text-[var(--mausam-on-accent)]'
              }`}
            >
              {isTimelinePlaying ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5 ml-0.5" />
              )}
            </motion.button>

            <button
              type="button"
              onClick={() => {
                setIsTimelinePlaying(false);
                setTimelineIndex((p) => (p + 1) % totalSlots);
              }}
              disabled={!canPlay}
              aria-label="Next time step"
              className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-md text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer m-focus-ring"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            {/* Loop ON/OFF Toggle */}
            <button
              type="button"
              onClick={() => setIsTimelineLooping((v) => !v)}
              aria-pressed={isTimelineLooping}
              title={isTimelineLooping ? 'Loop playback: ON' : 'Loop playback: OFF'}
              aria-label={isTimelineLooping ? 'Disable loop playback' : 'Enable loop playback'}
              className={`w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-md border transition-colors cursor-pointer m-focus-ring ${
                isTimelineLooping
                  ? 'bg-[var(--m-accent-soft)] text-[var(--m-accent)] border-[var(--m-accent)]/35'
                  : 'bg-transparent text-[var(--m-text-muted)] border-transparent hover:text-[var(--m-text-primary)] hover:bg-[var(--m-surface-2)]'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>

            <span aria-hidden="true" className="h-4 w-px bg-[var(--m-border)] mx-1 shrink-0" />

            {/* Playback Speed Switcher (1x / 2x / 4x for radar; 0.5x–4x for forecast) */}
            <div
              role="group"
              aria-label="Playback speed"
              className="flex items-center bg-[var(--m-surface-inset)] border border-[var(--m-border)] rounded-md p-0.5 gap-0.5"
            >
              {(series.modeKey === 'radar' ? RADAR_SPEED_OPTIONS : FORECAST_SPEED_OPTIONS).map((spd) => {
                const isSelected = playbackSpeed === spd;
                return (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackSpeed(spd)}
                    aria-pressed={isSelected}
                    className={`relative px-1.5 min-h-[24px] sm:min-h-[22px] rounded-[4px] text-[10px] font-mono font-semibold tabular-nums cursor-pointer transition-colors whitespace-nowrap z-0 m-focus-ring ${
                      isSelected
                        ? 'text-[var(--m-on-accent)]'
                        : 'text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)]'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId={reducedMotion ? undefined : 'mausam-timeline-speed-pill'}
                        transition={MOTION_SPRING.INDICATOR}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-[4px] bg-[var(--mausam-accent-strong)] -z-10"
                      />
                    )}
                    {spd}×
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Timestamp & Meteorological Provenance */}
          <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
            <span
              className={`px-1.5 py-0.5 rounded-[5px] text-[9px] font-mono font-semibold tracking-[0.05em] shrink-0 border whitespace-nowrap ${
                activeLabel.kind === 'OBSERVED'
                  ? 'bg-[var(--mausam-accent-soft)] text-[var(--mausam-accent)] border-[var(--mausam-border-active)]'
                  : activeLabel.kind === 'NOWCAST'
                  ? 'bg-[var(--mausam-warning-soft)] text-[var(--mausam-warning)] border-[var(--mausam-warning)]/40'
                  : activeLabel.kind === 'UNAVAILABLE'
                  ? 'bg-[var(--mausam-surface-inset)] text-[var(--mausam-text-muted)] border-[var(--mausam-border)]'
                  : 'bg-[var(--mausam-accent-soft)] text-[var(--mausam-accent)] border-[var(--mausam-border-active)]'
              }`}
            >
              {activeLabel.kind}
            </span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={`ts-${safeIdx}-${activeLabel.time}`}
                initial={reducedMotion ? { opacity: 1 } : { opacity: 0.35, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 1 } : { opacity: 0.35, y: -2 }}
                transition={{ duration: reducedMotion ? 0 : MAUSAM_MOTION.duration.instant, ease: MAUSAM_MOTION.ease.out }}
                className="font-mono font-semibold text-[var(--m-text-primary)] tabular-nums shrink-0 whitespace-nowrap"
              >
                {activeLabel.time}
              </motion.span>
            </AnimatePresence>
            <span className="font-mono text-[var(--m-text-secondary)] truncate min-w-0 hidden lg:inline tabular-nums">
              · {activeLabel.detail}
            </span>
          </div>
        </div>

        {/* Row 2: Aligned Start/End Anchors, Custom Scrubber Track, Model Switcher & UTC Toggle */}
        <div className="flex items-center gap-x-2 gap-y-1 flex-wrap sm:flex-nowrap min-w-0">
          {totalSlots > 1 && firstFrame && (
            <span className="text-[10px] font-mono font-semibold tabular-nums text-[var(--mausam-accent)] shrink-0 whitespace-nowrap">
              {formatFrameClock(firstFrame)}
            </span>
          )}

          <div
            className="explore-timeline-scrubber flex-1 min-w-0"
            data-scrubbing={isScrubbing ? 'true' : 'false'}
            data-disabled={!canPlay ? 'true' : 'false'}
          >
            <div className="explore-timeline-scrubber-track" aria-hidden="true">
              <motion.div
                className="explore-timeline-scrubber-fill"
                initial={false}
                animate={{ scaleX: progressRatio }}
                transition={scrubberTransition}
              />
            </div>
            <motion.div
              aria-hidden="true"
              className="explore-timeline-scrubber-thumb"
              initial={false}
              animate={{ left: `${progressPercent}%` }}
              transition={scrubberTransition}
            />
            <input
              type="range"
              min={0}
              max={Math.max(0, totalSlots - 1)}
              value={safeIdx}
              disabled={!canPlay}
              data-timeline-scrubber="true"
              onPointerDown={() => setIsScrubbing(true)}
              onPointerUp={() => setIsScrubbing(false)}
              onPointerCancel={() => setIsScrubbing(false)}
              onBlur={() => setIsScrubbing(false)}
              onChange={(e) => {
                setIsTimelinePlaying(false);
                setTimelineIndex(Number(e.target.value));
              }}
              aria-label="Scrub atmospheric timeline"
              aria-valuetext={`${activeLabel.time} (${activeLabel.kind})`}
              style={{ '--slider-progress': `${progressPercent}%` } as React.CSSProperties}
              className="explore-timeline-slider w-full cursor-pointer disabled:opacity-50 m-focus-ring"
            />
          </div>

          {totalSlots > 1 && lastFrame && (
            <span className="text-[10px] font-mono tabular-nums text-[var(--m-text-muted)] shrink-0 whitespace-nowrap hidden sm:inline">
              {formatFrameClock(lastFrame)}
            </span>
          )}

          <span
            aria-hidden="true"
            className="h-3.5 w-px bg-[var(--m-border)] shrink-0"
          />

          <select
            value={forecastModel}
            onChange={(e) => setForecastModel(e.target.value as ForecastModelId)}
            aria-label="External forecast source"
            title={`${activeModelMeta.label} — ${activeModelMeta.description}`}
            className="min-h-[24px] max-w-[185px] sm:max-w-[215px] px-1.5 rounded-md bg-[var(--mausam-surface-inset)] border border-[var(--mausam-border)] text-[10px] font-mono font-medium text-[var(--mausam-text)] hover:border-[var(--mausam-border-active)] focus:outline-none focus:border-[var(--mausam-accent)] cursor-pointer shrink-0 m-focus-ring"
          >
            <optgroup label="Integrated Sources">
              {FORECAST_MODEL_OPTIONS.map((opt) => (
                <option
                  key={opt.id}
                  value={opt.id}
                  title={opt.description}
                  className="bg-[var(--mausam-surface-1)] text-[var(--mausam-text)]"
                >
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Not Integrated (Direct GRIB2)">
              {UNINTEGRATED_FORECAST_SOURCE_OPTIONS.map((opt) => (
                <option
                  key={opt.id}
                  value={opt.id}
                  disabled
                  title={opt.description}
                  className="bg-[var(--mausam-surface-1)] text-[var(--mausam-text-muted)]"
                >
                  {opt.label}
                </option>
              ))}
            </optgroup>
          </select>

          <button
            type="button"
            onClick={() => setUseUtcClock((prev) => !prev)}
            aria-pressed={useUtcClock}
            title={useUtcClock ? 'Showing UTC time — click for local time' : 'Showing local time — click for UTC'}
            className={`min-h-[24px] px-1.5 rounded-md border text-[9.5px] font-mono font-semibold tracking-wider shrink-0 cursor-pointer transition-colors m-focus-ring ${
              useUtcClock
                ? 'bg-[var(--mausam-accent-soft)] text-[var(--mausam-accent)] border-[var(--mausam-border-active)]'
                : 'bg-[var(--mausam-surface-inset)] text-[var(--mausam-text-secondary)] border-[var(--mausam-border)] hover:text-[var(--mausam-text)]'
            }`}
          >
            {useUtcClock ? 'UTC' : 'LOC'}
          </button>

          <div className="hidden sm:flex items-center gap-1 text-[10px] font-mono text-[var(--m-text-muted)] tabular-nums shrink-0 whitespace-nowrap">
            <span>
              {safeIdx + 1}/{totalSlots}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
