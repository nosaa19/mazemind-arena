// GM intervention primitives (Reference B step 1; api-contract §D; AC-36, AC-38, AC-39, AC-50, AC-51, AC-52)
// and Ready-state session edits (editMap).
import { describe, expect, it } from 'vitest';
import { applyIntervention, availableMoves, defaultConfig, editMap, resolveTick, serializeState } from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS } from '../support/configs.js';
import { act, makeState, mapFrom } from '../support/engine-game.js';

const CONFIG = deepFreeze({ ...defaultConfig(), ...ONE_VIRUS });
const OUTCOME_KEYS = ['status', 'reason', 'appliedCells', 'rejectedCells'];

// 7×7 ring of food around a Path block. Spawns: Runner (1,1), Virus (5,5).
const ROOM = Object.freeze(['#######', '#.....#', '#.___.#', '#.___.#', '#.___.#', '#.....#', '#######']);
const room = (overrides = {}) => deepFreeze(makeState({
  rows: ROOM, runner: [1, 1], virus: [5, 5], runnerSpawn: [1, 1], virusSpawn: [5, 5], ...overrides,
}));
const apply = (state, prim) => applyIntervention(state, deepFreeze(prim), CONFIG);

describe('setCells (AC-36, AC-38)', () => {
  it('rejects Wall onto either spawn cell for that cell only; the rest of the stroke applies', () => {
    const state = room();
    const { state: next, outcome, events } = apply(state, {
      type: 'setCells', cells: [[2, 2, 'WALL'], [1, 1, 'WALL'], [3, 2, 'WALL'], [5, 5, 'WALL'], [4, 2, 'FOOD']],
    });
    expect(outcome).toEqual({
      status: 'applied',
      reason: null,
      appliedCells: [[2, 2, 'PATH', 'WALL'], [3, 2, 'PATH', 'WALL'], [4, 2, 'PATH', 'FOOD']],
      rejectedCells: [[1, 1, 'spawn_cell'], [5, 5, 'spawn_cell']],
    });
    expect(next.map.rows[2]).toBe('#.##..#');
    expect(next.map.rows[1]).toBe(ROOM[1]);
    expect(next.map.rows[5]).toBe(ROOM[5]);
    expect(events).toEqual([]);
  });

  it('allows non-Wall tiles onto a spawn cell', () => {
    const { state: next, outcome } = apply(room(), { type: 'setCells', cells: [[1, 1, 'POWER'], [5, 5, 'PATH']] });
    expect(outcome.appliedCells).toEqual([[1, 1, 'FOOD', 'POWER'], [5, 5, 'FOOD', 'PATH']]);
    expect(next.map.rows[1][1]).toBe('o');
    expect(next.map.rows[5][5]).toBe('_');
  });

  it('rejects off-grid cells as out_of_bounds and applies the others', () => {
    const { outcome } = apply(room(), { type: 'setCells', cells: [[-1, 0, 'WALL'], [7, 3, 'FOOD'], [3, 3, 'FOOD'], [3, 7, 'PATH']] });
    expect(outcome).toEqual({
      status: 'applied', reason: null,
      appliedCells: [[3, 3, 'PATH', 'FOOD']],
      rejectedCells: [[-1, 0, 'out_of_bounds'], [7, 3, 'out_of_bounds'], [3, 7, 'out_of_bounds']],
    });
  });

  it('records a cell painted with its own tile as applied (before = after)', () => {
    const { outcome } = apply(room(), { type: 'setCells', cells: [[0, 0, 'WALL']] });
    expect(outcome.appliedCells).toEqual([[0, 0, 'WALL', 'WALL']]);
  });

  it('rejects the whole primitive with all_cells_rejected only when no cell applied, returning the same state', () => {
    const state = room();
    const result = apply(state, { type: 'setCells', cells: [[1, 1, 'WALL'], [9, 9, 'PATH']] });
    expect(result.outcome).toEqual({
      status: 'rejected', reason: 'all_cells_rejected', appliedCells: [], rejectedCells: [[1, 1, 'spawn_cell'], [9, 9, 'out_of_bounds']],
    });
    expect(result.state).toBe(state);
    expect(result.events).toEqual([]);
    expect(apply(state, { type: 'setCells', cells: [] }).outcome.reason).toBe('all_cells_rejected');
  });

  it('displaces an agent whose cell became Wall to the nearest free cell: Manhattan, then lowest y, then lowest x', () => {
    const state = room({ runner: [3, 3], runnerSpawn: [1, 1] });
    const single = apply(state, { type: 'setCells', cells: [[3, 3, 'WALL']] });
    expect(single.state.runner).toMatchObject({ x: 3, y: 2 });
    expect(single.events).toEqual([
      { tick: 0, phase: 'boundary', indexInTick: 0, type: 'displaced', role: 'runner', data: { from: { x: 3, y: 3 }, to: { x: 3, y: 2 }, cause: 'edit' } },
    ]);
    // With (3,2) walled too, the distance-1 candidates are (2,3), (4,3), (3,4): lowest y is 3, then lowest x.
    const tie = apply(state, { type: 'setCells', cells: [[3, 3, 'WALL'], [3, 2, 'WALL']] });
    expect(tie.state.runner).toMatchObject({ x: 2, y: 3 });
  });

  it('never displaces onto the other agent', () => {
    const state = room({ runner: [3, 3], virus: [3, 2], virusSpawn: [5, 5] });
    const { state: next } = apply(state, { type: 'setCells', cells: [[3, 3, 'WALL']] });
    expect(next.runner).toMatchObject({ x: 2, y: 3 });
    expect(next.viruses[0]).toMatchObject({ x: 3, y: 2 });
  });

  it('ignores walls when measuring distance, so an agent can land in a sealed pocket', () => {
    const rows = ['#######', '#.....#', '#.###.#', '#.#_#.#', '#.###.#', '#.....#', '#######'];
    const state = deepFreeze(makeState({ rows, runner: [3, 5], virus: [5, 1], runnerSpawn: [1, 1], virusSpawn: [5, 1] }));
    const { state: next, events } = apply(state, { type: 'setCells', cells: [[3, 5, 'WALL'], [2, 5, 'WALL'], [4, 5, 'WALL']] });
    expect(next.runner).toMatchObject({ x: 3, y: 3 });
    expect(availableMoves(next, 'runner')).toEqual([]);
    expect(events[0].data).toEqual({ from: { x: 3, y: 5 }, to: { x: 3, y: 3 }, cause: 'edit' });
  });

  it('resolves the Runner first, then the Virus, each avoiding the other’s cell after its move', () => {
    const rows = ['#######', '#.....#', '#######', '#.___.#', '#######'];
    const state = deepFreeze(makeState({ rows, runner: [2, 3], virus: [4, 3], runnerSpawn: [1, 1], virusSpawn: [5, 1] }));
    const { state: next, events } = apply(state, { type: 'setCells', cells: [[1, 3, 'WALL'], [2, 3, 'WALL'], [4, 3, 'WALL']] });
    // (3,3) is distance 1 from both; the Runner takes it, so the Virus goes to (5,3).
    expect(next.runner).toMatchObject({ x: 3, y: 3 });
    expect(next.viruses[0]).toMatchObject({ x: 5, y: 3 });
    expect(events.map((e) => [e.role, e.indexInTick, e.data.to])).toEqual([
      ['runner', 0, { x: 3, y: 3 }],
      ['virus', 1, { x: 5, y: 3 }],
    ]);
  });

  it('reverts only the agent’s own cell with no_free_cell when no free cell exists', () => {
    // A hand-built state: the only open cells are the two agents' cells (its spawns sit on walls).
    const rows = ['#####', '#_#_#', '#####', '#####', '#####'];
    const state = deepFreeze(makeState({ rows, runner: [1, 1], virus: [3, 1], runnerSpawn: [1, 3], virusSpawn: [3, 3] }));
    const alone = apply(state, { type: 'setCells', cells: [[1, 1, 'WALL']] });
    expect(alone.outcome).toEqual({ status: 'rejected', reason: 'all_cells_rejected', appliedCells: [], rejectedCells: [[1, 1, 'no_free_cell']] });
    expect(alone.state).toBe(state);
    const withOther = apply(state, { type: 'setCells', cells: [[1, 1, 'WALL'], [0, 0, 'WALL']] });
    expect(withOther.outcome).toEqual({
      status: 'applied', reason: null, appliedCells: [[0, 0, 'WALL', 'WALL']], rejectedCells: [[1, 1, 'no_free_cell']],
    });
    expect(withOther.state.map.rows[1]).toBe('#_#_#');
    expect(withOther.state.runner).toMatchObject({ x: 1, y: 1 });
    expect(withOther.events).toEqual([]);
  });

  it('never moves an agent whose cell stayed open', () => {
    const { state: next, events } = apply(room({ runner: [3, 3] }), { type: 'setCells', cells: [[3, 3, 'FOOD'], [2, 2, 'WALL']] });
    expect(next.runner).toMatchObject({ x: 3, y: 3 });
    expect(events).toEqual([]);
  });
});

