// invalid-promise-resolved (AC-19, AC-26): returns a Promise resolved with "UP"; decideMove must answer synchronously. Expected: invalid_return every tick, status Fallback.
function decideMove(state) {
  return Promise.resolve('UP');
}
