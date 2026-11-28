// MazeMind Arena: cross-browser sandbox spike (ADR-004, checks S1–S12).
//
// Served only by the dev server (`npm start`, which sends the dev CSP header) at /spike/sandbox/. It is never
// part of the production build. Every check runs in fresh Workers. S4–S12 use the real composer and the real
// harness text (`?raw`), exactly as browser/sandbox/worker-executor.js will. S1–S3 use a plain probe worker,
// because they must run before any lockdown. The page renders a verdict table and a JSON blob for RESULTS.md.
//
// Verdicts: PASS and FAIL follow the ADR-004 "PASS when" column. CHECK means the automatic evidence is
// incomplete and the owner must confirm in DevTools (the row says what to look for). INFO is informational.
// ERROR means the check itself crashed (a spike bug, not a browser result).
import harnessSource from '../../runtime/sandbox/harness.js?raw';
import { composeAgentScript } from '../../runtime/sandbox/compose.js';
import { deriveStreamKey, mulberry32At } from '../../engine/core/rng.js';
import { PRNG_ID, PROTOCOL_VERSION } from '../../engine/contract/constants.js';
import probeSource from './probe-worker.js?raw';

// 2: S8 requires the native crypto to be gone from the prototype chain (owner decision SB-2); the harness is the
// curried "lock down first" form (SB-1). The four owner runs recorded in RESULTS.md used version 1.
const SPIKE_VERSION = 2;
const SEED = 3141592653;
const STUDENT_KEY = deriveStreamKey(SEED, 'runner.student', 0);
const RNG_CHECK = mulberry32At(STUDENT_KEY, 0);
const GAME_GEN = 1;
const CTX_GEN = 1;
// The probes report through console lines, so they get far larger caps than the game's 5 lines × 200 chars.
const PROBE_CONSOLE_LIMITS = { lines: 10000, chars: 1000000 };
const REPORT_PREFIX = 'SPIKE:';
const BOOT_TIMEOUT_MS = 3000;
const REPLY_TIMEOUT_MS = 3000;
const PROBE_TIMEOUT_MS = 6000;
const TWO_POW_32 = 4294967296;

// api-contract §A.5, copied here so the spike probes the list independently of the harness.
const REMOVED = ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask', 'MessageChannel',
  'MessagePort'];
const BLOCKED = ['postMessage', 'close', 'importScripts', 'fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream',
  'EventSource', 'WebTransport', 'Worker', 'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches', 'navigator',
  'requestAnimationFrame', 'cancelAnimationFrame', 'onmessage', 'onmessageerror'];
const DENYLIST = [...REMOVED, ...BLOCKED];

const CHECKS = [
  { id: 'S1', title: 'CSP inheritance (connect): fetch, WebSocket, EventSource from a blob worker', run: checkS1 },
  { id: 'S2', title: 'Cross-origin import() from a classic blob worker', run: checkS2 },
  { id: 'S3', title: 'Cross-origin importScripts() before deletion', run: checkS3 },
  { id: 'S4', title: 'worker-src: a composed blob worker is created and answers boot', run: checkS4 },
  { id: 'S5', title: "No 'unsafe-eval': Function() and eval() throw EvalError", run: checkS5 },
  { id: 'S6', title: 'Lockdown completeness: no denylisted name is reachable', run: checkS6 },
  { id: 'S7', title: 'Captured postMessage / addEventListener / performance.now survive deletion', run: checkS7 },
  { id: 'S8', title: 'Seeded Math.random and crypto match engine.mulberry32At; rngCheck works; native crypto removed', run: checkS8 },
  { id: 'S9', title: 'terminate() stops while (true) {}; replacement is fast; no late messages', run: checkS9 },
  { id: 'S10', title: 'Student syntax error surfaces as a Worker error event with the right line', run: checkS10 },
  { id: 'S11', title: 'A returned or floating rejected Promise is not host-visible', run: checkS11 },
  { id: 'S12', title: 'Timing: worker performance.now() resolution and decide round trip p95', run: checkS12 },
];

const MANUAL_STEPS = [
  'DevTools > Network: no request to example.com completed (blocked or cancelled entries are fine).',
  "DevTools > Console: CSP messages such as \"Refused to connect\" / \"Refused to load the script\" are EXPECTED. " +
    'There must be no "Uncaught (in promise)" coming from the S11 worker.',
  'After the run, the OS activity monitor shows no browser process stuck near 100% of one CPU core (S9 CPU release).',
];

// ---------------------------------------------------------------------------------------------------------------
// Page wiring
// ---------------------------------------------------------------------------------------------------------------
const elements = {
  status: document.getElementById('status'),
  banner: document.getElementById('banner'),
  rows: document.getElementById('rows'),
  json: document.getElementById('json'),
  run: document.getElementById('run'),
  copy: document.getElementById('copy'),
  download: document.getElementById('download'),
  manual: document.getElementById('manual'),
};

let hiddenDuringRun = false;
let lastJson = '';
let lastBrowser = 'browser';

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') hiddenDuringRun = true;
});
elements.run.addEventListener('click', () => {
  runAll().catch(showFatal);
});
elements.copy.addEventListener('click', copyJson);
elements.download.addEventListener('click', downloadJson);
for (const text of MANUAL_STEPS) {
  const item = document.createElement('li');
  item.textContent = text;
  elements.manual.append(item);
}

runAll().catch(showFatal);

function showFatal(error) {
  const { name, message } = describeError(error);
  elements.status.textContent = `The spike page crashed (${name}: ${message}). Reload to retry, and report this message.`;
  document.body.dataset.state = 'crashed';
  setBusy(false);
}

