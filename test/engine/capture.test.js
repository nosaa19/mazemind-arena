// Capture (Reference B step 5; AC-7) and the respawn half of the nearest-free-cell rule (AC-38).
import { describe, expect, it } from 'vitest';
import { applyIntervention, defaultConfig, resolveTick } from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS } from '../support/configs.js';
import { act, makeState } from '../support/engine-game.js';

const CONFIG = deepFreeze({ ...defaultConfig(), ...ONE_VIRUS, maxTicks: null });
// A 5×5 room of food; spawns at (1,1) for the Runner and (5,5) for the Virus.
const ROOM = Object.freeze(['#######', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#######']);
const room = (runner, virus, extra = {}) => deepFreeze(makeState({ rows: ROOM, runner, virus, runnerSpawn: [1, 1], virusSpawn: [5, 5], ...extra }));
const STAY = act('STAY');

function expectRunnerCaptured(result, { swap, at }) {
  const { state, events } = result;
  expect(state.runner).toMatchObject({ x: 1, y: 1 });
  expect(state.viruses[0]).toMatchObject({ x: 5, y: 5 });
  expect(state.lives).toBe(2);
  expect(state.counters.runnerCaught).toBe(1);
  expect(events.filter((e) => e.type !== 'invalid_move')).toEqual([
    expect.objectContaining({ phase: 'tick', type: 'capture', role: null,
      data: { swap, by: [0], at, runnerTo: { x: 1, y: 1 }, virusTo: { x: 5, y: 5 } } }),
    expect.objectContaining({ type: 'life_lost', role: 'runner', data: { livesLeft: 2 } }),
  ]);
}

describe('capture of the Runner (AC-7)', () => {
  it('both agents moving onto the same cell', () => {
    expectRunnerCaptured(resolveTick(room([2, 3], [4, 3]), { runner: act('RIGHT'), viruses: [act('LEFT')] }, CONFIG),
      { swap: false, at: { x: 3, y: 3 } });
  });

  it('a head-on swap', () => {
    expectRunnerCaptured(resolveTick(room([2, 3], [3, 3]), { runner: act('RIGHT'), viruses: [act('LEFT')] }, CONFIG),
      { swap: true, at: { x: 3, y: 3 } });
  });

  it('the Runner walking onto a stationary Virus, and the Virus walking onto a stationary Runner', () => {
    expectRunnerCaptured(resolveTick(room([2, 3], [3, 3]), { runner: act('RIGHT'), viruses: [STAY] }, CONFIG),
      { swap: false, at: { x: 3, y: 3 } });
    expectRunnerCaptured(resolveTick(room([2, 3], [3, 3]), { runner: STAY, viruses: [act('LEFT')] }, CONFIG),
      { swap: false, at: { x: 2, y: 3 } });
  });

  it('a swap right after a teleport uses the step-1 (post-teleport) positions', () => {
    const before = room([1, 3], [5, 3]);
    const teleported = applyIntervention(before, { type: 'teleport', role: 'runner', x: 4, y: 3 }, CONFIG).state;
    expectRunnerCaptured(resolveTick(teleported, { runner: act('RIGHT'), viruses: [act('LEFT')] }, CONFIG),
      { swap: true, at: { x: 5, y: 3 } });
  });

  it('moving onto where the other agent ended the previous tick is not a capture after a teleport moved it', () => {
    // The Runner ended the previous tick on (3,3) but was teleported to (1,5) at the boundary.
    const before = room([3, 3], [4, 3]);
    const teleported = applyIntervention(before, { type: 'teleport', role: 'runner', x: 1, y: 5 }, CONFIG).state;
    const { state, events } = resolveTick(teleported, { runner: STAY, viruses: [act('LEFT')] }, CONFIG);
    expect(state.viruses[0]).toMatchObject({ x: 3, y: 3 });
    expect(state.lives).toBe(3);
    expect(events.map((e) => e.type)).not.toContain('capture');
  });

  it('a frozen agent can still be captured, and can still capture', () => {
    expectRunnerCaptured(resolveTick(room([3, 3], [4, 3], { frozen: { runner: true } }), { runner: act('STAY', 'frozen'), viruses: [act('LEFT')] }, CONFIG),
      { swap: false, at: { x: 3, y: 3 } });
    expectRunnerCaptured(resolveTick(room([2, 3], [3, 3], { frozen: { virus: true } }), { runner: act('RIGHT'), viruses: [act('STAY', 'frozen')] }, CONFIG),
      { swap: false, at: { x: 3, y: 3 } });
  });

  it('keeps food and score: the Runner collects nothing on the tick it is captured', () => {
    const start = room([2, 3], [3, 3], { score: 70 });
    const { state, events } = resolveTick(start, { runner: act('RIGHT'), viruses: [act('LEFT')] }, CONFIG);
    expect(state.map.rows).toEqual(start.map.rows);
    expect(state.score).toBe(70);
    expect(state.counters.foodCollected).toBe(0);
    expect(events.map((e) => e.type)).not.toContain('food_collected');
  });

  it('keeps the frozen and manual flags through the respawn', () => {
    const { state } = resolveTick(room([2, 3], [3, 3], { frozen: { virus: true }, manual: { runner: true } }),
      { runner: act('RIGHT', 'manual'), viruses: [act('STAY', 'frozen')] }, CONFIG);
    expect(state.runner).toMatchObject({ x: 1, y: 1, manual: true, frozen: false });
    expect(state.viruses[0]).toMatchObject({ x: 5, y: 5, frozen: true, manual: false });
  });

  it('no capture when the agents pass at a distance or one follows the other', () => {
    const passing = resolveTick(room([2, 2], [3, 3]), { runner: act('RIGHT'), viruses: [act('LEFT')] }, CONFIG);
    expect(passing.state.lives).toBe(3);
    const following = resolveTick(room([2, 3], [3, 3]), { runner: act('RIGHT'), viruses: [act('DOWN')] }, CONFIG);
    expect(following.state.lives).toBe(3);
    expect(following.state.runner).toMatchObject({ x: 3, y: 3 });
  });
});

describe('returning to an occupied spawn (AC-38, respawn half)', () => {
  it('a captured vulnerable Virus whose spawn holds the Runner goes to the nearest free cell (lowest y, then x)', () => {
    // Runner steps DOWN from (5,4) onto the vulnerable Virus at its spawn (5,5). Distance-1 cells (5,4) and (4,5):
    // (5,4) has the lower y.
    const start = room([5, 4], [5, 5], { powerTicks: 5 });
    const { state, events } = resolveTick(start, { runner: act('DOWN'), viruses: [STAY] }, { ...CONFIG, powerPelletsEnabled: true });
    expect(state.runner).toMatchObject({ x: 5, y: 5 });
    expect(state.viruses[0]).toMatchObject({ x: 5, y: 4 });
    expect(events.filter((e) => e.type === 'displaced')).toEqual([
      expect.objectContaining({ phase: 'tick', role: 'virus', data: { index: 0, from: { x: 5, y: 5 }, to: { x: 5, y: 4 }, cause: 'respawn' } }),
    ]);
    expect(events.find((e) => e.type === 'virus_captured').data.virusTo).toEqual({ x: 5, y: 4 });
  });

  it('uses the full nearest-free-cell order, not "the cell the Runner came from"', () => {
    // The Runner steps UP from (3,4) onto the vulnerable Virus at its spawn (3,3). Four free cells are at
    // distance 1: (3,2) has the lowest y, so it wins over (2,3), (4,3) and the vacated (3,4). (Walls are ignored
    // by the same function; the sealed-pocket case is in interventions.test.js. A respawn always has a free
    // neighbour, the cell one of the agents just left.)
    const start = deepFreeze(makeState({ rows: ROOM, runner: [3, 4], virus: [3, 3], runnerSpawn: [1, 1], virusSpawn: [3, 3], powerTicks: 3 }));
    const { state, events } = resolveTick(start, { runner: act('UP'), viruses: [STAY] }, { ...CONFIG, powerPelletsEnabled: true });
    expect(state.runner).toMatchObject({ x: 3, y: 3 });
    expect(state.viruses[0]).toMatchObject({ x: 3, y: 2 });
    expect(events.find((e) => e.type === 'displaced').data).toEqual({ index: 0, from: { x: 3, y: 3 }, to: { x: 3, y: 2 }, cause: 'respawn' });
  });

  it('guards a hand-built state whose two spawns coincide: the Virus goes to the nearest free cell', () => {
    const start = deepFreeze(makeState({ rows: ROOM, runner: [2, 3], virus: [3, 3], runnerSpawn: [1, 1], virusSpawn: [1, 1] }));
    const { state, events } = resolveTick(start, { runner: act('RIGHT'), viruses: [STAY] }, CONFIG);
    expect(state.runner).toMatchObject({ x: 1, y: 1 });
    expect(state.viruses[0]).toMatchObject({ x: 2, y: 1 });
    expect(events.map((e) => e.type)).toEqual(['capture', 'life_lost', 'displaced']);
    expect(events[2].data).toEqual({ index: 0, from: { x: 1, y: 1 }, to: { x: 2, y: 1 }, cause: 'respawn' });
  });
});