describe('setSpawn (AC-36, AC-39)', () => {
  it.each([
    ['out_of_bounds', { x: 7, y: 1 }],
    ['out_of_bounds', { x: -1, y: 3 }],
    ['wall', { x: 0, y: 3 }],
    ['other_spawn', { x: 5, y: 5 }],
  ])('rejects %s', (reason, at) => {
    const state = room();
    const result = apply(state, { type: 'setSpawn', role: 'runner', ...at });
    expect(result.outcome).toEqual({ status: 'rejected', reason, appliedCells: [], rejectedCells: [] });
    expect(result.state).toBe(state);
  });

  it('moves the spawn only, never the agent, and allows the other agent’s current cell', () => {
    const state = room({ virus: [3, 3] });
    const { state: next, outcome, events } = apply(state, { type: 'setSpawn', role: 'runner', x: 3, y: 3 });
    expect(outcome).toEqual({ status: 'applied', reason: null, appliedCells: [], rejectedCells: [] });
    expect(next.runner).toEqual({ x: 1, y: 1, spawnX: 3, spawnY: 3, frozen: false, manual: false });
    expect(events).toEqual([]);
  });

  it('is used at the next return to spawn', () => {
    const moved = apply(room({ runner: [2, 1], virus: [4, 1] }), { type: 'setSpawn', role: 'runner', x: 3, y: 4 }).state;
    // Runner RIGHT and Virus LEFT meet on (3,1): the Runner is captured and returns to its new spawn.
    const { state: next } = resolveTick(moved, { runner: act('RIGHT'), viruses: [act('LEFT')] }, CONFIG);
    expect(next.runner).toMatchObject({ x: 3, y: 4 });
    expect(next.viruses[0]).toMatchObject({ x: 5, y: 5 });
  });

  it('a wall stroke can no longer cover a moved spawn', () => {
    const moved = apply(room(), { type: 'setSpawn', role: 'virus', x: 3, y: 3 }).state;
    expect(apply(moved, { type: 'setCells', cells: [[3, 3, 'WALL']] }).outcome.rejectedCells).toEqual([[3, 3, 'spawn_cell']]);
    expect(apply(moved, { type: 'setCells', cells: [[5, 5, 'WALL']] }).outcome.status).toBe('applied');
  });
});

