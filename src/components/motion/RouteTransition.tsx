// ====================================================================
// MAUSAM - RouteTransition
// Inspired by portfolio RouteTransition: crisp opacity transition,
// champagne-gold accent-line sweep across top viewport edge, and
// coalesced ScrollTrigger refresh.
// CRITICAL: When preserveSpatialCanvas is true (Explore/MapLibre),
// zero CSS transform is applied so MapLibre WebGL camera & controls
// are never disturbed.
// ====================================================================

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MAUSAM_MOTION, refreshMausamScrollTriggers, useMausamMotion } from '../../motion';

interface RouteTransitionProps {
  routeKey: string;
  children: React.ReactNode;
  className?: string;
  /** Keep container completely free of CSS transforms for MapLibre/Leaflet full-screen stages */
  preserveSpatialCanvas?: boolean;
  /** Trigger top-edge champagne-gold accent sweep when routeKey changes */
  showAccentSweep?: boolean;
}

export const RouteTransition: React.FC<RouteTransitionProps> = ({
  routeKey,
  children,
  className = '',
  preserveSpatialCanvas = false,
  showAccentSweep = true,
}) => {
  const { reducedMotion, durationScale } = useMausamMotion();
  const [sweepId, setSweepId] = useState(0);

  useEffect(() => {
    refreshMausamScrollTriggers(160);
    if (!reducedMotion && showAccentSweep) {
      setSweepId((prev) => prev + 1);
    }
  }, [routeKey, reducedMotion, showAccentSweep]);

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  const duration = MAUSAM_MOTION.duration.normal * Math.max(0.55, durationScale || 1);

  return (
    <>
      {/* Non-blocking champagne-gold route accent sweep */}
      <AnimatePresence>
        {showAccentSweep && sweepId > 0 && (
          <motion.div
            key={`sweep-${routeKey}-${sweepId}`}
            aria-hidden="true"
            initial={{ scaleX: 0, opacity: 0.9 }}
            animate={{ scaleX: 1, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{
              scaleX: { duration: 0.42, ease: MAUSAM_MOTION.ease.cinematic },
              opacity: { duration: 0.34, delay: 0.24, ease: MAUSAM_MOTION.ease.out },
            }}
            style={{ transformOrigin: '0% 50%' }}
            className="fixed top-0 left-0 right-0 h-[2px] z-[70] pointer-events-none bg-gradient-to-r from-[#C5A46D] via-[#E6B96B] to-transparent"
          />
        )}
      </AnimatePresence>

      <motion.div
        initial={preserveSpatialCanvas ? { opacity: 0 } : { opacity: 0, y: 10 }}
        animate={preserveSpatialCanvas ? { opacity: 1 } : { opacity: 1, y: 0 }}
        exit={preserveSpatialCanvas ? { opacity: 0 } : { opacity: 0, y: -6 }}
        transition={{ duration, ease: MAUSAM_MOTION.ease.out }}
        className={className}
      >
        {children}
      </motion.div>
    </>
  );
};
