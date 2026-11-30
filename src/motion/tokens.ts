// ====================================================================
// MAUSAM - Unified Motion Architecture Tokens & Pure Classifiers
// Single source of truth for timing, easing, spring physics, stagger,
// viewport thresholds, device capability tiers, and weather moods.
// ====================================================================

import { useEffect, useState } from 'react';

export const MOTION_DURATION = {
  INSTANT: 0.12,
  FAST: 0.18,
  STANDARD: 0.34,
  EMPHASIS: 0.56,
  REVEAL: 0.65,
  CINEMATIC: 0.95,
  AMBIENT: 10,
} as const;

export const MOTION_EASE = {
  FEEDBACK: [0.2, 0.8, 0.2, 1] as const,
  STANDARD: [0.2, 0.7, 0.2, 1] as const,
  ENTRANCE: [0.16, 1, 0.3, 1] as const,
  OUT: [0.22, 1, 0.36, 1] as const,
  CINEMATIC: [0.76, 0, 0.24, 1] as const,
  EXIT: [0.4, 0, 1, 1] as const,
};

export const MAUSAM_MOTION = {
  duration: {
    instant: 0.12,
    fast: 0.18,
    normal: 0.32,
    reveal: 0.65,
    cinematic: 1.05,
  },
  ease: {
    standard: [0.2, 0.7, 0.2, 1] as const,
    out: [0.22, 1, 0.36, 1] as const,
    cinematic: [0.76, 0, 0.24, 1] as const,
  },
  distance: {
    small: 8,
    medium: 18,
    large: 28,
  },
  stagger: {
    tight: 0.035,
    normal: 0.075,
    relaxed: 0.12,
  },
} as const;

export const MAUSAM_MOTION_BREAKPOINTS = {
  mobile: '(max-width: 767px)',
  tablet: '(min-width: 768px) and (max-width: 1023px)',
  desktop: '(min-width: 1024px)',
  largeDesktop: '(min-width: 1600px)',
  finePointer: '(hover: hover) and (pointer: fine)',
  reducedMotion: '(prefers-reduced-motion: reduce)',
} as const;

export const MOTION_SPRING = {
  SNAPPY: { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.72 },
  TACTILE: { type: 'spring' as const, stiffness: 340, damping: 28, mass: 0.85 },
  GENTLE: { type: 'spring' as const, stiffness: 210, damping: 26, mass: 1 },
  INDICATOR: { type: 'spring' as const, stiffness: 480, damping: 36, mass: 0.65 },
  NEEDLE: { type: 'spring' as const, stiffness: 120, damping: 18, mass: 0.9 },
};

export const MOTION_STAGGER = {
  TIGHT: 0.035,
  STANDARD: 0.06,
  RELAXED: 0.09,
} as const;

export const MOTION_VIEWPORT = {
  once: true,
  amount: 0.12 as const,
};

export type MotionDeviceTier = 'desktop' | 'tablet' | 'mobile';

export type MotionCapabilityTier =
  | 'high-desktop'
  | 'standard-laptop'
  | 'tablet'
  | 'mobile'
  | 'low-capability'
  | 'projector-tv';

export interface ResponsiveMotionProfile {
  tier: MotionDeviceTier;
  capabilityTier: MotionCapabilityTier;
  reducedMotion: boolean;
  coarsePointer: boolean;
  allowParallax: boolean;
  allowMagnetic: boolean;
  allowHoverLift: boolean;
  allowDesktopCursor: boolean;
  allowGsapStorytelling: boolean;
  allowThreeJsAmbient: boolean;
  ambientIntensity: 'full' | 'subtle' | 'static';
  durationScale: number;
  revealOffsetY: number;
}

export function detectHardwareLowCapability(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 8;
  const memory =
    typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === 'number'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory!
      : 8;
  const saveData = Boolean(
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  );
  return saveData || cores <= 2 || memory <= 2;
}

