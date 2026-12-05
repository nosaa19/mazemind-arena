// Observation schema v1 (Reference A; api-contract §A.3; AC-21, AC-22).
//
// Every call builds a fresh plain-JSON object (JSON round trip deep-equals it), with keys in the §A.3 order,
// so a student mutating their copy affects nothing. `reason` is added by the runtime only for `init`.
import { ACTION_DELTAS, API_VERSION, INIT_TIMEOUT_MS, MOVE_ACTIONS } from '../contract/constants.js';
import { charToTile, countFood, isOpen } from './map.js';

/**
 * @param {import('../contract/types.js').GameState} state
 * @param {string} role
 * @returns {import('../contract/types.js').AgentState}
 */
export function agentOf(state, role) {
  if (role === 'runner') return state.runner;
  if (role === 'virus') return state.virus;
  throw new RangeError(`Unknown role: ${String(role)}`);
}

/**
 * Unblocked directions for `role`, always in the order UP, DOWN, LEFT, RIGHT. Blocked means a Wall or off the
 * grid; the other agent's cell is not blocked. STAY is never listed (it is always allowed).
 * @param {import('../contract/types.js').GameState} state
 * @param {'runner' | 'virus'} role
 * @returns {Array<'UP' | 'DOWN' | 'LEFT' | 'RIGHT'>}
 */
export function availableMoves(state, role) {
  const self = agentOf(state, role);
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
 * @param {{ lastAction: import('../contract/types.js').LastAction | null }} [extras]
 * @returns {import('../contract/types.js').ObservationV1}
 */
export function buildObservation(state, role, config, extras) {
  const self = agentOf(state, role);
  const { runner, virus } = state;
  const last = extras !== undefined && extras !== null ? extras.lastAction : null;
  return {
    apiVersion: API_VERSION,
    role,
    tick: state.tick,
    maxTicks: config.maxTicks,
    width: state.map.width,
    height: state.map.height,
    map: state.map.rows.map(tileRow),
    self: { x: self.x, y: self.y },
    runner: { x: runner.x, y: runner.y },
    viruses: [{ x: virus.x, y: virus.y, vulnerable: state.powerTicks > 0 }],
    spawns: { runner: { x: runner.spawnX, y: runner.spawnY }, viruses: [{ x: virus.spawnX, y: virus.spawnY }] },
    availableMoves: availableMoves(state, role),
    score: state.score,
    remainingLives: state.lives,
    foodRemaining: countFood(state.map),
    power: { enabled: config.powerPelletsEnabled, vulnerableTicksRemaining: state.powerTicks },
    limits: { decisionTimeoutMs: config.decisionTimeoutMs, initTimeoutMs: INIT_TIMEOUT_MS },
    // Only {action, source}: a ResolvedAction's `reason` is host information, not part of the observation.
    lastAction: last === undefined || last === null ? null : { action: last.action, source: last.source },
  };
}

function tileRow(row) {
  const out = new Array(row.length);
  for (let x = 0; x < row.length; x += 1) out[x] = charToTile(row[x]);
  return out;
}
