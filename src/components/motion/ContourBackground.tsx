// ====================================================================
// MAUSAM - ContourBackground
// Animated SVG meteorological isobaric / topographic contour lines
// inspired by portfolio ContourBackground, tuned to MAUSAM's dark
// charcoal & muted gold palette (#C5A46D / #E6B96B).
// - Visibility-aware via IntersectionObserver + document.hidden.
// - Subtle pointer parallax on desktop fine-pointer only.
// - Static calm contours on mobile, low-capability, or reduced-motion.
// ====================================================================

import React, { useEffect, useRef, useState } from 'react';
import { useMausamMotion } from '../../motion';

interface ContourBackgroundProps {
  variant?: 'hero' | 'section' | 'footer';
  className?: string;
}

export const ContourBackground: React.FC<ContourBackgroundProps> = ({
  variant = 'section',
  className = '',
}) => {
  const { shouldAnimateAmbient, allowParallax, reducedMotion, ambientIntensity } = useMausamMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [isInView, setIsInView] = useState(true);

  // Pause animation whenever offscreen
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        setIsInView(Boolean(entries[0]?.isIntersecting));
      },
      { rootMargin: '80px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Subtle pointer-reactive parallax via RAF + ref (zero React state updates)
  useEffect(() => {
    if (!shouldAnimateAmbient || !allowParallax || !isInView || reducedMotion) return;
    const el = containerRef.current;
    const svg = svgRef.current;
    if (!el || !svg) return;

    let rafId = 0;
    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;

    const tick = () => {
      curX += (targetX - curX) * 0.08;
      curY += (targetY - curY) * 0.08;
      svg.style.transform = `translate3d(${curX.toFixed(2)}px, ${curY.toFixed(2)}px, 0)`;
      if (Math.abs(targetX - curX) > 0.05 || Math.abs(targetY - curY) > 0.05) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const relX = (event.clientX - rect.left) / rect.width - 0.5;
      const relY = (event.clientY - rect.top) / rect.height - 0.5;
      targetX = Math.max(-10, Math.min(10, relX * 14));
      targetY = Math.max(-8, Math.min(8, relY * 10));
      if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    el.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      el.removeEventListener('pointermove', onPointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
      svg.style.transform = '';
    };
  }, [shouldAnimateAmbient, allowParallax, isInView, reducedMotion]);

  const strokeOpacity =
    variant === 'hero'
      ? ambientIntensity === 'full'
        ? 0.22
        : 0.14
      : variant === 'footer'
      ? 0.14
      : 0.12;

  const isAnimated = shouldAnimateAmbient && isInView && !reducedMotion;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] z-0 ${className}`}
    >
      <svg
        ref={svgRef}
        viewBox="0 0 1200 420"
        preserveAspectRatio="xMidYMid slice"
        className="w-[106%] h-[106%] -ml-[3%] -mt-[3%] will-change-transform"
        style={{ opacity: strokeOpacity }}
      >
        <defs>
          <linearGradient id={`mausam-contour-${variant}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#C5A46D" stopOpacity="0.1" />
            <stop offset="45%" stopColor="#E6B96B" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#C5A46D" stopOpacity="0.12" />
          </linearGradient>
        </defs>
        <g
          fill="none"
          stroke={`url(#mausam-contour-${variant})`}
          strokeWidth="1"
          className={isAnimated ? 'mausam-contour-drift' : ''}
        >
          <path d="M-40 310 C 180 250, 340 360, 580 280 C 820 200, 980 290, 1240 220" />
          <path d="M-40 265 C 210 195, 390 310, 620 230 C 850 150, 1010 240, 1240 165" strokeDasharray="4 6" />
          <path d="M-40 215 C 230 140, 420 255, 650 175 C 880 95, 1030 185, 1240 115" />
          <path d="M-40 165 C 245 95, 445 205, 680 125 C 905 50, 1055 135, 1240 70" strokeOpacity="0.7" />
          <path d="M-40 355 C 190 305, 360 405, 600 330 C 840 255, 995 340, 1240 275" strokeOpacity="0.6" />
        </g>
      </svg>
    </div>
  );
};