export function getResponsiveMotionProfile(
  viewportWidth: number,
  reducedMotion: boolean,
  coarsePointer: boolean,
  displayProfile: 'standard' | 'projector' | 'tv' = 'standard',
  lowCapability: boolean = false
): ResponsiveMotionProfile {
  const tier: MotionDeviceTier =
    viewportWidth >= 1024 ? 'desktop' : viewportWidth >= 640 ? 'tablet' : 'mobile';

  if (reducedMotion) {
    return {
      tier,
      capabilityTier: lowCapability ? 'low-capability' : tier === 'desktop' ? 'standard-laptop' : tier,
      reducedMotion: true,
      coarsePointer,
      allowParallax: false,
      allowMagnetic: false,
      allowHoverLift: false,
      allowDesktopCursor: false,
      allowGsapStorytelling: false,
      allowThreeJsAmbient: false,
      ambientIntensity: 'static',
      durationScale: 0,
      revealOffsetY: 0,
    };
  }

  // Projector & Smart TV modes prioritize crisp readability and zero cursor/parallax/ambient drift distraction
  if (displayProfile === 'projector' || displayProfile === 'tv') {
    return {
      tier: 'desktop',
      capabilityTier: 'projector-tv',
      reducedMotion: false,
      coarsePointer: false,
      allowParallax: false,
      allowMagnetic: false,
      allowHoverLift: false,
      allowDesktopCursor: false,
      allowGsapStorytelling: false,
      allowThreeJsAmbient: false,
      ambientIntensity: 'static',
      durationScale: 0.75,
      revealOffsetY: 8,
    };
  }

  if (lowCapability) {
    return {
      tier,
      capabilityTier: 'low-capability',
      reducedMotion: false,
      coarsePointer,
      allowParallax: false,
      allowMagnetic: false,
      allowHoverLift: !coarsePointer && tier === 'desktop',
      allowDesktopCursor: false,
      allowGsapStorytelling: false,
      allowThreeJsAmbient: false,
      ambientIntensity: 'static',
      durationScale: 0.65,
      revealOffsetY: 8,
    };
  }

  if (tier === 'mobile') {
    return {
      tier,
      capabilityTier: 'mobile',
      reducedMotion: false,
      coarsePointer,
      allowParallax: false,
      allowMagnetic: false,
      allowHoverLift: false,
      allowDesktopCursor: false,
      allowGsapStorytelling: false,
      allowThreeJsAmbient: false,
      ambientIntensity: 'static',
      durationScale: 0.8,
      revealOffsetY: 12,
    };
  }

  if (tier === 'tablet') {
    return {
      tier,
      capabilityTier: 'tablet',
      reducedMotion: false,
      coarsePointer,
      allowParallax: false,
      allowMagnetic: false,
      allowHoverLift: !coarsePointer,
      allowDesktopCursor: false,
      allowGsapStorytelling: false,
      allowThreeJsAmbient: false,
      ambientIntensity: 'subtle',
      durationScale: 0.9,
      revealOffsetY: 16,
    };
  }

  const isHighDesktop = viewportWidth >= 1400 && !coarsePointer;

  return {
    tier: 'desktop',
    capabilityTier: isHighDesktop ? 'high-desktop' : 'standard-laptop',
    reducedMotion: false,
    coarsePointer,
    allowParallax: true,
    allowMagnetic: !coarsePointer,
    allowHoverLift: !coarsePointer,
    allowDesktopCursor: !coarsePointer,
    allowGsapStorytelling: !coarsePointer,
    allowThreeJsAmbient: isHighDesktop,
    ambientIntensity: isHighDesktop ? 'full' : 'subtle',
    durationScale: 1,
    revealOffsetY: 20,
  };
}

/**
 * Standalone media-query hook for prefers-reduced-motion compliance.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(MAUSAM_MOTION_BREAKPOINTS.reducedMotion).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(MAUSAM_MOTION_BREAKPOINTS.reducedMotion);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

export type WeatherAtmosphereMood =
  | 'CLEAR_DAY'
  | 'CLEAR_NIGHT'
  | 'CLOUDY'
  | 'RAIN'
  | 'THUNDERSTORM'
  | 'FOG'
  | 'SNOW';

/**
 * Pure classifier that maps any observed weather condition string + day/night flag
 * into a consistent atmospheric backdrop mood. Never fabricates data.
 */
export function classifyWeatherAtmosphere(
  condition?: string | null,
  isDay: boolean = true
): WeatherAtmosphereMood {
  const text = (condition || '').toLowerCase();
  if (/thunder|storm|lightning|squall|cyclone|gale/.test(text)) {
    return 'THUNDERSTORM';
  }
  if (/snow|sleet|blizzard|hail|ice|freezing/.test(text)) {
    return 'SNOW';
  }
  if (/rain|shower|drizzle|monsoon|downpour|wet/.test(text)) {
    return 'RAIN';
  }
  if (/fog|mist|haze|smoke|dust|smog/.test(text)) {
    return 'FOG';
  }
  if (/cloud|overcast|partly/.test(text)) {
    return 'CLOUDY';
  }
  return isDay ? 'CLEAR_DAY' : 'CLEAR_NIGHT';
}
