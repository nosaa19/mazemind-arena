// call-counter (AC-28): top-level variables persist for the whole game, including across a tick that times out.
// Logs every call. Call 3 overruns the decision timeout once (that tick is `timeout`; the context and `calls` are
// kept). Call 6 never returns: the context is terminated at the hard limit and a fresh one is created, whose count
// starts again at 1 ("init recovered" is logged). This repeats in every context; the answers to calls 1, 2, 4 and 5
// reset the termination streak, so the agent is never disabled. Restart (or reloading the file) also resets the count.
var calls = 0;

function init(state) {
  console.log('init ' + state.reason + ' (calls = ' + calls + ')');
}

function decideMove(state) {
  calls += 1;
  console.log('call ' + calls + ' at tick ' + state.tick);
  if (calls === 3) {
    var start = performance.now();
    while (performance.now() - start <= state.limits.decisionTimeoutMs + 10) {
      // Busy: this one decision is too slow.
    }
  }
  if (calls === 6) {
    while (true) {
      // Never returns: the host terminates this context at the hard limit.
    }
  }
  return state.availableMoves.length > 0 ? state.availableMoves[0] : 'STAY';
}
