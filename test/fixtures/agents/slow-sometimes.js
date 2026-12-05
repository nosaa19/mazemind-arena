// slow-sometimes (AC-24): every 10th call takes longer than the decision timeout. Expected: those ticks use the
// timeout fallback and the context is kept (no termination); every other tick is the algorithm's move.
var calls = 0;

function decideMove(state) {
  calls += 1;
  if (calls % 10 === 0) {
    var start = performance.now();
    while (performance.now() - start <= state.limits.decisionTimeoutMs + 10) {
      // Busy: too slow on purpose.
    }
  }
  return state.availableMoves.length > 0 ? state.availableMoves[0] : 'STAY';
}
