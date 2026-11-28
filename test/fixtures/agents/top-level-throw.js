// top-level-throw (AC-30): top-level code throws on line 4. Expected: load_error
// "Top-level code threw: Error: … (line 4)", status Error.
var ready = false;
throw new Error('top-level code failed on purpose');

function decideMove(state) {
  return state.availableMoves[0];
}
