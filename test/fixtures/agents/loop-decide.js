// loop-decide (AC-23, AC-24): decideMove never returns. Expected: timeout fallbacks; the context is terminated at the
// hard limit (1,000 ms at the default timeout) and recovered with init reason "recovered"; after 3 terminations the
// agent is Disabled — timeouts for the rest of the game. The page stays responsive.
function decideMove(state) {
  while (true) {
    // Never returns.
  }
}
