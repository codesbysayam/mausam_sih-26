// ====================================================================
// MAUSAM - Portfolio-Inspired Reveal & Editorial Choreography Primitives
// MausamReveal, MausamStagger, MausamStaggerItem, MausamMaskHeadline,
// and MausamAccentRule — all compositor-only and reduced-motion-safe.
// ====================================================================

import type { CSSProperties, ReactNode } from 'react';
import { motion } from 'motion/react';
import { MAUSAM_MOTION, usePrefersReducedMotion } from './tokens';
import { useMausamMotion } from './MotionProvider';

export interface MausamRevealProps {
  children: ReactNode;
  id?: string;
  className?: string;
  delay?: number;
  direction?: 'up' | 'down' | 'left' | 'right' | 'none';
  distance?: number;
  immediate?: boolean;
}

export function MausamReveal({
  children,
  id,
  className = '',
  delay = 0,
  direction = 'up',
  distance = 20,
  immediate = false,
}: MausamRevealProps) {
  const osReduced = usePrefersReducedMotion();
  const { reducedMotion, durationScale } = useMausamMotion();
  const reduced = osReduced || reducedMotion;

  if (reduced) {
    return <div id={id} className={className}>{children}</div>;
  }

  const initialOffset = {
    up: { y: distance },
    down: { y: -distance },
    left: { x: distance },
    right: { x: -distance },
    none: {},
  }[direction];

  return (
    <motion.div
      id={id}
      className={className}
      initial={{ opacity: 0, ...initialOffset }}
      {...(immediate
        ? { animate: { opacity: 1, x: 0, y: 0 } }
        : {
            whileInView: { opacity: 1, x: 0, y: 0 },
            viewport: { once: true, amount: 0.14 },
          })}
      transition={{
        duration: MAUSAM_MOTION.duration.reveal * Math.max(0.5, durationScale || 1),
        delay,
        ease: MAUSAM_MOTION.ease.out,
      }}
    >
      {children}
    </motion.div>
  );
}

export function MausamStagger({
  children,
  className = '',
  immediate = false,
}: {
  children: ReactNode;
  className?: string;
  immediate?: boolean;
}) {
  const osReduced = usePrefersReducedMotion();
  const { reducedMotion, durationScale } = useMausamMotion();
  const reduced = osReduced || reducedMotion;

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      initial="hidden"
      {...(immediate
        ? { animate: 'visible' }
        : { whileInView: 'visible', viewport: { once: true, amount: 0.1 } })}
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: MAUSAM_MOTION.stagger.normal * Math.max(0.5, durationScale || 1),
          },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

export function MausamStaggerItem({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const osReduced = usePrefersReducedMotion();
  const { reducedMotion, durationScale } = useMausamMotion();
  const reduced = osReduced || reducedMotion;

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 15 },
        visible: {
          opacity: 1,
          y: 0,
          transition: {
            duration: MAUSAM_MOTION.duration.normal * Math.max(0.5, durationScale || 1),
            ease: MAUSAM_MOTION.ease.out,
          },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Clipped mask headline reveal inspired by portfolio HeroSection.
 * Animates only translateY inside an overflow-hidden inline mask.
 */
export function MausamMaskHeadline({
  text,
  as = 'h1',
  className = '',
  style,
  delay = 0,
}: {
  text: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  className?: string;
  style?: CSSProperties;
  delay?: number;
}) {
  const osReduced = usePrefersReducedMotion();
  const { reducedMotion, durationScale } = useMausamMotion();
  const reduced = osReduced || reducedMotion;
  const Tag = as;

  if (reduced || !text) {
    return <Tag className={className} style={style}>{text}</Tag>;
  }

  const words = text.split(/\s+/).filter(Boolean);

  return (
    <Tag className={className} style={style} aria-label={text}>
      {words.map((word, idx) => (
        <span key={`${word}-${idx}`}>
          <span
            className="inline-block overflow-hidden align-bottom pb-[0.06em]"
            aria-hidden="true"
          >
            <motion.span
              className="inline-block"
              initial={{ y: '108%', opacity: 0.01 }}
              animate={{ y: '0%', opacity: 1 }}
              transition={{
                duration: MAUSAM_MOTION.duration.reveal * Math.max(0.55, durationScale || 1),
                delay: delay + idx * MAUSAM_MOTION.stagger.tight,
                ease: MAUSAM_MOTION.ease.out,
              }}
            >
              {word}
            </motion.span>
          </span>
          {idx < words.length - 1 ? <span aria-hidden="true"> </span> : null}
        </span>
      ))}
    </Tag>
  );
}

/**
 * Hairline muted-gold accent line that draws across from left to right.
 */
export function MausamAccentRule({
  className = '',
  delay = 0,
}: {
  className?: string;
  delay?: number;
}) {
  const osReduced = usePrefersReducedMotion();
  const { reducedMotion } = useMausamMotion();
  const reduced = osReduced || reducedMotion;

  return (
    <div
      aria-hidden="true"
      className={`h-[1px] w-full overflow-hidden bg-[var(--m-border)] ${className}`}
    >
      <motion.div
        className="h-full w-full origin-left bg-gradient-to-r from-[var(--m-accent)] via-[#E6B96B]/70 to-transparent"
        initial={reduced ? { scaleX: 1 } : { scaleX: 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{
          duration: reduced ? 0 : MAUSAM_MOTION.duration.reveal,
          delay,
          ease: MAUSAM_MOTION.ease.cinematic,
        }}
      />
    </div>
  );
}
