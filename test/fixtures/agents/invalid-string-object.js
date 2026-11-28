// invalid-string-object (AC-19, AC-26): returns new String("UP"), an object, not a string. Expected: invalid_return every tick, status Fallback.
function decideMove(state) {
  return new String('UP');
}
