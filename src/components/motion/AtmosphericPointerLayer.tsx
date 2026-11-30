// ====================================================================
// MAUSAM - AtmosphericPointerLayer
// Combines restrained CustomCursor reticle + subtle PointerTrailCanvas
// strictly for desktop fine-pointer devices.
// - Disabled on touch, mobile, tablet, projector/TV, low-capability,
//   and prefers-reduced-motion.
// - Never replaces or hides the native cursor, never blocks clicks,
//   and automatically pauses its RAF loop when idle (>1.1s), tab hidden,
//   or dragging MapLibre.
// - Zero React re-renders on pointermove (pure refs + canvas + RAF).
// ====================================================================

import React, { useEffect, useRef } from 'react';
import { useMausamMotion } from '../../motion';

interface TrailPoint {
  x: number;
  y: number;
  alpha: number;
}

export const AtmosphericPointerLayer: React.FC = () => {
  const { allowDesktopCursor, reducedMotion, isDocumentVisible, capabilityTier } = useMausamMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reticleRef = useRef<HTMLDivElement>(null);

  const enabled =
    allowDesktopCursor &&
    !reducedMotion &&
    isDocumentVisible &&
    (capabilityTier === 'high-desktop' || capabilityTier === 'standard-laptop');

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }

    const canvas = canvasRef.current;
    const reticle = reticleRef.current;
    if (!canvas || !reticle) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const points: TrailPoint[] = [];
    const maxPoints = capabilityTier === 'high-desktop' ? 14 : 9;

    let rafId = 0;
    let pointerX = -100;
    let pointerY = -100;
    let smoothX = -100;
    let smoothY = -100;
    let lastMoveAt = 0;
    let isPointerDown = false;
    let isInteractiveHover = false;

    const render = (now: number) => {
      const idleMs = now - lastMoveAt;
      smoothX += (pointerX - smoothX) * 0.24;
      smoothY += (pointerY - smoothY) * 0.24;

      const scale = isPointerDown ? 0.82 : isInteractiveHover ? 1.35 : 1;
      const reticleOpacity = idleMs > 1200 || pointerX < 0 ? 0 : isInteractiveHover ? 0.65 : 0.36;
      reticle.style.transform = `translate3d(${(smoothX - 12).toFixed(1)}px, ${(smoothY - 12).toFixed(1)}px, 0) scale(${scale})`;
      reticle.style.opacity = String(reticleOpacity);

      ctx.clearRect(0, 0, width, height);

      if (points.length > 1) {
        for (let i = points.length - 1; i >= 0; i--) {
          points[i].alpha -= 0.055;
          if (points[i].alpha <= 0) {
            points.splice(i, 1);
          }
        }

        if (points.length > 1) {
          ctx.beginPath();
          ctx.moveTo(points[0].x, points[0].y);
          for (let i = 1; i < points.length; i++) {
            const p = points[i];
            ctx.lineTo(p.x, p.y);
          }
          const grad = ctx.createLinearGradient(
            points[0].x,
            points[0].y,
            points[points.length - 1].x,
            points[points.length - 1].y
          );
          grad.addColorStop(0, 'rgba(197, 164, 109, 0)');
          grad.addColorStop(1, 'rgba(230, 185, 107, 0.28)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.25;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        }
      }

      if (idleMs > 1250 && points.length === 0) {
        rafId = 0;
        return;
      }

      rafId = window.requestAnimationFrame(render);
    };

    const kickLoop = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      const target = event.target as HTMLElement | null;
      // Do not draw trail while actively dragging a map canvas
      if (isPointerDown && target?.closest('.maplibregl-canvas-container, .leaflet-container')) {
        return;
      }

      pointerX = event.clientX;
      pointerY = event.clientY;
      lastMoveAt = performance.now();

      isInteractiveHover = Boolean(
        target?.closest('button, a, [role="button"], input, select, summary')
      );

      points.push({ x: pointerX, y: pointerY, alpha: 1 });
      if (points.length > maxPoints) {
        points.shift();
      }
      kickLoop();
    };

    const onPointerDown = () => {
      isPointerDown = true;
      lastMoveAt = performance.now();
      kickLoop();
    };

    const onPointerUp = () => {
      isPointerDown = false;
      lastMoveAt = performance.now();
      kickLoop();
    };

    const onPointerLeave = () => {
      pointerX = -100;
      pointerY = -100;
      points.length = 0;
      reticle.style.opacity = '0';
      ctx.clearRect(0, 0, width, height);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', resize);
      document.removeEventListener('mouseleave', onPointerLeave);
      if (rafId) window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [enabled, capabilityTier]);

  if (!enabled) return null;

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 z-[55] pointer-events-none"
        style={{ width: '100vw', height: '100vh' }}
      />
      <div
        ref={reticleRef}
        aria-hidden="true"
        className="fixed top-0 left-0 z-[56] pointer-events-none w-6 h-6 rounded-full border border-[#E6B96B]/60 transition-[border-color] duration-150 will-change-transform"
        style={{ opacity: 0 }}
      />
    </>
  );
};
