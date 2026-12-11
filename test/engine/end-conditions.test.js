// End conditions (Reference B step 9; AC-9).
import { describe, expect, it } from 'vitest';
import { applyIntervention, defaultConfig, END_REASONS, resolveTick } from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS, STANDARD_TEST_CONFIG } from '../support/configs.js';
import { act, makeState, playEngineGame } from '../support/engine-game.js';

// Power pellets off: a pellet is plain food, so the scores below are food points.
const CONFIG = deepFreeze({ ...defaultConfig(), ...ONE_VIRUS, maxTicks: null, powerPelletsEnabled: false });
const STAY = act('STAY');
// Two food cells left: (1,1) and (5,3). Spawns at (1,3) and (5,1).
const ROWS = Object.freeze(['#######', '#.____#', '#_###_#', '#____.#', '#######']);
const state0 = (extra = {}) => deepFreeze(makeState({ rows: ROWS, runner: [2, 1], virus: [5, 1], runnerSpawn: [1, 3], virusSpawn: [5, 1], ...extra }));

function lastEvent(result) {
  return result.events[result.events.length - 1];
}

describe('end conditions (AC-9)', () => {
  it('runner_out_of_lives when the lives reach 0', () => {
    const start = state0({ runner: [4, 1], lives: 1, score: 30 });
    const result = resolveTick(start, { runner: act('RIGHT'), viruses: [STAY] }, CONFIG);
    expect(result.state.lives).toBe(0);
    expect(result.endReason).toBe('runner_out_of_lives');
    expect(lastEvent(result)).toEqual({ tick: 0, phase: 'tick', indexInTick: result.events.length - 1, type: 'game_end', role: null,
      data: { reason: 'runner_out_of_lives', score: 30, lives: 0 } });
  });

  it('all_food_collected when the Runner collects the last Food or Power Pellet', () => {
    const lastFood = state0({ rows: ['#######', '#o____#', '#_###_#', '#_____#', '#######'], score: 90 });
    const result = resolveTick(lastFood, { runner: act('LEFT'), viruses: [STAY] }, CONFIG);
    expect(result.endReason).toBe('all_food_collected');
    expect(lastEvent(result).data).toEqual({ reason: 'all_food_collected', score: 100, lives: 3 });
    const notLast = resolveTick(state0(), { runner: act('LEFT'), viruses: [STAY] }, CONFIG);
    expect(notLast.endReason).toBeNull();
  });

  it('time_limit when the tick count reaches maxTicks; the game ends at the end of that tick', () => {
    const config = { ...CONFIG, maxTicks: 100 };
    const result = resolveTick(state0({ tick: 99 }), { runner: STAY, viruses: [STAY] }, config);
    expect(result.state.tick).toBe(100);
    expect(result.endReason).toBe('time_limit');
    expect(lastEvent(result)).toMatchObject({ tick: 99, type: 'game_end', data: { reason: 'time_limit' } });
    expect(resolveTick(state0({ tick: 98 }), { runner: STAY, viruses: [STAY] }, config).endReason).toBeNull();
  });

  it('a full default-config game with fallback agents never runs past maxTicks', () => {
    const { map, seed } = STANDARD_TEST_CONFIG;
    const config = { ...defaultConfig(), maxTicks: 150, initialLives: 9 };
    const run = playEngineGame({ map, config, seed });
    expect(run.endReason).not.toBeNull();
    expect(run.state.tick).toBeLessThanOrEqual(150);
    expect(run.events.filter((e) => e.type === 'game_end')).toHaveLength(1);
  });

  it('maxTicks null means no time limit', () => {
    expect(resolveTick(state0({ tick: 100000 }), { runner: STAY, viruses: [STAY] }, CONFIG).endReason).toBeNull();
  });

  it('checks in order: lives first, then food, then the time limit', () => {
    const config = { ...CONFIG, maxTicks: 10 };
    const livesAndTime = resolveTick(state0({ runner: [4, 1], lives: 1, tick: 9 }), { runner: act('RIGHT'), viruses: [STAY] }, config);
    expect(livesAndTime.endReason).toBe('runner_out_of_lives');
    const foodAndTime = resolveTick(state0({ rows: ['#######', '#.____#', '#_###_#', '#_____#', '#######'], tick: 9 }),
      { runner: act('LEFT'), viruses: [STAY] }, config);
    expect(foodAndTime.endReason).toBe('all_food_collected');
    expect(foodAndTime.events.filter((e) => e.type === 'game_end')).toHaveLength(1);
  });

  it('erasing the last food with an edit does not end the game', () => {
    const oneFood = state0({ rows: ['#######', '#.____#', '#_###_#', '#_____#', '#######'] });
    const erased = applyIntervention(oneFood, { type: 'setCells', cells: [[1, 1, 'PATH']] }, CONFIG).state;
    expect(erased.map.rows[1]).toBe('#_____#');
    let state = erased;
    for (let i = 0; i < 20; i += 1) {
      const result = resolveTick(state, { runner: act(i % 2 === 0 ? 'LEFT' : 'RIGHT'), viruses: [STAY] }, CONFIG);
      expect(result.endReason).toBeNull();
      state = result.state;
    }
  });

  it('a vulnerable-Virus capture never costs a life, so it cannot end the game', () => {
    const result = resolveTick(state0({ runner: [4, 1], lives: 1, powerTicks: 5 }), { runner: act('RIGHT'), viruses: [STAY] },
      { ...CONFIG, powerPelletsEnabled: true });
    expect(result.state.lives).toBe(1);
    expect(result.endReason).toBeNull();
  });

  it('stopped_by_gm is an end reason the runtime records on Stop; the engine never produces it', () => {
    expect(END_REASONS).toEqual(['runner_out_of_lives', 'all_food_collected', 'time_limit', 'stopped_by_gm']);
    const { map, config, seed } = STANDARD_TEST_CONFIG;
    const reasons = new Set();
    for (let s = 0; s < 40; s += 1) reasons.add(playEngineGame({ map, config: { ...config, initialLives: 1, maxTicks: 400 }, seed: seed + s }).endReason);
    expect(reasons.has('stopped_by_gm')).toBe(false);
    expect(reasons.has('runner_out_of_lives')).toBe(true);
  });
});
