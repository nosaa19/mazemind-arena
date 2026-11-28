// console-flood (AC-69): writes 10 console lines per decision. Expected: 5 lines per tick reach the Event Log, the
// first cut to 200 characters and marked truncated, then one "dropped 5" notice per tick. No fallbacks.
var cyclic = { name: 'cyclic' };
cyclic.self = cyclic;

function decideMove(state) {
  console.log('x'.repeat(250));
  console.info('info', 42, true, null, undefined);
  console.warn({ tick: state.tick, nested: { ok: true } });
  console.error(function namedHelper() {});
  console.debug(cyclic);
  for (var i = 0; i < 5; i += 1) console.log('extra line ' + i);
  return state.availableMoves.length > 0 ? state.availableMoves[0] : 'STAY';
}
