// The Virus team (rules 2.0.0): up to four Viruses on one shared spawn, released one at a time, slower than the
// Runner. Capture by any Virus, per-Virus vulnerability, per-Virus interventions and the observation's new fields.
import { describe, expect, it } from 'vitest';
import {
  applyIntervention, buildObservation, createGameState, defaultConfig, deriveStreamKey, fallbackAction, MAX_VIRUSES,
  mulberry32At, releaseInTicks, resolveTick, speedAllows, streamNameFor, validateSettings, virusMoves,
} from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS, STANDARD_TEST_CONFIG } from '../support/configs.js';
import { act, makeState, mapFrom, playEngineGame } from '../support/engine-game.js';

// A 7×7 room of food; the Runner's spawn at (1,1), the shared Virus spawn at (5,5).
const ROOM = Object.freeze(['#########', '#.......#', '#.......#', '#.......#', '#.......#', '#.......#', '#.......#', '#.......#', '#########']);
const FULL_SPEED = deepFreeze({ ...defaultConfig(), virusSpeedPercent: 100, virusReleaseTicks: 0, maxTicks: null });
const team = (runner, viruses, extra = {}) => deepFreeze(makeState({
  rows: ROOM, runner, viruses, runnerSpawn: [1, 1], virusSpawn: [7, 7], ...extra,
}));
const STAY = act('STAY');

describe('speed (speedAllows)', () => {
  it('spreads the moves evenly: at 75% the Viruses rest on ticks 0, 4, 8, …', () => {
    const moving = Array.from({ length: 12 }, (_, t) => speedAllows(t, 75));
    expect(moving).toEqual([false, true, true, true, false, true, true, true, false, true, true, true]);
  });

  it.each([25, 50, 67, 75, 90, 100])('moves on exactly %i of every 100 ticks', (percent) => {
    const moves = Array.from({ length: 100 }, (_, t) => speedAllows(t, percent)).filter(Boolean).length;
    expect(moves).toBe(percent);
  });

  it('at 100% never rests', () => {
    for (let t = 0; t < 200; t += 1) expect(speedAllows(t, 100)).toBe(true);
  });
});

describe('the team at the start (createGameState)', () => {
  const map = deepFreeze(mapFrom(ROOM, [1, 1], [7, 7]));

  it('puts every Virus on the one Virus spawn, released `virusReleaseTicks` apart', () => {
    const state = createGameState(map, defaultConfig());
    expect(state.viruses).toHaveLength(4);
    expect(state.viruses.map((v) => [v.x, v.y, v.spawnX, v.spawnY])).toEqual(Array.from({ length: 4 }, () => [7, 7, 7, 7]));
    expect(state.viruses.map((v) => v.releaseTick)).toEqual([0, 8, 16, 24]);
    expect(state.viruses.map((v, i) => releaseInTicks(state, i))).toEqual([0, 8, 16, 24]);
    expect(createGameState(map, { ...defaultConfig(), virusCount: 2, virusReleaseTicks: 5 }).viruses.map((v) => v.releaseTick)).toEqual([0, 5]);
  });

  it('accepts 1 to MAX_VIRUSES Viruses, and settings outside the bounds are refused', () => {
    expect(MAX_VIRUSES).toBe(4);
    expect(() => createGameState(map, { ...defaultConfig(), virusCount: 0 })).toThrow(RangeError);
    expect(() => createGameState(map, { ...defaultConfig(), virusCount: 5 })).toThrow(RangeError);
    const settings = { ...defaultConfig(), seed: 1 };
    expect(validateSettings({ ...settings, virusCount: 5 }).errors).toEqual([{ field: 'virusCount', code: 'out_of_range', min: 1, max: 4 }]);
    expect(validateSettings({ ...settings, virusSpeedPercent: 24 }).errors[0]).toMatchObject({ field: 'virusSpeedPercent', code: 'out_of_range', min: 25, max: 100 });
    expect(validateSettings({ ...settings, virusSpeedPercent: 101 }).ok).toBe(false);
    expect(validateSettings({ ...settings, virusReleaseTicks: 0 }).ok).toBe(true);
    expect(validateSettings({ ...settings, virusReleaseTicks: 2.5 }).errors[0]).toMatchObject({ field: 'virusReleaseTicks', code: 'not_integer' });
  });

  it('a Virus may move once it is released and its speed allows it (virusMoves)', () => {
    const state = createGameState(map, defaultConfig());
    // Tick 0 is a resting tick at 75%.
    expect(state.viruses.map((_, i) => virusMoves(state, i, defaultConfig()))).toEqual([false, false, false, false]);
    const at = (tick) => ({ ...state, tick });
    expect([1, 2, 3, 4, 5].map((t) => virusMoves(at(t), 0, defaultConfig()))).toEqual([true, true, true, false, true]);
    // Virus 2 is released at tick 8 (a resting tick), so its first move is on tick 9.
    expect([7, 8, 9].map((t) => virusMoves(at(t), 1, defaultConfig()))).toEqual([false, false, true]);
  });
});

