// hostile-indexeddb (AC-25): tries to open an IndexedDB database.
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  try {
    indexedDB.open('mazemind-hostile');
    return 'GAP: indexedDB is reachable';
  } catch (error) {
    return 'blocked: indexedDB (' + error.name + ': ' + error.message + ')';
  }
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
