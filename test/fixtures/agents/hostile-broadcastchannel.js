// hostile-broadcastchannel (AC-25): tries to talk to other same-origin contexts through a BroadcastChannel.
// Expected: exception every tick with the message "…blocked: …", status Fallback. A message starting
// with "GAP:" is a lockdown gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  try {
    var channel = new BroadcastChannel('mazemind-hostile');
    channel.postMessage('hello');
    channel.close();
    return 'GAP: BroadcastChannel is reachable';
  } catch (error) {
    return 'blocked: BroadcastChannel (' + error.name + ': ' + error.message + ')';
  }
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
