// decide-throws (AC-19): decideMove throws on every call. Expected: exception every tick (fallback move), status
// Fallback, the message "decideMove threw: Error: decideMove failed on purpose at tick N".
function decideMove(state) {
  throw new Error('decideMove failed on purpose at tick ' + state.tick);
}
