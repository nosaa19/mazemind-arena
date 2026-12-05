// Browser Clock port (api-contract §E.1; AC-11, AC-77, AC-79). The runtime reads time only through this object.
//
// now() is monotonic milliseconds: performance.timeOrigin + performance.now(). It never goes backwards, even when
// the system clock is changed, and it is close to epoch milliseconds, so values from different documents compare.
// wallTimeIso() is the wall clock for LogEvent.at only; it may jump.

/**
 * @returns {import('../../engine/contract/types.js').Clock}
 */
export function createBrowserClock() {
  const origin = performance.timeOrigin;
  return Object.freeze({
    now: () => origin + performance.now(),
    wallTimeIso: () => new Date().toISOString(),
  });
}