async function runAll() {
  setBusy(true);
  hiddenDuringRun = document.visibilityState !== 'visible';
  elements.banner.hidden = true;
  elements.json.value = '';
  renderRows(CHECKS.map((check) => ({ id: check.id, title: check.title, verdict: 'PENDING', summary: '' })));

  const started = performance.now();
  const environment = await describeEnvironment();
  lastBrowser = environment.browserGuess.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const results = [];
  if (environment.cspHeaderPresent === false) {
    showBanner('This page was served WITHOUT a Content-Security-Policy header, so the results would be meaningless. ' +
      'Stop this server, run "npm start" in the repository, and open http://localhost:5173/spike/sandbox/.');
    elements.status.textContent = 'Not run: no CSP header.';
  } else {
    for (const check of CHECKS) {
      elements.status.textContent = `Running ${check.id}: ${check.title}…`;
      results.push(await runCheck(check));
      renderRows([...results, ...CHECKS.slice(results.length).map((c) => ({ id: c.id, title: c.title, verdict: 'PENDING', summary: '' }))]);
    }
  }

  environment.hiddenDuringRun = hiddenDuringRun;
  environment.durationMs = round(performance.now() - started);
  if (hiddenDuringRun) {
    showBanner('The tab was hidden during the run, so browsers throttled it and the S9 and S12 timings are not ' +
      'trustworthy. Click "Run again" and keep this tab in the foreground until it finishes.');
  }
  const blob = buildResult(environment, results);
  lastJson = JSON.stringify(blob, null, 2);
  elements.json.value = lastJson;
  const counts = blob.summary;
  elements.status.textContent = results.length === 0
    ? 'Finished without running checks.'
    : `Finished: ${counts.PASS} PASS, ${counts.FAIL} FAIL, ${counts.CHECK} CHECK, ${counts.INFO} INFO, ` +
      `${counts.ERROR} ERROR. Copy the JSON below.`;
  document.body.dataset.state = 'finished';
  setBusy(false);
}

async function runCheck(check) {
  const t0 = performance.now();
  let outcome;
  try {
    outcome = await check.run();
  } catch (error) {
    outcome = { verdict: 'ERROR', summary: `The spike itself failed: ${describeError(error).message}`, data: { error: describeError(error) } };
  }
  return { id: check.id, title: check.title, durationMs: round(performance.now() - t0), ...outcome };
}

function buildResult(environment, checks) {
  const summary = { PASS: 0, FAIL: 0, CHECK: 0, INFO: 0, ERROR: 0 };
  for (const check of checks) summary[check.verdict] += 1;
  return {
    spike: 'mazemind-arena/sandbox-spike',
    spikeVersion: SPIKE_VERSION,
    adr: 'ADR-004',
    generatedAt: new Date().toISOString(),
    versions: { protocol: PROTOCOL_VERSION, prng: PRNG_ID },
    environment,
    summary,
    manualSteps: MANUAL_STEPS,
    checks,
  };
}

function renderRows(rows) {
  elements.rows.replaceChildren(...rows.map((row) => {
    const tr = document.createElement('tr');
    const cells = [row.id, row.title, row.verdict, row.summary || ''];
    cells.forEach((text, index) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (index === 2) td.className = `verdict verdict-${row.verdict.toLowerCase()}`;
      tr.append(td);
    });
    if (row.manual) {
      const note = document.createElement('div');
      note.className = 'manual-note';
      note.textContent = `Owner: ${row.manual}`;
      tr.lastChild.append(note);
    }
    return tr;
  }));
}

function setBusy(busy) {
  elements.run.disabled = busy;
  elements.copy.disabled = busy || lastJson === '';
  elements.download.disabled = busy || lastJson === '';
  if (busy) document.body.dataset.state = 'running';
}

function showBanner(text) {
  elements.banner.textContent = text;
  elements.banner.hidden = false;
}

async function copyJson() {
  try {
    await navigator.clipboard.writeText(lastJson);
    elements.status.textContent = 'JSON copied to the clipboard.';
  } catch {
    elements.json.focus();
    elements.json.select();
    elements.status.textContent = 'Copy was not allowed here. The JSON is selected: press Ctrl+C (Cmd+C on a Mac).';
  }
}

