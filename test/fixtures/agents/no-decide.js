// no-decide (AC-19): no top-level decideMove function (the name has the wrong case, and the binding with the right
// name is a string). Expected: missing_function, status Error, fallback moves for the whole game.
var decideMoveName = 'decideMove';

function decidemove(state) {
  return state.availableMoves[0];
}
