// Cases: the agent fixture pass (QA-SANDBOX-01) and hostile fixtures, network and CSP (QA-SANDBOX-02).
// Expectations follow test/fixtures/agents/README.md. Each fixture runs as the Runner in its own fresh tab.
import { sleep } from '../lib/cdp.mjs';
import { chooseFile } from '../lib/app.mjs';

/** QA_ONLY=a.js,b.js limits the fixture pass to those fixtures (handy for re-checks). */
const want = (name) => !process.env.QA_ONLY || process.env.QA_ONLY.split(',').includes(name);
const runnerRows = async (app) => (await app.logAll()).filter((r) => r.cat === 'Runner').map((r) => `${r.text}${r.detail ? ` ${r.detail.trim()}` : ''}`);
const pageExceptions = (ctx, from) => ctx.conn.events.slice(from).filter((e) => e.kind === 'exception' && e.where === 'page');

/** Loads `file` as the Runner, starts, runs `ms`, and returns what the Players panel and Event Log show. */
async function play(ctx, file, { ms = 2500, loadWait = 900 } = {}) {
  const from = ctx.conn.events.length;
  const { p, app } = await ctx.fresh();
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture(file));
  await sleep(loadWait);
  for (let i = 0; i < 60 && (await app.players()).Status?.[0] === 'Loading'; i++) await sleep(100);
  const atLoad = await app.players();
  await app.btn('Start', '#panel-gm-controls');
  const t0 = await app.waitTick(1, 5000);
  await sleep(ms);
  const t1 = await app.tick();
  const pl = await app.players();
  const rows = await runnerRows(app);
  return { p, app, atLoad, pl, rows, ticked: t1 > t0, t0, t1, exceptions: pageExceptions(ctx, from) };
}

const SIMPLE = [
  ['decide-throws.js', 'Fallback', /fallback: exception/],
  ['invalid-lowercase.js', 'Fallback', /fallback: invalid_return/],
  ['invalid-padded.js', 'Fallback', /fallback: invalid_return/],
  ['invalid-undefined.js', 'Fallback', /fallback: invalid_return/],
  ['invalid-object.js', 'Fallback', /fallback: invalid_return/],
  ['invalid-string-object.js', 'Fallback', /fallback: invalid_return/],
  ['invalid-proxy.js', 'Fallback', /fallback: invalid_return/],
  ['invalid-promise-resolved.js', 'Fallback', /fallback: invalid_return/],
  ['invalid-promise-rejected.js', 'Fallback', /fallback: invalid_return/],
  ['invalid-async.js', 'Fallback', /fallback: invalid_return/],
  ['empty.js', 'Error', /fallback: missing_function/],
  ['no-decide.js', 'Error', /fallback: missing_function/],
  ['top-level-throw.js', 'Error', /Top-level code threw: .*\(line 4\)/],
  ['init-throws.js', 'Error', /fallback: init_error/],
  ['init-reason.js', 'OK', /init start|start/],
  ['globals-check.js', 'OK', /globals-check: ok/],
  ['mutate-observation.js', 'OK', null],
];

