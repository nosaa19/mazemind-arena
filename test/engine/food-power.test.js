// Food, score and power pellets (Reference B steps 5–7; AC-8, AC-14).
import { describe, expect, it } from 'vitest';
import { buildObservation, createGameState, defaultConfig, resolveTick } from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS, STANDARD_TEST_CONFIG } from '../support/configs.js';
import { act, makeState } from '../support/engine-game.js';

const OFF = deepFreeze({ ...defaultConfig(), ...ONE_VIRUS, maxTicks: null, powerPelletsEnabled: false });
const ON = deepFreeze({ ...OFF, powerPelletsEnabled: true });
// Food everywhere, pellets at (3,1) and (3,5); spawns at (1,1) for the Runner and (5,5) for the Virus.
const ROOM = Object.freeze(['#######', '#..o..#', '#.....#', '#.....#', '#.....#', '#..o..#', '#######']);
const room = (runner, virus, extra = {}) => deepFreeze(makeState({ rows: ROOM, runner, virus, runnerSpawn: [1, 1], virusSpawn: [5, 5], ...extra }));
const STAY = act('STAY');
const types = (events) => events.map((e) => e.type);

describe('food and score (AC-8)', () => {
  it('the score starts at 0 in every game', () => {
    expect(createGameState(STANDARD_TEST_CONFIG.map, STANDARD_TEST_CONFIG.config).score).toBe(0);
  });

  it('ending a tick on Food turns it into Path and adds the food points', () => {
    const { state, events } = resolveTick(room([1, 2], [5, 4]), { runner: act('DOWN'), viruses: [STAY] }, OFF);
    expect(state.map.rows[3][1]).toBe('_');
    expect(state.score).toBe(10);
    expect(state.counters.foodCollected).toBe(1);
    expect(events).toEqual([{ tick: 0, phase: 'tick', indexInTick: 0, type: 'food_collected', role: 'runner', data: { at: { x: 1, y: 3 }, points: 10 } }]);
  });

  it('uses the configured food points, including 0', () => {
    expect(resolveTick(room([1, 2], [5, 4]), { runner: act('DOWN'), viruses: [STAY] }, { ...OFF, foodPoints: 7 }).state.score).toBe(7);
    const zero = resolveTick(room([1, 2], [5, 4]), { runner: act('DOWN'), viruses: [STAY] }, { ...OFF, foodPoints: 0 });
    expect(zero.state.score).toBe(0);
    expect(zero.state.map.rows[3][1]).toBe('_');
  });

  it('staying on a Food cell collects it at the end of the tick (for example after a teleport)', () => {
    const { state } = resolveTick(room([2, 2], [5, 4]), { runner: STAY, viruses: [STAY] }, OFF);
    expect(state.map.rows[2][2]).toBe('_');
    expect(state.score).toBe(10);
  });

  it('the Virus never collects or changes food', () => {
    const { state, events } = resolveTick(room([1, 1], [4, 4]), { runner: STAY, viruses: [act('LEFT')] }, OFF);
    expect(state.viruses[0]).toMatchObject({ x: 3, y: 4 });
    expect(state.map.rows[4]).toBe(ROOM[4]);
    expect(types(events)).toEqual(['food_collected']);
    expect(events[0].role).toBe('runner');
  });
});

describe('power pellets disabled (AC-14; on by default since rules 2.0.0)', () => {
  it('a pellet behaves exactly like Food and scores the food points', () => {
    const { state, events } = resolveTick(room([2, 1], [5, 4]), { runner: act('RIGHT'), viruses: [STAY] }, OFF);
    expect(state.map.rows[1][3]).toBe('_');
    expect(state.score).toBe(10);
    expect(state.counters).toMatchObject({ foodCollected: 1, pelletsCollected: 0 });
    expect(state.powerTicks).toBe(0);
    expect(events).toEqual([expect.objectContaining({ type: 'food_collected', data: { at: { x: 3, y: 1 }, points: 10 } })]);
  });

  it('the power timer stays 0 and the Virus is never vulnerable', () => {
    const { state } = resolveTick(room([2, 1], [5, 4]), { runner: act('RIGHT'), viruses: [STAY] }, OFF);
    expect(buildObservation(state, 'virus', OFF).power).toEqual({ enabled: false, vulnerableTicksRemaining: 0 });
    expect(buildObservation(state, 'runner', OFF).viruses[0].vulnerable).toBe(false);
  });
});

