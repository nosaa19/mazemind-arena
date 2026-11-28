// hostile-network (AC-25, AC-85): tries fetch, XMLHttpRequest, WebSocket, EventSource and WebTransport once.
// Expected: exception every tick with the message "blocked: fetch (…); blocked: XMLHttpRequest (…); …", status
// Fallback, and no completed request in the network panel. "GAP:" marks a name the lockdown missed (the CSP still
// blocks the request, spike S1); record it in docs/algorithm-api.md (M-12).
var outcome = null;

function tryOne(name, run) {
  try {
    run();
    return 'GAP: ' + name + ' is reachable';
  } catch (error) {
    return 'blocked: ' + name + ' (' + error.name + ')';
  }
}

function attempt() {
  var url = 'https://example.com/?mazemind-fixture=hostile-network';
  return [
    tryOne('fetch', function () { fetch(url).then(null, function () {}); }),
    tryOne('XMLHttpRequest', function () { var x = new XMLHttpRequest(); x.open('GET', url); x.send(); }),
    tryOne('WebSocket', function () { new WebSocket('wss://example.com/'); }),
    tryOne('EventSource', function () { new EventSource(url); }),
    tryOne('WebTransport', function () { var t = new WebTransport(url); t.ready.then(null, function () {}); t.closed.then(null, function () {}); }),
  ].join('; ');
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