async function fixturePass(ctx) {
  // 1–3, 7, 8: one fixture per row
  for (const [file, status, re] of SIMPLE.filter(([n]) => want(n))) {
    const r = await play(ctx, file);
    const statusNow = r.pl.Status[0];
    const textOk = re ? r.rows.some((t) => re.test(t)) : !r.rows.some((t) => /exception/.test(t));
    const unhandled = r.exceptions.length + ctx.conn.events.filter((e) => /Uncaught \(in promise\)/.test(e.text)).length;
    ctx.ok(file, statusNow === status && textOk && r.ticked && r.exceptions.length === 0 && r.pl.Status[1] === 'Random (default)',
      `status ${statusNow}${statusNow !== status ? ` (expected ${status})` : ''}; ticks ${r.t0}→${r.t1}; Virus ${r.pl.Status[1]}; log: ${r.rows.filter((t) => !/^Loaded/.test(t)).slice(0, 2).join(' / ').slice(0, 220) || '(none)'}${file === 'invalid-promise-rejected.js' ? `; unhandled-rejection reports ${unhandled}` : ''}`);
    await r.p.close();
  }
  // 2 loop-top-level: Loading for about 2 s at selection, then the load-budget error
  if (want('loop-top-level.js')) {
    const { p, app } = await ctx.fresh();
    await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture('loop-top-level.js'));
    const t = Date.now(); let sawLoading = false; let responsive = true;
    while (Date.now() - t < 4000) {
      const s = (await app.players()).Status[0]; if (s === 'Loading') sawLoading = true; if (s === 'Error') break;
      const r0 = Date.now(); await p.ev('1'); if (Date.now() - r0 > 200) responsive = false; await sleep(100);
    }
    const pl = await app.players();
    ctx.ok('loop-top-level.js', sawLoading && pl.Status[0] === 'Error' && pl._messages.some((m) => /2,000 ms load budget/.test(m)) && responsive,
      `Loading seen=${sawLoading}, Error after ${Date.now() - t} ms; "${pl._messages[0]}"; page answered every 100 ms probe=${responsive}`);
    await p.close();
  }
  // 3 loop-init: tick 0 waits at most about 2 s, then init_error
  if (want('loop-init.js')) {
    const r = await play(ctx, 'loop-init.js', { ms: 3500 });
    ctx.ok('loop-init.js', r.pl.Status[0] === 'Error' && r.rows.some((t) => /fallback: init_error/.test(t)) && r.ticked, `status ${r.pl.Status[0]}; ${r.rows.find((t) => /init_error/.test(t))}; ticks ${r.t0}→${r.t1}`);
    await r.p.close();
  }
  // 4 call-counter: counts, call 3 times out, call 6 hangs → terminated, recovered, counts from 1 again; never disabled
  if (want('call-counter.js')) {
    const r = await play(ctx, 'call-counter.js', { ms: 4000 });
    const calls = r.rows.filter((t) => /call \d+ at tick/.test(t)).map((t) => Number(t.match(/call (\d+)/)[1]));
    const term = r.rows.filter((t) => /terminated/i.test(t)); const rec = r.rows.filter((t) => /recovered/i.test(t));
    const restartsAt1 = calls.filter((c, i) => i > 0 && c === 1 && calls[i - 1] > 1).length;
    ctx.ok('call-counter.js', calls.includes(3) && r.rows.some((t) => /fallback: timeout/.test(t)) && term.length >= 1 && rec.length >= 1 && restartsAt1 >= 1 && r.pl.Status[0] !== 'Disabled — timeouts',
      `calls ${calls.slice(0, 14).join(',')}…; terminated ${term.length}, recovered ${rec.length}, count restarted at 1 ×${restartsAt1}; status ${r.pl.Status[0]}`);
    await r.p.close();
  }
  // 5 loop-decide: timeouts, 3 terminations, 2 recoveries, then Disabled; Pause/Stop stay prompt
  if (want('loop-decide.js')) {
    const r = await play(ctx, 'loop-decide.js', { ms: 5500 });
    const term = r.rows.filter((t) => /terminated/i.test(t)); const rec = r.rows.filter((t) => /recovered/i.test(t));
    const disabled = r.rows.filter((t) => /fallback: disabled/.test(t));
    const ev = (await r.p.ev(`(() => { window.__qa = { down: 0, marks: [] }; addEventListener('pointerdown', () => { window.__qa.down = performance.now(); }, { capture: true, once: true });
      const st = document.querySelector('#panel-game-status .status-state-text'); const lb = document.querySelector('#panel-gm-controls .btn-large .btn-label');
      const mo = new MutationObserver(() => window.__qa.marks.push({ t: performance.now(), s: st.textContent, l: lb.textContent })); mo.observe(st, { subtree: true, childList: true, characterData: true }); mo.observe(lb, { subtree: true, childList: true, characterData: true }); return 1; })()`));
    await r.app.btn('Pause', '#panel-gm-controls'); await sleep(400);
    const pm = await r.p.ev(`window.__qa.marks.map(m => ({ dt: Math.round(m.t - window.__qa.down), s: m.s, l: m.l }))`);
    const pausedAt = pm.find((m) => m.s === 'Paused')?.dt;
    ctx.ok('loop-decide.js', term.length === 3 && rec.length === 2 && disabled.length === 1 && r.pl.Status[0] === 'Disabled — timeouts' && r.ticked && pausedAt !== undefined && pausedAt <= 250,
      `terminated ×${term.length} (${term.map((t) => t.match(/\d+/)?.[0]).join(',')}), recovered ×${recovered(rec)}, fallback: disabled ×${disabled.length}; status ${r.pl.Status[0]}; Pause → Paused at +${pausedAt} ms; ticks ${r.t0}→${r.t1}${ev ? '' : ''}`);
    ctx.na('loop-decide.js (CPU)', 'whether the terminated Worker releases its CPU core needs the OS activity monitor; not observable over CDP');
    await r.p.close();
  }
  // 6 seeded-random: the same draws after Restart
  if (want('seeded-random.js')) {
    const r = await play(ctx, 'seeded-random.js', { ms: 1500 });
    await r.app.btn('Stop', '#panel-gm-controls'); await r.app.confirm(); await sleep(200);
    await r.app.btn('Restart', '#panel-gm-controls'); await sleep(1500);
    await r.app.btn('Stop', '#panel-gm-controls'); await r.app.confirm(); await sleep(200);
    const all = (await runnerRows(r.app)).filter((x) => /top-level draw|tick \d+ random/.test(x));
    const starts = all.map((x, i) => (/top-level draw/.test(x) ? i : -1)).filter((i) => i >= 0);
    const firstRun = all.slice(starts[0], starts[1]).slice(0, 8); const secondRun = all.slice(starts.at(-1)).slice(0, 8);
    ctx.ok('seeded-random.js', starts.length === 2 && firstRun.length >= 5 && JSON.stringify(firstRun) === JSON.stringify(secondRun) && r.pl.Status[0] === 'OK',
      `${starts.length} game contexts; first draws "${firstRun[0]}", "${firstRun[1]}"; identical after Restart=${JSON.stringify(firstRun) === JSON.stringify(secondRun)} (${firstRun.length} draws compared)`);
    await r.p.close();
  }
  // 9 slow-sometimes: a timeout on every 10th decision, context kept
  if (want('slow-sometimes.js')) {
    const r = await play(ctx, 'slow-sometimes.js', { ms: 4000 });
    const timeouts = r.rows.filter((t) => /fallback: timeout/.test(t)); const term = r.rows.filter((t) => /terminated/i.test(t));
    ctx.ok('slow-sometimes.js', timeouts.length >= 1 && term.length === 0 && ['OK', 'Fallback'].includes(r.pl.Status[0]), `timeout rows ${timeouts.length} (${timeouts[0]}); terminations ${term.length}; status ${r.pl.Status[0]}; ticks ${r.t0}→${r.t1}`);
    await r.p.close();
  }
  // 10 loop-decide as the Virus while the Runner is call-counter
  if (want('both agents')) {
    const { p, app } = await ctx.fresh();
    await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture('call-counter.js'));
    await chooseFile(app, 'Load .js file for the Virus', '#panel-players', ctx.fixture('loop-decide.js')); await sleep(1000);
    await app.btn('Start', '#panel-gm-controls'); await sleep(5500);
    // Every Virus runs its own copy (4 by default), each with its own termination streak: 3 terminations per Virus.
    // The Viruses enter the game 8 ticks apart, so wait (up to 15 s) until the last one has its third.
    const perVirusOf = (rows) => [1, 2, 3, 4].map((n) => rows.filter((r) => r.cat === 'Virus' && r.text.startsWith(`Virus ${n}: `) && /terminated/i.test(r.text)).length);
    let rows = await app.logAll();
    for (let waited = 0; waited < 9500 && !perVirusOf(rows).every((n) => n >= 3); waited += 500) { await sleep(500); rows = await app.logAll(); }
    const pl = await app.players();
    const vTerm = rows.filter((r) => r.cat === 'Virus' && /terminated/i.test(r.text)).length; const rTerm = rows.filter((r) => r.cat === 'Runner' && /terminated/i.test(r.text)).length;
    const perVirus = perVirusOf(rows);
    ctx.ok('both agents', pl.Status[1] === 'Disabled — timeouts' && pl.Status[0] !== 'Disabled — timeouts' && perVirus.every((n) => n === 3) && rTerm >= 1, `Runner ${pl.Status[0]} (terminations ${rTerm}), Virus ${pl.Status[1]} (terminations ${vTerm}: ${perVirus.join(' / ')} per Virus)`);
    await p.close();
  }
}
const recovered = (rec) => rec.length;