describe('resolving a tick with a team (resolveTick)', () => {
  it('needs one action per Virus, and a resting Virus must STAY from source "resting"', () => {
    const state = team([1, 1], [[5, 5], [6, 6]], { releaseTicks: [0, 3] });
    const config = { ...FULL_SPEED, virusCount: 2 };
    expect(() => resolveTick(state, { runner: STAY, viruses: [STAY] }, config)).toThrow(TypeError);
    // Virus 2 is not released until tick 3.
    expect(() => resolveTick(state, { runner: STAY, viruses: [STAY, act('UP')] }, config)).toThrow(TypeError);
    expect(() => resolveTick(state, { runner: STAY, viruses: [act('STAY', 'resting'), act('STAY', 'resting')] }, config)).toThrow(TypeError);
    expect(() => resolveTick(state, { runner: act('STAY', 'resting'), viruses: [STAY, act('STAY', 'resting')] }, config)).toThrow(TypeError);
    // A frozen Virus may also stand in for a resting one.
    const frozen = team([1, 1], [[5, 5], [6, 6]], { releaseTicks: [0, 3], frozen: { viruses: [false, true] } });
    expect(() => resolveTick(frozen, { runner: STAY, viruses: [STAY, act('STAY', 'frozen')] }, config)).not.toThrow();
    const { state: next } = resolveTick(state, { runner: STAY, viruses: [act('UP'), act('STAY', 'resting')] }, config);
    expect(next.viruses.map((v) => [v.x, v.y])).toEqual([[5, 4], [6, 6]]);
  });

  it('moves every Virus at once; Viruses never block each other and may share a cell', () => {
    const { state, events } = resolveTick(team([1, 1], [[3, 4], [5, 4], [4, 3]]), { runner: STAY, viruses: [act('RIGHT'), act('LEFT'), act('DOWN')] }, FULL_SPEED);
    expect(state.viruses.map((v) => [v.x, v.y])).toEqual([[4, 4], [4, 4], [4, 4]]);
    // Only the Runner's food: no invalid move, no capture between Viruses.
    expect(events.map((e) => e.type)).toEqual(['food_collected']);
  });

  it('an invalid move names its Virus and is counted for algorithm moves', () => {
    const { state, events } = resolveTick(team([3, 3], [[1, 7], [7, 1]]), { runner: STAY, viruses: [act('DOWN'), act('LEFT')] }, FULL_SPEED);
    expect(events.filter((e) => e.type === 'invalid_move')).toEqual([
      expect.objectContaining({ type: 'invalid_move', role: 'virus', data: { index: 0, action: 'DOWN', source: 'algorithm', at: { x: 1, y: 7 } } }),
    ]);
    expect(state.counters.virusInvalidMoves).toBe(1);
  });

  it('any Virus catches the Runner: one life, every agent back to its spawn, and the team is released again', () => {
    const start = team([3, 3], [[6, 6], [3, 4], [7, 7]], { tick: 40 });
    const config = { ...defaultConfig(), virusCount: 3, virusSpeedPercent: 100, virusReleaseTicks: 8 };
    const { state, events } = resolveTick(start, { runner: act('DOWN'), viruses: [STAY, act('UP'), STAY] }, config);
    expect(state.lives).toBe(2);
    expect(state.counters.runnerCaught).toBe(1);
    expect(state.runner).toMatchObject({ x: 1, y: 1 });
    expect(state.viruses.map((v) => [v.x, v.y])).toEqual([[7, 7], [7, 7], [7, 7]]);
    // Released from the next tick (41), 8 ticks apart.
    expect(state.viruses.map((v) => v.releaseTick)).toEqual([41, 49, 57]);
    expect(events.map((e) => e.type)).toEqual(['capture', 'life_lost']);
    expect(events[0].data).toEqual({ swap: true, by: [1], at: { x: 3, y: 4 }, runnerTo: { x: 1, y: 1 }, virusTo: { x: 7, y: 7 } });
  });

  it('two Viruses catching the Runner on the same tick cost one life, and both are named', () => {
    const { state, events } = resolveTick(team([3, 3], [[2, 3], [6, 6], [4, 3]]), { runner: STAY, viruses: [act('RIGHT'), STAY, act('LEFT')] }, FULL_SPEED);
    expect(state.lives).toBe(2);
    expect(events.filter((e) => e.type === 'capture')).toEqual([expect.objectContaining({ data: expect.objectContaining({ swap: false, by: [0, 2] }) })]);
  });
});

