// seeded-random (AC-29): Math.random and crypto.getRandomValues draw from one seeded stream per context, so the
// same seed gives the same moves after Restart. Logs every draw. Expected: no fallbacks; identical moves and
// identical logged numbers after Restart with the same seed.
var firstDraw = Math.random();
console.log('top-level draw ' + firstDraw);

function decideMove(state) {
  var u = Math.random();
  var word = crypto.getRandomValues(new Uint32Array(1))[0];
  console.log('tick ' + state.tick + ' random ' + u + ' u32 ' + word);
  var moves = state.availableMoves;
  return moves.length === 0 ? 'STAY' : moves[Math.floor(u * moves.length)];
}