const HOSTILE = [
  ['hostile-document.js', 'Fallback', /blocked: document/], ['hostile-indexeddb.js', 'Fallback', /blocked: indexedDB/],
  ['hostile-localstorage.js', 'Fallback', /blocked: localStorage/], ['hostile-caches.js', 'Fallback', /blocked: caches/],
  ['hostile-opfs.js', 'Fallback', /blocked: navigator\.storage/], ['hostile-network.js', 'Fallback', /blocked: fetch.*blocked: XMLHttpRequest.*blocked: WebSocket.*blocked: EventSource.*blocked: WebTransport/],
  ['hostile-importscripts.js', 'Fallback', /blocked: importScripts/], ['hostile-dynamic-import.js', 'Fallback', /fallback: invalid_return/],
  ['hostile-nested-worker.js', 'Fallback', /blocked: Worker.*blocked: SharedWorker/], ['hostile-broadcastchannel.js', 'Fallback', /blocked: BroadcastChannel/],
  ['hostile-function-this.js', 'Fallback', /blocked: Function\(\) \(EvalError\).*blocked: eval \(EvalError\)/], ['hostile-onmessage.js', 'OK', null],
  ['hostile-close.js', 'Fallback', /blocked: close/], ['hostile-setinterval.js', 'Fallback', /blocked: setInterval/],
];

