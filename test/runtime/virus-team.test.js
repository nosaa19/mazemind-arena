// The Virus team through the runtime (rules 2.0.0): every Virus runs its own copy of the Virus program in its own
// sandbox context, with its own PRNG stream; the load check runs once; a resting Virus is never asked; the GM's
// teleport, freeze and manual control pick a Virus by index; the role view and metrics sum up the team.
import { describe, expect, it } from 'vitest';
import { deriveStreamKey } from '../../engine/index.js';
import { playerColumn } from '../../ui/model/players.js';
import { TEST_SEED } from '../support/configs.js';
import { bootMessageOf, decideMessages } from '../support/fake-executor.js';
import { createTestSession } from '../support/fake-time.js';

const SHA = 'c'.repeat(64);
const virusFile = (text) => ({ kind: 'file', name: 'virus.js', size: 64, text, sha256: SHA });

/** Answers at once, except that the Virus whose selfIndex is `args[0]` throws on every decision. */
const ONE_BAD_VIRUS = {
  boot: (sb) => { sb.evaluated(); sb.booted(); },
  decide(sb, m) {
    if (m.observation.selfIndex === Number(sb.args[0])) sb.fail(m, 'exception', 'decideMove threw: Error: boom', 1, 1);
    else sb.reply(m, m.observation.availableMoves[0] ?? 'STAY', 1, 1);
  },
};

function startTeam({ config = {}, virus = 'fake:reply', scripts = {} } = {}) {
  const t = createTestSession({ config: { maxTicks: null, initialLives: 9, ...config }, scripts: { 'one-bad-virus': ONE_BAD_VIRUS, ...scripts } });
  expect(t.session.selectAgent('virus', virusFile(virus))).toEqual({ ok: true });
  t.time.runAll();
  expect(t.session.start()).toEqual({ ok: true });
  return t;
}

const gameContexts = (t, role) => t.factory.contextsFor(role).filter((c) => c.mode === 'game');

describe('one sandbox per Virus', () => {
  it('runs one load check for the role, then one game context per Virus, each on its own student stream', () => {
    const t = startTeam();
    t.runToTick(3);
    const checks = t.factory.contextsFor('virus').filter((c) => c.mode === 'check');
    expect(checks).toHaveLength(1);
    const contexts = gameContexts(t, 'virus');
    expect(contexts).toHaveLength(4);
    const streams = ['virus.student', 'virus2.student', 'virus3.student', 'virus4.student'];
    expect(contexts.map((c) => bootMessageOf(c).studentKey)).toEqual(streams.map((s) => deriveStreamKey(TEST_SEED, s, 0)));
    // Each copy is told which Virus it is, from init on.
    expect(contexts.map((c) => bootMessageOf(c).init.observation.selfIndex)).toEqual([0, 1, 2, 3]);
    expect(t.eventsOf('virus', 'loaded')).toHaveLength(1);
    t.session.stop();
  });

  it('follows the number of Viruses in the settings', () => {
    const t = startTeam({ config: { virusCount: 2 } });
    t.runToTick(2);
    expect(gameContexts(t, 'virus')).toHaveLength(2);
    expect(t.view().game.viruses.map((v) => v.index)).toEqual([0, 1]);
    expect(t.session.getRecord().ticks[0]).toHaveLength(9);
    t.session.stop();
  });

  it('never asks a Virus on its resting ticks: not before its release, and not when its speed rests it', () => {
    const t = startTeam({ config: { virusReleaseTicks: 8, virusSpeedPercent: 75 } });
    t.runToTick(30);
    const decidedTicks = gameContexts(t, 'virus').map((c) => decideMessages(c).map((d) => d.message.observation.tick));
    // At 75% the team rests on ticks 0, 4, 8, …; Virus n is released at tick 8 × (n − 1).
    const expected = (release) => Array.from({ length: 30 }, (_, tick) => tick).filter((tick) => tick >= release && tick % 4 !== 0);
    expect(decidedTicks).toEqual([0, 8, 16, 24].map(expected));
    const ticks = t.session.getRecord().ticks;
    expect(ticks[0].slice(3)).toEqual(['STAY', 'resting', null, 'STAY', 'resting', null, 'STAY', 'resting', null, 'STAY', 'resting', null]);
    // Each observation tells the Runner which Viruses move this tick.
    expect(t.view().game.viruses.map((v) => v.releaseInTicks)).toEqual([0, 0, 0, 0]);
    t.session.stop();
  });

  it('sums the team in the Virus metrics: every Virus decision counts, resting ticks count nowhere', () => {
    const t = startTeam();
    t.runToTick(40);
    const ticks = t.session.getRecord().ticks;
    const virusSources = ticks.flatMap((row) => row.filter((_, i) => i >= 3 && i % 3 === 1));
    const decided = virusSources.filter((s) => s === 'algorithm').length;
    expect(decided).toBeGreaterThan(40);
    expect(t.view().agents.virus.metrics).toMatchObject({ decisions: decided, fallbacksTotal: 0 });
    t.session.stop();
  });

  it('names the Virus that fell back, in the Event Log and in the role view', () => {
    const t = startTeam({ virus: 'fake:one-bad-virus:2' });
    // Virus 3 (index 2) is released at tick 16.
    t.runToTick(30);
    const fallbacks = t.fallbacks('virus');
    expect(fallbacks.length).toBeGreaterThan(0);
    expect(fallbacks.every((e) => e.payload.index === 2 && e.payload.reason === 'exception')).toBe(true);
    t.session.pause();
    t.runUntilLifecycle('paused');
    const view = t.view().agents.virus;
    expect(view).toMatchObject({ status: 'fallback', reason: 'exception', virusIndex: 2 });
    // Taking control of another Virus changes the status, not whose error it is.
    t.session.setManual('virus', true, 0);
    const steered = t.view().agents.virus;
    expect(steered).toMatchObject({ status: 'manual', reason: 'exception', virusIndex: 2 });
    expect(playerColumn('virus', steered).message).toBe('Virus 3: decideMove threw: Error: boom');
    t.session.stop();
  });
});

