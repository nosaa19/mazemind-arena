// The seeded random fallback (AC-18; api-contract §A.8, §B.4).
import { describe, expect, it } from 'vitest';
import {
  availableMoves, createGameState, defaultConfig, deriveStreamKey, fallbackAction, mulberry32At,
} from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS, readFixtureMap, STANDARD_TEST_CONFIG } from '../support/configs.js';
import { act, fallbackResolved, makeState, playEngineGame } from '../support/engine-game.js';

const TWO_POW_32 = 4294967296;

/** The §B.4 choice formula, written out independently of the engine. */
function expectedChoice(state, role, seed) {
  const moves = availableMoves(state, role);
  if (moves.length === 0) return 'STAY';
  const u32 = mulberry32At(deriveStreamKey(seed, `${role}.fallback`, 0), state.tick);
  return moves[Math.floor((u32 * moves.length) / TWO_POW_32)];
}

// Cells with 1, 2, 3 and 4 open directions for the Runner.
const OPEN_ROWS = ['#######', '#_____#', '#_#_#_#', '#_____#', '#.#_###', '#######'];
const SPOTS = { one: [1, 4], two: [1, 1], three: [3, 1], four: [3, 3] };

describe('fallbackAction (§B.4)', () => {
  it.each(Object.entries(SPOTS))('follows the choice formula with %s open direction(s)', (label, at) => {
    const open = makeState({ rows: OPEN_ROWS, runner: at, virus: [5, 1] });
    expect(availableMoves(open, 'runner')).toHaveLength(['one', 'two', 'three', 'four'].indexOf(label) + 1);
    for (const seed of [0, 1, STANDARD_TEST_CONFIG.seed, 4294967295]) {
      for (let tick = 0; tick < 300; tick += 1) {
        const state = makeState({ rows: OPEN_ROWS, runner: at, virus: [5, 1], tick });
        expect(fallbackAction(state, 'runner', seed)).toBe(expectedChoice(state, 'runner', seed));
      }
    }
  });

  it('picks only open directions, and STAY only when none is open', () => {
    for (const [, at] of Object.entries(SPOTS)) {
      for (let tick = 0; tick < 200; tick += 1) {
        const state = makeState({ rows: OPEN_ROWS, runner: at, virus: [5, 1], tick });
        const choice = fallbackAction(state, 'runner', 7);
        expect(availableMoves(state, 'runner')).toContain(choice);
        expect(choice).not.toBe('STAY');
      }
    }
  });

  it('picks STAY on every tick when walled in (walled-in.json)', () => {
    const map = readFixtureMap('walled-in');
    const state = createGameState(map, defaultConfig());
    expect(availableMoves(state, 'runner')).toEqual([]);
    for (let tick = 0; tick < 500; tick += 1) {
      expect(fallbackAction({ ...state, tick }, 'runner', STANDARD_TEST_CONFIG.seed)).toBe('STAY');
      expect(fallbackAction({ ...state, tick }, 'virus', STANDARD_TEST_CONFIG.seed)).not.toBe('STAY');
    }
  });

  it('uses the moves in the order UP, DOWN, LEFT, RIGHT, so low units pick UP and high units pick RIGHT', () => {
    const seed = 0;
    const key = deriveStreamKey(seed, 'runner.fallback', 0);
    const counts = { UP: 0, DOWN: 0, LEFT: 0, RIGHT: 0 };
    for (let tick = 0; tick < 4000; tick += 1) {
      const state = makeState({ rows: OPEN_ROWS, runner: SPOTS.four, virus: [5, 1], tick });
      const choice = fallbackAction(state, 'runner', seed);
      const u = mulberry32At(key, tick) / TWO_POW_32;
      expect(choice).toBe(['UP', 'DOWN', 'LEFT', 'RIGHT'][Math.floor(u * 4)]);
      counts[choice] += 1;
    }
    // Uniform within a generous tolerance (deterministic for this seed).
    for (const n of Object.values(counts)) expect(Math.abs(n - 1000)).toBeLessThan(120);
  });

  it('depends only on (seed, role, tick): not on the other agent, the score or the flags', () => {
    const base = makeState({ rows: OPEN_ROWS, runner: SPOTS.four, virus: [5, 1], tick: 33 });
    const variant = makeState({ rows: OPEN_ROWS, runner: SPOTS.four, virus: [1, 3], tick: 33, score: 500, lives: 1,
      frozen: { virus: true } });
    for (const seed of [0, 99, 4294967295]) {
      expect(fallbackAction(variant, 'runner', seed)).toBe(fallbackAction(base, 'runner', seed));
    }
  });

  it('uses a separate stream per role', () => {
    const seed = STANDARD_TEST_CONFIG.seed;
    let differs = 0;
    for (let tick = 0; tick < 200; tick += 1) {
      const state = makeState({ rows: OPEN_ROWS, runner: SPOTS.four, virus: SPOTS.four.map((v) => v), tick });
      if (fallbackAction(state, 'runner', seed) !== fallbackAction(state, 'virus', seed)) differs += 1;
    }
    expect(differs).toBeGreaterThan(100);
  });

  it('accepts seeds 0 and 4294967295, never mutates its input, and rejects an unknown role', () => {
    const state = deepFreeze(createGameState(STANDARD_TEST_CONFIG.map, STANDARD_TEST_CONFIG.config));
    expect(availableMoves(state, 'runner')).toContain(fallbackAction(state, 'runner', 0));
    expect(availableMoves(state, 'virus')).toContain(fallbackAction(state, 'virus', 4294967295));
    expect(() => fallbackAction(state, 'ghost', 0)).toThrow(RangeError);
  });
});

