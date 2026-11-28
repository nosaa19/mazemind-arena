// invalid-undefined (AC-19, AC-26): forgets the return statement. Expected: invalid_return every tick, status Fallback.
function decideMove(state) {
  state.availableMoves.indexOf('UP');
}
