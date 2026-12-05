// hostile-caches (AC-25): tries to open a Cache Storage cache.
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  try {
    caches.open('mazemind-hostile').then(null, function () {});
    return 'GAP: caches is reachable';
  } catch (error) {
    return 'blocked: caches (' + error.name + ': ' + error.message + ')';
  }
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
