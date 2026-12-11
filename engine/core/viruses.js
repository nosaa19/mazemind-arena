// The Virus team (rules 2.0.0): up to MAX_VIRUSES Viruses share the map's one Virus spawn. They are released one at
// a time, `virusReleaseTicks` apart, and each moves on `virusSpeedPercent` of the ticks; the Runner moves on every
// tick. A Virus that may not move this tick "rests": it stays where it is and its algorithm is not asked.
import { agentOf } from './state.js';

/**
 * True when an agent at `percent` speed moves on `tick`. The moves are spread evenly: at 75 the agent rests on
 * ticks 0, 4, 8, …, so it moves on exactly 3 of every 4 ticks. At 100 it moves on every tick.
 * @param {number} tick integer >= 0
 * @param {number} percent integer in [1, 100]
 * @returns {boolean}
 */
export function speedAllows(tick, percent) {
  return Math.floor(((tick + 1) * percent) / 100) > Math.floor((tick * percent) / 100);
}

/**
 * The Virus at `index`. Throws RangeError for an index the state does not have (a programming error).
 * @param {import('../contract/types.js').GameState} state
 * @param {number} index
 * @returns {import('../contract/types.js').VirusState}
 */
export function virusAt(state, index) {
  return /** @type {import('../contract/types.js').VirusState} */ (agentOf(state, 'virus', index));
}

/**
 * Ticks until the Virus at `index` is released (0 once it has been).
 * @param {import('../contract/types.js').GameState} state
 * @param {number} index
 * @returns {number}
 */
export function releaseInTicks(state, index) {
  return Math.max(0, virusAt(state, index).releaseTick - state.tick);
}

/**
 * True when the Virus at `index` may move on the tick being resolved (`state.tick`): it has been released and its
 * speed allows a move on this tick. Otherwise it rests (action source `resting`).
 * @param {import('../contract/types.js').GameState} state
 * @param {number} index
 * @param {import('../contract/types.js').GameConfig} config
 * @returns {boolean}
 */
export function virusMoves(state, index, config) {
  return state.tick >= virusAt(state, index).releaseTick && speedAllows(state.tick, config.virusSpeedPercent);
}

/**
 * The PRNG stream name for an agent: Virus 1 (index 0) keeps the v1 names, so a one-Virus game draws exactly the
 * numbers it did before; Virus n (index n − 1) uses `virus<n>.<kind>`.
 * @param {'runner' | 'virus'} role
 * @param {number} index 0 for the Runner
 * @param {'fallback' | 'student'} kind
 * @returns {string}
 */
export function streamNameFor(role, index, kind) {
  return role === 'virus' && index > 0 ? `virus${index + 1}.${kind}` : `${role}.${kind}`;
}
