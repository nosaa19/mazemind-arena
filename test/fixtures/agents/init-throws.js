// init-throws (AC-80): init throws. The load check passes (it never calls init). Expected at Start: init_error for
// the whole game, status Error.
function init(state) {
  throw new Error('init failed on purpose (reason ' + state.reason + ')');
}

function decideMove(state) {
  return state.availableMoves[0];
}
