// Game state (AC-3; data-model §2). GameState holds exactly the AC-3 fields and nothing else: host metrics,
// timings, sequence numbers, lastAction, the manual direction, the seed and the config are passed in as
// arguments where needed. Keys are created in the canonical order that serializeState writes.
import { validateMap } from './validate.js';

/**
 * A fresh state on `map`: agents on their spawns, tick 0, score 0, `config.initialLives` lives.
 * Throws RangeError when the map has validation errors (callers validate first; Start is gated on it).
 *
 * @param {import('../contract/types.js').MapData} map
 * @param {import('../contract/types.js').GameConfig} config
 * @returns {import('../contract/types.js').GameState}
 */
export function createGameState(map, config) {
  const { errors } = validateMap(map);
  if (errors.length > 0) {
    throw new RangeError(`createGameState needs a map with no validation errors (found: ${errors.map((e) => e.code).join(', ')})`);
  }
  if (!Number.isInteger(config.initialLives)) {
    throw new RangeError(`config.initialLives must be an integer, got ${String(config.initialLives)}`);
  }
  return {
    tick: 0,
    map: { width: map.width, height: map.height, rows: map.rows.slice() },
    runner: agentAt(map.spawns.runner),
    virus: agentAt(map.spawns.virus),
    score: 0,
    lives: config.initialLives,
    powerTicks: 0,
    counters: {
      runnerInvalidMoves: 0,
      virusInvalidMoves: 0,
      runnerCaught: 0,
      virusCaught: 0,
      foodCollected: 0,
      pelletsCollected: 0,
    },
  };
}

function agentAt(spawn) {
  return { x: spawn.x, y: spawn.y, spawnX: spawn.x, spawnY: spawn.y, frozen: false, manual: false };
}

/**
 * A structural copy with the same key order. Engine functions copy, change the copy, and return it, so their
 * inputs are never mutated (row strings are immutable and shared).
 * @param {import('../contract/types.js').GameState} state
 * @returns {import('../contract/types.js').GameState}
 */
export function cloneState(state) {
  return {
    tick: state.tick,
    map: { width: state.map.width, height: state.map.height, rows: state.map.rows.slice() },
    runner: { ...state.runner },
    virus: { ...state.virus },
    score: state.score,
    lives: state.lives,
    powerTicks: state.powerTicks,
    counters: { ...state.counters },
  };
}

/**
 * @param {string} role
 * @returns {'runner' | 'virus'}
 */
export function otherRole(role) {
  if (role === 'runner') return 'virus';
  if (role === 'virus') return 'runner';
  throw new RangeError(`Unknown role: ${String(role)}`);
}
