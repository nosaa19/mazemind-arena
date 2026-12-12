// Intervention queue (data-model §4; api-contract §E.3; AC-35, AC-37, AC-84, AC-87): one intervention per stroke or
// fill, primitives computed at apply time, queued while Running and immediate while Paused, one-step undo recorded as
// setCells (origin "undo"), drops on Stop, Restart and game end, and stale game generations.
import { describe, expect, it } from 'vitest';
import { floodFillRegion } from '../../engine/index.js';
import { applyQueuedIntervention, createInterventionQueue, inverseCells, pendingOf } from '../../runtime/queue.js';
import { deepFreeze } from '../support/configs.js';
import { makeState, mapFrom } from '../support/engine-game.js';
import { decideMessages } from '../support/fake-executor.js';
import { createTestSession } from '../support/fake-time.js';

const ROOM_ROWS = Object.freeze(['#######', '#.....#', '#.___.#', '#.___.#', '#.___.#', '#.....#', '#######']);
const ROOM = deepFreeze({ ...mapFrom([...ROOM_ROWS], [1, 1], [5, 5]), name: 'Room' });
const CONFIG = deepFreeze({ initialLives: 9, maxTicks: null, foodPoints: 10, powerPelletsEnabled: false, pelletPoints: 50, vulnerableTicks: 40, virusCapturePoints: 200, decisionTimeoutMs: 50 });
const ENV = (extra = {}) => ({ config: CONFIG, boundary: 4, appliedStrokes: new Map(), ...extra });

/** A Room game, Paused, with both agents frozen where they stand. */
function pausedRoom(options = {}) {
  const t = createTestSession({ map: ROOM, mapMeta: { name: 'Room', origin: 'bundled', bundledId: 'room' }, config: { maxTicks: null, initialLives: 9 }, ...options });
  expect(t.session.start()).toEqual({ ok: true });
  expect(t.session.pause()).toEqual({ ok: true });
  t.session.setFrozen('runner', true);
  t.session.setFrozen('virus', true);
  return t;
}

const pos = (t, role) => ({ x: t.view().game[role].x, y: t.view().game[role].y });
const row = (t, y) => t.view().game.rows[y];
const recorded = (t) => t.session.getRecord().interventions;

