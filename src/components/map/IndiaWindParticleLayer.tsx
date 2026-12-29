import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchGlobalAtmosphericField,
  type GlobalAtmosphericField,
} from '../../services/globalWindService';
import type { StateWeatherData } from './IndiaWeatherMap';
import {
  INDIA_SVG_BOUNDS,
  buildStateWindSamples,
  computeSvgContentRect,
  createWindParticle,
  getWindParticleColor,
  sampleIndiaWindVector,
  stepWindParticle,
  type IndiaWindFieldSource,
  type WindParticle,
} from './indiaWindField';

export interface IndiaWindLayerStatus {
  source: IndiaWindFieldSource;
  reducedMotion: boolean;
  fetchedAt: string | null;
  peakSpeedKmh: number | null;
}

interface IndiaWindParticleLayerProps {
  enabled: boolean;
  paused?: boolean;
  stateData?: StateWeatherData[];
  svgRef: React.RefObject<SVGSVGElement | null>;
  onStatusChange?: (status: IndiaWindLayerStatus) => void;
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  if (document.documentElement.dataset.reducedMotion === 'true') return true;
  if (document.documentElement.classList.contains('is-reduced-motion')) return true;
  return false;
}

function drawStaticVectorArrows(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sampler: (x: number, y: number) => { u: number; v: number; speedKmh: number } | null
): number | null {
  ctx.clearRect(0, 0, width, height);
  const cols = 10;
  const rows = 12;
  const scaleX = width / INDIA_SVG_BOUNDS.width;
  const scaleY = height / INDIA_SVG_BOUNDS.height;
  let peak: number | null = null;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const svgX = ((col + 0.5) / cols) * INDIA_SVG_BOUNDS.width;
      const svgY = ((row + 0.5) / rows) * INDIA_SVG_BOUNDS.height;
      const vec = sampler(svgX, svgY);
      if (!vec || vec.speedKmh < 0.2) continue;

      peak = peak === null ? vec.speedKmh : Math.max(peak, vec.speedKmh);
      const mag = Math.hypot(vec.u, vec.v) || 1;
      const dirX = vec.u / mag;
      const dirY = -vec.v / mag;
      const len = Math.min(20, Math.max(9, 8 + vec.speedKmh * 0.24));

      const cx = svgX * scaleX;
      const cy = svgY * scaleY;
      const x1 = cx - (dirX * len) / 2;
      const y1 = cy - (dirY * len) / 2;
      const x2 = cx + (dirX * len) / 2;
      const y2 = cy + (dirY * len) / 2;

      const color = getWindParticleColor(vec.speedKmh);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      const headLen = 4.2;
      const angle = Math.atan2(dirY, dirX);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  return peak;
}