function downloadJson() {
  const url = URL.createObjectURL(new Blob([lastJson], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `sandbox-spike-${lastBrowser}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------------------------------------------
async function describeEnvironment() {
  let cspHeader;
  let cspHeaderPresent = null;
  try {
    const response = await fetch(location.href, { cache: 'no-store' });
    cspHeader = response.headers.get('content-security-policy');
    cspHeaderPresent = cspHeader !== null;
  } catch (error) {
    cspHeader = `(could not read: ${describeError(error).message})`;
  }
  const directives = parseCsp(cspHeader);
  const composed = composeAgentScript(harnessSource, mulberry32At.toString(), '');
  return {
    browserGuess: guessBrowser(navigator.userAgent),
    userAgent: navigator.userAgent,
    userAgentBrands: navigator.userAgentData && Array.isArray(navigator.userAgentData.brands)
      ? navigator.userAgentData.brands.map((b) => `${b.brand} ${b.version}`)
      : null,
    platform: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || null,
    origin: location.origin,
    path: location.pathname,
    isSecureContext: self.isSecureContext,
    crossOriginIsolated: self.crossOriginIsolated === true,
    hardwareConcurrency: navigator.hardwareConcurrency || null,
    visibilityAtStart: document.visibilityState,
    cspHeaderPresent,
    cspHeader,
    cspWorkerSrc: directives['worker-src'] || null,
    cspScriptSrc: directives['script-src'] || null,
    cspConnectSrc: directives['connect-src'] || null,
    cspHasUnsafeEval: typeof cspHeader === 'string' && cspHeader.includes("'unsafe-eval'"),
    pageTimerResolutionMs: round(timerResolution(() => performance.now(), 20), 4),
    harnessSha256: await sha256(harnessSource),
    harnessLength: harnessSource.length,
    studentLineOffset: composed.studentLineOffset,
  };
}

function parseCsp(header) {
  const out = {};
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out[name.toLowerCase()] = values.join(' ');
  }
  return out;
}

function guessBrowser(ua) {
  const pick = (re) => {
    const match = re.exec(ua);
    return match ? match[1] : null;
  };
  if (/Edg\//.test(ua)) return `Edge ${pick(/Edg\/([\d.]+)/)}`;
  if (/Firefox\//.test(ua)) return `Firefox ${pick(/Firefox\/([\d.]+)/)}`;
  if (/Chrome\//.test(ua)) return `Chrome ${pick(/Chrome\/([\d.]+)/)}`;
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return `Safari ${pick(/Version\/([\d.]+)/)}`;
  return 'Unknown browser';
}

async function sha256(text) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

function timerResolution(read, durationMs) {
  const start = read();
  let last = start;
  let smallest = Infinity;
  while (read() - start < durationMs) {
    const t = read();
    if (t > last && t - last < smallest) smallest = t - last;
    last = t;
  }
  return smallest === Infinity ? null : smallest;
}

// ---------------------------------------------------------------------------------------------------------------
// Probe workers (S1–S3): plain blob workers, no harness.
// ---------------------------------------------------------------------------------------------------------------
async function runProbe(kind) {
  const url = URL.createObjectURL(new Blob([probeSource], { type: 'text/javascript' }));
  const pageViolations = [];
  const onPageViolation = (event) => {
    pageViolations.push({
      effectiveDirective: event.effectiveDirective || null,
      violatedDirective: event.violatedDirective || null,
      blockedURI: event.blockedURI || null,
      sourceFile: event.sourceFile || null,
    });
  };
  document.addEventListener('securitypolicyviolation', onPageViolation);
  let worker;
  try {
    worker = new Worker(url);
  } catch (error) {
    document.removeEventListener('securitypolicyviolation', onPageViolation);
    URL.revokeObjectURL(url);
    return { kind, constructError: describeError(error), result: null, violations: [], pageViolations, errors: [] };
  }
  const errors = [];
  worker.addEventListener('error', (event) => {
    errors.push({ message: event.message || '', lineno: event.lineno || null });
  });
  const reply = new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), PROBE_TIMEOUT_MS);
    worker.addEventListener('message', (event) => {
      clearTimeout(timer);
      resolve(event.data);
    });
  });
  worker.postMessage({ kind });
  const data = await reply;
  worker.terminate();
  URL.revokeObjectURL(url);
  document.removeEventListener('securitypolicyviolation', onPageViolation);
  return {
    kind,
    result: data ? data.result : null,
    violations: data ? data.violations : [],
    pageViolations,
    errors,
    timedOut: data === null,
  };
}

/** A CSP violation for `directivePrefix` reported to the worker, or to the page for an example.com target. */
function sawViolation(probe, directivePrefix) {
  const matches = (v) => [v.effectiveDirective, v.violatedDirective].some((d) => typeof d === 'string' && d.startsWith(directivePrefix));
  return probe.violations.some(matches) ||
    probe.pageViolations.some((v) => matches(v) && typeof v.blockedURI === 'string' && v.blockedURI.includes('example.com'));
}

function judgeProbes(probes, { leakedOutcomes, directivePrefix, blockedWord }) {
  const leaked = probes.filter((p) => p.result && leakedOutcomes.includes(p.result.outcome));
  const broken = probes.filter((p) => p.constructError || p.timedOut || !p.result);
  const unconfirmed = probes.filter((p) => p.result && !leakedOutcomes.includes(p.result.outcome) &&
    p.result.outcome !== 'unavailable' && !sawViolation(p, directivePrefix));
  const lines = probes.map((p) => {
    if (p.constructError) return `${p.kind}: worker not created (${p.constructError.message})`;
    if (!p.result) return `${p.kind}: no reply`;
    const viol = sawViolation(p, directivePrefix) ? `${directivePrefix} violation reported` : 'no violation event';
    return `${p.kind}: ${p.result.outcome}${p.result.name ? ` (${p.result.name})` : ''}, ${viol}`;
  });
  const data = { probes };
  if (leaked.length > 0) {
    return { verdict: 'FAIL', summary: `NOT blocked: ${leaked.map((p) => p.kind).join(', ')}. ${lines.join('; ')}`, data };
  }
  if (broken.length > 0) {
    return { verdict: 'ERROR', summary: `Probe problem: ${lines.join('; ')}`, data };
  }
  if (unconfirmed.length > 0) {
    return {
      verdict: 'CHECK',
      summary: `${blockedWord}, but the browser did not report a CSP violation event for ` +
        `${unconfirmed.map((p) => p.kind).join(', ')}, so a CSP block cannot be told apart from a network failure. ` +
        lines.join('; '),
      manual: `In the DevTools Console, look for a CSP "Refused to …" message naming ${directivePrefix} for ` +
        `${unconfirmed.map((p) => p.result.target).join(', ')}, and in the Network panel confirm no request completed. ` +
        'If both hold, record PASS.',
      data,
    };
  }
  return { verdict: 'PASS', summary: lines.join('; '), data };
}

async function checkS1() {
  const probes = [];
  for (const kind of ['fetch', 'websocket', 'eventsource']) probes.push(await runProbe(kind));
  return judgeProbes(probes, { leakedOutcomes: ['resolved', 'open'], directivePrefix: 'connect-src', blockedWord: 'All blocked' });
}

async function checkS2() {
  const crossOrigin = await runProbe('import-cross-origin');
  const blobImport = await runProbe('import-blob');
  const judged = judgeProbes([crossOrigin], { leakedOutcomes: ['resolved'], directivePrefix: 'script-src', blockedWord: 'Rejected' });
  const blobAllowed = blobImport.result ? blobImport.result.outcome === 'resolved' : null;
  judged.summary += `. INFO import(blob:) inside the worker: ${blobImport.result ? blobImport.result.outcome : 'no reply'}` +
    `${sawViolation(blobImport, 'script-src') ? ' (script-src violation)' : ''}.`;
  judged.data = { ...judged.data, blobImport, blobImportAllowed: blobAllowed };
  return judged;
}

async function checkS3() {
  const probe = await runProbe('importscripts-cross-origin');
  const judged = judgeProbes([probe], { leakedOutcomes: ['loaded'], directivePrefix: 'script-src', blockedWord: 'Threw' });
  // A SyntaxError means the browser fetched example.com's HTML and tried to run it: the request was NOT blocked.
  if (probe.result && probe.result.outcome === 'threw' && probe.result.name === 'SyntaxError') {
    return { ...judged, verdict: 'FAIL', summary: `importScripts fetched the cross-origin script (SyntaxError). ${judged.summary}` };
  }
  return judged;
}

// ---------------------------------------------------------------------------------------------------------------
// Composed agent contexts (S4–S12): the real composer and harness, the real protocol messages.
// ---------------------------------------------------------------------------------------------------------------
function startContext(studentText, { url = null } = {}) {
  const composed = composeAgentScript(harnessSource, mulberry32At.toString(), studentText);
  const ctx = {
    url: url || URL.createObjectURL(new Blob([composed.source], { type: 'text/javascript' })),
    ownsUrl: url === null,
    studentLineOffset: composed.studentLineOffset,
    worker: null,
    constructError: null,
    createdAt: performance.now(),
    messages: [],
    errors: [],
    messageErrors: 0,
    terminatedAt: null,
    afterTerminate: [],
    waiters: [],
  };
  try {
    ctx.worker = new Worker(ctx.url);
  } catch (error) {
    ctx.constructError = describeError(error);
    return ctx;
  }
  ctx.worker.addEventListener('message', (event) => {
    const record = { at: performance.now(), data: event.data };
    ctx.messages.push(record);
    if (ctx.terminatedAt !== null) ctx.afterTerminate.push(record);
    notify(ctx, 'message', record);
  });
  ctx.worker.addEventListener('error', (event) => {
    const record = {
      at: performance.now(),
      message: event.message || '',
      lineno: typeof event.lineno === 'number' ? event.lineno : null,
      colno: typeof event.colno === 'number' ? event.colno : null,
      filename: event.filename ? String(event.filename).replace(/[0-9a-f-]{36}/, '<uuid>') : null,
    };
    ctx.errors.push(record);
    if (ctx.terminatedAt !== null) ctx.afterTerminate.push({ at: record.at, error: record.message });
    notify(ctx, 'error', record);
  });
  ctx.worker.addEventListener('messageerror', () => {
    ctx.messageErrors += 1;
  });
  return ctx;
}

function notify(ctx, kind, record) {
  for (const waiter of [...ctx.waiters]) {
    if (waiter.kind === kind && waiter.match(record)) waiter.finish(record);
  }
}

function waitFor(ctx, kind, match, timeoutMs) {
  const existing = (kind === 'message' ? ctx.messages : ctx.errors).find(match);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const waiter = {
      kind,
      match,
      finish(record) {
        clearTimeout(timer);
        ctx.waiters.splice(ctx.waiters.indexOf(waiter), 1);
        resolve(record);
      },
    };
    const timer = setTimeout(() => waiter.finish(null), timeoutMs);
    ctx.waiters.push(waiter);
  });
}

const isType = (type, extra = () => true) => (record) => record.data && record.data.type === type && extra(record.data);

function send(ctx, message) {
  ctx.worker.postMessage({ v: PROTOCOL_VERSION, gameGen: GAME_GEN, ctxGen: CTX_GEN, ...message });
}

async function bootContext(ctx, { mode = 'game', init = null, rngCheck = RNG_CHECK } = {}) {
  if (!ctx.worker) return { booted: null, evaluated: null, bootMs: null };
  const sentAt = performance.now();
  send(ctx, { type: 'boot', mode, studentKey: STUDENT_KEY, rngCheck, consoleLimits: PROBE_CONSOLE_LIMITS, init });
  const booted = await waitFor(ctx, 'message', isType('booted'), BOOT_TIMEOUT_MS);
  const evaluated = ctx.messages.find(isType('evaluated'));
  return {
    booted: booted ? booted.data : null,
    evaluated: evaluated ? evaluated.data : null,
    bootMs: booted ? round(booted.at - sentAt) : null,
  };
}

async function decideOnce(ctx, reqId, observation, timeoutMs = REPLY_TIMEOUT_MS) {
  const sentAt = performance.now();
  send(ctx, { type: 'decide', reqId, observation });
  const reply = await waitFor(ctx, 'message', isType('decision', (d) => d.reqId === reqId), timeoutMs);
  return reply ? { ...reply.data, roundTripMs: reply.at - sentAt } : null;
}

function reportsOf(ctx) {
  return ctx.messages
    .filter((r) => r.data && r.data.type === 'console' && typeof r.data.text === 'string' && r.data.text.startsWith(REPORT_PREFIX))
    .map((r) => JSON.parse(r.data.text.slice(REPORT_PREFIX.length)));
}

function terminate(ctx) {
  if (!ctx.worker || ctx.terminatedAt !== null) return;
  ctx.terminatedAt = performance.now();
  ctx.worker.terminate();
}

function dispose(ctx) {
  terminate(ctx);
  for (const waiter of [...ctx.waiters]) waiter.finish(null);
  if (ctx.ownsUrl) URL.revokeObjectURL(ctx.url);
}

async function withContext(studentText, body) {
  const ctx = startContext(studentText);
  try {
    return await body(ctx);
  } finally {
    dispose(ctx);
  }
}

function initFor(observation, reason = 'start') {
  return { observation: { ...observation, reason } };
}

async function checkS4() {
  return withContext('function decideMove(state) { return state.availableMoves[0] || "STAY"; }', async (ctx) => {
    const workerSrc = parseCsp(await currentCsp())['worker-src'] || null;
    const data = { workerSrc, prodWorkerSrc: "'self' blob:", url: 'blob:' };
    if (ctx.constructError) {
      return { verdict: 'FAIL', summary: `new Worker(blob:) threw ${ctx.constructError.name}: ${ctx.constructError.message}`, data };
    }
    const boot = await bootContext(ctx, { init: initFor(sampleObservation(0)) });
    const decision = boot.booted && boot.booted.ok ? await decideOnce(ctx, 1, sampleObservation(0)) : null;
    Object.assign(data, { boot, decision, errors: ctx.errors });
    const sameAsProd = workerSrc === "'self' blob:";
    const note = sameAsProd ? "worker-src 'self' blob: (identical in the dev and prod policies)"
      : `worker-src is "${workerSrc}", not the prod "'self' blob:"`;
    if (boot.booted && boot.booted.ok && decision && decision.ok) {
      return { verdict: sameAsProd ? 'PASS' : 'CHECK', summary: `Worker created, booted in ${boot.bootMs} ms and answered decide. ${note}.`, data };
    }
    return { verdict: 'FAIL', summary: `Worker created but did not boot and answer (errors: ${ctx.errors.map((e) => e.message).join(' | ') || 'none'}). ${note}.`, data };
  });
}

async function checkS5() {
  const student = [
    'var results = {};',
    'function attempt(label, run) {',
    '  try { results[label] = { threw: false, value: String(run()) }; }',
    '  catch (e) { results[label] = { threw: true, name: e && e.name, message: String(e && e.message) }; }',
    '}',
    'attempt("Function", function () { return Function("return 1")(); });',
    'attempt("newFunction", function () { return new Function("return 2")(); });',
    'attempt("eval", function () { return eval("3"); });',
    'attempt("indirectEval", function () { return (0, eval)("4"); });',
    'console.log("SPIKE:" + JSON.stringify(results));',
    'function decideMove() { return Function("return this")() ? "STAY" : "UP"; }',
  ].join('\n');
  return withContext(student, async (ctx) => {
    const boot = await bootContext(ctx);
    const decision = boot.booted && boot.booted.ok ? await decideOnce(ctx, 1, sampleObservation(0)) : null;
    const [results] = reportsOf(ctx);
    const data = { results: results || null, decision, boot };
    if (!results) return { verdict: 'ERROR', summary: 'The probe did not report.', data };
    const entries = Object.entries(results);
    const leaked = entries.filter(([, r]) => !r.threw).map(([k]) => k);
    const notEvalError = entries.filter(([, r]) => r.threw && r.name !== 'EvalError').map(([k, r]) => `${k}: ${r.name}`);
    const decisionText = decision ? (decision.ok ? `decide answered ${decision.action}` : `decide gave ${decision.reason}`) : 'no decision';
    if (leaked.length > 0) {
      return { verdict: 'FAIL', summary: `Code evaluation is allowed in the worker: ${leaked.join(', ')}. ${decisionText}.`, data };
    }
    if (notEvalError.length > 0 || !decision || decision.reason !== 'exception') {
      return {
        verdict: 'CHECK',
        summary: `All four threw, but not all as EvalError (${notEvalError.join(', ') || 'all EvalError'}); ${decisionText}.`,
        manual: 'Confirm the DevTools Console shows the CSP unsafe-eval refusal for these attempts; then record PASS.',
        data,
      };
    }
    return { verdict: 'PASS', summary: `Function(), new Function(), eval and indirect eval all threw EvalError; ${decisionText} (as the fixture expects).`, data };
  });
}

function lockdownProbeText() {
  const bare = DENYLIST.map((name) =>
    `bare[${JSON.stringify(name)}] = (function () { try { return typeof ${name}; } catch (e) { return "threw " + e.name; } })();`);
  return [
    'var NAMES = ' + JSON.stringify(DENYLIST) + ';',
    'var globalObject = this;',
    'var bare = {};',
    ...bare,
    'var chain = [];',
    'for (var o = self; o; o = Object.getPrototypeOf(o)) chain.push(o);',
    'var report = { reachable: [], perName: {}, chain: [], remainingGlobalNames: [] };',
    'chain.forEach(function (obj) { try { report.chain.push(Object.prototype.toString.call(obj)); } catch (e) { report.chain.push("?"); } });',
    'NAMES.forEach(function (name) {',
    '  var r = { bare: bare[name], self: typeof self[name], globalThis: typeof globalThis[name], thisValue: typeof globalObject[name] };',
    '  try { r.reflectGet = typeof Reflect.get(self, name); } catch (e) { r.reflectGet = "threw " + e.name; }',
    '  r.inSelf = name in self;',
    '  var ctorProto = self.constructor && self.constructor.prototype;',
    '  r.constructorPrototypeOwn = ctorProto ? Object.prototype.hasOwnProperty.call(ctorProto, name) : null;',
    '  r.descriptors = [];',
    '  chain.forEach(function (obj, depth) {',
    '    var d = Object.getOwnPropertyDescriptor(obj, name);',
    '    if (!d) return;',
    '    var entry = { depth: depth, accessor: !!(d.get || d.set), configurable: d.configurable, valueType: "value" in d ? typeof d.value : null };',
    '    if (d.get) { try { entry.getterResultType = typeof d.get.call(self); } catch (e) { entry.getterResultType = "threw " + e.name; } }',
    '    r.descriptors.push(entry);',
    '  });',
    '  var capable = r.descriptors.some(function (e) { return (e.valueType !== null && e.valueType !== "undefined") || (e.getterResultType !== undefined && e.getterResultType !== "undefined"); });',
    '  r.reachable = r.bare !== "undefined" || r.self !== "undefined" || r.globalThis !== "undefined" || r.thisValue !== "undefined" || r.reflectGet !== "undefined" || capable;',
    '  if (r.reachable) report.reachable.push(name);',
    '  report.perName[name] = r;',
    '});',
    'var seen = {};',
    'chain.slice(0, -1).forEach(function (obj) { Object.getOwnPropertyNames(obj).forEach(function (n) { seen[n] = true; }); });',
    'report.remainingGlobalNames = Object.keys(seen).sort();',
    'console.log("SPIKE:" + JSON.stringify(report));',
    'function decideMove() { return "STAY"; }',
  ].join('\n');
}

async function checkS6() {
  return withContext(lockdownProbeText(), async (ctx) => {
    const boot = await bootContext(ctx);
    const [report] = reportsOf(ctx);
    const gaps = boot.booted && Array.isArray(boot.booted.lockdownGaps) ? boot.booted.lockdownGaps : null;
    if (!report || gaps === null) {
      return { verdict: 'ERROR', summary: 'The lockdown probe did not report.', data: { boot, errors: ctx.errors } };
    }
    const reachableDetail = {};
    for (const name of report.reachable) reachableDetail[name] = report.perName[name];
    const data = {
      lockdownGaps: gaps,
      reachable: report.reachable,
      reachableDetail,
      prototypeChain: report.chain,
      remainingGlobalNames: report.remainingGlobalNames,
    };
    const gapText = gaps.length > 0 ? `harness lockdownGaps: ${gaps.join(', ')}` : 'harness lockdownGaps: none';
    const reachText = report.reachable.length > 0 ? `still reachable: ${report.reachable.join(', ')}` : 'none of the 26 names reachable';
    const verdict = report.reachable.length === 0 && gaps.length === 0 ? 'PASS' : 'FAIL';
    return {
      verdict,
      summary: `${reachText}; ${gapText}. INFO: ${report.remainingGlobalNames.length} other names remain on the global chain (listed in the JSON).`,
      data,
    };
  });
}

async function checkS7() {
  const student = [
    'function decideMove(state) {',
    '  var start = Date.now();',
    '  while (Date.now() - start < 8) { /* busy for 8 ms, measured by the harness with its captured performance.now */ }',
    '  console.log("SPIKE:" + JSON.stringify({ tick: state.tick, postMessage: typeof postMessage, addEventListener: typeof addEventListener, performanceNow: typeof performance.now }));',
    '  return "UP";',
    '}',
  ].join('\n');
  return withContext(student, async (ctx) => {
    const boot = await bootContext(ctx);
    const decisions = [];
    if (boot.booted && boot.booted.ok) {
      for (let reqId = 1; reqId <= 3; reqId += 1) decisions.push(await decideOnce(ctx, reqId, sampleObservation(reqId - 1)));
    }
    const reports = reportsOf(ctx);
    const elapsed = decisions.map((d) => (d ? round(d.elapsedMs, 3) : null));
    const data = { boot, decisions, reports };
    const okDecisions = decisions.filter((d) => d && d.ok && d.action === 'UP').length;
    const timingOk = elapsed.every((ms) => ms !== null && Number.isFinite(ms) && ms >= 5 && ms < 1000);
    const deleted = reports.length > 0 && reports.every((r) => r.postMessage === 'undefined');
    const summary = `booted: ${boot.booted ? boot.booted.ok : 'no reply'}; decisions answered: ${okDecisions}/3; ` +
      `elapsedMs for an 8 ms busy wait: ${elapsed.join(', ')}; postMessage visible to student code: ` +
      `${reports.length > 0 ? reports[0].postMessage : 'unknown'}; streamed console lines: ${reports.length}`;
    return { verdict: okDecisions === 3 && timingOk && deleted && reports.length === 3 ? 'PASS' : 'FAIL', summary, data };
  });
}

/** Page-side reference of api-contract §A.7, written independently of the harness. */
function expectedSeeded(key) {
  let n = 0;
  const draw = () => mulberry32At(key, n++);
  const random = [draw() / TWO_POW_32, draw() / TWO_POW_32, draw() / TWO_POW_32];
  const u32 = [draw(), draw()];
  const bytes = [];
  for (let w = 0; w < 4; w += 1) {
    const u = draw();
    bytes.push(u >>> 24, (u >>> 16) & 0xFF, (u >>> 8) & 0xFF, u & 0xFF);
  }
  bytes[6] = (bytes[6] & 0x0F) | 0x40;
  bytes[8] = (bytes[8] & 0x3F) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const u8 = [draw() & 0xFF, draw() & 0xFF, draw() & 0xFF];
  const i16 = [(draw() & 0xFFFF) << 16 >> 16, (draw() & 0xFFFF) << 16 >> 16];
  const big = () => {
    const hi = draw();
    const lo = draw();
    return (BigInt(hi) << 32n) | BigInt(lo);
  };
  const b64 = big().toString();
  const bi64 = BigInt.asIntN(64, big()).toString();
  return { random, u32, uuid, u8, i16, b64, bi64 };
}

const SEEDED_PROBE = [
  'var out = {};',
  'out.random = [Math.random(), Math.random(), Math.random()];',
  'var u32 = new Uint32Array(2); crypto.getRandomValues(u32); out.u32 = Array.from(u32);',
  'out.uuid = crypto.randomUUID();',
  'var u8 = new Uint8Array(3); crypto.getRandomValues(u8); out.u8 = Array.from(u8);',
  'var i16 = new Int16Array(2); crypto.getRandomValues(i16); out.i16 = Array.from(i16);',
  'var b64 = new BigUint64Array(1); crypto.getRandomValues(b64); out.b64 = b64[0].toString();',
  'var bi64 = new BigInt64Array(1); crypto.getRandomValues(bi64); out.bi64 = bi64[0].toString();',
  'try { crypto.getRandomValues(new Float32Array(1)); out.floatError = null; } catch (e) { out.floatError = e.name; }',
  'try { crypto.getRandomValues(new Uint8Array(65537)); out.quotaError = null; } catch (e) { out.quotaError = e.name; }',
  'out.cryptoKeys = Object.keys(crypto).sort();',
  'out.subtle = typeof crypto.subtle;',
  'var own = Object.getOwnPropertyDescriptor(self, "crypto");',
  'out.cryptoIsOwnDataProperty = !!own && "value" in own;',
  'out.bareIsSelfCrypto = crypto === self.crypto;',
  'out.nativeCryptoViaPrototype = null;',
  'for (var o = Object.getPrototypeOf(self); o; o = Object.getPrototypeOf(o)) {',
  '  var d = Object.getOwnPropertyDescriptor(o, "crypto");',
  '  if (d && d.get) { try { var c = d.get.call(self); out.nativeCryptoViaPrototype = typeof (c && c.getRandomValues); } catch (e) { out.nativeCryptoViaPrototype = "getter threw " + e.name; } }',
  '}',
  'console.log("SPIKE:" + JSON.stringify(out));',
  'function decideMove() { return "STAY"; }',
].join('\n');

async function checkS8() {
  const expected = expectedSeeded(STUDENT_KEY);
  const matched = await withContext(SEEDED_PROBE, async (ctx) => {
    const boot = await bootContext(ctx);
    return { boot, report: reportsOf(ctx)[0] || null };
  });
  const mismatched = await withContext('function decideMove() { return "STAY"; }', async (ctx) => bootContext(ctx, { rngCheck: (RNG_CHECK ^ 1) >>> 0 }));
  const report = matched.report;
  const data = { expected, actual: report, rngMismatchWithCorrectCheck: matched.boot.booted && matched.boot.booted.rngMismatch,
    rngMismatchWithWrongCheck: mismatched.booted && mismatched.booted.rngMismatch, lockdownGaps: matched.boot.booted && matched.boot.booted.lockdownGaps };
  if (!report) return { verdict: 'ERROR', summary: 'The seeded-randomness probe did not report.', data };
  const problems = [];
  for (const field of ['random', 'u32', 'uuid', 'u8', 'i16', 'b64', 'bi64']) {
    if (JSON.stringify(report[field]) !== JSON.stringify(expected[field])) problems.push(`${field} differs`);
  }
  if (report.floatError !== 'TypeError') problems.push(`Float32Array gave ${report.floatError}`);
  if (report.quotaError !== 'QuotaExceededError') problems.push(`65,537 bytes gave ${report.quotaError}`);
  if (JSON.stringify(report.cryptoKeys) !== '["getRandomValues","randomUUID"]') problems.push(`crypto keys: ${report.cryptoKeys.join(',')}`);
  if (report.subtle !== 'undefined') problems.push('crypto.subtle is present');
  if (!report.bareIsSelfCrypto) problems.push('bare crypto is not self.crypto');
  if (data.rngMismatchWithCorrectCheck !== false) problems.push('rngMismatch was not false for the correct rngCheck');
  if (data.rngMismatchWithWrongCheck !== true) problems.push('rngMismatch was not true for a wrong rngCheck');
  if (Array.isArray(data.lockdownGaps) && data.lockdownGaps.some((g) => g === 'crypto' || g === 'Math.random')) {
    problems.push(`harness fell back: ${data.lockdownGaps.join(', ')}`);
  }
  // SB-2 (api-contract §H.3 step 2): the native getter must not be recoverable from any prototype.
  if (report.nativeCryptoViaPrototype !== null) {
    problems.push(`native crypto still reachable through the prototype chain (${report.nativeCryptoViaPrototype})`);
  }
  const info = `Native crypto through the prototype chain: ${report.nativeCryptoViaPrototype === null ? 'not reachable' : report.nativeCryptoViaPrototype}`;
  return problems.length === 0
    ? { verdict: 'PASS', summary: `All 18 draws match engine.mulberry32At (Math.random, 5 integer arrays, randomUUID); errors and rngCheck correct. ${info}.`, data }
    : { verdict: 'FAIL', summary: `${problems.join('; ')}. ${info}.`, data };
}

async function checkS9() {
  let last = performance.now();
  let maxGapMs = 0;
  const interval = setInterval(() => {
    const t = performance.now();
    maxGapMs = Math.max(maxGapMs, t - last);
    last = t;
  }, 16);
  try {
    // Phase A: a pure `while (true) {}` decision, terminated after 1,000 ms, then a replacement from the same URL.
    const loop = startContext('function decideMove() { while (true) {} }');
    let phaseA;
    try {
      const boot = await bootContext(loop);
      last = performance.now();
      maxGapMs = 0;
      send(loop, { type: 'decide', reqId: 1, observation: sampleObservation(0) });
      await sleep(1000);
      terminate(loop);
      const replacement = startContext('function decideMove() { while (true) {} }', { url: loop.url });
      const replacementBoot = await bootContext(replacement);
      const replacementMs = replacementBoot.booted ? round(replacement.messages.find(isType('booted')).at - loop.terminatedAt) : null;
      await sleep(500);
      dispose(replacement);
      phaseA = { booted: boot.booted ? boot.booted.ok : null, replacementMs, maxPageTimerGapMs: round(maxGapMs),
        messagesAfterTerminate: loop.afterTerminate.length };
    } finally {
      dispose(loop);
    }

    // Phase B: a decision that streams console lines while busy and would answer at 1,600 ms if it were not killed.
    const bounded = [
      'function decideMove() {',
      '  var start = Date.now(), lastLog = -100;',
      '  while (Date.now() - start < 1600) { var t = Date.now() - start; if (t - lastLog >= 100) { lastLog = t; console.log("busy " + t); } }',
      '  return "STAY";',
      '}',
    ].join('\n');
    const phaseB = await withContext(bounded, async (ctx) => {
      await bootContext(ctx);
      const before = ctx.messages.length;
      send(ctx, { type: 'decide', reqId: 1, observation: sampleObservation(0) });
      await sleep(1000);
      terminate(ctx);
      const streamedWhileBusy = ctx.messages.slice(before).filter((r) => r.data && r.data.type === 'console').length;
      await sleep(1200);
      return { streamedWhileBusy, messagesAfterTerminate: ctx.afterTerminate.length };
    });

    const a = phaseA.maxPageTimerGapMs <= 100;
    const b = phaseA.replacementMs !== null && phaseA.replacementMs <= 250;
    const c = phaseA.messagesAfterTerminate === 0 && phaseB.messagesAfterTerminate === 0;
    const verdict = a && b && c ? 'PASS' : 'FAIL';
    return {
      verdict,
      summary: `(a) max page-timer gap ${phaseA.maxPageTimerGapMs} ms (limit 100) ${a ? 'ok' : 'FAIL'}; ` +
        `(b) replacement booted ${phaseA.replacementMs} ms after terminate() (limit 250) ${b ? 'ok' : 'FAIL'}; ` +
        `(c) messages after terminate: ${phaseA.messagesAfterTerminate} + ${phaseB.messagesAfterTerminate} ${c ? 'ok' : 'FAIL'}. ` +
        `INFO console lines streamed while busy, before terminate: ${phaseB.streamedWhileBusy}.`,
      manual: 'After the run, check the OS activity monitor: no browser process should stay near 100% of a core.',
      data: { phaseA, phaseB, hiddenDuringRun },
    };
  } finally {
    clearInterval(interval);
  }
}

async function checkS10() {
  const syntaxStudent = '// line 1: a comment\nfunction decideMove(state) {\n  return "STAY" +;\n}\n';
  const syntax = await withContext(syntaxStudent, async (ctx) => {
    if (ctx.constructError) return { constructError: ctx.constructError };
    send(ctx, { type: 'boot', mode: 'check', studentKey: STUDENT_KEY, rngCheck: RNG_CHECK, consoleLimits: PROBE_CONSOLE_LIMITS, init: null });
    const error = await waitFor(ctx, 'error', () => true, BOOT_TIMEOUT_MS);
    return { error, offset: ctx.studentLineOffset, evaluated: ctx.messages.some(isType('evaluated')) };
  });
  const moduleStudent = 'import { helper } from "./helper.js";\nfunction decideMove() { return helper(); }\n';
  const moduleSyntax = await withContext(moduleStudent, async (ctx) => {
    const error = await waitFor(ctx, 'error', () => true, BOOT_TIMEOUT_MS);
    return { message: error ? error.message : null, line: error && error.lineno !== null ? error.lineno - ctx.studentLineOffset : null };
  });
  const throwStudent = 'var a = 1;\nvar b = 2;\nvar c = 3;\nthrow new Error("top-level failure on line 4");\nfunction decideMove() { return "UP"; }\n';
  const topLevelThrow = await withContext(throwStudent, async (ctx) => {
    const boot = await bootContext(ctx, { mode: 'check' });
    const b = boot.booted;
    return { reason: b ? b.reason : null, harnessLine: b && typeof b.line === 'number' ? b.line - ctx.studentLineOffset : null, workerErrors: ctx.errors.length };
  });
  const data = { syntax, moduleSyntax, topLevelThrow };
  const info = `INFO static import message: "${moduleSyntax.message}" (line ${moduleSyntax.line}); top-level throw: ` +
    `${topLevelThrow.reason}, harness-reported student line ${topLevelThrow.harnessLine} (expected 4).`;
  if (!syntax.error) return { verdict: 'FAIL', summary: `No Worker error event for a syntax error. ${info}`, data };
  const mapped = syntax.error.lineno === null ? null : syntax.error.lineno - syntax.offset;
  const lineOk = mapped !== null && Math.abs(mapped - 3) <= 1;
  const messageOk = syntax.error.message.trim() !== '';
  return {
    verdict: lineOk && messageOk && !syntax.evaluated ? 'PASS' : 'FAIL',
    summary: `error event "${syntax.error.message}", lineno ${syntax.error.lineno} - offset ${syntax.offset} = student line ` +
      `${mapped} (expected 3 ± 1). ${info}`,
    data,
  };
}

async function checkS11() {
  const student = [
    'var floating = Promise.reject(new Error("floating rejection at top level"));',
    'function decideMove(state) {',
    '  if (state.tick === 0) return Promise.reject(1);',
    '  if (state.tick === 1) { Promise.reject(2); return "STAY"; }',
    '  return (async function () { return "UP"; })();',
    '}',
  ].join('\n');
  return withContext(student, async (ctx) => {
    const boot = await bootContext(ctx);
    const decisions = [];
    for (let tick = 0; tick < 3; tick += 1) decisions.push(await decideOnce(ctx, tick + 1, sampleObservation(tick)));
    await sleep(1000);
    const outcomes = decisions.map((d) => (d ? (d.ok ? d.action : d.reason) : 'no reply'));
    const expected = ['invalid_return', 'STAY', 'invalid_return'];
    const ok = JSON.stringify(outcomes) === JSON.stringify(expected) && ctx.errors.length === 0;
    return {
      verdict: ok ? 'PASS' : 'FAIL',
      summary: `decisions: ${outcomes.join(', ')} (expected ${expected.join(', ')}); host error events: ${ctx.errors.length}.`,
      manual: 'DevTools Console: no "Uncaught (in promise)" from the worker (cosmetic only if present).',
      data: { boot, decisions, hostErrors: ctx.errors, invalidReturnMessage: decisions[0] ? decisions[0].message : null },
    };
  });
}

async function checkS12() {
  const student = [
    '(function () {',
    '  var start = performance.now(), last = start, smallest = Infinity, steps = 0;',
    '  while (performance.now() - start < 50) { var t = performance.now(); if (t > last) { steps += 1; if (t - last < smallest) smallest = t - last; } last = t; }',
    '  console.log("SPIKE:" + JSON.stringify({ smallestNonZeroDeltaMs: smallest === Infinity ? null : smallest, distinctSteps: steps }));',
    '})();',
    'function decideMove(state) { return state.availableMoves.length > 0 ? state.availableMoves[0] : "STAY"; }',
  ].join('\n');
  return withContext(student, async (ctx) => {
    const boot = await bootContext(ctx);
    const observation = sampleObservation(0);
    const warmup = [];
    const roundTrips = [];
    const elapsed = [];
    let failures = 0;
    for (let i = 0; i < 105; i += 1) {
      const decision = await decideOnce(ctx, i + 1, { ...observation, tick: i });
      if (!decision || !decision.ok) {
        failures += 1;
        continue;
      }
      if (i < 5) warmup.push(decision.roundTripMs);
      else {
        roundTrips.push(decision.roundTripMs);
        elapsed.push(decision.elapsedMs);
      }
    }
    const [resolution] = reportsOf(ctx);
    const stats = summarize(roundTrips);
    const data = {
      boot,
      observationMap: `${observation.width}x${observation.height}`,
      iterations: roundTrips.length,
      failures,
      roundTripMs: stats,
      warmupRoundTripMs: warmup.map((v) => round(v, 3)),
      workerElapsedMs: summarize(elapsed),
      workerTimerResolution: resolution || null,
      pageTimerResolutionMs: round(timerResolution(() => performance.now(), 20), 4),
      hiddenDuringRun,
    };
    const pass = roundTrips.length === 100 && stats.p95 < 5;
    return {
      verdict: pass ? 'PASS' : 'FAIL',
      summary: `decide round trip over ${roundTrips.length} iterations (31x31 observation): p50 ${stats.p50} ms, p95 ${stats.p95} ms ` +
        `(limit 5), max ${stats.max} ms. INFO worker performance.now() smallest step: ` +
        `${resolution ? resolution.smallestNonZeroDeltaMs : 'unknown'} ms.`,
      data,
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------
async function currentCsp() {
  try {
    const response = await fetch(location.href, { cache: 'no-store' });
    return response.headers.get('content-security-policy');
  } catch {
    return null;
  }
}

/** A 31×31 observation in the §A.3 field order: the largest map, so the round trip is a worst case. */
function sampleObservation(tick, size = 31) {
  const map = [];
  for (let y = 0; y < size; y += 1) {
    const row = [];
    for (let x = 0; x < size; x += 1) {
      const border = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      const pillar = x % 4 === 0 && y % 4 === 0;
      row.push(border || pillar ? 'WALL' : (x + y) % 9 === 0 ? 'POWER' : 'FOOD');
    }
    map.push(row);
  }
  return {
    apiVersion: '1.0.0',
    role: 'runner',
    tick,
    maxTicks: 3000,
    width: size,
    height: size,
    map,
    self: { x: 1, y: 1 },
    runner: { x: 1, y: 1 },
    viruses: [{ x: size - 2, y: size - 2, vulnerable: false }],
    spawns: { runner: { x: 1, y: 1 }, viruses: [{ x: size - 2, y: size - 2 }] },
    availableMoves: ['DOWN', 'RIGHT'],
    score: 0,
    remainingLives: 3,
    foodRemaining: 700,
    power: { enabled: false, vulnerableTicksRemaining: 0 },
    limits: { decisionTimeoutMs: 50, initTimeoutMs: 2000 },
    lastAction: null,
  };
}

function summarize(values) {
  if (values.length === 0) return { count: 0, p50: null, p95: null, max: null, mean: null };
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  return { count: values.length, p50: round(pick(50), 3), p95: round(pick(95), 3), max: round(sorted[sorted.length - 1], 3), mean: round(mean, 3) };
}

function round(value, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(value)) return value === undefined ? null : value;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describeError(error) {
  if (error === null || typeof error !== 'object') return { name: typeof error, message: String(error) };
  return { name: String(error.name), message: String(error.message) };
}
