// invalid-promise-rejected (AC-19, AC-26): returns a rejected Promise. It never becomes an unhandled rejection. Expected: invalid_return every tick, status Fallback.
function decideMove(state) {
  return Promise.reject(new Error('rejected on purpose'));
}
