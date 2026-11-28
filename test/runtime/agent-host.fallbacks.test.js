// Every Reference E reason, with its onset-only or per-occurrence event (api-contract §A.8; AC-19), the 500-character
// message cap, protocol validation in the host (AC-26: ≤ 1 protocol_error per agent per tick, forged and duplicate
// replies never decide a tick) and the per-tick console caps (AC-69).
import { describe, expect, it } from 'vitest';
import { ONSET_ONLY_REASONS } from '../../engine/index.js';
import { createTestSession } from '../support/fake-time.js';

const SHA = 'd'.repeat(64);
const file = (text, name = 'runner.js') => ({ kind: 'file', name, size: 64, text, sha256: SHA });

/** Plays `ticks` ticks with the Runner on `script` (or Random) and the Virus on Random. */
function play(script, { ticks = 12, scripts = {}, config = {}, before = () => {} } = {}) {
  const t = createTestSession({ config: { maxTicks: null, initialLives: 9, ...config }, scripts });
  if (script !== null) t.session.selectAgent('runner', file(script));
  before(t);
  t.time.runAll();
  expect(t.session.start()).toEqual({ ok: true });
  t.runToTick(ticks);
  const record = t.session.getRecord();
  return { ...t, record, runnerReasons: record.ticks.slice(0, ticks).map((e) => e[2]), runnerSources: record.ticks.slice(0, ticks).map((e) => e[1]) };
}

