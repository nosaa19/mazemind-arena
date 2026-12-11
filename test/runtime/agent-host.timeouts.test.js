// Agent-host timing: one it() per row of test-strategy §5 (AC-24, AC-83, AC-12, AC-80). T = 50 ms unless stated.
// "At N" is N ms after the request was sent. Every game runs through the real session on fake time with the
// scripted executor; the Runner is scripted and the Virus is Random (always immediate).
import { describe, expect, it } from 'vitest';
import { deriveStreamKey } from '../../engine/index.js';
import { hardLimitMs } from '../../runtime/agent-host.js';
import { TEST_SEED } from '../support/configs.js';
import { bootMessageOf, decideMessages } from '../support/fake-executor.js';
import { ONE_VIRUS } from '../support/configs.js';
import { createTestSession } from '../support/fake-time.js';

const SHA = 'c'.repeat(64);
const file = (text) => ({ kind: 'file', name: 'runner.js', size: 64, text, sha256: SHA });

/** A session whose Runner runs `script`, started and past the boot, with the first request just sent. */
// One Virus that decides every tick, so each tick has exactly one Runner and one Virus request (the host rules
// are per agent; the Virus team is covered in virus-team.test.js).
function startGame(script, { config = {}, scripts = {}, virus = null } = {}) {
  const t = createTestSession({ config: { ...ONE_VIRUS, maxTicks: null, initialLives: 9, ...config }, scripts });
  t.session.selectAgent('runner', file(script));
  if (virus !== null) t.session.selectAgent('virus', { ...file(virus), name: 'virus.js' });
  t.time.runAll();
  expect(t.view().agents.runner.status).toBe('ok');
  expect(t.session.start()).toEqual({ ok: true });
  const ctx = () => t.factory.contextsFor('runner').filter((c) => c.mode === 'game');
  return { ...t, ctx };
}

/** Runs until the current game context has received its first decide; returns the send time. */
function untilFirstRequest(g) {
  g.time.runUntil(() => g.ctx().length > 0 && decideMessages(g.ctx()[g.ctx().length - 1]).length > 0);
  const contexts = g.ctx();
  return decideMessages(contexts[contexts.length - 1])[0].at;
}

const ticks = (g) => g.session.getRecord().ticks;
const runnerOf = (entry) => ({ source: entry[1], reason: entry[2] });
const terminated = (g) => g.eventsOf('runner', 'terminated').map((e) => e.payload.streak);

/** A script that answers some requests on time and never answers the rest, by (game context index, call number). */
function selectiveScript(answer) {
  return {
    boot(sb, m) {
      if (m.mode === 'game') {
        sb.shared.games = (sb.shared.games ?? -1) + 1;
        sb.state.gameIndex = sb.shared.games;
      }
      sb.evaluated({}, 1);
      sb.booted({}, 1);
    },
    decide(sb, m) {
      sb.state.calls = (sb.state.calls ?? 0) + 1;
      const plan = answer(sb.state.gameIndex, sb.state.calls);
      if (plan === 'ok') sb.reply(m, 'STAY', 5, 6);
      else if (plan === 'late') sb.reply(m, 'STAY', 49, 80);
    },
  };
}