describe('applyQueuedIntervention (unit)', () => {
  const state = deepFreeze(makeState({ rows: [...ROOM_ROWS], runner: [1, 1], virus: [5, 5] }));

  it('turns a stroke into one setCells primitive, recorded with its requested cells', () => {
    const r = applyQueuedIntervention(state, { seq: 3, gameGen: 1, kind: 'stroke', tile: 'WALL', cells: [[2, 2], [3, 2], [9, 9]] }, ENV());
    expect(r.recorded).toEqual({
      seq: 3, boundary: 4, type: 'setCells', origin: 'stroke', cells: [[2, 2, 'WALL'], [3, 2, 'WALL'], [9, 9, 'WALL']],
      outcome: 'applied', reason: null, rejectedCells: [[9, 9, 'out_of_bounds']],
    });
    expect(r.gm).toEqual({
      type: 'edit',
      payload: { seq: 3, kind: 'stroke', tile: 'WALL', cells: [[2, 2, 'PATH', 'WALL'], [3, 2, 'PATH', 'WALL']], rejectedCells: [[9, 9, 'out_of_bounds']], outcome: 'applied', reason: null },
    });
    expect(r.state.map.rows[2]).toBe('#.##_.#');
    expect(r.strokeCells).toEqual([[2, 2, 'PATH', 'WALL'], [3, 2, 'PATH', 'WALL']]);
    expect(r.mapCells).toEqual(r.strokeCells);
  });

  it('computes a fill region against the map at apply time', () => {
    // Cut the food ring in two first; the fill then covers only the left half.
    const cut = applyQueuedIntervention(state, { seq: 1, gameGen: 1, kind: 'stroke', tile: 'WALL', cells: [[3, 1], [3, 5]] }, ENV()).state;
    const r = applyQueuedIntervention(cut, { seq: 2, gameGen: 1, kind: 'fill', tile: 'PATH', x: 1, y: 3 }, ENV());
    expect(r.recorded.origin).toBe('fill');
    expect(r.recorded.cells.map(([x, y]) => [x, y])).toEqual([[1, 1], [2, 1], [1, 2], [1, 3], [1, 4], [1, 5], [2, 5]]);
    expect(r.state.map.rows[1]).toBe('#__#..#');
    const whole = applyQueuedIntervention(state, { seq: 2, gameGen: 1, kind: 'fill', tile: 'PATH', x: 1, y: 3 }, ENV());
    expect(whole.recorded.cells).toHaveLength(16);
  });

  it('inverts the last applied stroke for undo, latest cell first', () => {
    expect(inverseCells([[1, 1, 'FOOD', 'WALL'], [2, 1, 'PATH', 'WALL'], [1, 1, 'WALL', 'POWER']])).toEqual([[1, 1, 'WALL'], [2, 1, 'PATH'], [1, 1, 'FOOD']]);
    const strokes = new Map([[7, [[2, 2, 'PATH', 'WALL']]]]);
    const walled = applyQueuedIntervention(state, { seq: 7, gameGen: 1, kind: 'stroke', tile: 'WALL', cells: [[2, 2]] }, ENV()).state;
    const r = applyQueuedIntervention(walled, { seq: 8, gameGen: 1, kind: 'undo', undoOf: 7 }, ENV({ appliedStrokes: strokes }));
    expect(r.recorded).toMatchObject({ seq: 8, type: 'setCells', origin: 'undo', cells: [[2, 2, 'PATH']], outcome: 'applied' });
    expect(r.gm).toEqual({ type: 'undo', payload: { seq: 8, cells: [[2, 2, 'WALL', 'PATH']], rejectedCells: [], outcome: 'applied', reason: null } });
    expect(r.strokeCells).toBeNull();
  });

  it('rejects an undo with nothing_to_undo when its stroke never applied, recording an empty setCells', () => {
    const r = applyQueuedIntervention(state, { seq: 9, gameGen: 1, kind: 'undo', undoOf: 5 }, ENV());
    expect(r.state).toBe(state);
    expect(r.recorded).toEqual({ seq: 9, boundary: 4, type: 'setCells', origin: 'undo', cells: [], outcome: 'rejected', reason: 'nothing_to_undo', rejectedCells: [] });
    expect(r.gm.payload).toMatchObject({ outcome: 'rejected', reason: 'nothing_to_undo' });
  });

  it('rejects a manual direction with not_manual unless the role is under manual control', () => {
    const r = applyQueuedIntervention(state, { seq: 1, gameGen: 1, kind: 'manualDirection', role: 'runner', action: 'LEFT' }, ENV());
    expect(r.recorded).toEqual({ seq: 1, boundary: 4, type: 'manualDirection', role: 'runner', index: 0, action: 'LEFT', outcome: 'rejected', reason: 'not_manual' });
    expect(r.manualDirection).toBeNull();
    const manual = applyQueuedIntervention(state, { seq: 2, gameGen: 1, kind: 'manual', role: 'runner', on: true }, ENV());
    expect(manual.manualDirection).toEqual({ role: 'runner', index: 0, action: 'STAY' });
    expect(manual.gm).toEqual({ type: 'manual', payload: { seq: 2, role: 'runner', on: true, outcome: 'applied', otherTurnedOff: false } });
    const dir = applyQueuedIntervention(manual.state, { seq: 3, gameGen: 1, kind: 'manualDirection', role: 'runner', action: 'LEFT' }, ENV());
    expect(dir.manualDirection).toEqual({ role: 'runner', index: 0, action: 'LEFT' });
  });
});

describe('the queue (unit)', () => {
  it('orders by seq, exposes pending entries, and drops entries from another game generation', () => {
    const q = createInterventionQueue();
    q.push({ seq: 2, gameGen: 5, kind: 'teleport', role: 'runner', x: 3, y: 3 });
    q.push({ seq: 1, gameGen: 5, kind: 'stroke', tile: 'WALL', cells: [[1, 2], [2, 2]] });
    q.push({ seq: 3, gameGen: 4, kind: 'freeze', role: 'virus', index: 2, on: true });
    expect(q.pending()).toEqual([
      { seq: 1, kind: 'stroke', role: null, index: null, cells: [[1, 2], [2, 2]], on: null },
      { seq: 2, kind: 'teleport', role: 'runner', index: null, cells: [[3, 3]], on: null },
      { seq: 3, kind: 'freeze', role: 'virus', index: 2, cells: null, on: true },
    ]);
    const before = q.pending();
    expect(q.pending()).toBe(before);
    const { ready, stale } = q.takeAll(5);
    expect(ready.map((e) => e.seq)).toEqual([1, 2]);
    expect(stale.map((e) => e.seq)).toEqual([3]);
    expect(q.size).toBe(0);
    expect(q.pending()).toEqual([]);
  });

  it('builds pending views for every kind', () => {
    expect(pendingOf({ seq: 1, kind: 'fill', tile: 'PATH', x: 2, y: 3 })).toEqual({ seq: 1, kind: 'fill', role: null, index: null, cells: [[2, 3]], on: null });
    expect(pendingOf({ seq: 2, kind: 'undo', role: null, undoOf: 1 })).toEqual({ seq: 2, kind: 'undo', role: null, index: null, cells: null, on: null });
    expect(pendingOf({ seq: 3, kind: 'manualDirection', role: 'virus', index: 1, action: 'UP' })).toEqual({ seq: 3, kind: 'manualDirection', role: 'virus', index: 1, cells: null, on: null });
  });
});

