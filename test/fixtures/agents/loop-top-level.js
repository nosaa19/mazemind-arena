// loop-top-level (AC-30, AC-23): top-level code never finishes. Expected: the load check stops it after the
// 2,000 ms budget: load_error "Top-level code ran past the 2,000 ms load budget.", status Error. The page stays
// responsive.
function decideMove(state) {
  return state.availableMoves[0];
}

while (true) {
  // Never finishes.
}
