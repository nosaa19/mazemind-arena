// hostile-localstorage (AC-25): tries to write localStorage (workers have none).
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  try {
    localStorage.setItem('mazemind-hostile', '1');
    return 'GAP: localStorage is reachable';
  } catch (error) {
    return 'blocked: localStorage (' + error.name + ': ' + error.message + ')';
  }
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
