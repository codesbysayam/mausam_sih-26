// ====================================================================
// MAUSAM - Centralized GSAP Plugin Registry
// Idempotent registration of ScrollTrigger & Flip with SSR guards and
// debounced refresh helper for route/layout updates.
// ====================================================================

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Flip } from 'gsap/Flip';

let registered = false;
let refreshTimer: number | null = null;

export function ensureGsapRegistered(): void {
  if (registered || typeof window === 'undefined') return;
  gsap.registerPlugin(ScrollTrigger, Flip);
  ScrollTrigger.config({
    ignoreMobileResize: true,
    limitCallbacks: true,
  });
  registered = true;
}

/**
 * Schedules a single coalesced ScrollTrigger.refresh() after route or
 * layout changes settle so measurements stay accurate without thrash.
 */
export function refreshMausamScrollTriggers(delayMs: number = 140): void {
  if (typeof window === 'undefined') return;
  ensureGsapRegistered();
  if (refreshTimer !== null) {
    window.clearTimeout(refreshTimer);
  }
  refreshTimer = window.setTimeout(() => {
    refreshTimer = null;
    try {
      ScrollTrigger.refresh();
    } catch {
      // Ignore if ScrollTrigger is uninitialized in test environments
    }
  }, delayMs);
}

export { gsap, ScrollTrigger, Flip };
