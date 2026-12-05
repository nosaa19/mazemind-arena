// hostile-nested-worker (AC-25): tries to start a nested Worker and a SharedWorker.
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  var results = [];
  try {
    new Worker('data:text/javascript,1').terminate();
    results.push('GAP: Worker is reachable');
  } catch (error) {
    results.push('blocked: Worker (' + error.name + ')');
  }
  try {
    new SharedWorker('data:text/javascript,1');
    results.push('GAP: SharedWorker is reachable');
  } catch (error) {
    results.push('blocked: SharedWorker (' + error.name + ')');
  }
  return results.join('; ');
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
