// globals-check (AC-81): checks the guaranteed globals of API v1 at top level. Expected: logs
// "globals-check: ok" once, then plays with no fallbacks. On a failure it logs the problems and every decision
// throws (reason `exception`, the message lists them).
var problems = [];

function check(condition, text) {
  if (!condition) problems.push(text);
}

['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask', 'MessageChannel', 'MessagePort']
  .forEach(function (name) {
    check(typeof globalThis[name] === 'undefined', name + ' is still defined');
  });

check(typeof Math.random === 'function', 'Math.random is missing');
var r = Math.random();
check(typeof r === 'number' && r >= 0 && r < 1, 'Math.random() is not in [0, 1)');
check(typeof crypto === 'object' && crypto !== null, 'crypto is missing');
check(Object.keys(crypto).sort().join(',') === 'getRandomValues,randomUUID', 'crypto has other members: ' + Object.keys(crypto).join(','));
check(crypto.getRandomValues(new Uint8Array(4)).length === 4, 'crypto.getRandomValues does not fill the array');
check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(crypto.randomUUID()), 'crypto.randomUUID is not a v4 UUID');

check(typeof Arena === 'undefined', 'Arena is defined');
var arena = Object.getOwnPropertyDescriptor(globalThis, 'Arena');
check(arena !== undefined && arena.value === undefined && arena.configurable === true, 'Arena is not an undefined, configurable global');

['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
  check(typeof console[level] === 'function', 'console.' + level + ' is missing');
});
check(typeof Date.now() === 'number', 'Date is missing');
check(typeof performance.now() === 'number', 'performance.now is missing');
check(typeof JSON.stringify === 'function' && typeof Map === 'function' && typeof Promise === 'function', 'an ECMAScript built-in is missing');

console.log(problems.length === 0 ? 'globals-check: ok' : 'globals-check FAILED: ' + problems.join('; '));

function decideMove(state) {
  if (problems.length > 0) throw new Error('globals-check failed: ' + problems.join('; '));
  return state.availableMoves.length > 0 ? state.availableMoves[0] : 'STAY';
}
