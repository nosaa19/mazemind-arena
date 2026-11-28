// invalid-padded (AC-19, AC-26): returns " UP" with a leading space. Expected: invalid_return every tick, status Fallback.
function decideMove(state) {
  return ' UP';
}
