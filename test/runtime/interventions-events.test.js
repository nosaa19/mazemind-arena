// Every GM action gives exactly one gm event (AC-53), and drops give exactly one intervention_dropped each (AC-84).
// Also the in-game intervention rules: teleport (AC-50), freeze (AC-51) and manual control (AC-52).
import { describe, expect, it } from 'vitest';
import { LOG_EVENT_TYPES } from '../../engine/index.js';
import { ONE_VIRUS } from '../support/configs.js';
import { mapFrom } from '../support/engine-game.js';
import { decideMessages } from '../support/fake-executor.js';
import { createTestSession } from '../support/fake-time.js';

const SHA = '9'.repeat(64);
const ROOM_ROWS = Object.freeze(['#######', '#.....#', '#.___.#', '#.___.#', '#.___.#', '#.....#', '#######']);
const ROOM = Object.freeze({ ...mapFrom([...ROOM_ROWS], [1, 1], [5, 5]), name: 'Room' });
const ROOM_META = Object.freeze({ name: 'Room', origin: 'bundled', bundledId: 'room' });
const roomFile = JSON.stringify({ formatVersion: 1, name: 'Imported', width: 7, height: 7, rows: ROOM_ROWS, spawns: { runner: { x: 1, y: 1 }, virus: { x: 5, y: 5 } } });

// One Virus that moves every tick: these are the per-agent intervention rules (the team's are in virus-team.test.js).
function room(config = {}) {
  return createTestSession({ map: ROOM, mapMeta: ROOM_META, config: { ...ONE_VIRUS, maxTicks: null, initialLives: 9, ...config } });
}

/** gm events since `from` (an index into t.events). */
const gmSince = (t, from) => t.events.slice(from).filter((e) => e.category === 'gm');

describe('exactly one gm event per GM action (AC-53)', () => {
  it('each command and each intervention type, once', () => {
    const t = room();
    const once = (label, run, type) => {
      const from = t.events.length;
      const result = run();
      expect(result === undefined || result.ok, label).toBe(true);
      const gm = gmSince(t, from);
      expect(gm.map((e) => e.type), label).toEqual([type]);
      expect(gm[0].actor).toBe('gm');
      expect(typeof gm[0].at).toBe('string');
      return gm[0];
    };
    // Ready: session actions (tick null).
    once('settings', () => t.session.updateSettings({ foodPoints: 20 }), 'settings');
    once('speed', () => t.session.setSpeed(2), 'speed');
    once('algorithm', () => t.session.selectAgent('runner', { kind: 'file', name: 'r.js', size: 9, text: 'fake:reply', sha256: SHA }), 'algorithm_selected');
    t.time.runAll();
    once('new map', () => t.session.newMap(7, 7), 'map_new');
    once('load map', () => t.session.loadMap(ROOM, { name: 'Room', origin: 'library' }), 'map_load');
    once('import map', () => t.session.importMap(roomFile, 'imported.json'), 'map_import');
    once('session stroke', () => t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[3, 3]] }), 'edit');
    once('session fill', () => t.session.edit({ kind: 'fill', tile: 'POWER', x: 1, y: 1 }), 'edit');
    once('session undo', () => t.session.undo(), 'undo');
    once('session spawn', () => t.session.edit({ kind: 'spawn', role: 'virus', x: 4, y: 4 }), 'spawn_move');
    once('map saved', () => t.session.logUiEvent('map_saved', { name: 'Imported' }), 'map_saved');
    once('map exported', () => t.session.logUiEvent('map_exported', { name: 'Imported' }), 'map_exported');
    once('map duplicated', () => t.session.logUiEvent('map_duplicated', { name: 'Imported copy' }), 'map_duplicated');
    once('map deleted', () => t.session.logUiEvent('map_deleted', { name: 'Imported copy' }), 'map_deleted');
    // A game, Paused so interventions apply at once.
    const start = once('start', () => t.session.start(), 'start');
    expect(start.tick).toBeNull();
    t.runToTick(2);
    once('pause', () => t.session.pause(), 'pause');
    const stroke = once('stroke', () => t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[2, 3], [3, 4]] }), 'edit');
    expect(stroke).toMatchObject({ tick: 2, payload: { seq: 1, kind: 'stroke', tile: 'WALL', outcome: 'applied' } });
    once('fill', () => t.session.edit({ kind: 'fill', tile: 'PATH', x: 4, y: 3 }), 'edit');
    once('undo', () => t.session.undo(), 'undo');
    once('spawn', () => t.session.edit({ kind: 'spawn', role: 'runner', x: 2, y: 2 }), 'spawn_move');
    const virus = t.view().game.viruses[0];
    once('teleport', () => t.session.teleport('runner', 3, 2), 'teleport');
    const rejected = once('rejected teleport', () => t.session.teleport('runner', virus.x, virus.y), 'teleport');
    expect(rejected.payload).toMatchObject({ outcome: 'rejected', reason: 'occupied' });
    once('freeze', () => t.session.setFrozen('virus', true), 'freeze');
    once('unfreeze', () => t.session.setFrozen('virus', false), 'freeze');
    once('manual on', () => t.session.setManual('virus', true), 'manual');
    once('manual direction', () => t.session.setManualDirection('virus', 'UP'), 'manual_direction');
    once('manual off', () => t.session.setManual('virus', false), 'manual');
    once('step', () => t.session.step(), 'step');
    once('resume', () => t.session.resume(), 'resume');
    once('restart', () => t.session.restart(), 'restart');
    once('stop', () => t.session.stop(), 'stop');
    // Every gm type in the catalogue has been produced.
    const produced = new Set(t.eventsOf('gm').map((e) => e.type));
    expect([...produced].sort()).toEqual([...LOG_EVENT_TYPES.gm].sort());
  });

  it('derived effects are game events, not gm events (AC-53 "Derived events are separate")', () => {
    const t = room();
    t.session.start();
    t.session.pause();
    const runner = t.view().game.runner;
    const from = t.events.length;
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[runner.x, runner.y]] });
    const after = t.events.slice(from).map((e) => `${e.category}/${e.type}`);
    expect(after).toEqual(['gm/edit', 'game/displaced']);
    expect(t.events.at(-1).payload).toMatchObject({ role: 'runner', cause: 'edit', from: { x: runner.x, y: runner.y } });
  });

  it('one queued item dropped by Stop gives exactly one intervention_dropped, and no gm event for it', () => {
    const t = room();
    t.session.start();
    expect(t.session.setFrozen('runner', true)).toMatchObject({ ok: true, mode: 'queued' });
    const from = t.events.length;
    t.session.stop();
    const after = t.events.slice(from).map((e) => `${e.category}/${e.type}`);
    expect(after).toEqual(['gm/stop', 'system/intervention_dropped', 'game/game_end']);
    expect(t.eventsOf('system', 'intervention_dropped')[0]).toMatchObject({ tick: 1, payload: { seq: 1, kind: 'freeze', cause: 'stop' } });
    expect(t.eventsOf('gm', 'freeze')).toEqual([]);
  });

  it('Restart logs gm restart, then one intervention_dropped per queued item', () => {
    const t = room();
    t.session.start();
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[3, 3]] });
    t.session.setManual('runner', true);
    const from = t.events.length;
    t.session.restart();
    const after = t.events.slice(from).filter((e) => e.category !== 'game').map((e) => `${e.category}/${e.type}`);
    expect(after.slice(0, 3)).toEqual(['gm/restart', 'system/intervention_dropped', 'system/intervention_dropped']);
    t.session.stop();
  });
});

