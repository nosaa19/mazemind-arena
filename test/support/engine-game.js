// Engine-only game driver and state builders for engine tests.
//
// playEngineGame follows Reference B the way the runtime's tick loop does: at boundary N it applies that
// boundary's primitives in order (step 1), then resolves step 3 (frozen → STAY/frozen, manual → the current
// direction/manual, otherwise the test's `decide` or the seeded fallback), then calls resolveTick (steps 4–9).
// No timing, no sandbox: those belong to the runtime tests.
import { applyIntervention, createGameState, fallbackAction, parseState, resolveTick, virusMoves } from '../../engine/index.js';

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
export function fallbackResolved(state, role, seed, reason = 'none', index = 0) {
  return { action: fallbackAction(state, role, seed, index), source: 'fallback', reason };
}

/** Actions for a one-Virus game: `{runner, viruses: [virus]}`. */
export function acts(runner, virus) {
  return { runner, viruses: [virus] };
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
 *   (runtime-only, so it never reaches the engine); a Virus one may carry `index`
 * @param {(state: GameState, role: 'runner' | 'virus', seed: number, index: number) => ResolvedAction | null} [options.decide]
 *   step 3 for an agent that is neither frozen, resting nor manual; null means "use the fallback"
 * @param {(state: GameState, boundary: number) => void} [options.onBoundary] called after step 1
 * @param {(state: GameState, actions: object) => void} [options.onTick] called after resolveTick
 */
export function playEngineGame({ map, config, seed, maxTicks = Infinity, interventions = {}, decide = null,
  onBoundary = null, onTick = null }) {
  let state = createGameState(map, config);
  const manualDirection = new Map();
  const key = (role, index = 0) => `${role}:${role === 'virus' ? index : 0}`;
  const events = [];
  const outcomes = [];
  const ticks = [];
  let endReason = null;
  while (endReason === null && state.tick < maxTicks) {
    const boundary = state.tick;
    const due = typeof interventions === 'function' ? interventions(boundary, state) : interventions[boundary];
    for (const prim of due ?? []) {
      if (prim.type === 'manualDirection') {
        manualDirection.set(key(prim.role, prim.index), prim.action);
        continue;
      }
      const applied = applyIntervention(state, prim, config);
      state = applied.state;
      events.push(...applied.events);
      outcomes.push(applied.outcome);
    }
    if (onBoundary !== null) onBoundary(state, boundary);
    const step3 = (role, index) => {
      const agent = role === 'runner' ? state.runner : state.viruses[index];
      if (agent.frozen) return act('STAY', 'frozen');
      if (role === 'virus' && !virusMoves(state, index, config)) return act('STAY', 'resting');
      if (agent.manual) return act(manualDirection.get(key(role, index)) ?? 'STAY', 'manual');
      return (decide === null ? null : decide(state, role, seed, index)) ?? fallbackResolved(state, role, seed, 'none', index);
    };
    const actions = { runner: step3('runner', 0), viruses: state.viruses.map((_, index) => step3('virus', index)) };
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
 *
 * One Virus by default (`virus`); `viruses: [[x, y], …]` builds a team on the shared `virusSpawn` (default: the
 * first Virus's cell). `frozen` and `manual` take `{runner, virus}` (Virus 1) or `{viruses: [bool, …]}`. Every Virus
 * is vulnerable while `powerTicks > 0` unless `vulnerable` (an array) says otherwise, and released from
 * `releaseTicks` (an array, default all 0).
 * @returns {GameState}
 */
export function makeState({ rows, runner, virus, viruses = null, runnerSpawn = runner, virusSpawn = null, tick = 0,
  score = 0, lives = 3, powerTicks = 0, frozen = {}, manual = {}, vulnerable = null, releaseTicks = null, counters = {} }) {
  const team = viruses ?? [virus];
  const spawn = virusSpawn ?? team[0];
  const flag = (flags, i) => (Array.isArray(flags.viruses) ? flags.viruses[i] === true : (i === 0 && flags.virus === true));
  const agent = (pos, at, isFrozen, isManual) => ({
    x: pos[0], y: pos[1], spawnX: at[0], spawnY: at[1], frozen: isFrozen === true, manual: isManual === true,
  });
  return parseState(JSON.stringify({
    tick,
    map: { width: rows[0].length, height: rows.length, rows },
    runner: agent(runner, runnerSpawn, frozen.runner, manual.runner),
    viruses: team.map((pos, i) => ({
      ...agent(pos, spawn, flag(frozen, i), flag(manual, i)),
      vulnerable: vulnerable === null ? powerTicks > 0 : vulnerable[i] === true,
      releaseTick: releaseTicks === null ? 0 : releaseTicks[i],
    })),
    score,
    lives,
    powerTicks,
    counters: {
      runnerInvalidMoves: 0, virusInvalidMoves: 0, runnerCaught: 0, virusCaught: 0, foodCollected: 0, pelletsCollected: 0,
      ...counters,
    },
  }));
}
