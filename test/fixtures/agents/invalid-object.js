// invalid-object (AC-19, AC-26): returns an object that only looks like an action. Expected: invalid_return every tick, status Fallback.
function decideMove(state) {
  return { action: 'UP', toString: function () { return 'UP'; } };
}