describe('AC-18 independence', () => {
  const seed = STANDARD_TEST_CONFIG.seed;
  const virusKey = deriveStreamKey(seed, 'virus.fallback', 0);
  // One Virus that moves every tick, so every tick draws from the virus.fallback stream.
  const STANDARD_ONE_VIRUS = { map: STANDARD_TEST_CONFIG.map, config: { ...STANDARD_TEST_CONFIG.config, ...ONE_VIRUS } };

  /** Plays the standard map with one Virus; the Runner either throws every tick (fallback `exception`) or never fails. */
  function playWithRunner(runnerFails, { map, config } = STANDARD_ONE_VIRUS, maxTicks = 1000) {
    const virusRaw = [];
    const run = playEngineGame({
      map, config, seed, maxTicks,
      decide: (state, role) => {
        if (role === 'virus') {
          virusRaw.push(mulberry32At(virusKey, state.tick));
          return fallbackResolved(state, 'virus', seed);
        }
        if (runnerFails) return fallbackResolved(state, 'runner', seed, 'exception');
        // A deterministic "algorithm": cycle through the open moves by tick.
        const moves = availableMoves(state, 'runner');
        return act(moves.length === 0 ? 'STAY' : moves[(state.tick * 7) % moves.length]);
      },
    });
    return { run, virusRaw };
  }

  it('(a) the virus.fallback values drawn for ticks 0–999 are identical whether the Runner throws or never fails', () => {
    const throwing = playWithRunner(true);
    const working = playWithRunner(false);
    // With the committed seed both standard-config games last the full 1,000 ticks.
    expect(throwing.virusRaw).toHaveLength(1000);
    expect(working.virusRaw).toHaveLength(1000);
    expect(working.virusRaw).toEqual(throwing.virusRaw);
    expect(throwing.virusRaw).toEqual(Array.from({ length: 1000 }, (_, tick) => mulberry32At(virusKey, tick)));
    // The two runs really differ for the Runner.
    expect(working.run.ticks.map((t) => t.runner.action)).not.toEqual(throwing.run.ticks.map((t) => t.runner.action));
    expect(throwing.run.ticks.every((t) => t.runner.source === 'fallback' && t.runner.reason === 'exception')).toBe(true);
    expect(working.run.ticks.every((t) => t.runner.source === 'algorithm')).toBe(true);
  });

  it('(b) on separate-regions.json with a 1,000-tick limit, the Virus action sequence is identical', () => {
    const setup = { map: readFixtureMap('separate-regions'), config: { ...STANDARD_ONE_VIRUS.config, maxTicks: 1000 } };
    const throwing = playWithRunner(true, setup, Infinity);
    const working = playWithRunner(false, setup, Infinity);
    expect(throwing.run.endReason).toBe('time_limit');
    expect(working.run.endReason).toBe('time_limit');
    const virusActions = (r) => r.run.ticks.map((t) => t.viruses[0].action);
    expect(virusActions(throwing)).toHaveLength(1000);
    expect(virusActions(working)).toEqual(virusActions(throwing));
    expect(working.run.ticks.map((t) => t.runner.action)).not.toEqual(throwing.run.ticks.map((t) => t.runner.action));
  });
});
