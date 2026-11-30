// ====================================================================
// MAUSAM - Reusable Motion for React Presets
// Standardized compositor-only variants for cards, modals, drawers,
// masked headlines, lists, and accent sweeps.
// ====================================================================

import type { Variants, Transition } from 'motion/react';
import { MAUSAM_MOTION, MOTION_SPRING } from './tokens';

export const mausamEaseOutTransition: Transition = {
  duration: MAUSAM_MOTION.duration.normal,
  ease: MAUSAM_MOTION.ease.out,
};

export const mausamCinematicTransition: Transition = {
  duration: MAUSAM_MOTION.duration.reveal,
  ease: MAUSAM_MOTION.ease.cinematic,
};

export const mausamFadeUp: Variants = {
  hidden: { opacity: 0, y: MAUSAM_MOTION.distance.medium },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: MAUSAM_MOTION.duration.reveal,
      ease: MAUSAM_MOTION.ease.out,
    },
  },
  exit: {
    opacity: 0,
    y: -MAUSAM_MOTION.distance.small,
    transition: {
      duration: MAUSAM_MOTION.duration.fast,
      ease: MAUSAM_MOTION.ease.standard,
    },
  },
};

export const mausamStaggerList: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: MAUSAM_MOTION.stagger.normal,
    },
  },
};

export const mausamStaggerCard: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: MAUSAM_MOTION.duration.normal,
      ease: MAUSAM_MOTION.ease.out,
    },
  },
};

export const mausamModalBackdrop: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: MAUSAM_MOTION.duration.fast, ease: MAUSAM_MOTION.ease.standard },
  },
  exit: {
    opacity: 0,
    transition: { duration: MAUSAM_MOTION.duration.instant, ease: MAUSAM_MOTION.ease.standard },
  },
};

export const mausamModalDialog: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: 12 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: MAUSAM_MOTION.duration.normal, ease: MAUSAM_MOTION.ease.out },
  },
  exit: {
    opacity: 0,
    scale: 0.98,
    y: 8,
    transition: { duration: MAUSAM_MOTION.duration.fast, ease: MAUSAM_MOTION.ease.standard },
  },
};

export const mausamDrawerRight: Variants = {
  hidden: { x: '100%' },
  visible: {
    x: 0,
    transition: { duration: MAUSAM_MOTION.duration.normal, ease: MAUSAM_MOTION.ease.out },
  },
  exit: {
    x: '100%',
    transition: { duration: MAUSAM_MOTION.duration.fast, ease: MAUSAM_MOTION.ease.standard },
  },
};

export const mausamAccentLineSweep: Variants = {
  hidden: { scaleX: 0, opacity: 0 },
  visible: {
    scaleX: 1,
    opacity: 1,
    transition: {
      duration: MAUSAM_MOTION.duration.reveal,
      ease: MAUSAM_MOTION.ease.cinematic,
    },
  },
};

export const mausamCardInteractive = {
  whileHover: { y: -2 },
  whileTap: { scale: 0.988 },
  transition: MOTION_SPRING.TACTILE,
};
