// ====================================================================
// MAUSAM — Timeout-Guarded Promise Utility
// Prevents slow geolocation, network, or map initialization calls from
// stalling startup or locking UI transitions indefinitely.
// ====================================================================

export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallbackValue: T
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<T>((resolve) => {
      timerId = setTimeout(() => resolve(fallbackValue), ms);
    });
    return await Promise.race([promise, timeoutPromise]);
  } catch {
    return fallbackValue;
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}
