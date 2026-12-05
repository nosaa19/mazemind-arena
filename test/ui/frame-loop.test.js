// FE-9: the frame loop paints at most once per animation frame, only when dirty (ADR-002; AC-31, AC-46).
// It takes an injected requestAnimationFrame, so it runs in Node.
import { describe, expect, it } from 'vitest';
import { createFrameLoop } from '../../ui/dom/frame-loop.js';

function fakeRaf() {
  let queue = [];
  let now = 0;
  return {
    raf: (cb) => {
      queue.push(cb);
      return queue.length;
    },
    /** Runs one animation frame. */
    frame(ms = 16) {
      now += ms;
      const due = queue;
      queue = [];
      for (const cb of due) cb(now);
    },
    get pending() {
      return queue.length;
    },
  };
}

describe('createFrameLoop', () => {
  it('coalesces many changes into one paint per frame', () => {
    const r = fakeRaf();
    const paints = [];
    const loop = createFrameLoop((now) => paints.push(now), { raf: r.raf });
    for (let i = 0; i < 100; i += 1) loop.markDirty();
    expect(r.pending).toBe(1);
    r.frame();
    expect(paints).toEqual([16]);
    r.frame();
    expect(paints).toEqual([16]); // nothing changed: no paint, no frame requested
    expect(r.pending).toBe(0);
  });

  it('paints again next frame when render asks for it (a throttled value or a tween still pending)', () => {
    const r = fakeRaf();
    let left = 3;
    const loop = createFrameLoop(() => {
      left -= 1;
      return left > 0;
    }, { raf: r.raf });
    loop.markDirty();
    r.frame();
    r.frame();
    r.frame();
    r.frame();
    expect(left).toBe(0);
    expect(r.pending).toBe(0);
  });

  it('a render that throws is reported and the next frame still paints', () => {
    const r = fakeRaf();
    const errors = [];
    let calls = 0;
    const loop = createFrameLoop(() => {
      calls += 1;
      if (calls === 1) throw new Error('boom');
    }, { raf: r.raf, onError: (e) => errors.push(e.message) });
    loop.markDirty();
    r.frame();
    loop.markDirty();
    r.frame();
    expect(errors).toEqual(['boom']);
    expect(calls).toBe(2);
  });

  it('stop() ends painting', () => {
    const r = fakeRaf();
    let calls = 0;
    const loop = createFrameLoop(() => {
      calls += 1;
    }, { raf: r.raf });
    loop.markDirty();
    loop.stop();
    r.frame();
    loop.markDirty();
    r.frame();
    expect(calls).toBe(0);
  });
});