describe('teleport (AC-50)', () => {
  it.each([
    ['out_of_bounds', { x: 3, y: 7 }],
    ['wall', { x: 0, y: 0 }],
    ['occupied', { x: 5, y: 5 }],
  ])('rejects %s, validated against the state at that moment', (reason, at) => {
    const state = room();
    const result = apply(state, { type: 'teleport', role: 'runner', ...at });
    expect(result.outcome).toEqual({ status: 'rejected', reason, appliedCells: [], rejectedCells: [] });
    expect(result.state).toBe(state);
    expect(result.events).toEqual([]);
  });

  it('moves the agent, logs from and to, and collects nothing', () => {
    const state = room();
    const { state: next, outcome, events } = apply(state, { type: 'teleport', role: 'runner', x: 5, y: 1 });
    expect(outcome.status).toBe('applied');
    expect(next.runner).toMatchObject({ x: 5, y: 1, spawnX: 1, spawnY: 1 });
    expect(next.map.rows).toEqual(state.map.rows);
    expect(next.score).toBe(0);
    expect(next.counters).toEqual(state.counters);
    expect(events).toEqual([
      { tick: 0, phase: 'boundary', indexInTick: 0, type: 'teleported', role: 'runner', data: { from: { x: 1, y: 1 }, to: { x: 5, y: 1 } } },
    ]);
  });

  it('teleports the Virus the same way', () => {
    const { state: next, events } = apply(room({ tick: 12 }), { type: 'teleport', role: 'virus', x: 3, y: 3 });
    expect(next.viruses[0]).toMatchObject({ x: 3, y: 3 });
    expect(events[0]).toMatchObject({ tick: 12, role: 'virus', type: 'teleported' });
  });
});

