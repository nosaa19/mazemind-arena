// Pause, Resume, Step, Stop and Restart (AC-10, AC-12, AC-23, AC-65; architecture "Control flow" §6).
import { describe, expect, it } from 'vitest';
import { decideMessages } from '../support/fake-executor.js';
import { createTestSession } from '../support/fake-time.js';

const SHA = 'b'.repeat(64);
const file = (text) => ({ kind: 'file', name: 'agent.js', size: 9, text, sha256: SHA });

function game({ runner = null, virus = null, config = {} } = {}) {
  const t = createTestSession({ config: { maxTicks: null, initialLives: 9, ...config } });
  if (runner !== null) t.session.selectAgent('runner', file(runner));
  if (virus !== null) t.session.selectAgent('virus', file(virus));
  t.time.runAll();
  expect(t.session.start()).toEqual({ ok: true });
  const gameCtx = (role) => t.factory.contextsFor(role).find((c) => c.mode === 'game');
  return { ...t, gameCtx };
}

const ticks = (t) => t.session.getRecord().ticks;

describe('Pause (AC-12)', () => {
  it('sets pausePending synchronously, starts no new tick, and is Paused by T + 25', () => {
    const t = game({ runner: 'fake:reply-after:40' });
    t.time.runUntil(() => decideMessages(t.gameCtx('runner')).length === 3);
    const sent = decideMessages(t.gameCtx('runner'))[2].at;
    t.time.advanceTo(sent + 5);
    expect(t.session.pause()).toEqual({ ok: true });
    const view = t.view();
    expect(view).toMatchObject({ lifecycle: 'running', pausePending: true });
    expect(t.eventsOf('gm', 'pause')).toHaveLength(1);
    t.time.advanceTo(sent + 41);
    expect(t.view()).toMatchObject({ lifecycle: 'paused', pausePending: false });
    expect(t.time.now).toBeLessThanOrEqual(sent + 75);
    t.time.advance(5000);
    expect(ticks(t)).toHaveLength(3);
    expect(decideMessages(t.gameCtx('runner'))).toHaveLength(3);
  });

  it('pauses at once between ticks (no tick in progress)', () => {
    const t = game();
    t.runToTick(5);
    t.time.advance(20);
    t.session.pause();
    expect(t.view()).toMatchObject({ lifecycle: 'paused', pausePending: false });
    t.time.advance(10000);
    expect(t.view().game.tick).toBe(5);
  });

  it('applies interventions queued during "Pausing…" as soon as the game is Paused', () => {
    const t = game({ runner: 'fake:reply-after:40' });
    t.time.runUntil(() => decideMessages(t.gameCtx('runner')).length === 2);
    t.session.pause();
    const teleport = t.session.teleport('virus', 1, 1);
    expect(teleport).toMatchObject({ ok: true, mode: 'queued' });
    expect(t.view().pending).toHaveLength(1);
    t.runUntilLifecycle('paused');
    expect(t.view().pending).toEqual([]);
    const [event] = t.eventsOf('gm', 'teleport');
    expect(event).toMatchObject({ tick: 2, payload: { role: 'virus', to: { x: 1, y: 1 } } });
    expect(t.session.getRecord().interventions[0]).toMatchObject({ seq: 1, boundary: 2, type: 'teleport' });
  });

  it('Resume continues from the next tick, skipping and repeating nothing', () => {
    const t = game({ runner: 'fake:reply' });
    t.runToTick(7);
    t.session.pause();
    t.time.advance(3000);
    expect(t.session.resume()).toEqual({ ok: true });
    expect(t.view().lifecycle).toBe('running');
    t.runToTick(15);
    const observed = decideMessages(t.gameCtx('runner')).map((p) => p.message.observation.tick);
    expect(observed).toEqual([...Array(15).keys()]);
    expect(ticks(t)).toHaveLength(15);
    expect(t.eventsOf('gm', 'resume')).toHaveLength(1);
  });

  it('a pause during "starting" waits for the boot, then is Paused before tick 0', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.selectAgent('runner', file('fake:reply'));
    t.time.runAll();
    t.session.start();
    expect(t.view()).toMatchObject({ lifecycle: 'running', starting: true });
    t.session.pause();
    expect(t.view().pausePending).toBe(true);
    t.time.advance(5);
    expect(t.view()).toMatchObject({ lifecycle: 'paused', starting: false, pausePending: false });
    expect(ticks(t)).toEqual([]);
  });
});

