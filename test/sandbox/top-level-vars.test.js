// AC-28: top-level variables persist for the whole game, including across a tick that times out, and reset on
// Restart and on recovery after a termination. call-counter.js logs every call; call 3 overruns the timeout once
// and call 6 never returns (the context is terminated at the hard limit and replaced).
import { describe, expect, it } from 'vitest';
import { createVmTestSession, fileSelection, HANG_CPU_TIMEOUT_MS, readAgentFixture } from '../support/vm-executor.js';

const texts = (t) => t.eventsOf('runner', 'console').map((e) => e.payload.text);

function startCounter() {
  const t = createVmTestSession({ cpuTimeoutMs: HANG_CPU_TIMEOUT_MS });
  t.session.selectAgent('runner', fileSelection('call-counter.js', readAgentFixture('call-counter')));
  t.time.runAll();
  expect(t.session.start()).toEqual({ ok: true });
  return t;
}

describe('top-level variables (AC-28)', () => {
  it('persist across ticks, including a timed-out tick that keeps the context', () => {
    const t = startCounter();
    t.runToTick(5);
    expect(texts(t)).toEqual(['init start (calls = 0)', 'call 1 at tick 0', 'call 2 at tick 1', 'call 3 at tick 2',
      'call 4 at tick 3', 'call 5 at tick 4']);
    expect(t.fallbacks('runner').map((e) => [e.tick, e.payload.reason])).toEqual([[2, 'timeout']]);
    expect(t.eventsOf('runner', 'terminated')).toEqual([]);
    expect(t.factory.contextsFor('runner').filter((c) => !c.terminated)).toHaveLength(1);
  });

  it('reset on recovery: the replacement context counts from 1 again', () => {
    const t = startCounter();
    t.time.runUntil(() => t.eventsOf('runner', 'recovered').length === 1);
    const terminated = t.eventsOf('runner', 'terminated');
    expect(terminated.map((e) => e.payload)).toEqual([{ streak: 1 }]);
    t.runToTick(t.view().game.tick + 2);
    const after = texts(t).slice(texts(t).indexOf('call 6 at tick 5') + 1);
    expect(after[0]).toBe('init recovered (calls = 0)');
    expect(after[1]).toMatch(/^call 1 at tick \d+$/);
    expect(t.eventsOf('runner', 'recovered').map((e) => e.payload)).toEqual([{ contextIndex: 1 }]);
  });

  it('reset on Restart', () => {
    const t = startCounter();
    t.runToTick(4);
    expect(t.session.restart()).toEqual({ ok: true });
    const before = texts(t).length;
    t.runToTick(2);
    expect(texts(t).slice(before)).toEqual(['init start (calls = 0)', 'call 1 at tick 0', 'call 2 at tick 1']);
  });

  it('repeat in every context, and the answers in between keep the agent from being disabled (README)', () => {
    const t = createVmTestSession({ cpuTimeoutMs: HANG_CPU_TIMEOUT_MS, config: { maxTicks: 100 } });
    t.session.selectAgent('runner', fileSelection('call-counter.js', readAgentFixture('call-counter')));
    t.time.runAll();
    t.session.start();
    t.runUntilLifecycle('ended');
    const streaks = t.eventsOf('runner', 'terminated').map((e) => e.payload.streak);
    expect(streaks.length).toBeGreaterThanOrEqual(3);
    expect(new Set(streaks)).toEqual(new Set([1]));
    expect(t.fallbacks('runner', 'disabled')).toEqual([]);
    expect(texts(t).filter((line) => line === 'call 1 at tick 0')).toHaveLength(1);
    expect(texts(t).filter((line) => line.startsWith('call 1 at tick'))).toHaveLength(streaks.length + 1);
  });
});
