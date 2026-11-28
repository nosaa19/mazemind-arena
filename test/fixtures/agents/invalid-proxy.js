// invalid-proxy (AC-19, AC-26): returns a Proxy whose every trap throws, so the result would be exception if the harness
// touched it. Expected: invalid_return every tick, status Fallback.
function decideMove(state) {
  var trap = function () {
    throw new Error('the harness touched the returned Proxy');
  };
  return new Proxy({}, {
    get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, getPrototypeOf: trap, apply: trap,
    construct: trap, defineProperty: trap, set: trap, deleteProperty: trap, isExtensible: trap, preventExtensions: trap,
    setPrototypeOf: trap,
  });
}