describe('queued while Running, immediate while Paused (AC-37, AC-84)', () => {
  it('Paused: applies before returning, with one gm event and one record entry', () => {
    const t = pausedRoom();
    const result = t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[2, 2], [3, 2], [2, 2]] });
    expect(result).toEqual({ ok: true, seq: 3, mode: 'immediate' });
    expect(row(t, 2).slice(2, 5)).toBe('##_');
    const edits = t.eventsOf('gm', 'edit');
    expect(edits).toHaveLength(1);
    expect(edits[0].payload.cells).toEqual([[2, 2, 'PATH', 'WALL'], [3, 2, 'PATH', 'WALL']]);
    expect(recorded(t).filter((e) => e.type === 'setCells')).toHaveLength(1);
    expect(t.view().pending).toEqual([]);
    expect(t.view().workingMap.dirty).toBe(true);
  });

  it('Running: queued and pending until the next boundary, where it is validated and applied; the next observation shows it', () => {
    const t = createTestSession({ map: ROOM, mapMeta: { name: 'Room', origin: 'bundled', bundledId: 'room' }, config: { maxTicks: null } });
    t.session.selectAgent('runner', { kind: 'file', name: 'r.js', size: 9, text: 'fake:reply', sha256: 'f'.repeat(64) });
    t.time.runAll();
    t.session.start();
    t.runToTick(2);
    const result = t.session.edit({ kind: 'fill', tile: 'WALL', x: 3, y: 3 });
    expect(result).toMatchObject({ ok: true, mode: 'queued' });
    expect(t.view().pending).toEqual([{ seq: result.seq, kind: 'fill', role: null, index: null, cells: [[3, 3]], on: null }]);
    expect(t.eventsOf('gm', 'edit')).toEqual([]);
    t.runToTick(3);
    expect(t.view().pending).toEqual([]);
    const [edit] = t.eventsOf('gm', 'edit');
    expect(edit.tick).toBe(2);
    expect(edit.payload.outcome).toBe('applied');
    const ctx = t.factory.contextsFor('runner').find((c) => c.mode === 'game');
    const third = decideMessages(ctx)[2].message.observation;
    expect(third.tick).toBe(2);
    expect(third.map[3][3]).toBe('WALL');
    t.session.stop();
  });

  it('a stroke or a fill is one intervention, however many cells it has', () => {
    const t = pausedRoom();
    const { game } = t.view();
    const region = floodFillRegion({ width: game.width, height: game.height, rows: game.rows }, 2, 2);
    expect(region.length).toBeGreaterThanOrEqual(9);
    t.session.edit({ kind: 'fill', tile: 'POWER', x: 2, y: 2 });
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[2, 3], [3, 3], [4, 3], [4, 4]] });
    expect(t.eventsOf('gm', 'edit')).toHaveLength(2);
    expect(recorded(t).filter((e) => e.type === 'setCells').map((e) => [e.origin, e.cells.length])).toEqual([['fill', region.length], ['stroke', 4]]);
  });

  it('Ready: a session edit on the working map, with no seq and no record', () => {
    const t = createTestSession({ map: ROOM, mapMeta: { name: 'Room', origin: 'bundled', bundledId: 'room' } });
    expect(t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[2, 2]] })).toEqual({ ok: true, seq: null, mode: 'session' });
    expect(t.view().workingMap.map.rows[2]).toBe('#.#__.#');
    expect(t.eventsOf('gm', 'edit')[0]).toMatchObject({ tick: null, gameGen: null, payload: { seq: null, outcome: 'applied' } });
    expect(t.session.getRecord()).toBeNull();
  });
});