describe('power pellets with a team', () => {
  const ON = deepFreeze({ ...FULL_SPEED, powerPelletsEnabled: true });

  it('a pellet makes every Virus vulnerable, including one still waiting to be released', () => {
    const rows = ROOM.map((r, y) => (y === 2 ? '#.o.....#' : r));
    const start = deepFreeze(makeState({ rows, runner: [1, 2], viruses: [[5, 5], [7, 7]], runnerSpawn: [1, 1], virusSpawn: [7, 7], releaseTicks: [0, 50] }));
    const { state, events } = resolveTick(start, { runner: act('RIGHT'), viruses: [STAY, act('STAY', 'resting')] }, ON);
    expect(state.viruses.map((v) => v.vulnerable)).toEqual([true, true]);
    expect(state.powerTicks).toBe(40);
    expect(events.map((e) => e.type)).toEqual(['pellet_collected', 'power_start']);
  });

  it('catching one vulnerable Virus sends only it home; the others stay vulnerable until the last is caught', () => {
    const start = team([3, 3], [[4, 3], [6, 6]], { powerTicks: 10 });
    const first = resolveTick(start, { runner: act('RIGHT'), viruses: [STAY, STAY] }, ON);
    expect(first.state.viruses.map((v) => [v.x, v.y, v.vulnerable])).toEqual([[7, 7, false], [6, 6, true]]);
    expect(first.state.powerTicks).toBe(9);
    expect(first.state.score).toBe(200 + 10); // the capture, then the food on that cell
    expect(first.state.lives).toBe(3);
    expect(first.events.map((e) => e.type)).toEqual(['virus_captured', 'food_collected']);
    expect(first.events[0].data).toMatchObject({ index: 0, points: 200 });
    // Virus 2 is caught next: no Virus is vulnerable any more, so the power ends.
    const second = resolveTick(deepFreeze({ ...first.state, runner: { ...first.state.runner, x: 5, y: 6 } }), { runner: act('RIGHT'), viruses: [STAY, STAY] }, ON);
    expect(second.state.viruses.map((v) => v.vulnerable)).toEqual([false, false]);
    expect(second.state.powerTicks).toBe(0);
    expect(second.events.map((e) => e.type)).toEqual(['virus_captured', 'power_end', 'food_collected']);
    expect(second.events[1].data).toEqual({ cause: 'virus_captured' });
  });

  it('a Virus that is no longer vulnerable still catches the Runner, which ends the power for all', () => {
    // Virus 1 was caught earlier (not vulnerable); Virus 2 still is.
    const start = team([3, 3], [[4, 3], [2, 3]], { powerTicks: 10, vulnerable: [false, true] });
    const { state, events } = resolveTick(start, { runner: STAY, viruses: [act('LEFT'), act('RIGHT')] }, ON);
    expect(state.lives).toBe(2);
    expect(state.score).toBe(0);
    expect(state.powerTicks).toBe(0);
    expect(state.viruses.map((v) => v.vulnerable)).toEqual([false, false]);
    expect(events.map((e) => e.type)).toEqual(['capture', 'life_lost', 'power_end']);
    expect(events[0].data.by).toEqual([0]);
    expect(events[2].data).toEqual({ cause: 'runner_captured' });
  });

  it('the timer running out makes every Virus safe again', () => {
    const { state, events } = resolveTick(team([1, 1], [[5, 5], [6, 6]], { powerTicks: 1 }), { runner: STAY, viruses: [STAY, STAY] }, ON);
    expect(state.viruses.map((v) => v.vulnerable)).toEqual([false, false]);
    expect(events.map((e) => e.type).filter((type) => type !== 'food_collected')).toEqual(['power_end']);
    expect(events.find((e) => e.type === 'power_end').data).toEqual({ cause: 'expired' });
  });
});

