// The seeded random fallback move (AC-18; api-contract §A.8, §B.4).
//
// Uniform over availableMoves (UP, DOWN, LEFT, RIGHT order) using the role's own fallback stream at the current
// tick, so each agent's fallback depends only on (seed, role, tick) and never on what the other agent did.
// STAY only when no direction is open.
import { deriveStreamKey, mulberry32At } from './rng.js';
import { availableMoves } from './observation.js';

const TWO_POW_32 = 4294967296;

/**
 * @param {import('../contract/types.js').GameState} state
 * @param {'runner' | 'virus'} role
 * @param {number} seed uint32 game seed
 * @returns {import('../contract/types.js').Action}
 */
export function fallbackAction(state, role, seed) {
  const moves = availableMoves(state, role);
  if (moves.length === 0) return 'STAY';
  const u32 = mulberry32At(deriveStreamKey(seed, `${role}.fallback`, 0), state.tick);
  // u32 * 4 < 2^53, so the product is exact and the index is always in [0, moves.length).
  return moves[Math.floor((u32 * moves.length) / TWO_POW_32)];
}