describe('Reference E reasons (AC-19)', () => {
  it('none: Random never fires a fallback event; status random', () => {
    const g = play(null);
    expect(g.runnerReasons.every((r) => r === 'none')).toBe(true);
    expect(g.runnerSources.every((s) => s === 'fallback')).toBe(true);
    expect(g.fallbacks('runner')).toEqual([]);
    expect(g.view().agents.runner).toMatchObject({ status: 'random', reason: 'none' });
  });

  it('missing_function: once at onset; status error', () => {
    const g = play('fake:missing-function');
    expect(g.runnerReasons.every((r) => r === 'missing_function')).toBe(true);
    const events = g.fallbacks('runner', 'missing_function');
    // One from the load check (Ready, tick null) and one at the game's onset (tick 0).
    expect(events.map((e) => e.tick)).toEqual([null, 0]);
    expect(g.view().agents.runner).toMatchObject({ status: 'error', reason: 'missing_function' });
  });

  it('load_error: a syntax error, once at onset, with the student line', () => {
    const g = play('fake:syntax-error:7');
    expect(g.runnerReasons.every((r) => r === 'load_error')).toBe(true);
    const events = g.fallbacks('runner', 'load_error');
    expect(events.map((e) => e.tick)).toEqual([null, 0]);
    expect(events[0].payload.message).toBe('Syntax error on line 7: Unexpected token');
  });

  it('load_error: a top-level throw, once at onset', () => {
    const g = play('fake:top-level-throw');
    expect(g.runnerReasons.every((r) => r === 'load_error')).toBe(true);
    expect(g.fallbacks('runner', 'load_error')[0].payload.message).toBe('Top-level code threw: ReferenceError: require is not defined (line 1)');
  });

  it('init_error: once at onset, for the rest of the game', () => {
    const g = play('fake:init-throws');
    expect(g.runnerReasons.every((r) => r === 'init_error')).toBe(true);
    expect(g.fallbacks('runner', 'init_error').map((e) => e.tick)).toEqual([0]);
    expect(g.view().agents.runner).toMatchObject({ status: 'error', reason: 'init_error' });
    expect(g.view().agents.runner.message).toBe('init threw: Error: boom (line 3)');
  });

  it('invalid_return: on every occurrence; status fallback', () => {
    const g = play('fake:invalid-return');
    expect(g.runnerReasons.every((r) => r === 'invalid_return')).toBe(true);
    expect(g.fallbacks('runner', 'invalid_return')).toHaveLength(12);
    expect(g.view().agents.runner).toMatchObject({ status: 'fallback', reason: 'invalid_return' });
    expect(g.view().agents.runner.metrics).toMatchObject({ decisions: 0, fallbacksTotal: 12 });
  });

  it('exception: on every occurrence, and exceptions never disable an agent', () => {
    const g = play('fake:exception', { ticks: 40 });
    expect(g.runnerReasons.every((r) => r === 'exception')).toBe(true);
    expect(g.fallbacks('runner', 'exception')).toHaveLength(40);
    expect(g.fallbacks('runner', 'exception')[0].payload.message).toBe('decideMove threw: Error: boom');
    expect(g.eventsOf('runner', 'terminated')).toEqual([]);
    expect(g.view().agents.runner.status).toBe('fallback');
  });

  it('crashed: on every occurrence while recovery keeps working', () => {
    const g = play('fake:crash-on-decide', { ticks: 12 });
    // Crash, then the next tick waits for the replacement to boot (timeout), then it crashes again.
    expect(g.runnerReasons).toEqual(['crashed', 'timeout', 'crashed', 'timeout', 'crashed', 'crashed', 'crashed', 'crashed',
      'crashed', 'crashed', 'crashed', 'crashed']);
    // Crashes 1–3, then the guard's "once more" event; no events after that.
    expect(g.fallbacks('runner', 'crashed').map((e) => e.tick)).toEqual([0, 2, 4, 5]);
  });

  it('timeout: on every occurrence', () => {
    const g = play('fake:reply-after:60', { ticks: 6 });
    expect(g.runnerReasons.every((r) => r === 'timeout')).toBe(true);
    expect(g.fallbacks('runner', 'timeout')).toHaveLength(6);
    expect(g.view().agents.runner.metrics.timeouts).toBe(6);
  });

  it('disabled: once at onset (covered with timings in agent-host.timeouts #6)', () => {
    const g = play('fake:never', { ticks: 40 });
    expect(g.fallbacks('runner', 'disabled')).toHaveLength(1);
    expect(g.view().agents.runner.status).toBe('disabled');
  });

  it('sandbox_unavailable: create() returns null → once at onset; status sandbox_unavailable', () => {
    const g = play(null, { before: (t) => { t.factory.mode = 'null'; t.session.selectAgent('runner', file('fake:reply')); } });
    expect(g.runnerReasons.every((r) => r === 'sandbox_unavailable')).toBe(true);
    expect(g.fallbacks('runner', 'sandbox_unavailable').map((e) => e.tick)).toEqual([null, 0]);
    expect(g.factory.contexts).toEqual([]);
    expect(g.view().agents.runner).toMatchObject({ status: 'sandbox_unavailable', reason: 'sandbox_unavailable' });
  });

  it('sandbox_unavailable: create() throwing is handled the same way and never runs code elsewhere', () => {
    const t = createTestSession({});
    t.factory.mode = 'throw';
    expect(t.session.selectAgent('runner', file('fake:reply')).ok).toBe(true);
    expect(t.view().agents.runner.status).toBe('sandbox_unavailable');
    expect(t.factory.contexts).toEqual([]);
  });

  it('fires onset-only reasons once per game and again in the next game', () => {
    const g = play('fake:missing-function', { ticks: 3 });
    g.session.restart();
    g.runToTick(3);
    expect(g.fallbacks('runner', 'missing_function').map((e) => e.tick)).toEqual([null, 0, 0]);
    expect(ONSET_ONLY_REASONS).toEqual(['missing_function', 'load_error', 'init_error', 'disabled', 'sandbox_unavailable']);
  });

  it('frozen and manual ticks take precedence in the status, and the algorithm is not called', () => {
    const g = play('fake:reply', { ticks: 2 });
    g.session.setFrozen('runner', true);
    g.runToTick(4);
    expect(g.view().agents.runner.status).toBe('frozen');
    g.session.setManual('runner', true);
    g.runToTick(6);
    expect(g.view().agents.runner.status).toBe('frozen');
    g.session.setFrozen('runner', false);
    g.runToTick(8);
    expect(g.view().agents.runner.status).toBe('manual');
    const ctx = g.factory.contextsFor('runner').find((c) => c.mode === 'game');
    expect(ctx.posted.filter((p) => p.message.type === 'decide')).toHaveLength(2);
  });
});

describe('messages are cut to 500 characters', () => {
  it('passes a 500-character exception message through intact', () => {
    const g = play('fake:long', {
      ticks: 1,
      scripts: { long: { boot: (sb) => { sb.evaluated(); sb.booted(); }, decide: (sb, m) => sb.fail(m, 'exception', 'e'.repeat(500), 1, 1) } },
    });
    expect(g.fallbacks('runner', 'exception')[0].payload.message).toHaveLength(500);
  });

  it('cuts a long syntax-error message from the executor to 500', () => {
    const t = createTestSession({ scripts: { longsyntax: { boot: (sb) => sb.error('x'.repeat(2000), 2) } } });
    t.session.selectAgent('runner', file('fake:longsyntax'));
    t.time.runAll();
    const [event] = t.fallbacks('runner', 'load_error');
    expect(event.payload.message).toHaveLength(500);
    expect(t.view().agents.runner.message).toHaveLength(500);
  });
});