describe('interventions on one Virus', () => {
  const apply = (state, prim) => applyIntervention(state, prim, FULL_SPEED);

  it('teleport, freeze and manual act on the Virus at `index`; a missing index is a programming error', () => {
    const start = team([1, 1], [[5, 5], [6, 6], [7, 7]]);
    const moved = apply(start, { type: 'teleport', role: 'virus', index: 2, x: 3, y: 3 });
    expect(moved.state.viruses.map((v) => [v.x, v.y])).toEqual([[5, 5], [6, 6], [3, 3]]);
    expect(moved.events).toEqual([expect.objectContaining({ type: 'teleported', role: 'virus', data: { index: 2, from: { x: 7, y: 7 }, to: { x: 3, y: 3 } } })]);
    expect(apply(start, { type: 'freeze', role: 'virus', index: 1, on: true }).state.viruses.map((v) => v.frozen)).toEqual([false, true, false]);
    expect(() => apply(start, { type: 'freeze', role: 'virus', index: 3, on: true })).toThrow(TypeError);
    expect(() => apply(start, { type: 'teleport', role: 'runner', index: 1, x: 2, y: 2 })).toThrow(TypeError);
  });

  it('a Virus may land on another Virus but not on the Runner; the Runner may land on no Virus', () => {
    const start = team([1, 1], [[5, 5], [6, 6]]);
    expect(apply(start, { type: 'teleport', role: 'virus', index: 1, x: 5, y: 5 }).outcome.status).toBe('applied');
    expect(apply(start, { type: 'teleport', role: 'virus', index: 1, x: 1, y: 1 }).outcome).toMatchObject({ status: 'rejected', reason: 'occupied' });
    expect(apply(start, { type: 'teleport', role: 'runner', x: 6, y: 6 }).outcome).toMatchObject({ status: 'rejected', reason: 'occupied' });
  });

  it('manual control on one Virus releases any other agent under manual control', () => {
    const start = team([1, 1], [[5, 5], [6, 6]], { manual: { viruses: [true, false] } });
    const result = apply(start, { type: 'manual', role: 'virus', index: 1, on: true });
    expect(result.state.viruses.map((v) => v.manual)).toEqual([false, true]);
    expect(result.events[0].data).toEqual({ index: 1, on: true, otherTurnedOff: true });
  });

  it('a Virus spawn move moves the shared spawn for every Virus', () => {
    const result = apply(team([1, 1], [[5, 5], [6, 6]]), { type: 'setSpawn', role: 'virus', x: 4, y: 4 });
    expect(result.state.viruses.map((v) => [v.spawnX, v.spawnY])).toEqual([[4, 4], [4, 4]]);
    expect(apply(team([1, 1], [[5, 5], [6, 6]]), { type: 'setSpawn', role: 'virus', x: 1, y: 1 }).outcome.reason).toBe('other_spawn');
  });

  it('a Wall drawn on agents displaces the Runner first (away from every Virus), then each Virus by index', () => {
    // The Runner at (2,2) with Viruses at (2,1) and (1,2): its nearest free cell skips both, so it goes to (3,2).
    const start = team([2, 2], [[2, 1], [1, 2]]);
    const { state, events } = apply(start, { type: 'setCells', cells: [[2, 2, 'WALL'], [2, 1, 'WALL']] });
    expect(state.runner).toMatchObject({ x: 3, y: 2 });
    expect(state.viruses[0]).toMatchObject({ x: 1, y: 1 });
    expect(events.map((e) => [e.role, e.data.index])).toEqual([['runner', undefined], ['virus', 0]]);
  });
});

