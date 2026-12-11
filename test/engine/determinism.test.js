// Determinism and the exact engine state (AC-3; data-model §2).
import { describe, expect, it } from 'vitest';
import { createGameState, defaultConfig, parseState, serializeState } from '../../engine/index.js';
import { deepFreeze, ONE_VIRUS, STANDARD_TEST_CONFIG } from '../support/configs.js';
import { makeState, mapFrom, playEngineGame } from '../support/engine-game.js';

const EXAMPLE_MAP = deepFreeze(mapFrom(['#######', '#..o..#', '#_###_#', '#.._..#', '#######'], [1, 1], [5, 3]));
const EXAMPLE_CONFIG = deepFreeze({ ...defaultConfig(), ...ONE_VIRUS });

// The data-model §2 example (one Virus), byte for byte.
const EXAMPLE_SERIALIZED = '{"tick":0,"map":{"width":7,"height":5,"rows":["#######","#..o..#","#_###_#","#.._..#","#######"]},'
  + '"runner":{"x":1,"y":1,"spawnX":1,"spawnY":1,"frozen":false,"manual":false},'
  + '"viruses":[{"x":5,"y":3,"spawnX":5,"spawnY":3,"frozen":false,"manual":false,"vulnerable":false,"releaseTick":0}],'
  + '"score":0,"lives":3,"powerTicks":0,'
  + '"counters":{"runnerInvalidMoves":0,"virusInvalidMoves":0,"runnerCaught":0,"virusCaught":0,"foodCollected":0,"pelletsCollected":0}}';

/**
 * The same interventions for every run: a wall painted onto both agents' cells (forcing displacement), a
 * teleport, a freeze, manual control with direction changes, a spawn move and a repaint. Computed from the
 * boundary state, so identical states give identical interventions.
 */
function scriptedInterventions(boundary, state) {
  switch (boundary) {
    case 40: return [{ type: 'setCells', cells: [[state.runner.x, state.runner.y, 'WALL'], [state.viruses[0].x, state.viruses[0].y, 'WALL']] }];
    case 90: return [{ type: 'teleport', role: 'runner', x: 1, y: 1 }, { type: 'teleport', role: 'virus', x: 1, y: 1 },
      { type: 'teleport', role: 'virus', index: 2, x: 19, y: 1 }];
    case 150: return [{ type: 'freeze', role: 'virus', on: true }];
    case 190: return [{ type: 'freeze', role: 'virus', on: false }];
    case 250: return [{ type: 'manual', role: 'runner', on: true }, { type: 'manualDirection', role: 'runner', action: 'LEFT' }];
    case 262: return [{ type: 'manualDirection', role: 'runner', action: 'UP' }];
    case 275: return [{ type: 'manual', role: 'virus', index: 3, on: true }, { type: 'manualDirection', role: 'virus', index: 3, action: 'DOWN' }];
    case 300: return [{ type: 'manual', role: 'virus', index: 3, on: false }];
    case 320: return [{ type: 'setSpawn', role: 'runner', x: 1, y: 19 }, { type: 'setSpawn', role: 'virus', x: 1, y: 19 }];
    case 400: return [{ type: 'setCells', cells: [[9, 10, 'WALL'], [11, 10, 'WALL'], [10, 10, 'WALL'], [3, 3, 'FOOD']] }];
    default: return undefined;
  }
}

function recordedRun(seed, map = STANDARD_TEST_CONFIG.map) {
  const perTick = [];
  const result = playEngineGame({
    map, config: STANDARD_TEST_CONFIG.config, seed, maxTicks: 1000, interventions: scriptedInterventions,
    onTick: (state) => perTick.push(serializeState(state)),
  });
  return { ...result, perTick, final: serializeState(result.state) };
}

