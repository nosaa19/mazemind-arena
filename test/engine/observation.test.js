// Observation schema v1.1 (Reference A; api-contract §A.3; AC-21, AC-22) and availableMoves.
import { describe, expect, it } from 'vitest';
import {
  API_VERSION, availableMoves, buildObservation, createGameState, defaultConfig, INIT_TIMEOUT_MS, MOVE_ACTIONS, TILES,
} from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS, STANDARD_TEST_CONFIG } from '../support/configs.js';
import { makeState, mapFrom } from '../support/engine-game.js';

// The exact §A.3 field list, in order. Being exhaustive also proves that no other field exists, so no field can
// use the legacy role name (AC-21) without this list changing.
const OBSERVATION_KEYS = ['apiVersion', 'role', 'tick', 'maxTicks', 'width', 'height', 'map', 'self', 'selfIndex', 'runner',
  'viruses', 'spawns', 'availableMoves', 'score', 'remainingLives', 'foodRemaining', 'power', 'speed', 'limits', 'lastAction'];

const EXAMPLE_MAP = deepFreeze(mapFrom(['#######', '#..o..#', '#_###_#', '#.._..#', '#######'], [1, 1], [5, 3]));

const isInt = (v) => Number.isInteger(v);
const isPoint = (p) => p !== null && typeof p === 'object' && Object.keys(p).join() === 'x,y' && isInt(p.x) && isInt(p.y);

