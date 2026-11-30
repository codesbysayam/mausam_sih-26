// ====================================================================
// MAUSAM - SessionEntranceCurtain
// Restrained once-per-session atmospheric arrival inspired by
// portfolio RouteTransition / HeroSection.
// - Never blocks data fetching or user interaction (pointer-events-none).
// - Draws a fine champagne-gold horizon line and dissolves within ~540ms.
// - Automatically skipped on reduced-motion or repeat route transitions.
// ====================================================================

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MAUSAM_MOTION, useMausamMotion } from '../../motion';

export const SessionEntranceCurtain: React.FC = () => {
  const { reducedMotion, hasPlayedSessionIntro, markSessionIntroPlayed } = useMausamMotion();
  const [visible, setVisible] = useState<boolean>(() => !reducedMotion && !hasPlayedSessionIntro);

  useEffect(() => {
    if (reducedMotion || hasPlayedSessionIntro) {
      setVisible(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setVisible(false);
      markSessionIntroPlayed();
    }, 520);

    return () => window.clearTimeout(timer);
  }, [reducedMotion, hasPlayedSessionIntro, markSessionIntroPlayed]);

  return (
    <AnimatePresence>
      {visible && !reducedMotion && (
        <motion.div
          aria-hidden="true"
          initial={{ opacity: 0.92 }}
          animate={{ opacity: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.52, ease: MAUSAM_MOTION.ease.cinematic }}
          className="fixed inset-0 z-[80] pointer-events-none flex flex-col items-center justify-center bg-[#0B0C0D]"
        >
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: [0, 1, 0], y: [8, 0, -4] }}
            transition={{ duration: 0.48, ease: MAUSAM_MOTION.ease.out }}
            className="flex flex-col items-center gap-2.5"
          >
            <span
              className="text-sm font-bold tracking-[0.28em] text-[#F0EEE7]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              MAUSAM
            </span>
            <motion.span
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.36, ease: MAUSAM_MOTION.ease.cinematic }}
              style={{ transformOrigin: '50% 50%' }}
              className="block h-[1px] w-28 bg-gradient-to-r from-transparent via-[#E6B96B] to-transparent"
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
