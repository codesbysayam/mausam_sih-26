import React, { useCallback, useEffect, useRef } from 'react';

interface KineticCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tiltStrength?: number;
  delayMs?: number;
}

export const KineticCard: React.FC<KineticCardProps> = ({
  tiltStrength = 2.5,
  delayMs = 0,
  className = '',
  style,
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const prefersReducedMotionRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotionRef.current = mq.matches;
    const onChange = (event: MediaQueryListEvent) => {
      prefersReducedMotionRef.current = event.matches;
      if (event.matches && cardRef.current) {
        cardRef.current.style.transform = '';
      }
    };
    mq.addEventListener?.('change', onChange);
    return () => {
      mq.removeEventListener?.('change', onChange);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = cardRef.current;
      if (
        el &&
        !prefersReducedMotionRef.current &&
        e.pointerType === 'mouse' &&
        tiltStrength > 0
      ) {
        const clientX = e.clientX;
        const clientY = e.clientY;
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const nx = (clientX - rect.left) / rect.width - 0.5;
          const ny = (clientY - rect.top) / rect.height - 0.5;
          const rotY = nx * tiltStrength * 2;
          const rotX = -ny * tiltStrength * 2;
          el.style.transform = `perspective(900px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(
            2
          )}deg) translate3d(0, -2px, 0)`;
        });
      }
      onPointerMove?.(e);
    },
    [tiltStrength, onPointerMove]
  );

  const handlePointerLeave = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const el = cardRef.current;
      if (el) {
        el.style.transform = '';
      }
      onPointerLeave?.(e);
    },
    [onPointerLeave]
  );

  return (
    <div
      ref={cardRef}
      className={`mo-surface mo-animate-in ${className}`.trim()}
      style={{
        animationDelay: `${delayMs}ms`,
        transformStyle: 'preserve-3d',
        ...style,
      }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      {...rest}
    >
      {children}
    </div>
  );
};

export default KineticCard;
