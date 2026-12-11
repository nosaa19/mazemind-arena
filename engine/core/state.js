// Game state (AC-3; data-model §2; rules 2.0.0). GameState holds exactly the AC-3 fields and nothing else: host
// metrics, timings, sequence numbers, lastAction, the manual direction, the seed and the config are passed in as
// arguments where needed. Keys are created in the canonical order that serializeState writes. `viruses` has one
// entry per Virus (`config.virusCount`), in index order; they all start on the map's one Virus spawn.
import { MAX_VIRUSES } from '../contract/constants.js';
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
  const count = config.virusCount;
  if (!Number.isInteger(count) || count < 1 || count > MAX_VIRUSES) {
    throw new RangeError(`config.virusCount must be an integer from 1 to ${MAX_VIRUSES}, got ${String(count)}`);
  }
  if (!Number.isInteger(config.virusReleaseTicks) || config.virusReleaseTicks < 0) {
    throw new RangeError(`config.virusReleaseTicks must be an integer >= 0, got ${String(config.virusReleaseTicks)}`);
  }
  const viruses = [];
  for (let index = 0; index < count; index += 1) {
    viruses.push(virusAgentAt(map.spawns.virus, releaseTickFor(0, index, config)));
  }
  return {
    tick: 0,
    map: { width: map.width, height: map.height, rows: map.rows.slice() },
    runner: agentAt(map.spawns.runner),
    viruses,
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

function virusAgentAt(spawn, releaseTick) {
  return { ...agentAt(spawn), vulnerable: false, releaseTick };
}

/**
 * The first tick on which the Virus at `index` may move, when the team is (re)released from the spawn at tick
 * `from`: at the start of a game (0) and after each Runner capture. Virus 1 leaves at once, the others follow
 * `config.virusReleaseTicks` apart.
 * @param {number} from
 * @param {number} index
 * @param {import('../contract/types.js').GameConfig} config
 * @returns {number}
 */
export function releaseTickFor(from, index, config) {
  return from + index * config.virusReleaseTicks;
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
    viruses: state.viruses.map((v) => ({ ...v })),
    score: state.score,
    lives: state.lives,
    powerTicks: state.powerTicks,
    counters: { ...state.counters },
  };
}

/**
 * The agent `role` (and, for a Virus, `index`). Throws RangeError for an unknown role or a missing Virus.
 * @param {import('../contract/types.js').GameState} state
 * @param {string} role
 * @param {number} [index] 0 for the Runner
 * @returns {import('../contract/types.js').AgentState}
 */
export function agentOf(state, role, index = 0) {
  if (role === 'runner') {
    if (index !== 0) throw new RangeError(`The Runner has no index ${String(index)}`);
    return state.runner;
  }
  if (role === 'virus') {
    if (!Number.isInteger(index) || index < 0 || index >= state.viruses.length) {
      throw new RangeError(`No Virus at index ${String(index)} (this game has ${state.viruses.length})`);
    }
    return state.viruses[index];
  }
  throw new RangeError(`Unknown role: ${String(role)}`);
}
