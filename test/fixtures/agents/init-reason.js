// init-reason (AC-80): init runs once per context, before the first decision, with `reason` "start" (Start and
// Restart) or "recovered" (a replacement context). Expected: logs "init #1 reason=start" at Start, then plays with no
// fallbacks. decideMove throws if init ran more or less than once in this context, or if it sees a `reason` field.
var inits = [];

function init(state) {
  inits.push(state.reason);
  console.log('init #' + inits.length + ' reason=' + state.reason + ' tick=' + state.tick);
}

function decideMove(state) {
  if (inits.length !== 1) throw new Error('init ran ' + inits.length + ' times in this context');
  if (Object.prototype.hasOwnProperty.call(state, 'reason')) throw new Error('decideMove received a reason field');
  return state.availableMoves.length > 0 ? state.availableMoves[0] : 'STAY';
}
