// Browser Scheduler port (api-contract §E.1; AC-11, AC-77). Plain timers only: never requestAnimationFrame, which
// stops in background tabs and would stall the game (the UI frame loop is a separate concern, ui/dom).
//
// The timers are called as free functions, never as methods of this object: browsers throw "Illegal invocation"
// when window.setTimeout runs with another `this`. They are looked up at call time, so a page-level replacement
// (a test's fake timers, for example) is honoured.

/**
 * @returns {import('../../engine/contract/types.js').Scheduler}
 */
export function createBrowserScheduler() {
  return Object.freeze({
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle),
    // After every task already queued, including timers that are already due: a 0 ms timer.
    defer: (fn) => setTimeout(fn, 0),
  });
}