describe('teleport (AC-50)', () => {
  it('is validated when it applies: off-grid, Wall and the other agent\'s cell are rejected; it collects no food', () => {
    const t = room();
    t.session.start();
    t.session.pause();
    const [virus] = t.view().game.viruses;
    for (const [x, y] of [[9, 9], [0, 0], [virus.x, virus.y]]) {
      expect(t.session.teleport('runner', x, y)).toMatchObject({ ok: true, mode: 'immediate' });
    }
    expect(t.eventsOf('gm', 'teleport').map((e) => e.payload.reason)).toEqual(['out_of_bounds', 'wall', 'occupied']);
    const score = t.view().game.score;
    const target = { x: 3, y: 5 };
    expect(t.view().game.rows[5][3]).toBe('.');
    t.session.teleport('runner', target.x, target.y);
    const [, , , applied] = t.eventsOf('gm', 'teleport');
    expect(applied.payload).toMatchObject({ outcome: 'applied', to: target });
    expect(t.view().game.runner).toMatchObject(target);
    expect(t.view().game.rows[5][3]).toBe('.');
    expect(t.view().game.score).toBe(score);
    expect(t.eventsOf('game', 'teleported').at(-1).payload).toMatchObject({ role: 'runner', to: target });
  });

  it('while Running, the target is checked against the state at the boundary, not when it was issued', () => {
    const t = room();
    t.session.start();
    t.session.pause();
    t.session.setFrozen('virus', true);
    t.session.resume();
    const issued = t.session.teleport('runner', 3, 3);
    t.session.teleport('virus', 3, 3);
    expect(issued.mode).toBe('queued');
    t.runToTick(t.view().game.tick + 1);
    expect(t.eventsOf('gm', 'teleport').map((e) => [e.payload.role, e.payload.outcome, e.payload.reason])).toEqual([
      ['runner', 'applied', null], ['virus', 'rejected', 'occupied'],
    ]);
    t.session.stop();
  });
});

