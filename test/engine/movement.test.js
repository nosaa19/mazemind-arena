// Movement, walls and simultaneous resolution (Reference B step 4; AC-5, AC-6).
import { describe, expect, it } from 'vitest';
import { buildObservation, defaultConfig, resolveTick, serializeState } from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS } from '../support/configs.js';
import { act, makeState } from '../support/engine-game.js';

const CONFIG = deepFreeze({ ...defaultConfig(), ...ONE_VIRUS, maxTicks: null });
// A 5×5 open Path room inside a Wall border; agents never collect anything here.
const ROOM = Object.freeze(['#######', '#_____#', '#_____#', '#_____#', '#_____#', '#_____#', '#######']);
const room = (runner, virus, extra = {}) => deepFreeze(makeState({ rows: ROOM, runner, virus, runnerSpawn: [1, 1], virusSpawn: [5, 5], ...extra }));
const STAY = act('STAY');

describe('moves (AC-5)', () => {
  it.each([
    ['UP', [3, 2]],
    ['DOWN', [3, 4]],
    ['LEFT', [2, 3]],
    ['RIGHT', [4, 3]],
    ['STAY', [3, 3]],
  ])('%s moves the agent at most one cell', (action, [x, y]) => {
    const { state, events } = resolveTick(room([3, 3], [1, 5]), { runner: act(action), viruses: [STAY] }, CONFIG);
    expect(state.runner).toMatchObject({ x, y });
    expect(events).toEqual([]);
  });

  it('moves the Virus the same way', () => {
    const { state } = resolveTick(room([1, 1], [3, 3]), { runner: STAY, viruses: [act('LEFT')] }, CONFIG);
    expect(state.viruses[0]).toMatchObject({ x: 2, y: 3 });
  });

  it('advances the tick by exactly 1 and stamps events with the tick being resolved', () => {
    const start = room([1, 1], [5, 5], { tick: 41 });
    const { state, events } = resolveTick(start, { runner: act('UP'), viruses: [STAY] }, CONFIG);
    expect(state.tick).toBe(42);
    expect(events).toEqual([{ tick: 41, phase: 'tick', indexInTick: 0, type: 'invalid_move', role: 'runner',
      data: { action: 'UP', source: 'algorithm', at: { x: 1, y: 1 } } }]);
  });

  it('a move into a Wall leaves the agent in place, emits invalid_move and counts it for algorithm moves', () => {
    const { state, events } = resolveTick(room([1, 1], [5, 5]), { runner: act('LEFT'), viruses: [act('DOWN')] }, CONFIG);
    expect(state.runner).toMatchObject({ x: 1, y: 1 });
    expect(state.viruses[0]).toMatchObject({ x: 5, y: 5 });
    expect(state.counters).toMatchObject({ runnerInvalidMoves: 1, virusInvalidMoves: 1 });
    // Within one step, the Runner's event comes before the Virus's (AC-3).
    expect(events.map((e) => [e.indexInTick, e.type, e.role, e.data])).toEqual([
      [0, 'invalid_move', 'runner', { action: 'LEFT', source: 'algorithm', at: { x: 1, y: 1 } }],
      [1, 'invalid_move', 'virus', { index: 0, action: 'DOWN', source: 'algorithm', at: { x: 5, y: 5 } }],
    ]);
  });

  it.each(['fallback', 'manual'])('a blocked %s move emits invalid_move with its source but is not counted', (source) => {
    const { state, events } = resolveTick(room([1, 1], [5, 5]), { runner: act('UP', source, source === 'fallback' ? 'timeout' : null), viruses: [STAY] }, CONFIG);
    expect(state.runner).toMatchObject({ x: 1, y: 1 });
    expect(state.counters.runnerInvalidMoves).toBe(0);
    expect(events).toEqual([expect.objectContaining({ type: 'invalid_move', role: 'runner', data: { action: 'UP', source, at: { x: 1, y: 1 } } })]);
  });

  it('a blocked move is not a fallback: the resolved action is used as given', () => {
    const { state } = resolveTick(room([1, 1], [5, 5]), { runner: act('UP'), viruses: [act('UP')] }, CONFIG);
    expect(state.viruses[0]).toMatchObject({ x: 5, y: 4 });
    expect(state.runner).toMatchObject({ x: 1, y: 1 });
  });

  it('STAY is never invalid, even when walled in, and is never counted', () => {
    const walled = deepFreeze(makeState({ rows: ['#####', '#_#_#', '###_#', '#___#', '#####'], runner: [1, 1], virus: [3, 3] }));
    for (const source of ['algorithm', 'fallback', 'manual', 'frozen']) {
      const { state, events } = resolveTick(walled, { runner: act('STAY', source), viruses: [STAY] }, CONFIG);
      expect(events).toEqual([]);
      expect(state.counters.runnerInvalidMoves).toBe(0);
    }
  });

  it('the grid edges do not wrap', () => {
    const open = deepFreeze(makeState({ rows: ['_____', '_____', '_____', '_____', '_____'], runner: [0, 2], virus: [2, 0] }));
    const { state, events } = resolveTick(open, { runner: act('LEFT'), viruses: [act('UP')] }, CONFIG);
    expect(state.runner).toMatchObject({ x: 0, y: 2 });
    expect(state.viruses[0]).toMatchObject({ x: 2, y: 0 });
    expect(events.map((e) => e.role)).toEqual(['runner', 'virus']);
    const corner = deepFreeze(makeState({ rows: ['_____', '_____', '_____', '_____', '_____'], runner: [4, 4], virus: [0, 0] }));
    const next = resolveTick(corner, { runner: act('RIGHT'), viruses: [act('LEFT')] }, CONFIG).state;
    expect(next.runner).toMatchObject({ x: 4, y: 4 });
    expect(next.viruses[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('throws TypeError for an unknown action or source (a programming error)', () => {
    const state = room([3, 3], [1, 5]);
    expect(() => resolveTick(state, { runner: act('up'), viruses: [STAY] }, CONFIG)).toThrow(TypeError);
    expect(() => resolveTick(state, { runner: act('UP', 'student'), viruses: [STAY] }, CONFIG)).toThrow(TypeError);
    expect(() => resolveTick(state, { runner: STAY }, CONFIG)).toThrow(TypeError);
  });

  it('never mutates its inputs', () => {
    const state = room([3, 3], [1, 5]);
    const before = serializeState(state);
    resolveTick(state, deepFreeze({ runner: act('UP'), viruses: [act('RIGHT')] }), CONFIG);
    expect(serializeState(state)).toBe(before);
  });
});

describe('simultaneous resolution (AC-6)', () => {
  it('both agents move at once: following into a just-vacated cell is not blocked and not a capture', () => {
    const { state, events } = resolveTick(room([2, 3], [3, 3]), { runner: act('RIGHT'), viruses: [act('RIGHT')] }, CONFIG);
    expect(state.runner).toMatchObject({ x: 3, y: 3 });
    expect(state.viruses[0]).toMatchObject({ x: 4, y: 3 });
    expect(events).toEqual([]);
  });

  it('the order of the actions object keys does not change the result', () => {
    const cases = [
      [room([2, 3], [3, 3]), act('RIGHT'), act('LEFT')],
      [room([1, 1], [5, 5]), act('UP', 'fallback', 'timeout'), act('DOWN')],
      [room([3, 3], [3, 1]), act('UP'), act('DOWN')],
    ];
    for (const [state, runner, virus] of cases) {
      const a = resolveTick(state, { runner, viruses: [virus] }, CONFIG);
      const b = resolveTick(state, { viruses: [virus], runner }, CONFIG);
      expect(serializeState(b.state)).toBe(serializeState(a.state));
      expect(b.events).toEqual(a.events);
      expect(b.endReason).toBe(a.endReason);
    }
  });

  it('observations built in either order, from the same pre-move state, are identical', () => {
    const state = room([2, 3], [4, 3]);
    const runnerFirst = [buildObservation(state, 'runner', CONFIG), buildObservation(state, 'virus', CONFIG)];
    const virusFirst = [buildObservation(state, 'virus', CONFIG), buildObservation(state, 'runner', CONFIG)];
    expect(virusFirst[1]).toEqual(runnerFirst[0]);
    expect(virusFirst[0]).toEqual(runnerFirst[1]);
  });
});