describe('buildObservation (§A.3)', () => {
  it('matches the §A.3 example exactly: the Runner at tick 0 on the 7×5 map, default settings', () => {
    const state = createGameState(EXAMPLE_MAP, defaultConfig());
    // Four Viruses on the one Virus spawn, released 8 ticks apart. At 75% speed tick 0 is a resting tick, so no
    // Virus moves on it.
    const virus = (releaseInTicks) => ({ x: 5, y: 3, vulnerable: false, releaseInTicks, movesThisTick: false });
    expect(buildObservation(state, 'runner', defaultConfig(), { lastAction: null })).toEqual({
      apiVersion: '1.1.0', role: 'runner', tick: 0, maxTicks: 3000, width: 7, height: 5,
      map: [
        ['WALL', 'WALL', 'WALL', 'WALL', 'WALL', 'WALL', 'WALL'],
        ['WALL', 'FOOD', 'FOOD', 'POWER', 'FOOD', 'FOOD', 'WALL'],
        ['WALL', 'PATH', 'WALL', 'WALL', 'WALL', 'PATH', 'WALL'],
        ['WALL', 'FOOD', 'FOOD', 'PATH', 'FOOD', 'FOOD', 'WALL'],
        ['WALL', 'WALL', 'WALL', 'WALL', 'WALL', 'WALL', 'WALL'],
      ],
      self: { x: 1, y: 1 }, selfIndex: null, runner: { x: 1, y: 1 },
      viruses: [virus(0), virus(8), virus(16), virus(24)],
      spawns: { runner: { x: 1, y: 1 }, viruses: [{ x: 5, y: 3 }, { x: 5, y: 3 }, { x: 5, y: 3 }, { x: 5, y: 3 }] },
      availableMoves: ['DOWN', 'RIGHT'],
      score: 0, remainingLives: 3, foodRemaining: 9,
      power: { enabled: true, vulnerableTicksRemaining: 0 },
      speed: { runnerPercent: 100, virusPercent: 75, virusReleaseTicks: 8 },
      limits: { decisionTimeoutMs: 50, initTimeoutMs: 2000 },
      lastAction: null,
    });
  });

  it.each(['runner', 'virus'])('has exactly the §A.3 keys in order, with the documented types (%s)', (role) => {
    const { map, config } = STANDARD_TEST_CONFIG;
    const obs = buildObservation(createGameState(map, config), role, config, { lastAction: { action: 'UP', source: 'algorithm' } });
    expect(Object.keys(obs)).toEqual(OBSERVATION_KEYS);
    expect(obs.apiVersion).toBe(API_VERSION);
    expect(obs.role).toBe(role);
    expect(isInt(obs.tick) && obs.tick >= 0).toBe(true);
    expect(obs.maxTicks === null || isInt(obs.maxTicks)).toBe(true);
    expect(isInt(obs.width) && isInt(obs.height)).toBe(true);
    expect(obs.map).toHaveLength(obs.height);
    for (const row of obs.map) {
      expect(row).toHaveLength(obs.width);
      for (const tile of row) expect(TILES).toContain(tile);
    }
    expect(isPoint(obs.self) && isPoint(obs.runner)).toBe(true);
    expect(obs.selfIndex).toBe(role === 'virus' ? 0 : null);
    expect(obs.viruses).toHaveLength(config.virusCount);
    for (const v of obs.viruses) {
      expect(Object.keys(v)).toEqual(['x', 'y', 'vulnerable', 'releaseInTicks', 'movesThisTick']);
      expect(typeof v.vulnerable).toBe('boolean');
      expect(isInt(v.releaseInTicks) && v.releaseInTicks >= 0).toBe(true);
      expect(typeof v.movesThisTick).toBe('boolean');
    }
    expect(Object.keys(obs.spawns)).toEqual(['runner', 'viruses']);
    expect(isPoint(obs.spawns.runner)).toBe(true);
    expect(obs.spawns.viruses).toHaveLength(config.virusCount);
    for (const spawn of obs.spawns.viruses) expect(isPoint(spawn)).toBe(true);
    for (const move of obs.availableMoves) expect(MOVE_ACTIONS).toContain(move);
    expect(isInt(obs.score) && isInt(obs.remainingLives) && isInt(obs.foodRemaining)).toBe(true);
    expect(Object.keys(obs.power)).toEqual(['enabled', 'vulnerableTicksRemaining']);
    expect(typeof obs.power.enabled).toBe('boolean');
    expect(isInt(obs.power.vulnerableTicksRemaining)).toBe(true);
    expect(obs.speed).toEqual({ runnerPercent: 100, virusPercent: config.virusSpeedPercent, virusReleaseTicks: config.virusReleaseTicks });
    expect(obs.limits).toEqual({ decisionTimeoutMs: config.decisionTimeoutMs, initTimeoutMs: INIT_TIMEOUT_MS });
    expect(obs.lastAction).toEqual({ action: 'UP', source: 'algorithm' });
    expect(obs).not.toHaveProperty('reason');
  });

  it('is plain JSON data: a JSON round trip deep-equals it', () => {
    const { map, config } = STANDARD_TEST_CONFIG;
    const state = createGameState(map, config);
    for (const role of ['runner', 'virus']) {
      const obs = buildObservation(state, role, config, { lastAction: { action: 'STAY', source: 'frozen' } });
      expect(JSON.parse(JSON.stringify(obs))).toStrictEqual(obs);
    }
  });

  it('describes the deciding agent in self, and both agents for both roles', () => {
    const state = makeState({ rows: EXAMPLE_MAP.rows, runner: [2, 1], virus: [4, 3], runnerSpawn: [1, 1], virusSpawn: [5, 3] });
    const config = { ...defaultConfig(), ...ONE_VIRUS };
    const runnerObs = buildObservation(state, 'runner', config);
    const virusObs = buildObservation(state, 'virus', config);
    expect(runnerObs.self).toEqual({ x: 2, y: 1 });
    expect(virusObs.self).toEqual({ x: 4, y: 3 });
    for (const obs of [runnerObs, virusObs]) {
      expect(obs.runner).toEqual({ x: 2, y: 1 });
      expect(obs.viruses).toEqual([{ x: 4, y: 3, vulnerable: false, releaseInTicks: 0, movesThisTick: true }]);
      expect(obs.spawns).toEqual({ runner: { x: 1, y: 1 }, viruses: [{ x: 5, y: 3 }] });
    }
    expect(runnerObs.availableMoves).toEqual(['LEFT', 'RIGHT']);
    expect(virusObs.availableMoves).toEqual(['LEFT', 'RIGHT']);
  });

  it('reflects score, lives, food, power and limits from the state and config', () => {
    const state = makeState({ rows: ['#######', '#__o__#', '#_###_#', '#.____#', '#######'], runner: [1, 1], virus: [5, 3],
      score: 120, lives: 2, powerTicks: 17, tick: 42 });
    const config = { ...defaultConfig(), maxTicks: null, powerPelletsEnabled: true, decisionTimeoutMs: 250 };
    const obs = buildObservation(state, 'virus', config, { lastAction: null });
    expect(obs.tick).toBe(42);
    expect(obs.maxTicks).toBeNull();
    expect(obs.score).toBe(120);
    expect(obs.remainingLives).toBe(2);
    expect(obs.foodRemaining).toBe(2);
    expect(obs.viruses[0].vulnerable).toBe(true);
    expect(obs.power).toEqual({ enabled: true, vulnerableTicksRemaining: 17 });
    expect(obs.limits).toEqual({ decisionTimeoutMs: 250, initTimeoutMs: 2000 });
  });

  it('copies only {action, source} from lastAction, and uses null when none is given', () => {
    const { map, config } = STANDARD_TEST_CONFIG;
    const state = createGameState(map, config);
    const fromResolved = buildObservation(state, 'runner', config, { lastAction: { action: 'LEFT', source: 'fallback', reason: 'timeout' } });
    expect(fromResolved.lastAction).toEqual({ action: 'LEFT', source: 'fallback' });
    expect(buildObservation(state, 'runner', config).lastAction).toBeNull();
    expect(buildObservation(state, 'runner', config, { lastAction: null }).lastAction).toBeNull();
  });

  it('gives a fresh copy on every call: mutating one affects nothing else (AC-22)', () => {
    const { map, config } = STANDARD_TEST_CONFIG;
    const state = deepFreeze(createGameState(map, config));
    const lastAction = deepFreeze({ action: 'UP', source: 'algorithm' });
    const first = buildObservation(state, 'runner', config, { lastAction });
    const pristine = structuredClone(first);
    first.map[1][1] = 'WALL';
    first.self.x = 99;
    first.viruses.push({ x: 0, y: 0, vulnerable: true });
    first.availableMoves.length = 0;
    first.lastAction.action = 'DOWN';
    first.spawns.viruses[0].y = -1;
    expect(buildObservation(state, 'runner', config, { lastAction })).toEqual(pristine);
    const other = buildObservation(state, 'virus', config, { lastAction });
    expect(other.map).not.toBe(first.map);
    expect(other.map[1][1]).toBe(pristine.map[1][1]);
  });

  it('throws RangeError for an unknown role (a programming error)', () => {
    const { map, config } = STANDARD_TEST_CONFIG;
    expect(() => buildObservation(createGameState(map, config), 'ghost', config)).toThrow(RangeError);
  });
});