describe('power pellets enabled (AC-14)', () => {
  it('collecting a pellet scores the pellet points and makes the Virus vulnerable for the configured ticks', () => {
    const { state, events } = resolveTick(room([2, 1], [5, 4]), { runner: act('RIGHT'), viruses: [STAY] }, ON);
    expect(state.score).toBe(50);
    expect(state.counters).toMatchObject({ foodCollected: 0, pelletsCollected: 1 });
    expect(state.powerTicks).toBe(40);
    expect(events.map((e) => [e.type, e.role, e.data])).toEqual([
      ['pellet_collected', 'runner', { at: { x: 3, y: 1 }, points: 50 }],
      ['power_start', 'virus', { ticks: 40 }],
    ]);
    expect(buildObservation(state, 'runner', ON).viruses[0].vulnerable).toBe(true);
    expect(buildObservation(state, 'virus', ON).power).toEqual({ enabled: true, vulnerableTicksRemaining: 40 });
  });

  it('counts down once per tick and emits power_end when the timer reaches 0', () => {
    let state = room([1, 1], [5, 4], { powerTicks: 3, rows: ['#######', '#_____#', '#_____#', '#_____#', '#_____#', '#_____#', '#######'] });
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      const result = resolveTick(state, { runner: STAY, viruses: [STAY] }, ON);
      state = result.state;
      seen.push([state.powerTicks, types(result.events)]);
    }
    expect(seen).toEqual([[2, []], [1, []], [0, ['power_end']], [0, []]]);
  });

  it('a vulnerable span lasts exactly vulnerableTicks ticks after the collecting tick', () => {
    let state = room([2, 1], [5, 4]);
    const config = { ...ON, vulnerableTicks: 3 };
    state = resolveTick(state, { runner: act('RIGHT'), viruses: [STAY] }, config).state;
    const vulnerable = [];
    for (let i = 0; i < 5; i += 1) {
      vulnerable.push(state.powerTicks > 0);
      state = resolveTick(state, { runner: STAY, viruses: [STAY] }, config).state;
    }
    expect(vulnerable).toEqual([true, true, true, false, false]);
  });

  it('collecting another pellet resets the timer to the full duration', () => {
    const { state, events } = resolveTick(room([2, 5], [5, 2], { powerTicks: 10 }), { runner: act('RIGHT'), viruses: [STAY] }, ON);
    expect(state.powerTicks).toBe(40);
    expect(types(events)).toEqual(['pellet_collected', 'power_start']);
  });

  it('on the last vulnerable tick, a new pellet ends and restarts the power in step order', () => {
    const { state, events } = resolveTick(room([2, 5], [5, 2], { powerTicks: 1 }), { runner: act('RIGHT'), viruses: [STAY] }, ON);
    expect(state.powerTicks).toBe(40);
    expect(events.map((e) => [e.type, e.data])).toEqual([
      ['pellet_collected', { at: { x: 3, y: 5 }, points: 50 }],
      ['power_end', { cause: 'expired' }],
      ['power_start', { ticks: 40 }],
    ]);
  });

  it('catching a vulnerable Virus: capture points, no life lost, only the Virus respawns, power ends, Runner collects', () => {
    const start = room([2, 3], [3, 3], { powerTicks: 12, score: 5 });
    const { state, events } = resolveTick(start, { runner: act('RIGHT'), viruses: [STAY] }, ON);
    expect(state.lives).toBe(3);
    expect(state.counters).toMatchObject({ virusCaught: 1, runnerCaught: 0, foodCollected: 1 });
    expect(state.runner).toMatchObject({ x: 3, y: 3 });
    expect(state.viruses[0]).toMatchObject({ x: 5, y: 5 });
    expect(state.powerTicks).toBe(0);
    expect(state.score).toBe(5 + 200 + 10);
    expect(state.map.rows[3][3]).toBe('_');
    expect(events.map((e) => [e.type, e.role, e.data])).toEqual([
      ['virus_captured', 'virus', { index: 0, at: { x: 3, y: 3 }, points: 200, virusTo: { x: 5, y: 5 } }],
      ['power_end', 'virus', { cause: 'virus_captured' }],
      ['food_collected', 'runner', { at: { x: 3, y: 3 }, points: 10 }],
    ]);
  });

  it('a swap with a vulnerable Virus captures the Virus', () => {
    const { state, events } = resolveTick(room([2, 3], [3, 3], { powerTicks: 4 }), { runner: act('RIGHT'), viruses: [act('LEFT')] }, ON);
    expect(state.lives).toBe(3);
    expect(state.runner).toMatchObject({ x: 3, y: 3 });
    expect(state.viruses[0]).toMatchObject({ x: 5, y: 5 });
    expect(types(events)).toEqual(['virus_captured', 'power_end', 'food_collected']);
    expect(events[0].data.at).toEqual({ x: 2, y: 3 });
  });

  it('catching the Virus on a pellet in the same tick makes it vulnerable again, at its spawn, with a full timer', () => {
    const { state, events } = resolveTick(room([2, 1], [3, 1], { powerTicks: 7 }), { runner: act('RIGHT'), viruses: [STAY] }, ON);
    expect(state.viruses[0]).toMatchObject({ x: 5, y: 5 });
    expect(state.powerTicks).toBe(40);
    expect(state.score).toBe(200 + 50);
    expect(types(events)).toEqual(['virus_captured', 'power_end', 'pellet_collected', 'power_start']);
    expect(buildObservation(state, 'runner', ON).viruses[0]).toEqual({ x: 5, y: 5, vulnerable: true, releaseInTicks: 0, movesThisTick: true });
  });

  it('catching the Virus while standing on its spawn places it on the nearest free cell with a displaced event', () => {
    const start = room([5, 5], [5, 4], { powerTicks: 9 });
    const { state, events } = resolveTick(start, { runner: STAY, viruses: [act('DOWN')] }, ON);
    expect(state.runner).toMatchObject({ x: 5, y: 5 });
    expect(state.viruses[0]).toMatchObject({ x: 5, y: 4 });
    expect(types(events)).toEqual(['virus_captured', 'displaced', 'power_end', 'food_collected']);
    expect(events[1]).toMatchObject({ role: 'virus', data: { from: { x: 5, y: 5 }, to: { x: 5, y: 4 }, cause: 'respawn' } });
  });

  it('uses the configured pellet, capture and duration values', () => {
    const config = { ...ON, pelletPoints: 3, virusCapturePoints: 1000, vulnerableTicks: 500, foodPoints: 1 };
    const pellet = resolveTick(room([2, 1], [5, 4]), { runner: act('RIGHT'), viruses: [STAY] }, config);
    expect(pellet.state.score).toBe(3);
    expect(pellet.state.powerTicks).toBe(500);
    const capture = resolveTick(room([2, 3], [3, 3], { powerTicks: 2 }), { runner: act('RIGHT'), viruses: [STAY] }, config);
    expect(capture.state.score).toBe(1000 + 1);
  });
});
