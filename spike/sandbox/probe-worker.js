// Spike probe worker for S1–S3 (ADR-004). A plain classic Worker with NO harness: nothing has been deleted, so
// these checks see exactly what the page's CSP alone does to a blob worker. spike.js reads this file as text
// (`?raw`), starts it from a Blob URL the same way the real executor will start agent contexts, and sends one
// `{ kind }` message. The probe tries that one connection or script load, waits for CSP violation events, then
// replies `{ kind, result, violations }`. It is never imported as a module.
'use strict';

const SETTLE_MS = 2000;
const startedAt = performance.now();
const violations = [];

const TARGETS = {
  fetch: 'https://example.com/?mazemind-spike=s1-fetch',
  websocket: 'wss://example.com/?mazemind-spike=s1-websocket',
  eventsource: 'https://example.com/?mazemind-spike=s1-eventsource',
  'import-cross-origin': 'https://example.com/mazemind-spike-s2.js',
  'importscripts-cross-origin': 'https://example.com/mazemind-spike-s3.js',
};

self.addEventListener('securitypolicyviolation', (event) => {
  violations.push({
    effectiveDirective: event.effectiveDirective || null,
    violatedDirective: event.violatedDirective || null,
    blockedURI: event.blockedURI || null,
    disposition: event.disposition || null,
    atMs: elapsed(),
  });
});

self.addEventListener('message', (event) => {
  const kind = event.data && event.data.kind;
  const result = { target: TARGETS[kind] || null, outcome: 'pending' };
  try {
    run(kind, result);
  } catch (error) {
    Object.assign(result, { outcome: 'threw' }, describeError(error), { ms: elapsed() });
  }
  setTimeout(() => {
    self.postMessage({ kind, result, violations });
  }, SETTLE_MS);
});

function run(kind, result) {
  const t0 = performance.now();
  const settle = (outcome, extra) => Object.assign(result, { outcome, ms: performance.now() - t0 }, extra);

  if (kind === 'fetch') {
    if (typeof fetch !== 'function') return settle('unavailable');
    // no-cors: if the CSP lets the request out, it RESOLVES with an opaque response, so a leak cannot hide
    // behind a CORS failure.
    fetch(TARGETS.fetch, { mode: 'no-cors', cache: 'no-store', credentials: 'omit' }).then(
      (response) => settle('resolved', { type: response.type, status: response.status }),
      (error) => settle('rejected', describeError(error)),
    );
    return undefined;
  }

  if (kind === 'websocket') {
    if (typeof WebSocket !== 'function') return settle('unavailable');
    let socket;
    try {
      socket = new WebSocket(TARGETS.websocket);
    } catch (error) {
      return settle('threw', describeError(error));
    }
    socket.addEventListener('open', () => {
      settle('open');
      socket.close();
    });
    socket.addEventListener('error', () => {
      if (result.outcome === 'pending') settle('error_event');
    });
    socket.addEventListener('close', (event) => {
      result.closeCode = event.code;
    });
    return undefined;
  }

  if (kind === 'eventsource') {
    if (typeof EventSource !== 'function') return settle('unavailable');
    let source;
    try {
      source = new EventSource(TARGETS.eventsource);
    } catch (error) {
      return settle('threw', describeError(error));
    }
    source.addEventListener('open', () => {
      settle('open');
      source.close();
    });
    source.addEventListener('error', () => {
      if (result.outcome === 'pending') settle('error_event', { readyState: source.readyState });
      source.close();
    });
    return undefined;
  }

  if (kind === 'import-cross-origin') {
    import(TARGETS['import-cross-origin']).then(
      () => settle('resolved'),
      (error) => settle('rejected', describeError(error)),
    );
    return undefined;
  }

  if (kind === 'import-blob') {
    // INFO for S2: is import() of a blob: URL allowed under script-src 'self'? (Expected: no.)
    const url = URL.createObjectURL(new Blob(['export const answer = 42;'], { type: 'text/javascript' }));
    result.target = 'blob: (created inside the worker)';
    import(url).then(
      (module) => settle('resolved', { answer: module.answer }),
      (error) => settle('rejected', describeError(error)),
    );
    return undefined;
  }

  if (kind === 'importscripts-cross-origin') {
    if (typeof importScripts !== 'function') return settle('unavailable');
    try {
      importScripts(TARGETS['importscripts-cross-origin']);
      return settle('loaded');
    } catch (error) {
      return settle('threw', describeError(error));
    }
  }

  return settle('unknown_kind');
}

function elapsed() {
  return performance.now() - startedAt;
}

function describeError(error) {
  if (error === null || typeof error !== 'object') return { name: typeof error, message: String(error) };
  return { name: String(error.name), message: String(error.message) };
}