export const IndiaWindParticleLayer: React.FC<IndiaWindParticleLayerProps> = ({
  enabled,
  paused = false,
  stateData = [],
  svgRef,
  onStatusChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<WindParticle[]>([]);
  const [globalField, setGlobalField] = useState<GlobalAtmosphericField | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => detectReducedMotion());
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number }>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  });

  const stateSamples = useMemo(() => buildStateWindSamples(stateData), [stateData]);

  // Listen for OS / in-app reduced-motion preference changes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(detectReducedMotion());
    sync();
    media?.addEventListener?.('change', sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-reduced-motion', 'class'],
    });
    return () => {
      media?.removeEventListener?.('change', sync);
      observer.disconnect();
    };
  }, []);

  // Fetch real Open-Meteo 10m U/V field only when wind layer is enabled
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let active = true;
    setIsFetching(true);

    fetchGlobalAtmosphericField(false, controller.signal)
      .then((field) => {
        if (!active) return;
        setGlobalField(field);
      })
      .catch(() => {
        if (!active) return;
        setGlobalField(null);
      })
      .finally(() => {
        if (active) setIsFetching(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [enabled]);

  // Measure the rendered India SVG box so canvas aligns precisely with viewBox="0 0 612 696"
  useEffect(() => {
    if (!enabled) return;
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const measure = () => {
      const parent = svgEl.parentElement;
      if (!parent) return;
      const parentW = parent.clientWidth;
      const parentH = svgEl.clientHeight || parent.clientHeight;
      const next = computeSvgContentRect(parentW, parentH);
      setRect((prev) =>
        Math.abs(prev.left - next.left) < 0.5 &&
        Math.abs(prev.top - next.top) < 0.5 &&
        Math.abs(prev.width - next.width) < 0.5 &&
        Math.abs(prev.height - next.height) < 0.5
          ? prev
          : next
      );
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(svgEl);
    if (svgEl.parentElement) ro.observe(svgEl.parentElement);
    return () => ro.disconnect();
  }, [enabled, svgRef]);

  const source: IndiaWindFieldSource = useMemo(() => {
    if (globalField?.status === 'LIVE' && globalField.samples.length > 0) return 'open-meteo';
    if (stateSamples.length > 0) return 'state-idw';
    if (isFetching) return 'loading';
    return 'unavailable';
  }, [globalField, stateSamples.length, isFetching]);

  const peakSpeedKmh = useMemo(() => {
    if (source === 'unavailable' || source === 'loading') return null;
    let max = 0;
    let found = false;
    for (let r = 0; r < 6; r += 1) {
      for (let c = 0; c < 6; c += 1) {
        const sample = sampleIndiaWindVector(
          ((c + 0.5) / 6) * INDIA_SVG_BOUNDS.width,
          ((r + 0.5) / 6) * INDIA_SVG_BOUNDS.height,
          globalField,
          stateSamples
        );
        if (sample && Number.isFinite(sample.speedKmh)) {
          max = found ? Math.max(max, sample.speedKmh) : sample.speedKmh;
          found = true;
        }
      }
    }
    return found ? Math.round(max) : null;
  }, [source, globalField, stateSamples]);

  useEffect(() => {
    if (!onStatusChange) return;
    onStatusChange({
      source,
      reducedMotion,
      fetchedAt: source === 'open-meteo' ? globalField?.fetchedAt || null : null,
      peakSpeedKmh,
    });
  }, [onStatusChange, source, reducedMotion, globalField?.fetchedAt, peakSpeedKmh]);

  // Animation loop or static reduced-motion vector field
  useEffect(() => {
    if (!enabled || rect.width <= 0 || rect.height <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxWidth = Math.max(1, Math.round(rect.width * dpr));
    const pxHeight = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== pxWidth || canvas.height !== pxHeight) {
      canvas.width = pxWidth;
      canvas.height = pxHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (source === 'unavailable' || source === 'loading') {
      ctx.clearRect(0, 0, rect.width, rect.height);
      return;
    }

    const sampler = (x: number, y: number) =>
      sampleIndiaWindVector(x, y, globalField, stateSamples);

    if (reducedMotion || paused) {
      drawStaticVectorArrows(ctx, rect.width, rect.height, sampler);
      return;
    }

    const area = rect.width * rect.height;
    const targetCount = area < 95_000 ? 180 : area < 190_000 ? 280 : 380;
    if (particlesRef.current.length !== targetCount) {
      particlesRef.current = Array.from({ length: targetCount }, () =>
        createWindParticle(INDIA_SVG_BOUNDS.width, INDIA_SVG_BOUNDS.height)
      );
    }

    const scaleX = rect.width / INDIA_SVG_BOUNDS.width;
    const scaleY = rect.height / INDIA_SVG_BOUNDS.height;
    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      if (document.visibilityState === 'hidden') {
        rafId = 0;
        return;
      }

      const dt = (now - lastTime) / 1000;
      lastTime = now;

      // Softly fade existing trails while preserving transparent background over India SVG
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.fillRect(0, 0, rect.width, rect.height);
      ctx.restore();

      ctx.lineCap = 'round';
      ctx.lineWidth = 1.45;

      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const step = stepWindParticle(p, dt, INDIA_SVG_BOUNDS, sampler);
        if (step.respawned || !step.vector) continue;

        const lifeRatio = p.age / Math.max(1, p.maxAge);
        const alpha = lifeRatio < 0.15 ? lifeRatio / 0.15 : lifeRatio > 0.85 ? (1 - lifeRatio) / 0.15 : 1;

        ctx.strokeStyle = getWindParticleColor(step.vector.speedKmh);
        ctx.globalAlpha = Math.max(0.15, Math.min(0.92, alpha * 0.9));
        ctx.beginPath();
        ctx.moveTo(step.prevX * scaleX, step.prevY * scaleY);
        ctx.lineTo(p.x * scaleX, p.y * scaleY);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      rafId = window.requestAnimationFrame(frame);
    };

    const startLoop = () => {
      if (rafId || document.visibilityState === 'hidden') return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(frame);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        startLoop();
      }
    };

    ctx.clearRect(0, 0, rect.width, rect.height);
    startLoop();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, paused, reducedMotion, rect.width, rect.height, source, globalField, stateSamples]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      id="india-wind-particle-canvas"
      data-wind-source={source}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      aria-hidden="true"
      className="pointer-events-none absolute z-10"
      style={{
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      }}
    />
  );
};