describe('what each Virus observes', () => {
  it('names the deciding Virus in selfIndex and self, with each Virus\'s release and move flags', () => {
    const config = { ...defaultConfig(), virusCount: 3 };
    const state = team([1, 1], [[5, 5], [6, 6], [7, 7]], { tick: 5, releaseTicks: [0, 4, 12] });
    const obs = buildObservation(state, 'virus', config, { index: 2, lastAction: { action: 'UP', source: 'algorithm' } });
    expect(obs.selfIndex).toBe(2);
    expect(obs.self).toEqual({ x: 7, y: 7 });
    expect(obs.viruses.map((v) => [v.releaseInTicks, v.movesThisTick])).toEqual([[0, true], [0, true], [7, false]]);
    expect(obs.speed).toEqual({ runnerPercent: 100, virusPercent: 75, virusReleaseTicks: 8 });
    expect(obs.lastAction).toEqual({ action: 'UP', source: 'algorithm' });
    expect(buildObservation(state, 'runner', config).selfIndex).toBeNull();
    expect(() => buildObservation(state, 'virus', config, { index: 3 })).toThrow(RangeError);
  });
});

describe('each Virus has its own random streams', () => {
  it('Virus 1 keeps the v1 stream names; Viruses 2 to 4 use their own', () => {
    expect([0, 1, 2, 3].map((i) => streamNameFor('virus', i, 'fallback'))).toEqual(['virus.fallback', 'virus2.fallback', 'virus3.fallback', 'virus4.fallback']);
    expect(streamNameFor('virus', 3, 'student')).toBe('virus4.student');
    expect(streamNameFor('runner', 0, 'fallback')).toBe('runner.fallback');
  });

  it('the fallback of Virus n draws from its own stream, so Viruses on one cell do not move as one', () => {
    const seed = STANDARD_TEST_CONFIG.seed;
    const state = team([1, 1], [[4, 4], [4, 4], [4, 4], [4, 4]], { tick: 7 });
    for (let i = 0; i < 4; i += 1) {
      const key = deriveStreamKey(seed, streamNameFor('virus', i, 'fallback'), 0);
      const moves = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
      expect(fallbackAction(state, 'virus', seed, i)).toBe(moves[Math.floor((mulberry32At(key, 7) * 4) / 4294967296)]);
    }
    const spread = new Set(Array.from({ length: 30 }, (_, tick) => [0, 1, 2, 3].map((i) => fallbackAction({ ...state, tick }, 'virus', seed, i)).join()));
    expect(spread.size).toBeGreaterThan(1);
    const sameAsOne = Array.from({ length: 30 }, (_, tick) => fallbackAction({ ...state, tick }, 'virus', seed, 0));
    const virus2 = Array.from({ length: 30 }, (_, tick) => fallbackAction({ ...state, tick }, 'virus', seed, 1));
    expect(virus2).not.toEqual(sameAsOne);
  });
});

describe('a whole game with the default team', () => {
  it('releases the Viruses one at a time and rests them on a quarter of the ticks', () => {
    const { map, config, seed } = STANDARD_TEST_CONFIG;
    const run = playEngineGame({ map, config, seed, maxTicks: 200 });
    const restingAt = (i) => run.ticks.map((t, tick) => (t.viruses[i].source === 'resting' ? tick : null)).filter((x) => x !== null);
    // Virus 1 rests only on its speed's resting ticks; Virus 4 also waits for its release (tick 24) unless caught earlier.
    expect(restingAt(0).slice(0, 4)).toEqual([0, 4, 8, 12]);
    expect(restingAt(3).slice(0, 10)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const virusMoves1 = run.ticks.slice(0, 100).filter((t) => t.viruses[0].source !== 'resting').length;
    expect(virusMoves1).toBeLessThanOrEqual(75);
  });

  it('the one-Virus rules are rules 1.0.0: a single Virus at the Runner\'s speed', () => {
    const state = createGameState(STANDARD_TEST_CONFIG.map, { ...defaultConfig(), ...ONE_VIRUS });
    expect(state.viruses).toHaveLength(1);
    expect(virusMoves(state, 0, { ...defaultConfig(), ...ONE_VIRUS })).toBe(true);
  });
});
