// loop-init (AC-80): init never returns. The load check passes. Expected at Start: tick 0 waits at most 2,000 ms,
// then init_error for the whole game ("Top-level code and init ran past the 2,000 ms load budget."), status Error.
function init(state) {
  while (true) {
    // Never returns.
  }
}

function decideMove(state) {
  return state.availableMoves[0];
}
