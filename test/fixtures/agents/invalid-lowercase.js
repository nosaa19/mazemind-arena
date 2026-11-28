// invalid-lowercase (AC-19, AC-26): returns "up": actions are case-sensitive. Expected: invalid_return every tick, status Fallback.
function decideMove(state) {
  return 'up';
}
