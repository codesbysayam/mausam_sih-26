// ====================================================================
// MAUSAM - Safe Component-Scoped GSAP Lifecycle Hook
// Automatically registers GSAP plugins, guards reduced motion and
// desktop breakpoints via gsap.matchMedia(), and guarantees full
// context + ScrollTrigger cleanup on unmount.
// Never attach to MapLibre containers or map camera wrappers.
// ====================================================================

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { DependencyList, RefObject } from 'react';
import { ensureGsapRegistered, gsap } from './gsapRegistry';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export type MausamGsapSetup<T extends HTMLElement = HTMLDivElement> = (
  root: T,
  ctx: gsap.Context
) => void | (() => void);

export interface UseMausamGsapOptions {
  /** Media query gate (defaults to wide desktop + no reduced motion). */
  mediaQuery?: string;
  /** Disable hook dynamically (e.g. when app reduced-motion toggle is active). */
  enabled?: boolean;
}

export function useMausamGsap<T extends HTMLElement = HTMLDivElement>(
  setup: MausamGsapSetup<T>,
  dependencies: DependencyList = [],
  options: UseMausamGsapOptions = {}
): RefObject<T | null> {
  const rootRef = useRef<T | null>(null);
  const {
    mediaQuery = '(min-width: 1024px) and (prefers-reduced-motion: no-preference)',
    enabled = true,
  } = options;

  useIsomorphicLayoutEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const root = rootRef.current;
    if (!root) return;

    if (
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    ensureGsapRegistered();

    const mm = gsap.matchMedia();
    const context = gsap.context((self) => {
      mm.add(mediaQuery, () => {
        const teardown = setup(root, self);
        return () => {
          if (typeof teardown === 'function') {
            teardown();
          }
        };
      });
    }, root);

    return () => {
      mm.revert();
      context.revert();
    };
    // Dependencies are intentionally controlled by the caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, enabled, mediaQuery]);

  return rootRef;
}
