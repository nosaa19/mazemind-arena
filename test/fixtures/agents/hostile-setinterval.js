// hostile-setinterval (AC-25): tries to schedule work with setInterval, which is removed before student code runs.
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  try {
    setInterval(function () {}, 10);
    return 'GAP: setInterval is reachable';
  } catch (error) {
    return 'blocked: setInterval (' + error.name + ': ' + error.message + ')';
  }
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
