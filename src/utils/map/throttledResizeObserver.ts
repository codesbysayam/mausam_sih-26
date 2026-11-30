// ====================================================================
// MAUSAM - rAF-Throttled Dimension-Guarded ResizeObserver Utility
// Prevents redundant map.resize() / map.invalidateSize() invocations
// within the same animation frame or when dimensions did not change,
// and cancels any pending animation frame cleanly on disconnect.
// ====================================================================

export interface ResizeDimensions {
  width: number;
  height: number;
}

export function observeElementResize(
  element: HTMLElement | null,
  onResize: (dims: ResizeDimensions) => void
): () => void {
  if (!element || typeof ResizeObserver === 'undefined') {
    return () => {};
  }

  let lastWidth = element.clientWidth;
  let lastHeight = element.clientHeight;
  let rafId = 0;
  let disposed = false;

  const scheduleResize = () => {
    if (disposed || rafId !== 0) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      if (disposed) return;

      const nextWidth = element.clientWidth;
      const nextHeight = element.clientHeight;
      if (nextWidth === lastWidth && nextHeight === lastHeight) {
        return;
      }

      lastWidth = nextWidth;
      lastHeight = nextHeight;
      onResize({ width: nextWidth, height: nextHeight });
    });
  };

  const observer = new ResizeObserver(scheduleResize);
  observer.observe(element);

  return () => {
    disposed = true;
    observer.disconnect();
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
}