describe('freeze (AC-51)', () => {
  it('a frozen agent STAYs with source frozen, its algorithm is not called, and its metrics do not move', () => {
    const t = room();
    t.session.selectAgent('runner', { kind: 'file', name: 'r.js', size: 9, text: 'fake:reply', sha256: SHA });
    t.time.runAll();
    t.session.start();
    t.runToTick(3);
    const ctx = t.factory.contextsFor('runner').find((c) => c.mode === 'game');
    t.session.setFrozen('runner', true);
    t.runToTick(4);
    const before = { decides: decideMessages(ctx).length, metrics: t.view().agents.runner.metrics, at: { ...t.view().game.runner } };
    t.runToTick(12);
    expect(decideMessages(ctx)).toHaveLength(before.decides);
    expect(t.view().agents.runner.metrics).toEqual(before.metrics);
    const record = t.session.getRecord().ticks;
    for (let i = 4; i < 12; i += 1) expect(record[i].slice(0, 3)).toEqual(['STAY', 'frozen', null]);
    expect(t.view().game.runner).toMatchObject({ frozen: true });
    t.session.setFrozen('runner', false);
    t.runToTick(14);
    expect(decideMessages(ctx).length).toBeGreaterThan(before.decides);
    t.session.stop();
  });

  it('a frozen agent can still be captured', () => {
    const t = room();
    t.session.start();
    t.session.pause();
    t.session.setFrozen('runner', true);
    t.session.teleport('runner', 3, 3);
    t.session.teleport('virus', 3, 2);
    t.session.setManual('virus', true);
    t.session.setManualDirection('virus', 'DOWN');
    const lives = t.view().game.lives;
    t.session.step();
    expect(t.eventsOf('game', 'capture')).toHaveLength(1);
    expect(t.view().game.lives).toBe(lives - 1);
    expect(t.view().agents.virus.metrics.captures).toBe(1);
  });
});

describe('manual control (AC-52)', () => {
  it('one agent at a time; the direction starts at STAY and repeats; the last direction before a boundary wins', () => {
    const t = room();
    t.session.start();
    t.session.pause();
    t.session.teleport('runner', 2, 3);
    t.session.setManual('virus', true);
    t.session.setManual('runner', true);
    const manual = t.eventsOf('gm', 'manual').map((e) => e.payload);
    expect(manual).toEqual([
      { seq: 2, role: 'virus', index: 0, on: true, outcome: 'applied', otherTurnedOff: false },
      { seq: 3, role: 'runner', on: true, outcome: 'applied', otherTurnedOff: true },
    ]);
    expect(t.view().game.viruses[0].manual).toBe(false);
    expect(t.view().game.runner).toMatchObject({ manual: true, manualDirection: 'STAY' });
    t.session.step();
    expect(t.session.getRecord().ticks.at(-1).slice(0, 3)).toEqual(['STAY', 'manual', null]);
    t.session.resume();
    t.session.setManualDirection('runner', 'UP');
    t.session.setManualDirection('runner', 'RIGHT');
    expect(t.view().pending.map((p) => p.kind)).toEqual(['manualDirection', 'manualDirection']);
    const tick = t.view().game.tick;
    t.runToTick(tick + 3);
    const ticks = t.session.getRecord().ticks.slice(tick, tick + 3);
    expect(ticks.map((e) => e.slice(0, 2))).toEqual([['RIGHT', 'manual'], ['RIGHT', 'manual'], ['RIGHT', 'manual']]);
    expect(t.eventsOf('gm', 'manual_direction').map((e) => e.payload.action)).toEqual(['UP', 'RIGHT']);
    expect(t.view().agents.runner.metrics.manualMoves).toBe(4);
    expect(t.view().agents.runner.metrics.decisions).toBe(0);
    t.session.stop();
  });

  it('freeze takes priority over manual; a direction for a non-manual role is rejected not_manual', () => {
    const t = room();
    t.session.start();
    t.session.pause();
    t.session.setManual('runner', true);
    t.session.setManualDirection('runner', 'DOWN');
    t.session.setFrozen('runner', true);
    t.session.setManualDirection('virus', 'LEFT');
    expect(t.eventsOf('gm', 'manual_direction').map((e) => [e.payload.role, e.payload.outcome, e.payload.reason])).toEqual([
      ['runner', 'applied', null], ['virus', 'rejected', 'not_manual'],
    ]);
    t.session.step();
    expect(t.session.getRecord().ticks.at(-1).slice(0, 3)).toEqual(['STAY', 'frozen', null]);
    expect(t.view().agents.runner.status).toBe('frozen');
    expect(t.view().game.runner.manualDirection).toBe('DOWN');
  });
});