describe('Step (AC-65)', () => {
  it('advances exactly one tick and stays Paused; it is gated while it resolves', () => {
    const t = game({ runner: 'fake:reply-after:30' });
    t.runToTick(4);
    t.session.pause();
    t.runUntilLifecycle('paused');
    const before = t.view().game.tick;
    expect(t.session.step()).toEqual({ ok: true });
    expect(t.view()).toMatchObject({ lifecycle: 'paused', stepInProgress: true });
    expect(t.session.step()).toMatchObject({ ok: false, error: { code: 'step_in_progress' } });
    const edit = t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[1, 2]] });
    expect(edit.mode).toBe('queued');
    t.time.advance(31);
    expect(t.view()).toMatchObject({ lifecycle: 'paused', stepInProgress: false });
    expect(t.view().game.tick).toBe(before + 1);
    // An intervention issued during the step applies when it completes.
    expect(t.eventsOf('gm', 'edit')[0].tick).toBe(before + 1);
    t.time.advance(5000);
    expect(t.view().game.tick).toBe(before + 1);
    t.session.step();
    t.time.advance(31);
    expect(t.view().game.tick).toBe(before + 2);
    expect(t.eventsOf('gm', 'step')).toHaveLength(2);
  });

  it('with instant agents, a step resolves inside the command', () => {
    const t = game();
    t.session.pause();
    const before = t.view().game.tick;
    t.session.step();
    expect(t.view()).toMatchObject({ lifecycle: 'paused', stepInProgress: false });
    expect(t.view().game.tick).toBe(before + 1);
  });

  it('a step that ends the game ends it', () => {
    const t = game({ config: { maxTicks: 100 } });
    t.runToTick(99);
    t.session.pause();
    t.session.step();
    expect(t.view()).toMatchObject({ lifecycle: 'ended', endReason: 'time_limit' });
  });
});

describe('Stop and Restart are synchronous (AC-10, AC-23)', () => {
  it('Stop ends the game with stopped_by_gm at once, keeping the last completed tick', () => {
    const t = game({ runner: 'fake:never' });
    t.runToTick(3);
    const tick = t.view().game.tick;
    expect(t.session.stop()).toEqual({ ok: true });
    expect(t.view()).toMatchObject({ lifecycle: 'ended', endReason: 'stopped_by_gm', pausePending: false });
    expect(t.view().game.tick).toBe(tick);
    expect(t.gameCtx('runner').terminated).toBe(true);
    const types = t.events.slice(-2).map((e) => `${e.category}/${e.type}`);
    expect(types).toEqual(['gm/stop', 'game/game_end']);
    expect(t.eventsOf('game', 'game_end')[0].payload).toEqual({ reason: 'stopped_by_gm', score: t.view().game.score, lives: t.view().game.lives, role: null });
    expect(t.session.getRecord().end).toEqual({ boundary: tick, reason: 'stopped_by_gm' });
    t.time.runAll();
    expect(t.view().game.tick).toBe(tick);
  });

  it('Restart starts a new game at once: new gameGen, tick 0, fresh contexts', () => {
    const t = game({ runner: 'fake:reply' });
    t.runToTick(5);
    const gen = t.view().gameGen;
    expect(t.session.restart()).toEqual({ ok: true });
    expect(t.view().gameGen).toBe(gen + 1);
    expect(t.view().lifecycle).toBe('running');
    expect(t.view().starting).toBe(true);
    expect(t.view().game.tick).toBe(0);
    expect(t.factory.contextsFor('runner').filter((c) => c.mode === 'game' && !c.terminated)).toHaveLength(1);
    t.runToTick(3);
    expect(t.session.getRecord().ticks).toHaveLength(3);
    expect(t.eventsOf('gm', 'restart')[0].payload).toEqual({ seed: t.view().settings.seed, config: expect.any(Object) });
  });

  it('increments gameGen on Start and Restart only', () => {
    const t = createTestSession({});
    expect(t.view().gameGen).toBe(0);
    t.session.start();
    expect(t.view().gameGen).toBe(1);
    t.session.pause();
    t.session.resume();
    t.session.stop();
    expect(t.view().gameGen).toBe(1);
    t.session.restart();
    expect(t.view().gameGen).toBe(2);
  });
});
