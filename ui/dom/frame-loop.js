// The frame loop (ADR-002; AC-31, AC-46, AC-48). The session pings markDirty() as often as it likes; the loop
// paints at most once per animation frame, and only when something changed. Animation frames only paint: game
// ticks are driven by the runtime's scheduler, never from here (AC-11).
//
// render(now) returns true to ask for another frame (a throttled metric still waiting, an agent still moving).

/**
 * @param {(now: number) => boolean | void} render
 * @param {{ onError?: (error: unknown) => void, raf?: (cb: FrameRequestCallback) => number }} [options]
 */
export function createFrameLoop(render, { onError = () => {}, raf = (cb) => requestAnimationFrame(cb) } = {}) {
  let dirty = false;
  let scheduled = false;
  let stopped = false;

  function frame(now) {
    scheduled = false;
    if (stopped || !dirty) return;
    dirty = false;
    let again = false;
    try {
      again = render(now) === true;
    } catch (error) {
      onError(error);
    }
    if (again) markDirty();
  }

  function markDirty() {
    if (stopped) return;
    dirty = true;
    if (!scheduled) {
      scheduled = true;
      raf(frame);
    }
  }

  return {
    markDirty,
    stop() {
      stopped = true;
    },
  };
}