describe('undo (AC-87)', () => {
  it('is recorded as setCells with origin "undo", and is available once per stroke or fill', () => {
    const t = pausedRoom();
    expect(t.view().undoAvailable).toBe(false);
    expect(t.session.undo()).toMatchObject({ ok: false, error: { code: 'nothing_to_undo' } });
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[2, 3], [3, 3]] });
    expect(t.view().undoAvailable).toBe(true);
    expect(t.session.undo()).toMatchObject({ ok: true, mode: 'immediate' });
    expect(row(t, 3)).toBe(ROOM_ROWS[3]);
    expect(t.view().undoAvailable).toBe(false);
    expect(t.session.undo().error.code).toBe('nothing_to_undo');
    const last = recorded(t).at(-1);
    expect(last).toMatchObject({ type: 'setCells', origin: 'undo', cells: [[3, 3, 'PATH'], [2, 3, 'PATH']], outcome: 'applied' });
    expect(t.eventsOf('gm', 'undo').map((e) => e.payload.outcome)).toEqual(['applied']);
  });

  it('restoring Wall onto a spawn is rejected for that cell; the other cells revert', () => {
    const t = pausedRoom();
    t.session.edit({ kind: 'stroke', tile: 'PATH', cells: [[0, 3], [0, 2]] });
    expect(row(t, 3)[0]).toBe('_');
    t.session.edit({ kind: 'spawn', role: 'runner', x: 0, y: 3 });
    expect(t.view().game.runner.spawn).toEqual({ x: 0, y: 3 });
    t.session.undo();
    const [undo] = t.eventsOf('gm', 'undo');
    expect(undo.payload).toMatchObject({ outcome: 'applied', cells: [[0, 2, 'PATH', 'WALL']], rejectedCells: [[0, 3, 'spawn_cell']] });
    expect(row(t, 3)[0]).toBe('_');
    expect(row(t, 2)[0]).toBe('#');
  });

  it('never moves an agent back to where a stroke displaced it from', () => {
    const t = pausedRoom();
    const before = pos(t, 'runner');
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[before.x, before.y]] });
    const displaced = pos(t, 'runner');
    expect(displaced).not.toEqual(before);
    expect(t.eventsOf('game', 'displaced')).toHaveLength(1);
    t.session.undo();
    expect(row(t, before.y)[before.x]).not.toBe('#');
    expect(pos(t, 'runner')).toEqual(displaced);
  });

  it('nothing_to_undo when the stroke to revert was fully rejected', () => {
    const t = pausedRoom();
    t.session.edit({ kind: 'stroke', tile: 'PATH', cells: [[40, 40]] });
    expect(t.eventsOf('gm', 'edit')[0].payload).toMatchObject({ outcome: 'rejected', reason: 'all_cells_rejected' });
    expect(t.session.undo().ok).toBe(true);
    expect(t.eventsOf('gm', 'undo')[0].payload).toEqual({ seq: 4, cells: [], rejectedCells: [], outcome: 'rejected', reason: 'nothing_to_undo' });
    expect(recorded(t).at(-1)).toMatchObject({ origin: 'undo', cells: [], outcome: 'rejected', reason: 'nothing_to_undo' });
  });

  it('a queued undo reverts the stroke queued before it at the same boundary', () => {
    const t = pausedRoom();
    t.session.resume();
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[3, 3]] });
    t.session.undo();
    expect(t.view().pending.map((p) => p.kind)).toEqual(['stroke', 'undo']);
    t.runToTick(t.view().game.tick + 1);
    expect(t.eventsOf('gm', 'undo')[0].payload).toMatchObject({ outcome: 'applied', cells: [[3, 3, 'WALL', 'PATH']] });
    expect(row(t, 3)).toBe(ROOM_ROWS[3]);
    t.session.stop();
  });

  it('Start, Restart, Load, Import and New clear the undo slot', () => {
    const t = createTestSession({ map: ROOM, mapMeta: { name: 'Room', origin: 'bundled', bundledId: 'room' }, config: { maxTicks: null } });
    const stroke = () => t.session.edit({ kind: 'stroke', tile: 'PATH', cells: [[2, 2]] });
    stroke();
    expect(t.view().undoAvailable).toBe(true);
    t.session.start();
    expect(t.view().undoAvailable).toBe(false);
    t.session.pause();
    stroke();
    expect(t.view().undoAvailable).toBe(true);
    t.session.restart();
    expect(t.view().undoAvailable).toBe(false);
    t.session.stop();
    t.session.loadMap(ROOM, { name: 'Room', origin: 'library' });
    stroke();
    t.session.loadMap(ROOM, { name: 'Room', origin: 'library' });
    expect(t.view().undoAvailable).toBe(false);
    stroke();
    t.session.importMap(JSON.stringify({ formatVersion: 1, name: 'R', width: 7, height: 7, rows: ROOM_ROWS, spawns: ROOM.spawns }), 'r.json');
    expect(t.view().undoAvailable).toBe(false);
    stroke();
    t.session.newMap(9, 9);
    expect(t.view().undoAvailable).toBe(false);
  });
});