describe('AC-3(a): same inputs give byte-identical state and identical events', () => {
  it('two runs with the same map, config, seed, actions and interventions agree for 1,000 ticks or until the end', () => {
    const first = recordedRun(STANDARD_TEST_CONFIG.seed);
    const second = recordedRun(STANDARD_TEST_CONFIG.seed, deepFreeze(structuredClone(STANDARD_TEST_CONFIG.map)));
    expect(first.perTick.length).toBeGreaterThan(400);
    expect(second.final).toBe(first.final);
    expect(second.perTick).toEqual(first.perTick);
    expect(second.events).toEqual(first.events);
    expect(second.outcomes).toEqual(first.outcomes);
    expect(second.ticks).toEqual(first.ticks);
    expect(second.endReason).toBe(first.endReason);
  });

  it('the scripted interventions really exercised the boundary rules', () => {
    const run = recordedRun(STANDARD_TEST_CONFIG.seed);
    const types = new Set(run.events.map((e) => e.type));
    for (const type of ['displaced', 'teleported', 'manual']) expect(types).toContain(type);
    const statuses = run.outcomes.map((o) => [o.status, o.reason]);
    expect(statuses).toContainEqual(['rejected', 'occupied']);
    expect(statuses).toContainEqual(['rejected', 'other_spawn']);
    expect(run.ticks.some((t) => t.viruses[0].source === 'frozen')).toBe(true);
    expect(run.ticks.some((t) => t.viruses[3].source === 'manual')).toBe(true);
    expect(run.ticks.some((t) => t.viruses.some((v) => v.source === 'resting'))).toBe(true);
    expect(run.ticks.some((t) => t.runner.source === 'manual' && t.runner.action === 'UP')).toBe(true);
  });

  it('every event carries (tick, indexInTick), ordered by tick, then phase, then index', () => {
    const run = recordedRun(STANDARD_TEST_CONFIG.seed);
    const phaseRank = { boundary: 0, tick: 1 };
    for (let i = 1; i < run.events.length; i += 1) {
      const a = run.events[i - 1];
      const b = run.events[i];
      const order = a.tick - b.tick || phaseRank[a.phase] - phaseRank[b.phase];
      expect(order).toBeLessThanOrEqual(0);
      if (a.tick === b.tick && a.phase === b.phase && b.indexInTick !== 0) expect(b.indexInTick).toBe(a.indexInTick + 1);
    }
  });
});

describe('AC-3(b): a different seed gives a different fallback sequence', () => {
  it('changes the actions chosen by the fallback', () => {
    const { map, config, seed } = STANDARD_TEST_CONFIG;
    const actionsOf = (s) => playEngineGame({ map, config, seed: s, maxTicks: 200 }).ticks
      .map((t) => `${t.runner.action}/${t.viruses.map((v) => v.action).join(',')}`);
    const base = actionsOf(seed);
    expect(actionsOf(seed + 1)).not.toEqual(base);
    expect(actionsOf(0)).not.toEqual(base);
    expect(actionsOf(4294967295)).not.toEqual(base);
    expect(actionsOf(seed)).toEqual(base);
  });
});

