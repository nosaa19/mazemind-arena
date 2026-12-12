// Observation schema v2 (Reference A; api-contract §A.3; AC-21, AC-22; rules 2.0.0).
//
// Every call builds a fresh plain-JSON object (JSON round trip deep-equals it), with keys in the §A.3 order,
// so a student mutating their copy affects nothing. `reason` is added by the runtime only for `init`.
// API 2.0.0 adds `selfIndex`, the per-Virus `releaseInTicks` and `movesThisTick`, and `speed`, and `viruses` has one
// entry per Virus. It is a major version because a 1.0.0 Virus file may read `viruses[0]` as itself.
import { ACTION_DELTAS, API_VERSION, INIT_TIMEOUT_MS, MOVE_ACTIONS } from '../contract/constants.js';
import { charToTile, countFood, isOpen } from './map.js';
import { agentOf } from './state.js';
import { releaseInTicks, virusMoves } from './viruses.js';

export { agentOf };

/**
 * Unblocked directions for an agent, always in the order UP, DOWN, LEFT, RIGHT. Blocked means a Wall or off the
 * grid; other agents' cells are not blocked. STAY is never listed (it is always allowed).
 * @param {import('../contract/types.js').GameState} state
 * @param {'runner' | 'virus'} role
 * @param {number} [index] which Virus; 0 for the Runner
 * @returns {Array<'UP' | 'DOWN' | 'LEFT' | 'RIGHT'>}
 */
export function availableMoves(state, role, index = 0) {
  const self = agentOf(state, role, index);
  const moves = [];
  for (const action of MOVE_ACTIONS) {
    const [dx, dy] = ACTION_DELTAS[action];
    if (isOpen(state.map, self.x + dx, self.y + dy)) moves.push(action);
  }
  return moves;
}

/**
 * @param {import('../contract/types.js').GameState} state
 * @param {'runner' | 'virus'} role
 * @param {import('../contract/types.js').GameConfig} config
 * @param {{ lastAction?: import('../contract/types.js').LastAction | null, index?: number }} [extras]
 *   `index` is the deciding Virus (0 for the Runner)
 * @returns {import('../contract/types.js').ObservationV2}
 */
export function buildObservation(state, role, config, extras) {
  const index = extras !== undefined && extras !== null && extras.index !== undefined ? extras.index : 0;
  const self = agentOf(state, role, index);
  const { runner } = state;
  const last = extras !== undefined && extras !== null && extras.lastAction !== undefined ? extras.lastAction : null;
  return {
    apiVersion: API_VERSION,
    role,
    tick: state.tick,
    maxTicks: config.maxTicks,
    width: state.map.width,
    height: state.map.height,
    map: state.map.rows.map(tileRow),
    self: { x: self.x, y: self.y },
    selfIndex: role === 'virus' ? index : null,
    runner: { x: runner.x, y: runner.y },
    viruses: state.viruses.map((v, i) => ({
      x: v.x,
      y: v.y,
      vulnerable: v.vulnerable,
      releaseInTicks: releaseInTicks(state, i),
      movesThisTick: virusMoves(state, i, config),
    })),
    spawns: {
      runner: { x: runner.spawnX, y: runner.spawnY },
      viruses: state.viruses.map((v) => ({ x: v.spawnX, y: v.spawnY })),
    },
    availableMoves: availableMoves(state, role, index),
    score: state.score,
    remainingLives: state.lives,
    foodRemaining: countFood(state.map),
    power: { enabled: config.powerPelletsEnabled, vulnerableTicksRemaining: state.powerTicks },
    speed: { runnerPercent: 100, virusPercent: config.virusSpeedPercent, virusReleaseTicks: config.virusReleaseTicks },
    limits: { decisionTimeoutMs: config.decisionTimeoutMs, initTimeoutMs: INIT_TIMEOUT_MS },
    // Only {action, source}: a ResolvedAction's `reason` is host information, not part of the observation.
    lastAction: last === null ? null : { action: last.action, source: last.source },
  };
}

function tileRow(row) {
  const out = new Array(row.length);
  for (let x = 0; x < row.length; x += 1) out[x] = charToTile(row[x]);
  return out;
}