describe('availableMoves', () => {
  it('lists open directions in the order UP, DOWN, LEFT, RIGHT, never STAY', () => {
    const state = makeState({ rows: ['#####', '#___#', '#___#', '#._.#', '#####'], runner: [2, 2], virus: [1, 3] });
    expect(availableMoves(state, 'runner')).toEqual(['UP', 'DOWN', 'LEFT', 'RIGHT']);
    expect(availableMoves(state, 'virus')).toEqual(['UP', 'RIGHT']);
  });

  it('treats Walls and the grid edge as blocked, but not the other agent', () => {
    // An open border: the edge itself blocks (no wrapping).
    const state = makeState({ rows: ['_.___', '#####', '#._.#', '#####', '#####'], runner: [0, 0], virus: [1, 0] });
    expect(availableMoves(state, 'runner')).toEqual(['RIGHT']);
    expect(availableMoves(state, 'virus')).toEqual(['LEFT', 'RIGHT']);
  });

  it('is empty when walled in', () => {
    const state = makeState({ rows: ['#####', '#.#_#', '###_#', '#.._#', '#####'], runner: [1, 1], virus: [3, 3] });
    expect(availableMoves(state, 'runner')).toEqual([]);
  });

  it('returns a new array each call', () => {
    const state = makeState({ rows: ['#####', '#___#', '#___#', '#._.#', '#####'], runner: [2, 2], virus: [1, 3] });
    const moves = availableMoves(state, 'runner');
    moves.pop();
    expect(availableMoves(state, 'runner')).toEqual(['UP', 'DOWN', 'LEFT', 'RIGHT']);
  });
});
