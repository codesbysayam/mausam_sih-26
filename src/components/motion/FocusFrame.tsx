// ====================================================================
// MAUSAM - FocusFrame & StackingNarrativeSection
// Inspired by portfolio FocusFrame & StackingCards:
// - FocusFrame: directional hover emphasis + subtle muted-gold rim
//   tracking on desktop fine-pointer, tactile press feedback, zero
//   perspective tilt distortion, full keyboard focus accessibility.
// - StackingNarrativeSection: scoped GSAP ScrollTrigger staggered
//   section choreography on wide desktop (>=1024px) with automatic
//   standard vertical flow on mobile/tablet/reduced-motion.
// ====================================================================

import React, { useRef } from 'react';
import { motion } from 'motion/react';
import { gsap, MOTION_SPRING, useMausamGsap, useMausamMotion } from '../../motion';

interface FocusFrameProps {
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
}

export const FocusFrame: React.FC<FocusFrameProps> = ({
  children,
  className = '',
  interactive = true,
}) => {
  const { reducedMotion, allowHoverLift } = useMausamMotion();
  const spotlightRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!allowHoverLift || reducedMotion || event.pointerType !== 'mouse') return;
    const spot = spotlightRef.current;
    if (!spot) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    spot.style.opacity = '1';
    spot.style.background = `radial-gradient(240px circle at ${x.toFixed(0)}px ${y.toFixed(0)}px, rgba(230, 185, 107, 0.11), transparent 72%)`;
  };

  const handlePointerLeave = () => {
    const spot = spotlightRef.current;
    if (spot) {
      spot.style.opacity = '0';
    }
  };

  if (reducedMotion || !interactive) {
    return <div className={`relative ${className}`}>{children}</div>;
  }

  return (
    <motion.div
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      whileHover={allowHoverLift ? { y: -2 } : undefined}
      whileTap={{ scale: 0.992 }}
      transition={MOTION_SPRING.TACTILE}
      className={`relative overflow-hidden ${className}`}
    >
      <div
        ref={spotlightRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200 z-0"
        style={{ opacity: 0 }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
};

interface StackingNarrativeSectionProps {
  children: React.ReactNode;
  className?: string;
  id?: string;
}

/**
 * Editorial scroll choreography container using scoped GSAP ScrollTrigger.
 * Animates `[data-narrative-card]` children progressively as the section enters
 * on wide desktop, and stays completely static in normal flow on mobile/tablet
 * or when reduced motion is enabled.
 */
export const StackingNarrativeSection: React.FC<StackingNarrativeSectionProps> = ({
  children,
  className = '',
  id,
}) => {
  const { allowGsapStorytelling, reducedMotion } = useMausamMotion();

  const rootRef = useMausamGsap<HTMLDivElement>(
    (root) => {
      const cards = root.querySelectorAll<HTMLElement>('[data-narrative-card]');
      if (cards.length === 0) return;

      gsap.fromTo(
        cards,
        { opacity: 0, y: 22 },
        {
          opacity: 1,
          y: 0,
          duration: 0.62,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform',
          scrollTrigger: {
            trigger: root,
            start: 'top 84%',
            once: true,
          },
        }
      );
    },
    [],
    { enabled: allowGsapStorytelling && !reducedMotion }
  );

  return (
    <div ref={rootRef} id={id} className={className}>
      {children}
    </div>
  );
};