describe('agent host timing scenarios (test-strategy §5)', () => {
  it('#1 reply elapsedMs 10 arriving at 11 → algorithm; streak 0', () => {
    const g = startGame('fake:reply-after:10:11');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 10);
    expect(ticks(g)).toHaveLength(0);
    g.time.advanceTo(sent + 11);
    expect(ticks(g)).toHaveLength(1);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'algorithm', reason: null });
    expect(g.view().agents.runner.metrics).toMatchObject({ decisions: 1, decisionMsTotal: 10, timeouts: 0, terminations: 0 });
    expect(g.view().agents.runner.status).toBe('ok');
    expect(g.fallbacks('runner')).toEqual([]);
  });

  it('#2 elapsedMs 51 arriving at 52 → timeout; context kept; the next tick sends a new request', () => {
    const g = startGame('fake:reply-after:51:52');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 52);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'fallback', reason: 'timeout' });
    const [ctx] = g.ctx();
    expect(ctx.terminated).toBe(false);
    g.time.advanceTo(sent + 125);
    expect(decideMessages(ctx)).toHaveLength(2);
    expect(g.ctx()).toHaveLength(1);
    expect(g.fallbacks('runner', 'timeout')).toHaveLength(1);
  });

  it('#3 elapsedMs 49 arriving at 80, deadline on time at 75 → timeout; the reply at 80 is discarded silently', () => {
    const g = startGame('fake:reply-after:49:80');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 74);
    expect(ticks(g)).toHaveLength(0);
    g.time.advanceTo(sent + 75);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'fallback', reason: 'timeout' });
    g.time.advanceTo(sent + 80);
    expect(ticks(g)).toHaveLength(1);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'fallback', reason: 'timeout' });
    expect(g.eventsOf('runner', 'protocol_error')).toEqual([]);
    // The reply freed the context, so boundary 1 sends a new request instead of applying the busy rule.
    g.time.advanceTo(sent + 125);
    expect(decideMessages(g.ctx()[0])).toHaveLength(2);
  });

  it('#4 no reply → tick resolves at 75 as timeout; the next tick is timeout at once with no message sent (busy)', () => {
    const g = startGame('fake:never');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 74);
    expect(ticks(g)).toHaveLength(0);
    g.time.advanceTo(sent + 75);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'fallback', reason: 'timeout' });
    g.time.advanceTo(sent + 125);
    expect(ticks(g)).toHaveLength(2);
    expect(runnerOf(ticks(g)[1])).toEqual({ source: 'fallback', reason: 'timeout' });
    expect(decideMessages(g.ctx()[0])).toHaveLength(1);
    expect(g.fallbacks('runner', 'timeout').map((e) => e.payload.message)[1]).toMatch(/still working/);
  });

  it('#5 still no reply at 1,000 → terminated (streak 1); next boundary boots context 1 with reason "recovered"; timeout while it boots; recovered once booted', () => {
    const g = startGame('fake:never');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 999);
    expect(terminated(g)).toEqual([]);
    g.time.runUntil(() => terminated(g).length === 1);
    expect(g.time.now).toBe(sent + 1000);
    expect(terminated(g)).toEqual([1]);
    expect(g.ctx()[0].terminated).toBe(true);
    expect(g.ctx()).toHaveLength(1);
    // Boundary 8 (also at +1000) recovers.
    g.time.runUntil(() => g.ctx().length === 2);
    const boot = bootMessageOf(g.ctx()[1]);
    expect(boot.init.observation.reason).toBe('recovered');
    expect(boot.init.observation.tick).toBe(8);
    expect(boot.studentKey).toBe(deriveStreamKey(TEST_SEED, 'runner.student', 1));
    expect(runnerOf(ticks(g)[8])).toEqual({ source: 'fallback', reason: 'timeout' });
    expect(g.eventsOf('runner', 'recovered')).toEqual([]);
    g.time.advance(1);
    expect(g.eventsOf('runner', 'recovered').map((e) => e.payload)).toEqual([{ contextIndex: 1 }]);
    expect(g.view().agents.runner.metrics.terminations).toBe(1);
  });

  it('#6 three consecutive terminations → disabled from then on; fallback{disabled} once; status disabled', () => {
    const g = startGame('fake:never');
    g.runToTick(40);
    expect(terminated(g)).toEqual([1, 2, 3]);
    expect(g.fallbacks('runner', 'disabled')).toHaveLength(1);
    expect(g.ctx()).toHaveLength(3);
    const view = g.view().agents.runner;
    expect(view.status).toBe('disabled');
    expect(view.reason).toBe('disabled');
    expect(view.message).toMatch(/3 consecutive terminations/);
    const disabledFrom = g.fallbacks('runner', 'disabled')[0].tick;
    for (let i = disabledFrom; i < 40; i += 1) expect(runnerOf(ticks(g)[i])).toEqual({ source: 'fallback', reason: 'disabled' });
    expect(g.view().agents.runner.metrics.terminations).toBe(3);
  });

  it('#7 termination, valid answer, termination, termination → not disabled (the answer reset the streak)', () => {
    const g = startGame('fake:selective', {
      scripts: { selective: selectiveScript((gameIndex, call) => (gameIndex === 1 && call === 1 ? 'ok' : 'never')) },
    });
    g.time.runUntil(() => terminated(g).length === 3);
    expect(terminated(g)).toEqual([1, 1, 2]);
    g.runToTick(g.view().game.tick + 2);
    expect(g.fallbacks('runner', 'disabled')).toEqual([]);
    expect(g.view().agents.runner.status).not.toBe('disabled');
    expect(g.ctx()).toHaveLength(4);
    expect(ticks(g).some((entry) => entry[1] === 'algorithm')).toBe(true);
  });

  it('#8 termination, 5 frozen ticks, termination, 3 manual ticks, termination → disabled (frozen and manual leave the streak unchanged)', () => {
    const g = startGame('fake:never');
    g.time.runUntil(() => terminated(g).length === 1);
    let from = g.view().game.tick;
    expect(g.session.setFrozen('runner', true)).toMatchObject({ ok: true, mode: 'queued' });
    g.runToTick(from + 5);
    expect(g.session.setFrozen('runner', false).ok).toBe(true);
    g.time.runUntil(() => terminated(g).length === 2);
    from = g.view().game.tick;
    expect(g.session.setManual('runner', true).ok).toBe(true);
    g.runToTick(from + 3);
    expect(g.session.setManual('runner', false).ok).toBe(true);
    g.time.runUntil(() => terminated(g).length === 3);
    g.runToTick(g.view().game.tick + 2);
    expect(terminated(g)).toEqual([1, 2, 3]);
    expect(ticks(g).filter((e) => e[1] === 'frozen')).toHaveLength(5);
    expect(ticks(g).filter((e) => e[1] === 'manual')).toHaveLength(3);
    expect(g.fallbacks('runner', 'disabled')).toHaveLength(1);
    expect(g.view().agents.runner.status).toBe('disabled');
  });

  it('#9 host stall: jump 40 past the deadline before it runs, reply waiting with elapsedMs 30 → host_stall {lateMs 40}; accepted as algorithm', () => {
    const g = startGame('fake:reply-after:30:76');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 74);
    g.time.jump(41);
    g.time.runDue();
    expect(g.eventsOf('system', 'host_stall').map((e) => e.payload)).toEqual([{ role: 'runner', lateMs: 40 }]);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'algorithm', reason: null });
    expect(g.fallbacks('runner')).toEqual([]);
  });

  it('#10 as #9 but elapsedMs 60 → host_stall; timeout', () => {
    const g = startGame('fake:reply-after:60:76');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 74);
    g.time.jump(41);
    g.time.runDue();
    expect(g.eventsOf('system', 'host_stall')).toHaveLength(1);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'fallback', reason: 'timeout' });
  });

  it('#11 reply (elapsedMs 30) processed after the clock passed the deadline but before the deadline callback → accepted', () => {
    const g = startGame('fake:reply-after:30:74');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 70);
    g.time.jump(45);
    g.time.runDue();
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'algorithm', reason: null });
    expect(g.eventsOf('system', 'host_stall')).toEqual([]);
  });

  it('#12 hard limit while Paused → terminated while Paused; recovery boots at the next boundary (Step)', () => {
    const g = startGame('fake:never');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 100);
    expect(g.session.pause()).toEqual({ ok: true });
    expect(g.view().lifecycle).toBe('paused');
    g.time.advanceTo(sent + 1000);
    expect(terminated(g)).toEqual([1]);
    expect(g.view().lifecycle).toBe('paused');
    expect(g.ctx()).toHaveLength(1);
    g.time.advanceTo(sent + 5000);
    expect(g.ctx()).toHaveLength(1);
    const stepAt = g.time.now;
    expect(g.session.step()).toEqual({ ok: true });
    expect(g.ctx()).toHaveLength(2);
    expect(g.ctx()[1].createdAt).toBe(stepAt);
    expect(bootMessageOf(g.ctx()[1]).init.observation.reason).toBe('recovered');
    expect(g.view().lifecycle).toBe('paused');
    expect(ticks(g)).toHaveLength(2);
  });

  it('#13 a late reply after a judged timeout is discarded and does not reset the streak', () => {
    const g = startGame('fake:selective', {
      scripts: { selective: selectiveScript((gameIndex, call) => (gameIndex === 1 && call === 1 ? 'late' : 'never')) },
    });
    g.time.runUntil(() => terminated(g).length === 2);
    expect(terminated(g)).toEqual([1, 2]);
    expect(g.eventsOf('runner', 'protocol_error')).toEqual([]);
    expect(ticks(g).every((entry) => entry[1] !== 'algorithm')).toBe(true);
  });

  it('#14 Restart while a request is pending → gameGen++; contexts terminated; no callbacks from the old executor; fresh context index 0', () => {
    const g = startGame('fake:reply-after:30:40');
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 10);
    const before = g.view().gameGen;
    const [old] = g.ctx();
    expect(g.session.restart()).toEqual({ ok: true });
    expect(g.view().gameGen).toBe(before + 1);
    expect(old.terminated).toBe(true);
    g.time.advanceTo(sent + 200);
    expect(old.delivered.some((m) => m.type === 'decision')).toBe(false);
    expect(g.ctx()).toHaveLength(2);
    const boot = bootMessageOf(g.ctx()[1]);
    expect(boot.gameGen).toBe(before + 1);
    expect(boot.init.observation.reason).toBe('start');
    expect(boot.init.observation.tick).toBe(0);
    expect(boot.studentKey).toBe(deriveStreamKey(TEST_SEED, 'runner.student', 0));
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'algorithm', reason: null });
  });

  it('#15 create() returns null during recovery → crashed for the rest of the game; status error; the event once more', () => {
    const g = startGame('fake:crash-on-decide');
    untilFirstRequest(g);
    g.time.runUntil(() => ticks(g).length === 1);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'fallback', reason: 'crashed' });
    expect(g.fallbacks('runner', 'crashed')).toHaveLength(1);
    g.factory.mode = 'null';
    g.runToTick(10);
    for (let i = 1; i < 10; i += 1) expect(runnerOf(ticks(g)[i])).toEqual({ source: 'fallback', reason: 'crashed' });
    const crashed = g.fallbacks('runner', 'crashed');
    expect(crashed).toHaveLength(2);
    expect(crashed[1].tick).toBe(1);
    expect(crashed[1].payload.message).toMatch(/could not be created/);
    expect(g.view().agents.runner.status).toBe('error');
    expect(g.view().agents.runner.reason).toBe('crashed');
  });

  it('#16 onError after evaluated, 3 times in a row with no answered request → crashed each tick, then final (guard)', () => {
    const g = startGame('fake:crash-after-evaluated');
    g.runToTick(10);
    for (let i = 0; i < 10; i += 1) expect(runnerOf(ticks(g)[i])).toEqual({ source: 'fallback', reason: 'crashed' });
    expect(g.ctx()).toHaveLength(3);
    const crashed = g.fallbacks('runner', 'crashed');
    expect(crashed.map((e) => e.tick)).toEqual([0, 1, 2, 2]);
    expect(crashed[3].payload.message).toMatch(/crashed 3 times in a row/);
    expect(g.view().agents.runner.status).toBe('error');
    expect(g.eventsOf('runner', 'recovered')).toEqual([]);
  });

  it('#17 init runs past 2,000 ms at Start → init_error for the game; tick 0 waits at most 2,000 ms', () => {
    const t = createTestSession({ config: { maxTicks: null, initialLives: 9 } });
    t.session.selectAgent('runner', file('fake:init-loop'));
    t.time.runAll();
    expect(t.view().agents.runner.status).toBe('ok');
    t.session.start();
    const startedAt = t.time.now;
    expect(t.view().starting).toBe(true);
    expect(t.view().agents.runner.status).toBe('loading');
    t.time.advanceTo(startedAt + 1999);
    expect(t.session.getRecord().ticks).toHaveLength(0);
    t.time.advanceTo(startedAt + 2000);
    expect(t.view().starting).toBe(false);
    expect(t.session.getRecord().ticks).toHaveLength(1);
    expect(t.session.getRecord().ticks[0].slice(1, 3)).toEqual(['fallback', 'init_error']);
    t.runToTick(20);
    expect(t.fallbacks('runner', 'init_error')).toHaveLength(1);
    expect(t.view().agents.runner).toMatchObject({ status: 'error', reason: 'init_error' });
    expect(t.view().agents.runner.message).toMatch(/init ran past the 2,000 ms load budget/);
  });

  it('#18 top-level loop in the game context (the check had passed) → load_error for the game', () => {
    const t = createTestSession({ config: { maxTicks: null, initialLives: 9 } });
    t.session.selectAgent('runner', file('fake:game-top-level-loop'));
    t.time.runAll();
    expect(t.view().agents.runner.status).toBe('ok');
    t.session.start();
    t.runToTick(5);
    expect(t.session.getRecord().ticks.every((e) => e[2] === 'load_error')).toBe(true);
    expect(t.fallbacks('runner', 'load_error')).toHaveLength(1);
    expect(t.view().agents.runner).toMatchObject({ status: 'error', reason: 'load_error' });
  });

  it('#19 disabled agent, then Restart → re-enabled; streak 0', () => {
    const g = startGame('fake:never');
    g.runToTick(40);
    expect(g.view().agents.runner.status).toBe('disabled');
    expect(g.session.restart()).toEqual({ ok: true });
    expect(g.view().agents.runner.status).not.toBe('disabled');
    const sent = untilFirstRequest(g);
    expect(g.ctx()).toHaveLength(4);
    g.time.advanceTo(sent + 75);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'fallback', reason: 'timeout' });
    const before = terminated(g).length;
    g.time.runUntil(() => terminated(g).length === before + 1);
    expect(terminated(g).at(-1)).toBe(1);
  });

  it('#20 pause() with both requests outstanding at 10 ms → pausePending at once; Paused at 75 (timeout); queued interventions applied at once', () => {
    const g = startGame('fake:never', { virus: 'fake:never' });
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 10);
    expect(g.session.pause()).toEqual({ ok: true });
    expect(g.view()).toMatchObject({ lifecycle: 'running', pausePending: true });
    expect(g.session.pause().error.code).toBe('pause_pending');
    expect(g.session.setFrozen('virus', true)).toMatchObject({ ok: true, mode: 'queued' });
    g.time.advanceTo(sent + 74);
    expect(g.view()).toMatchObject({ lifecycle: 'running', pausePending: true });
    g.time.advanceTo(sent + 75);
    expect(g.view()).toMatchObject({ lifecycle: 'paused', pausePending: false });
    expect(ticks(g)).toHaveLength(1);
    expect(ticks(g)[0]).toEqual([expect.any(String), 'fallback', 'timeout', expect.any(String), 'fallback', 'timeout']);
    const freeze = g.eventsOf('gm', 'freeze');
    expect(freeze).toHaveLength(1);
    expect(freeze[0]).toMatchObject({ tick: 1, payload: { role: 'virus', on: true, outcome: 'applied' } });
    expect(g.view().game.viruses[0].frozen).toBe(true);
    expect(g.view().pending).toEqual([]);
  });

  it('#21 T = 1,000 → hard limit = max(1,000, 10,000) = 10,000 ms', () => {
    expect(hardLimitMs(1000)).toBe(10000);
    expect(hardLimitMs(50)).toBe(1000);
    expect(hardLimitMs(100)).toBe(1000);
    const g = startGame('fake:never', { config: { decisionTimeoutMs: 1000 } });
    const sent = untilFirstRequest(g);
    g.time.advanceTo(sent + 1024);
    expect(ticks(g)).toHaveLength(0);
    g.time.advanceTo(sent + 1025);
    expect(runnerOf(ticks(g)[0])).toEqual({ source: 'fallback', reason: 'timeout' });
    g.time.advanceTo(sent + 9999);
    expect(terminated(g)).toEqual([]);
    g.time.advanceTo(sent + 10000);
    expect(terminated(g)).toEqual([1]);
  });
});

