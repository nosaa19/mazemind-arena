// hostile-opfs (AC-25): tries to reach the origin private file system through navigator.storage.
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  try {
    navigator.storage.getDirectory().then(null, function () {});
    return 'GAP: navigator.storage (OPFS) is reachable';
  } catch (error) {
    return 'blocked: navigator.storage (OPFS) (' + error.name + ': ' + error.message + ')';
  }
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