describe('AC-3(c): the canonical serializer', () => {
  it('matches the data-model §2 example byte for byte', () => {
    expect(serializeState(createGameState(EXAMPLE_MAP, EXAMPLE_CONFIG))).toBe(EXAMPLE_SERIALIZED);
  });

  it('round-trips: serializeState(parseState(s)) === s, for states across a whole game', () => {
    const samples = [];
    playEngineGame({
      ...STANDARD_TEST_CONFIG, maxTicks: 600, interventions: scriptedInterventions,
      onTick: (state) => { if (state.tick % 25 === 0) samples.push(state); },
    });
    samples.push(makeState({ rows: EXAMPLE_MAP.rows, runner: [2, 1], virus: [4, 3], runnerSpawn: [1, 1], virusSpawn: [5, 3],
      tick: 77, score: 4200, lives: 0, powerTicks: 12, frozen: { virus: true }, manual: { runner: true },
      counters: { runnerInvalidMoves: 3, virusCaught: 2, pelletsCollected: 1 } }));
    expect(samples.length).toBeGreaterThan(20);
    for (const state of samples) {
      const s = serializeState(state);
      expect(serializeState(parseState(s))).toBe(s);
      expect(parseState(s)).toEqual(state);
    }
  });

  it('writes exactly the AC-3 fields in a fixed order, whatever the input key order or extra keys', () => {
    const state = createGameState(EXAMPLE_MAP, EXAMPLE_CONFIG);
    const shuffled = {
      counters: { ...state.counters }, powerTicks: 0, lives: 3, score: 0, extra: 'not state',
      viruses: [{ releaseTick: 0, vulnerable: false, manual: false, frozen: false, spawnY: 3, spawnX: 5, y: 3, x: 5, extra: 1 }],
      runner: { manual: false, frozen: false, spawnY: 1, spawnX: 1, y: 1, x: 1, lastAction: 'UP' },
      map: { rows: state.map.rows, height: 5, width: 7 }, tick: 0,
    };
    expect(serializeState(shuffled)).toBe(EXAMPLE_SERIALIZED);
  });

  it.each([
    ['a fractional tick', (s) => { s.tick = 1.5; }],
    ['a NaN score', (s) => { s.score = Number.NaN; }],
    ['an infinite power timer', (s) => { s.powerTicks = Infinity; }],
    ['a missing field', (s) => { delete s.lives; }],
    ['an undefined counter', (s) => { s.counters.foodCollected = undefined; }],
    ['a numeric string', (s) => { s.runner.x = '1'; }],
    ['a non-boolean flag', (s) => { s.viruses[0].frozen = 0; }],
    ['a non-string row', (s) => { s.map.rows[0] = 7; }],
    ['a missing agent', (s) => { delete s.viruses[0]; }],
  ])('throws TypeError for %s (a programming error)', (_label, corrupt) => {
    const state = structuredClone(createGameState(EXAMPLE_MAP, defaultConfig()));
    corrupt(state);
    expect(() => serializeState(state)).toThrow(TypeError);
  });

  it('parseState rejects text that is not a serialized state', () => {
    expect(() => parseState(42)).toThrow(TypeError);
    expect(() => parseState('{')).toThrow(SyntaxError);
    expect(() => parseState('[]')).toThrow(TypeError);
    expect(() => parseState('{"tick":0}')).toThrow(TypeError);
  });
});

describe('createGameState (AC-3)', () => {
  it('starts agents on their spawns at tick 0 with score 0 and the configured lives', () => {
    const state = createGameState(EXAMPLE_MAP, { ...defaultConfig(), initialLives: 7 });
    expect(state).toEqual({
      tick: 0,
      map: { width: 7, height: 5, rows: EXAMPLE_MAP.rows },
      runner: { x: 1, y: 1, spawnX: 1, spawnY: 1, frozen: false, manual: false },
      // The default team: 4 Viruses on the one Virus spawn, released 8 ticks apart.
      viruses: [0, 8, 16, 24].map((releaseTick) => ({
        x: 5, y: 3, spawnX: 5, spawnY: 3, frozen: false, manual: false, vulnerable: false, releaseTick,
      })),
      score: 0,
      lives: 7,
      powerTicks: 0,
      counters: { runnerInvalidMoves: 0, virusInvalidMoves: 0, runnerCaught: 0, virusCaught: 0, foodCollected: 0, pelletsCollected: 0 },
    });
  });

  it('holds no name, spawns object or config: only the AC-3 fields', () => {
    const state = createGameState(EXAMPLE_MAP, defaultConfig());
    expect(Object.keys(state)).toEqual(['tick', 'map', 'runner', 'viruses', 'score', 'lives', 'powerTicks', 'counters']);
    expect(Object.keys(state.map)).toEqual(['width', 'height', 'rows']);
  });

  it('copies the rows array, so the map and the state never share it', () => {
    const state = createGameState(EXAMPLE_MAP, defaultConfig());
    expect(state.map.rows).not.toBe(EXAMPLE_MAP.rows);
  });

  it('throws RangeError for a map with validation errors', () => {
    expect(() => createGameState(mapFrom(EXAMPLE_MAP.rows, null, [5, 3]), defaultConfig())).toThrow(RangeError);
    expect(() => createGameState(mapFrom(EXAMPLE_MAP.rows, [0, 0], [5, 3]), defaultConfig())).toThrow(RangeError);
    expect(() => createGameState(mapFrom(['#######', '#_____#', '#_###_#', '#_____#', '#######'], [1, 1], [5, 3]), defaultConfig()))
      .toThrow(RangeError);
  });

  it('accepts a map with warnings only', () => {
    const warned = mapFrom(['#######', '#..#..#', '#_.#..#', '#__#__#', '#######'], [1, 1], [5, 3]);
    expect(() => createGameState(warned, defaultConfig())).not.toThrow();
  });
});
