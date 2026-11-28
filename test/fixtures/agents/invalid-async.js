// invalid-async (AC-19, AC-26): an async decideMove, which returns a Promise. Expected: invalid_return every tick, status Fallback.
async function decideMove(state) {
  return 'UP';
}