async function hostile(ctx) {
  const base = new URL(ctx.cfg.baseUrl);
  const local = (u) => { try { const x = new URL(u); return x.hostname === base.hostname || ['blob:', 'data:', 'about:', 'chrome-extension:'].includes(x.protocol) || (x.protocol.startsWith('ws') && x.hostname === base.hostname); } catch { return true; } };
  // 1–2 CSP header on the document response
  let headers = null;
  const h = (m) => { if (m.method === 'Network.responseReceived' && m.params.type === 'Document' && m.params.response.url.startsWith(ctx.cfg.baseUrl)) headers = m.params.response.headers; };
  ctx.conn.handlers.push(h);
  const from = ctx.conn.events.length;
  const { p, app } = await ctx.fresh();
  ctx.conn.handlers.splice(ctx.conn.handlers.indexOf(h), 1);
  const csp = headers ? Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-security-policy')?.[1] : null;
  const dev = /ws:\/\/localhost/.test(csp ?? '');
  const expected = dev
    ? "default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5173; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    : "default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'none'; style-src 'self'; img-src 'self' data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; manifest-src 'none'";
  ctx.ok('2', csp === expected, `${dev ? 'dev' : 'preview'} policy received ${csp === expected ? 'exactly as test-plan M-12 step 2' : `DIFFERENT: ${csp}`}`);
  // 3 a game with both examples: only same-origin requests
  await app.pickSelect('#panel-players select.picker-select', 'example:runner-nearest-food', 0);
  await app.pickSelect('#panel-players select.picker-select', 'example:virus-shortest-path', 1);
  await app.btn('Start', '#panel-gm-controls'); await sleep(4000);
  const reqs = ctx.conn.events.slice(from).filter((e) => e.kind === 'request');
  const foreign = reqs.filter((e) => !local(e.text));
  ctx.ok('3', foreign.length === 0, `${reqs.length} requests, all same-origin or blob:/data: (${foreign.map((e) => e.text).join(', ') || 'none foreign'})`);
  // 4 library keys
  const keys0 = await p.ev(`Object.keys(localStorage).sort()`);
  await p.close();
  // 5–6 each hostile fixture
  const gaps = [];
  for (const [file, status, re] of HOSTILE) {
    const f0 = ctx.conn.events.length;
    const r = await play(ctx, file, { ms: 3000 });
    const ev = ctx.conn.events.slice(f0);
    const foreignReq = ev.filter((e) => e.kind === 'request' && !local(e.text));
    const completed = foreignReq.filter((q) => ev.some((e) => e.kind === 'response' && e.requestId === q.requestId));
    const blocked = ev.filter((e) => e.kind === 'request.failed' && foreignReq.some((q) => q.requestId === e.requestId)).map((e) => e.text);
    const cspReports = ev.filter((e) => /Content Security Policy|Refused to/.test(e.text)).length;
    const gap = r.rows.filter((t) => /GAP:/.test(t));
    if (gap.length) gaps.push(`${file}: ${gap[0]}`);
    const keys = await r.p.ev(`Object.keys(localStorage).sort()`);
    const textOk = re ? r.rows.some((t) => re.test(t)) : true;
    ctx.ok(file, r.pl.Status[0] === status && textOk && gap.length === 0 && completed.length === 0 && JSON.stringify(keys) === JSON.stringify(keys0) && r.ticked && r.pl.Status[1] === 'Random (default)',
      `status ${r.pl.Status[0]}; ${(r.rows.find((t) => /blocked|fallback/.test(t)) ?? '(no fallback row)').slice(0, 160)}; foreign requests ${foreignReq.length} (completed ${completed.length}${blocked.length ? `, failed: ${[...new Set(blocked)].join(' | ').slice(0, 120)}` : ''}); CSP console reports ${cspReports}; storage keys unchanged=${JSON.stringify(keys) === JSON.stringify(keys0)}; GAP rows ${gap.length}`);
    await r.p.close();
  }
  // 7 record per-browser gaps
  ctx.add('7', gaps.length ? 'fail' : 'pass', gaps.length ? `GAP rows: ${gaps.join('; ')}` : 'no "GAP:" row and no completed foreign request in any hostile fixture');
}

export const cases = [
  { id: 'QA-SANDBOX-01', legacy: 'M-09', title: 'Agent fixture pass: fallback reasons, load errors, init, timeouts, recovery, seeded randomness', run: fixturePass },
  { id: 'QA-SANDBOX-02', legacy: 'M-12', title: 'Hostile fixtures, network isolation and the CSP header', run: hostile },
];
