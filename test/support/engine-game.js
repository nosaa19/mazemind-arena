// Engine-only game driver and state builders for engine tests.
//
// playEngineGame follows Reference B the way the runtime's tick loop does: at boundary N it applies that
// boundary's primitives in order (step 1), then resolves step 3 (frozen → STAY/frozen, manual → the current
// direction/manual, otherwise the test's `decide` or the seeded fallback), then calls resolveTick (steps 4–9).
// No timing, no sandbox: those belong to the runtime tests.
import { applyIntervention, createGameState, fallbackAction, parseState, resolveTick } from '../../engine/index.js';

/** @typedef {import('../../engine/contract/types.js').GameState} GameState */
/** @typedef {import('../../engine/contract/types.js').ResolvedAction} ResolvedAction */

/**
 * @param {import('../../engine/contract/types.js').Action} action
 * @param {import('../../engine/contract/types.js').ActionSource} [source]
 * @param {import('../../engine/contract/types.js').FallbackReason | null} [reason]
 * @returns {ResolvedAction}
 */
export function act(action, source = 'algorithm', reason = null) {
  return { action, source, reason };
}

/** The seeded fallback as a resolved action (reason `none` = "Random (default)"). */
export function fallbackResolved(state, role, seed, reason = 'none') {
  return { action: fallbackAction(state, role, seed), source: 'fallback', reason };
}

/**
 * @param {object} options
 * @param {import('../../engine/contract/types.js').MapData} options.map
 * @param {import('../../engine/contract/types.js').GameConfig} options.config
 * @param {number} options.seed
 * @param {number} [options.maxTicks] stop after this many ticks even if the game has not ended
 * @param {Record<number, Array<object>> | ((boundary: number, state: GameState) => Array<object> | undefined)}
 *   [options.interventions] primitives per boundary (an object keyed by boundary, or a function of the boundary
 *   and the state at that boundary); `{type: "manualDirection", role, action}` sets the manual direction
 *   (runtime-only, so it never reaches the engine)
 * @param {(state: GameState, role: 'runner' | 'virus', seed: number) => ResolvedAction | null} [options.decide]
 *   step 3 for an agent that is neither frozen nor manual; null means "use the fallback"
 * @param {(state: GameState, boundary: number) => void} [options.onBoundary] called after step 1
 * @param {(state: GameState, actions: object) => void} [options.onTick] called after resolveTick
 */
export function playEngineGame({ map, config, seed, maxTicks = Infinity, interventions = {}, decide = null,
  onBoundary = null, onTick = null }) {
  let state = createGameState(map, config);
  const manualDirection = { runner: 'STAY', virus: 'STAY' };
  const events = [];
  const outcomes = [];
  const ticks = [];
  let endReason = null;
  while (endReason === null && state.tick < maxTicks) {
    const boundary = state.tick;
    const due = typeof interventions === 'function' ? interventions(boundary, state) : interventions[boundary];
    for (const prim of due ?? []) {
      if (prim.type === 'manualDirection') {
        manualDirection[prim.role] = prim.action;
        continue;
      }
      const applied = applyIntervention(state, prim, config);
      state = applied.state;
      events.push(...applied.events);
      outcomes.push(applied.outcome);
    }
    if (onBoundary !== null) onBoundary(state, boundary);
    const step3 = (role) => {
      if (state[role].frozen) return act('STAY', 'frozen');
      if (state[role].manual) return act(manualDirection[role], 'manual');
      return (decide === null ? null : decide(state, role, seed)) ?? fallbackResolved(state, role, seed);
    };
    const actions = { runner: step3('runner'), virus: step3('virus') };
    const result = resolveTick(state, actions, config);
    state = result.state;
    events.push(...result.events);
    ticks.push(actions);
    endReason = result.endReason;
    if (onTick !== null) onTick(state, actions);
  }
  return { state, events, outcomes, ticks, endReason };
}

/**
 * MapData from rows and spawn tuples.
 * @param {string[]} rows
 * @param {[number, number] | null} runner
 * @param {[number, number] | null} virus
 * @returns {import('../../engine/contract/types.js').MapData}
 */
export function mapFrom(rows, runner, virus) {
  return {
    name: null,
    width: rows[0].length,
    height: rows.length,
    rows: [...rows],
    spawns: { runner: runner === null ? null : { x: runner[0], y: runner[1] }, virus: virus === null ? null : { x: virus[0], y: virus[1] } },
  };
}

/**
 * A hand-built GameState. Positions default to the spawns. It goes through parseState (canonical shape and
 * integer checks) but not validateMap, so a test can place agents anywhere, including invalid setups.
 * @returns {GameState}
 */
export function makeState({ rows, runner, virus, runnerSpawn = runner, virusSpawn = virus, tick = 0, score = 0,
  lives = 3, powerTicks = 0, frozen = {}, manual = {}, counters = {} }) {
  const agent = (pos, spawn, role) => ({
    x: pos[0], y: pos[1], spawnX: spawn[0], spawnY: spawn[1], frozen: frozen[role] === true, manual: manual[role] === true,
  });
  return parseState(JSON.stringify({
    tick,
    map: { width: rows[0].length, height: rows.length, rows },
    runner: agent(runner, runnerSpawn, 'runner'),
    virus: agent(virus, virusSpawn, 'virus'),
    score,
    lives,
    powerTicks,
    counters: {
      runnerInvalidMoves: 0, virusInvalidMoves: 0, runnerCaught: 0, virusCaught: 0, foodCollected: 0, pelletsCollected: 0,
      ...counters,
    },
  }));
}
