// Execution metrics (AC-31) and the actual tick rate (AC-72), as units and through a session game.
import { describe, expect, it } from 'vitest';
import { FALLBACK_REASONS } from '../../engine/index.js';
import { averageDecisionMs, createAgentMetrics, createTickRate, emptyMetrics } from '../../runtime/metrics.js';
import { ONE_VIRUS } from '../support/configs.js';
import { createTestSession } from '../support/fake-time.js';

const algo = (action = 'UP') => ({ action, source: 'algorithm', reason: null });
const fb = (reason) => ({ action: 'LEFT', source: 'fallback', reason });

describe('agent metrics (AC-31)', () => {
  it('starts at zero with every Reference E reason in the breakdown', () => {
    const m = emptyMetrics();
    expect(m).toEqual({
      decisions: 0, decisionMsTotal: 0, decisionMsMax: 0, fallbacksTotal: 0,
      fallbacksByReason: Object.fromEntries(FALLBACK_REASONS.map((r) => [r, 0])),
      invalidMoves: 0, timeouts: 0, terminations: 0, manualMoves: 0, captures: 0,
    });
    expect(Object.isFrozen(m)).toBe(true);
  });

  it('counts only algorithm actions as decisions, with total, maximum and average time', () => {
    const metrics = createAgentMetrics();
    metrics.recordAction(algo(), 4);
    metrics.recordAction(algo(), 10.5);
    metrics.recordAction(fb('timeout'), null);
    metrics.recordAction(algo(), 1.5);
    const m = metrics.snapshot();
    expect(m.decisions).toBe(3);
    expect(m.decisionMsTotal).toBe(16);
    expect(m.decisionMsMax).toBe(10.5);
    expect(averageDecisionMs(m)).toBeCloseTo(16 / 3, 10);
    expect(averageDecisionMs(emptyMetrics())).toBeNull();
  });

  it('counts fallbacks by reason, with timeouts also counted on their own', () => {
    const metrics = createAgentMetrics();
    for (const reason of ['timeout', 'timeout', 'exception', 'invalid_return', 'none']) metrics.recordAction(fb(reason), null);
    const m = metrics.snapshot();
    expect(m.fallbacksTotal).toBe(5);
    expect(m.fallbacksByReason).toMatchObject({ timeout: 2, exception: 1, invalid_return: 1, none: 1, crashed: 0 });
    expect(m.timeouts).toBe(2);
    expect(m.decisions).toBe(0);
  });

  it('counts manual moves separately and frozen ticks nowhere', () => {
    const metrics = createAgentMetrics();
    metrics.recordAction({ action: 'UP', source: 'manual', reason: null }, null);
    metrics.recordAction({ action: 'STAY', source: 'manual', reason: null }, null);
    metrics.recordAction({ action: 'STAY', source: 'frozen', reason: null }, null);
    const m = metrics.snapshot();
    expect(m.manualMoves).toBe(2);
    expect(m.decisions).toBe(0);
    expect(m.fallbacksTotal).toBe(0);
    expect({ ...m, fallbacksByReason: undefined, manualMoves: 0 }).toEqual({ ...emptyMetrics(), fallbacksByReason: undefined });
  });

  it('counts invalid moves only for algorithm-sourced moves', () => {
    const metrics = createAgentMetrics();
    metrics.recordInvalidMove('algorithm');
    metrics.recordInvalidMove('fallback');
    metrics.recordInvalidMove('manual');
    expect(metrics.snapshot().invalidMoves).toBe(1);
  });

  it('counts terminations and captures, and resets everything', () => {
    const metrics = createAgentMetrics();
    metrics.recordTermination();
    metrics.recordCapture();
    metrics.recordCapture();
    metrics.recordAction(algo(), 3);
    expect(metrics.snapshot()).toMatchObject({ terminations: 1, captures: 2, decisions: 1 });
    metrics.reset();
    expect(metrics.snapshot()).toEqual(emptyMetrics());
  });

  it('keeps the same snapshot object until something changes', () => {
    const metrics = createAgentMetrics();
    const a = metrics.snapshot();
    expect(metrics.snapshot()).toBe(a);
    metrics.recordInvalidMove('fallback');
    expect(metrics.snapshot()).toBe(a);
    metrics.recordAction(algo(), 1);
    const b = metrics.snapshot();
    expect(b).not.toBe(a);
    expect(a.decisions).toBe(0);
    expect(Object.isFrozen(b.fallbacksByReason)).toBe(true);
  });
});

describe('actual tick rate over the last 5 s (AC-72)', () => {
  it('is null until two ticks are in the window', () => {
    const rate = createTickRate();
    expect(rate.actualPerSecond()).toBeNull();
    rate.recordTick(0);
    expect(rate.actualPerSecond()).toBeNull();
    rate.recordTick(125);
    expect(rate.actualPerSecond()).toBe(8);
  });

  it('uses only ticks from the last 5 s', () => {
    const rate = createTickRate();
    // 10 s at 2 ticks/s, then 4 ticks/s: the window must forget the slow part.
    let t = 0;
    for (; t <= 10000; t += 500) rate.recordTick(t);
    for (t = 10250; t <= 16000; t += 250) rate.recordTick(t);
    expect(rate.actualPerSecond()).toBeCloseTo(4, 6);
  });

  it('shows a slowdown of more than 10% below target', () => {
    const rate = createTickRate();
    for (let i = 0; i < 40; i += 1) rate.recordTick(i * 160); // 6.25/s against a target of 8/s
    expect(rate.actualPerSecond()).toBeCloseTo(6.25, 6);
    rate.reset();
    expect(rate.actualPerSecond()).toBeNull();
  });
});

describe('metrics through a session game', () => {
  it('count the Runner\'s algorithm decisions and the random Virus\'s fallbacks, and reset on Restart', () => {
    const t = createTestSession({ config: { ...ONE_VIRUS, maxTicks: null, initialLives: 9 } });
    t.session.selectAgent('runner', { kind: 'file', name: 'r.js', size: 20, text: 'fake:reply-after:3', sha256: 'b'.repeat(64) });
    t.time.runAll();
    expect(t.session.start()).toEqual({ ok: true });
    t.runToTick(20);
    const view = t.view();
    expect(view.agents.runner.metrics).toMatchObject({ decisions: 20, decisionMsTotal: 60, decisionMsMax: 3, fallbacksTotal: 0 });
    expect(view.agents.virus.metrics).toMatchObject({ decisions: 0, fallbacksTotal: 20 });
    expect(view.agents.virus.metrics.fallbacksByReason.none).toBe(20);
    expect(t.session.restart()).toEqual({ ok: true });
    expect(t.view().agents.runner.metrics).toEqual(emptyMetrics());
    t.session.stop();
  });

  it('report the actual rate while Running and null otherwise', () => {
    const t = createTestSession({ config: { maxTicks: null, initialLives: 9 } });
    expect(t.view().tickRate).toEqual({ targetPerSecond: 8, actualPerSecond: null });
    t.session.start();
    t.runToTick(10);
    expect(t.view().tickRate.actualPerSecond).toBeCloseTo(8, 6);
    t.session.setSpeed(4);
    expect(t.view().tickRate.targetPerSecond).toBe(32);
    t.session.pause();
    expect(t.view().tickRate.actualPerSecond).toBeNull();
    t.session.stop();
  });
});