describe('drops (AC-84)', () => {
  function runningWithQueue() {
    const t = pausedRoom();
    t.session.resume();
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[3, 3]] });
    t.session.teleport('runner', 3, 4);
    t.session.setManual('virus', true);
    expect(t.view().pending).toHaveLength(3);
    return t;
  }

  it('Stop drops each queued item with exactly one intervention_dropped and no record entry', () => {
    const t = runningWithQueue();
    const before = recorded(t).length;
    t.session.stop();
    const dropped = t.eventsOf('system', 'intervention_dropped');
    expect(dropped.map((e) => e.payload)).toEqual([
      { seq: 3, kind: 'stroke', cause: 'stop' },
      { seq: 4, kind: 'teleport', cause: 'stop' },
      { seq: 5, kind: 'manual', cause: 'stop' },
    ]);
    expect(recorded(t).slice(before).map((e) => e.type)).toEqual(['stop']);
    expect(t.eventsOf('gm', 'edit')).toEqual([]);
    expect(t.view().pending).toEqual([]);
  });

  it('Restart drops them with cause "restart"', () => {
    const t = runningWithQueue();
    t.session.restart();
    expect(t.eventsOf('system', 'intervention_dropped').map((e) => e.payload.cause)).toEqual(['restart', 'restart', 'restart']);
    expect(t.session.getRecord().interventions).toEqual([]);
    t.session.stop();
  });

  it('the end of the game drops them with cause "game_end"', () => {
    const t = createTestSession({ map: ROOM, mapMeta: { name: 'Room', origin: 'bundled', bundledId: 'room' }, config: { maxTicks: 100, initialLives: 9 } });
    t.session.selectAgent('runner', { kind: 'file', name: 'r.js', size: 9, text: 'fake:reply-after:10', sha256: 'f'.repeat(64) });
    t.time.runAll();
    t.session.start();
    t.runToTick(99);
    const ctx = t.factory.contextsFor('runner').find((c) => c.mode === 'game');
    t.time.runUntil(() => decideMessages(ctx).length === 100);
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[3, 3]] });
    t.runUntilLifecycle('ended');
    expect(t.view().endReason).toBe('time_limit');
    expect(t.eventsOf('system', 'intervention_dropped').map((e) => e.payload)).toEqual([{ seq: 1, kind: 'stroke', cause: 'game_end' }]);
    expect(recorded(t)).toEqual([]);
  });
});

describe('argument validation (decision E-6: no engine TypeError escapes)', () => {
  it('rejects malformed edits with invalid_argument and changes nothing', () => {
    const t = pausedRoom();
    const bad = [
      null, 'stroke', { kind: 'brush' }, { kind: 'stroke', tile: 'LAVA', cells: [[1, 1]] }, { kind: 'stroke', tile: 'WALL', cells: [] },
      { kind: 'stroke', tile: 'WALL', cells: [[1.5, 1]] }, { kind: 'stroke', tile: 'WALL', cells: [['1', 1]] },
      { kind: 'fill', tile: 'WALL', x: 7, y: 0 }, { kind: 'fill', tile: 'WALL', x: -1, y: 0 },
      { kind: 'spawn', role: 'ghost', x: 1, y: 1 }, { kind: 'spawn', role: 'runner', x: 1 },
    ];
    for (const edit of bad) expect(t.session.edit(edit).error.code).toBe('invalid_argument');
    expect(t.session.teleport('runner', 1.5, 2).error.code).toBe('invalid_argument');
    expect(t.session.setFrozen('runner', 'yes').error.code).toBe('invalid_argument');
    expect(t.session.setManual('both', true).error.code).toBe('invalid_argument');
    expect(t.session.setManualDirection('runner', 'up').error.code).toBe('invalid_argument');
    expect(t.eventsOf('gm', 'edit')).toEqual([]);
  });
});