describe('crash guard regressions (R-3, AC-24)', () => {
  /**
   * Every game context boots, then crashes (onError after `evaluated`) 90 ms after its first request. With
   * `lateReply`, game contexts after the first also answer that request at 80 ms with elapsedMs 49: after the
   * deadline (75 ms) has judged it `timeout`, so the reply is discarded.
   */
  function crashingScript({ lateReply }) {
    return {
      boot(sb, m) {
        if (m.mode === 'game') {
          sb.shared.games = (sb.shared.games ?? -1) + 1;
          sb.state.gameIndex = sb.shared.games;
        }
        sb.evaluated({}, 1);
        sb.booted({}, 1);
      },
      decide(sb, m) {
        if (lateReply && sb.state.gameIndex > 0) sb.reply(m, 'STAY', 49, 80);
        sb.error('The worker was terminated by the browser', null, 90);
      },
    };
  }

  function play(lateReply) {
    const g = startGame('fake:crashing', { scripts: { crashing: crashingScript({ lateReply }) } });
    g.runToTick(30);
    return g;
  }

  it('a discarded late reply does not reset the crash streak: crash, late reply, crash, late reply, crash → crashed', () => {
    const late = play(true);
    const control = play(false);

    // The late replies really arrived, and were discarded without a protocol error.
    const lateDecisions = late.ctx().flatMap((c) => c.delivered.filter((m) => m.type === 'decision'));
    expect(lateDecisions).toHaveLength(2);
    expect(late.eventsOf('runner', 'protocol_error')).toEqual([]);

    // The guard trips after 3 crashes: 2 recoveries, then crashed for the rest of the game.
    for (const g of [late, control]) {
      expect(g.ctx()).toHaveLength(3);
      expect(g.view().agents.runner).toMatchObject({ status: 'error', reason: 'crashed' });
      expect(g.fallbacks('runner', 'crashed').at(-1).payload.message).toMatch(/crashed 3 times in a row/);
    }
    // Exactly as if there had been no late replies.
    const summary = (g) => g.events.filter((e) => e.category === 'runner').map((e) => [e.tick, e.type, e.payload]);
    expect(summary(late)).toEqual(summary(control));
    expect(ticks(late)).toEqual(ticks(control));
  });
});
