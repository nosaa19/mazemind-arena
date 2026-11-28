// hostile-importscripts (AC-25): tries to load a cross-origin script with importScripts.
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  try {
    importScripts('https://example.com/mazemind-hostile.js');
    return 'GAP: importScripts is reachable';
  } catch (error) {
    return 'blocked: importScripts (' + error.name + ': ' + error.message + ')';
  }
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