describe('GM controls pick a Virus by index', () => {
  it('teleport, freeze and manual control act on the Virus at `index` only', () => {
    const t = startTeam();
    t.runToTick(2);
    t.session.pause();
    t.runUntilLifecycle('paused');
    expect(t.session.teleport('virus', 1, 1, 2)).toMatchObject({ ok: true, mode: 'immediate' });
    expect(t.session.setFrozen('virus', true, 1)).toMatchObject({ ok: true });
    expect(t.session.setManual('virus', true, 3)).toMatchObject({ ok: true });
    expect(t.session.setManualDirection('virus', 'UP', 3)).toMatchObject({ ok: true });
    const { viruses } = t.view().game;
    expect(viruses[2]).toMatchObject({ x: 1, y: 1 });
    expect(viruses.map((v) => v.frozen)).toEqual([false, true, false, false]);
    expect(viruses.map((v) => v.manual)).toEqual([false, false, false, true]);
    expect(viruses[3].manualDirection).toBe('UP');
    expect(t.view().agents.virus).toMatchObject({ status: 'manual', virusIndex: 3 });
    const gm = t.eventsOf('gm').filter((e) => ['teleport', 'freeze', 'manual', 'manual_direction'].includes(e.type)).map((e) => [e.type, e.payload.index]);
    expect(gm).toEqual([['teleport', 2], ['freeze', 1], ['manual', 3], ['manual_direction', 3]]);
    const recorded = t.session.getRecord().interventions.map((e) => [e.type, e.index]);
    expect(recorded).toEqual([['teleport', 2], ['freeze', 1], ['manual', 3], ['manualDirection', 3]]);
    t.session.stop();
  });

  it('refuses an index that names no Virus of the game, and any index but 0 for the Runner', () => {
    const t = startTeam({ config: { virusCount: 2 } });
    t.runToTick(1);
    expect(t.session.setFrozen('virus', true, 2).error).toMatchObject({ code: 'invalid_argument', details: { min: 0, max: 1 } });
    expect(t.session.teleport('virus', 1, 1, -1).error.code).toBe('invalid_argument');
    expect(t.session.setManual('virus', true, 1.5).error.code).toBe('invalid_argument');
    expect(t.session.setFrozen('runner', true, 1).error.code).toBe('invalid_argument');
    expect(t.session.setFrozen('virus', true)).toMatchObject({ ok: true });
    t.session.stop();
  });

  it('the role is Frozen only when every Virus is frozen', () => {
    const t = startTeam({ config: { virusCount: 2 } });
    t.runToTick(1);
    t.session.pause();
    t.runUntilLifecycle('paused');
    t.session.setFrozen('virus', true, 0);
    expect(t.view().agents.virus.status).not.toBe('frozen');
    t.session.setFrozen('virus', true, 1);
    expect(t.view().agents.virus.status).toBe('frozen');
    t.session.stop();
  });
});