describe('protocol validation in the host (AC-26)', () => {
  it('a duplicate reply is a protocol_error and never decides a tick', () => {
    const g = play('fake:forge-duplicate', { ticks: 5 });
    g.time.advance(5); // the last tick's duplicate arrives 1 ms after its reply
    expect(g.runnerSources.every((s) => s === 'algorithm')).toBe(true);
    const errors = g.eventsOf('runner', 'protocol_error');
    expect(errors).toHaveLength(5);
    expect(new Set(errors.map((e) => e.tick)).size).toBe(5);
  });

  it('a reply with the wrong reqId is ignored; the tick ends as timeout at T + 25', () => {
    const g = play('fake:wrong-reqid', { ticks: 2 });
    expect(g.runnerReasons).toEqual(['timeout', 'timeout']);
    expect(g.eventsOf('runner', 'protocol_error')).toHaveLength(1);
  });

  it('a reply from another game generation is ignored', () => {
    const g = play('fake:wrong-gen', { ticks: 1 });
    expect(g.runnerReasons).toEqual(['timeout']);
    expect(g.eventsOf('runner', 'protocol_error')[0].payload.detail).toBe('wrong gameGen');
  });

  it('a malformed action is rejected by the host, which decides the tick', () => {
    const g = play('fake:malformed', { ticks: 1 });
    expect(g.runnerReasons).toEqual(['timeout']);
    expect(g.eventsOf('runner', 'protocol_error')[0].payload.detail).toMatch(/action/);
  });

  it('logs at most one protocol_error per agent per tick', () => {
    const g = play('fake:spam', {
      ticks: 3,
      scripts: {
        spam: {
          boot: (sb) => { sb.evaluated(); sb.booted(); },
          decide(sb, m) {
            for (let i = 0; i < 4; i += 1) sb.sendRaw({ forged: i }, 1);
            sb.send({ type: 'booted', ok: true, hasInit: false, evalMs: 0, initMs: null, lockdownGaps: [], rngMismatch: false }, 2);
            sb.reply(m, 'STAY', 1, 3);
          },
        },
      },
    });
    expect(g.runnerSources).toEqual(['algorithm', 'algorithm', 'algorithm']);
    expect(g.eventsOf('runner', 'protocol_error').map((e) => e.tick)).toEqual([0, 1, 2]);
  });

  it('reports lockdown gaps and an rng mismatch as sandbox_diagnostic and in the view', () => {
    const t = createTestSession({});
    t.session.selectAgent('runner', file('fake:diagnostics'));
    t.time.runAll();
    expect(t.eventsOf('system', 'sandbox_diagnostic').map((e) => e.payload)).toEqual([{ role: 'runner', gaps: ['caches'], rngMismatch: true }]);
    expect(t.view().agents.runner.diagnostics).toEqual(['lockdown gap: caches', 'rng mismatch: the embedded PRNG differs from the engine (rngCheck)']);
  });
});

describe('console output (AC-69)', () => {
  it('streams lines as produced, at most 5 per agent per tick, and counts the rest', () => {
    const g = play('fake:console-flood:8', { ticks: 2 });
    const lines = g.eventsOf('runner', 'console');
    expect(lines.filter((e) => e.tick === 0).map((e) => e.payload.text)).toEqual(['line 1', 'line 2', 'line 3', 'line 4', 'line 5']);
    expect(lines.filter((e) => e.tick === 1)).toHaveLength(5);
    const dropped = g.eventsOf('runner', 'console_dropped');
    expect(dropped.filter((e) => e.tick === 0).map((e) => e.payload)).toEqual([{ count: 3 }]);
    expect(lines[0].payload).toEqual({ level: 'log', text: 'line 1', truncated: false });
  });

  it('forwards the harness\'s own console_dropped count', () => {
    const g = play('fake:dropper', {
      ticks: 1,
      scripts: {
        dropper: {
          boot: (sb) => { sb.evaluated(); sb.booted(); },
          decide(sb, m) {
            sb.send({ type: 'console', reqId: m.reqId, level: 'info', text: 'hi', truncated: true }, 1);
            sb.send({ type: 'console_dropped', reqId: m.reqId, count: 9 }, 1);
            sb.reply(m, 'STAY', 1, 1);
          },
        },
      },
    });
    expect(g.eventsOf('runner', 'console').map((e) => e.payload)).toEqual([{ level: 'info', text: 'hi', truncated: true }]);
    expect(g.eventsOf('runner', 'console_dropped').map((e) => e.payload)).toEqual([{ count: 9 }]);
  });
});
