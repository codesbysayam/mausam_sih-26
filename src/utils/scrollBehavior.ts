// ====================================================================
// MAUSAM Shared Scroll Behavior Helpers
// Respects OS prefers-reduced-motion and app-level [data-reduced-motion]
// without overriding native browser scrolling or hijacking wheel events.
// ====================================================================

export function prefersReducedScrollMotion(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (document.documentElement?.dataset?.reducedMotion === 'true') {
      return true;
    }
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch {
    // Default safely to standard motion check
  }
  return false;
}

export function getPreferredScrollBehavior(): ScrollBehavior {
  return prefersReducedScrollMotion() ? 'auto' : 'smooth';
}

export function scrollWindowToTop(behaviorOverride?: ScrollBehavior): void {
  if (typeof window === 'undefined') return;
  window.scrollTo({
    top: 0,
    behavior: behaviorOverride ?? getPreferredScrollBehavior(),
  });
}

export function scrollElementIntoView(
  element: Element | null | undefined,
  options?: Omit<ScrollIntoViewOptions, 'behavior'> & { behavior?: ScrollBehavior }
): void {
  if (!element || typeof element.scrollIntoView !== 'function') return;
  element.scrollIntoView({
    ...options,
    behavior: options?.behavior ?? getPreferredScrollBehavior(),
  });
}