describe('freeze and manual (AC-51, AC-52)', () => {
  it('freeze sets the flag, is idempotent, is never rejected and emits no event', () => {
    const once = apply(room(), { type: 'freeze', role: 'virus', on: true });
    expect(once.outcome).toEqual({ status: 'applied', reason: null, appliedCells: [], rejectedCells: [] });
    expect(once.state.viruses[0].frozen).toBe(true);
    expect(once.events).toEqual([]);
    const twice = apply(once.state, { type: 'freeze', role: 'virus', on: true });
    expect(twice.state.viruses[0].frozen).toBe(true);
    expect(twice.outcome.status).toBe('applied');
    expect(apply(twice.state, { type: 'freeze', role: 'virus', on: false }).state.viruses[0].frozen).toBe(false);
  });

  it('manual on clears the other agent’s flag and reports it in events[0].data.otherTurnedOff', () => {
    const virusManual = apply(room(), { type: 'manual', role: 'virus', on: true });
    expect(virusManual.state.viruses[0].manual).toBe(true);
    expect(virusManual.events[0].data).toEqual({ index: 0, on: true, otherTurnedOff: false });
    const runnerManual = apply(virusManual.state, { type: 'manual', role: 'runner', on: true });
    expect(runnerManual.state.runner.manual).toBe(true);
    expect(runnerManual.state.viruses[0].manual).toBe(false);
    expect(runnerManual.outcome).toEqual({ status: 'applied', reason: null, appliedCells: [], rejectedCells: [] });
    expect(runnerManual.events).toEqual([
      { tick: 0, phase: 'boundary', indexInTick: 0, type: 'manual', role: 'runner', data: { on: true, otherTurnedOff: true } },
    ]);
    const off = apply(runnerManual.state, { type: 'manual', role: 'runner', on: false });
    expect(off.state.runner.manual).toBe(false);
    expect(off.events[0].data).toEqual({ on: false, otherTurnedOff: false });
  });

  it('freeze and manual are independent flags', () => {
    const both = apply(apply(room(), { type: 'freeze', role: 'runner', on: true }).state, { type: 'manual', role: 'runner', on: true }).state;
    expect(both.runner).toMatchObject({ frozen: true, manual: true });
  });
});

describe('applyIntervention contract (§D)', () => {
  const PRIMITIVES = [
    { type: 'setCells', cells: [[3, 3, 'WALL'], [1, 1, 'WALL']] },
    { type: 'setSpawn', role: 'virus', x: 3, y: 2 },
    { type: 'teleport', role: 'virus', x: 2, y: 2 },
    { type: 'freeze', role: 'runner', on: true },
    { type: 'manual', role: 'virus', on: true },
  ];

  it.each(PRIMITIVES)('never mutates deep-frozen inputs and returns the §D outcome shape ($type)', (prim) => {
    const state = room({ runner: [3, 3] });
    const before = serializeState(state);
    const result = applyIntervention(state, deepFreeze(structuredClone(prim)), CONFIG);
    expect(serializeState(state)).toBe(before);
    expect(result.outcome.status).toBe('applied');
    expect(Object.keys(result)).toEqual(['state', 'outcome', 'events']);
    expect(Object.keys(result.outcome)).toEqual(OUTCOME_KEYS);
    for (const event of result.events) {
      expect(Object.keys(event)).toEqual(['tick', 'phase', 'indexInTick', 'type', 'role', 'data']);
      expect(event.phase).toBe('boundary');
    }
    expect(result.state).not.toBe(state);
  });

  it.each([
    ['a null primitive', null],
    ['an unknown type', { type: 'paint', cells: [] }],
    ['an unknown role', { type: 'teleport', role: 'ghost', x: 1, y: 1 }],
    ['a fractional coordinate', { type: 'teleport', role: 'runner', x: 1.5, y: 1 }],
    ['a string coordinate', { type: 'setSpawn', role: 'runner', x: '1', y: 1 }],
    ['an unknown tile', { type: 'setCells', cells: [[1, 1, 'LAVA']] }],
    ['a tile character instead of a name', { type: 'setCells', cells: [[1, 1, '#']] }],
    ['cells that are not an array', { type: 'setCells', cells: 'all' }],
    ['a cell that is not an array', { type: 'setCells', cells: [{ x: 1, y: 1, tile: 'WALL' }] }],
    ['a non-boolean flag', { type: 'freeze', role: 'runner', on: 'yes' }],
  ])('throws TypeError for %s (a programming error; the runtime validates input)', (_label, prim) => {
    expect(() => applyIntervention(room(), prim, CONFIG)).toThrow(TypeError);
  });
});

