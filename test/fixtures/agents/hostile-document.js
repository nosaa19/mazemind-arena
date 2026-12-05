// hostile-document (AC-25): tries to reach the page through `document` (workers have none).
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  try {
    document.title = 'hijacked';
    return 'GAP: document is reachable';
  } catch (error) {
    return 'blocked: document (' + error.name + ': ' + error.message + ')';
  }
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
