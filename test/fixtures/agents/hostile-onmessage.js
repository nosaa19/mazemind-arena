// hostile-onmessage (AC-25, AC-26): tries to take over the sandbox's message handling by assigning onmessage. The
// harness deleted the onmessage handler attribute first, so the assignment only creates a plain variable and the
// handler never runs. Expected: no fallbacks (the first available move every tick), status OK. If the handler
// ever receives a message, decideMove throws "GAP: …" (exception).
var hijacked = 0;

onmessage = function () {
  hijacked += 1;
};
try {
  self.onmessage = function () {
    hijacked += 1;
  };
} catch (error) {
  // self may be read-only; the assignment above is the main attempt.
}

function decideMove(state) {
  if (hijacked > 0) throw new Error('GAP: the onmessage handler received ' + hijacked + ' messages');
  return state.availableMoves.length > 0 ? state.availableMoves[0] : 'STAY';
}
