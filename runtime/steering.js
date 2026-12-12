// Steering under manual control (AC-52): a turn is remembered until it can be made.
//
// The GM's last key is the direction they *want*. Moves are one cell per tick, so a turn fits exactly one tick: the
// one that starts on the junction. Sending the wanted direction to the engine as it is would ask for perfect timing,
// because a key pressed a tick early walks into the wall and stops the agent. So the agent keeps going the way it is
// heading and takes the wanted direction at the first cell where it is open.

/**
 * The manual move for one tick. Pass the returned action back as `heading` next time: it is what the agent did.
 * @param {ReadonlyArray<string>} open the open directions from the agent's cell (availableMoves)
 * @param {import('../engine/contract/types.js').Action} wanted the GM's last direction; STAY stops the agent
 * @param {import('../engine/contract/types.js').Action} heading the agent's previous manual move; STAY when it has none
 * @returns {import('../engine/contract/types.js').Action}
 */
export function steer(open, wanted, heading) {
  if (wanted === 'STAY' || open.includes(wanted)) return wanted;
  return open.includes(heading) ? heading : 'STAY';
}