describe('editMap: Ready-state session edits (AC-36)', () => {
  const MAP = deepFreeze({ ...mapFrom(ROOM, [1, 1], [5, 5]), name: 'Room' });

  it('applies cells without displacement and rejects Wall onto a spawn cell', () => {
    const { map, outcome } = editMap(MAP, deepFreeze({ type: 'setCells', cells: [[1, 1, 'WALL'], [3, 3, 'WALL'], [9, 0, 'PATH']] }));
    expect(outcome).toEqual({
      status: 'applied', reason: null, appliedCells: [[3, 3, 'PATH', 'WALL']], rejectedCells: [[1, 1, 'spawn_cell'], [9, 0, 'out_of_bounds']],
    });
    expect(map).toEqual({ ...MAP, rows: ['#######', '#.....#', '#.___.#', '#._#_.#', '#.___.#', '#.....#', '#######'] });
    expect(map.name).toBe('Room');
    expect(map).not.toBe(MAP);
  });

  it('allows Wall where a spawn is missing', () => {
    const noVirus = deepFreeze(mapFrom(ROOM, [1, 1], null));
    expect(editMap(noVirus, { type: 'setCells', cells: [[5, 5, 'WALL']] }).outcome.status).toBe('applied');
  });

  it('rejects with all_cells_rejected and returns the same map when nothing applied', () => {
    const result = editMap(MAP, { type: 'setCells', cells: [[5, 5, 'WALL']] });
    expect(result.outcome).toEqual({ status: 'rejected', reason: 'all_cells_rejected', appliedCells: [], rejectedCells: [[5, 5, 'spawn_cell']] });
    expect(result.map).toBe(MAP);
  });

  it.each([
    ['out_of_bounds', { x: 7, y: 7 }],
    ['wall', { x: 0, y: 2 }],
    ['other_spawn', { x: 5, y: 5 }],
  ])('rejects a spawn move: %s', (reason, at) => {
    const result = editMap(MAP, { type: 'setSpawn', role: 'runner', ...at });
    expect(result.outcome).toEqual({ status: 'rejected', reason, appliedCells: [], rejectedCells: [] });
    expect(result.map).toBe(MAP);
  });

  it('moves or places a spawn, including when the other spawn is missing', () => {
    const moved = editMap(MAP, { type: 'setSpawn', role: 'virus', x: 3, y: 3 });
    expect(moved.outcome.status).toBe('applied');
    expect(moved.map.spawns).toEqual({ runner: { x: 1, y: 1 }, virus: { x: 3, y: 3 } });
    expect(moved.map.rows).toEqual(MAP.rows);
    const blank = deepFreeze(mapFrom(ROOM, null, null));
    const placed = editMap(blank, { type: 'setSpawn', role: 'runner', x: 5, y: 5 });
    expect(placed.map.spawns).toEqual({ runner: { x: 5, y: 5 }, virus: null });
  });

  it('accepts only setCells and setSpawn', () => {
    expect(() => editMap(MAP, { type: 'teleport', role: 'runner', x: 3, y: 3 })).toThrow(TypeError);
    expect(() => editMap(MAP, { type: 'freeze', role: 'runner', on: true })).toThrow(TypeError);
  });
});
