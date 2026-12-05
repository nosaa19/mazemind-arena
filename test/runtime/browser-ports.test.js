// Browser Clock and Scheduler adapters (BE-17; api-contract §E.1; AC-11, AC-77, AC-79). They use only globals that
// Node also has (performance, Date, setTimeout), so they run here unchanged.
import { describe, expect, it, vi } from 'vitest';
import { createBrowserClock } from '../../browser/platform/clock.js';
import { createBrowserScheduler } from '../../browser/platform/scheduler.js';

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

describe('createBrowserClock()', () => {
  it('now() is monotonic and equals performance.timeOrigin + performance.now()', () => {
    const clock = createBrowserClock();
    let last = clock.now();
    for (let i = 0; i < 10000; i += 1) {
      const t = clock.now();
      expect(t).toBeGreaterThanOrEqual(last);
      last = t;
    }
    const before = performance.timeOrigin + performance.now();
    const value = clock.now();
    const after = performance.timeOrigin + performance.now();
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(after);
  });

  it('now() is close to epoch milliseconds', () => {
    expect(Math.abs(createBrowserClock().now() - Date.now())).toBeLessThan(1000);
  });

  it('wallTimeIso() returns ISO 8601 UTC for the current time', () => {
    const text = createBrowserClock().wallTimeIso();
    expect(text).toMatch(ISO_UTC);
    expect(Math.abs(Date.parse(text) - Date.now())).toBeLessThan(1000);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(createBrowserClock())).toBe(true);
  });
});

describe('createBrowserScheduler()', () => {
  it('setTimeout runs the callback after the delay, also when called as a method of the port', async () => {
    const scheduler = createBrowserScheduler();
    const started = performance.now();
    let ranAt = null;
    scheduler.setTimeout(() => {
      ranAt = performance.now();
    }, 20);
    await sleep(60);
    expect(ranAt).not.toBeNull();
    expect(ranAt - started).toBeGreaterThanOrEqual(19);
  });

  it('clearTimeout cancels a pending timer, and ignores a handle that already ran', async () => {
    const scheduler = createBrowserScheduler();
    const ran = [];
    const cancelled = scheduler.setTimeout(() => ran.push('cancelled'), 5);
    const done = scheduler.setTimeout(() => ran.push('kept'), 1);
    scheduler.clearTimeout(cancelled);
    await sleep(30);
    expect(() => scheduler.clearTimeout(done)).not.toThrow();
    expect(ran).toEqual(['kept']);
  });

  it('defer runs after timers that are already due', async () => {
    const scheduler = createBrowserScheduler();
    const order = [];
    scheduler.setTimeout(() => order.push('due timer'), 5);
    const until = performance.now() + 15;
    while (performance.now() < until) {
      // Block, so the 5 ms timer is already due when defer is called.
    }
    scheduler.defer(() => order.push('deferred'));
    await sleep(40);
    expect(order).toEqual(['due timer', 'deferred']);
  });

  it('defer is asynchronous: it never runs inside the call', async () => {
    const scheduler = createBrowserScheduler();
    let ran = false;
    scheduler.defer(() => {
      ran = true;
    });
    expect(ran).toBe(false);
    await sleep(10);
    expect(ran).toBe(true);
  });

  it('never uses requestAnimationFrame', async () => {
    const raf = vi.fn(() => {
      throw new Error('requestAnimationFrame must not be used');
    });
    vi.stubGlobal('requestAnimationFrame', raf);
    const scheduler = createBrowserScheduler();
    let ran = 0;
    scheduler.setTimeout(() => {
      ran += 1;
    }, 1);
    scheduler.defer(() => {
      ran += 1;
    });
    await sleep(20);
    expect(ran).toBe(2);
    expect(raf).not.toHaveBeenCalled();
  });

  it('uses the timers the page has at call time (fake timers apply)', () => {
    vi.useFakeTimers();
    try {
      const scheduler = createBrowserScheduler();
      const ran = [];
      scheduler.setTimeout(() => ran.push('a'), 10);
      scheduler.defer(() => ran.push('b'));
      vi.advanceTimersByTime(10);
      expect(ran).toEqual(['b', 'a']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(createBrowserScheduler())).toBe(true);
  });
});
