// Cases: first load (QA-BOOT-01), loading algorithms (QA-LOAD-01), Players and Game Status (QA-PLAYERS-01).
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { sleep } from "../lib/cdp.mjs";
import { chooseFile } from "../lib/app.mjs";

async function M01(ctx) {
  const { p, app } = await ctx.fresh();
  const conn = ctx.conn;
  // 1
  const s1 = await app.status();
  const boot = await p.ev(`document.getElementById('boot-notice') === null`);
  const g = await app.mazeGeom();
  const work = await p.ev(`document.querySelector('#panel-map-tools .panel-body').innerText.split('\\n')[0]`);
  const pl = await app.players();
  const pellets = (JSON.parse(readFileSync(ctx.repoFile('maps/default.json'), 'utf8')).rows.join('').match(/o/g) || []).length;
  const seed = Number(s1.seed);
  ctx.ok('1', boot && g.cols === 21 && g.rows === 21 && /Pinwheel/.test(work) && pl.Status?.[0] === 'Random (default)' && pl.Status?.[1] === 'Random (default)'
    && s1.state === 'Ready' && Number.isInteger(seed) && seed >= 0 && seed <= 4294967295,
    `boot notice removed; maze ${g.cols}×${g.rows}; "${work}"; bundled file has ${pellets} pellets; both "Random (default)"; Ready; seed ${s1.seed}`);
  await ctx.shot(p, "first-load");
  // 2
  const val = await p.ev(`document.querySelector('#panel-map-tools').innerText.match(/VALIDATION\\s*\\n+([^\\n]+)/i)?.[1]`);
  const start = await app.btnInfo('Start', '#panel-gm-controls');
  ctx.ok('2', /No problems/.test(val ?? '') && !start.disabled, `validation "${val}", Start enabled=${!start.disabled}`);
  // 3
  await app.btn('Start', '#panel-gm-controls');
  await app.waitState('Running');
  const t0 = await app.tick(); await sleep(2000); const t1 = await app.tick();
  ctx.ok('3', (await app.status()).state === 'Running' && t1 - t0 >= 14 && t1 - t0 <= 18, `${t1 - t0} ticks in 2.0 s (expect ≈16)`);
  // 4
  const errsBefore = conn.events.filter((e) => e.kind === 'exception').length;
  await sleep(20000);
  const pl4 = await app.players();
  const header = await p.ev(`[...document.querySelectorAll('#panel-players button.disclosure')].map(b => b.textContent.trim())`);
  const errsAfter = conn.events.filter((e) => e.kind === 'exception').length;
  ctx.ok('4', pl4.Status[0] === 'Random (default)' && pl4.Status[1] === 'Random (default)' && header.some((h) => /Random moves/.test(h)) && !header.some((h) => /^Fallbacks/.test(h)) && errsAfter === errsBefore,
    `statuses ${pl4.Status.join(' / ')}; disclosure "${header.join(', ')}"; uncaught exceptions during 20 s: ${errsAfter - errsBefore}`);
  // 5
  await (await app.btnInfo('View settings', '#panel-gm-controls') ? app.btn('View settings', '#panel-gm-controls') : app.btn('Settings', '#panel-gm-controls'));
  const ro = await p.ev(`(() => { const i = document.querySelector('#setting-maxTicks'); return { val: i.value, ro: i.readOnly || i.disabled, unl: document.querySelector('#setting-maxTicks-unlimited').checked,
    note: document.querySelector('dialog[open]').innerText.match(/Settings can be changed[^\\n]*/)?.[0] ?? null }; })()`);
  await app.btn('Close', 'dialog[open]');
  ctx.ok('5', ro.ro && ro.val === '3000' && !ro.unl, `read-only=${ro.ro}, Maximum ticks ${ro.val}; note "${ro.note}"`);
  // 6
  await app.speed('4');
  const ended = await app.waitState('Ended', 120000);
  const s6 = await app.status();
  const rows = await app.logAll();
  const endRow = rows.filter((r) => /end|Game over|Ended/i.test(r.text ?? '')).map((r) => `${r.cat}: ${r.text}`);
  ctx.ok('6', ended && /runner_out_of_lives|all_food_collected|time_limit|out of lives|food|time limit/i.test(`${s6.state} ${s6.detail}`) && endRow.length > 0,
    `Game Status "${s6.state} ${s6.detail ?? ''}" at tick ${s6.tick}; log end row(s): ${endRow.join(' | ')}`);
  await ctx.shot(p, "ended");
  // 7
  await p.send('Page.reload');
  await sleep(2500);
  const s7 = await app.status(); const pl7 = await app.players();
  ctx.ok('7', s7.seed !== s1.seed && s7.state === 'Ready' && pl7.Status[0] === 'Random (default)' && pl7.Status[1] === 'Random (default)', `seed ${s1.seed} → ${s7.seed}; ${s7.state}`);
  // 8 bfcache: start a game, navigate away in the same tab, press Back.
  await app.btn('Start', '#panel-gm-controls'); await app.waitTick(5);
  let notUsed = null;
  const h = (m) => { if (m.method === 'Page.backForwardCacheNotUsed' && m.sessionId === p.sessionId) notUsed = m.params; };
  conn.handlers.push(h);
  await p.goto('data:text/html,<p>elsewhere</p>', 800);
  const hist = await p.send('Page.getNavigationHistory');
  await p.send('Page.navigateToHistoryEntry', { entryId: hist.entries[hist.currentIndex - 1].id });
  await sleep(2500);
  conn.handlers.splice(conn.handlers.indexOf(h), 1);
  const nav = await p.ev(`performance.getEntriesByType('navigation')[0]?.type`);
  const s8 = await app.status();
  let worked;
  if (s8.state === 'Ready') {
    worked = 'reloaded fresh in Ready';
  } else {
    const tA = await app.tick(); await sleep(600); const tB = await app.tick();
    await app.btn(s8.toggle === 'Resume' ? 'Resume' : 'Pause', '#panel-gm-controls'); await sleep(400);
    const after = await app.status();
    worked = `restored (${s8.state}); ticks ${tA}→${tB}; after toggle: ${after.state}`;
    worked = (tB > tA || s8.state === 'Paused') && after.state !== s8.state ? `${worked} → controls work` : `${worked} → CONTROLS DEAD`;
  }
  ctx.ok('8', !/DEAD/.test(worked), `${worked}; bfcache ${notUsed ? `not used (${notUsed.notRestoredExplanations?.map((x) => x.reason).join(',')})` : 'used'}; nav type ${nav}`);
  await p.close();
}

async function M02(ctx) {
  const { p, app } = await ctx.fresh();
  // 1 examples via the pickers (keyboard on the focused <select>)
  const v1 = await app.pickSelect('#panel-players select.picker-select', 'example:runner-nearest-food', 0);
  let sawLoading = false; let startReason = null;
  for (let i = 0; i < 40; i++) {
    const pl = await app.players(); const st = await app.btnInfo('Start', '#panel-gm-controls');
    if (pl.Status?.[0] === 'Loading') { sawLoading = true; if (st.disabled) startReason = st.reason; }
    if (pl.Status?.[0] === 'OK') break; await sleep(25);
  }
  const v2 = await app.pickSelect('#panel-players select.picker-select', 'example:virus-shortest-path', 1);
  await sleep(1500);
  const pl1 = await app.players();
  ctx.ok('1', v1 === 'example:runner-nearest-food' && v2 === 'example:virus-shortest-path' && pl1.Status[0] === 'OK' && pl1.Status[1] === 'OK' && /Nearest-food/.test(pl1.Algorithm[0]),
    `selected via keyboard on the focused select; statuses ${pl1.Status.join(' / ')}; algorithms "${pl1.Algorithm.join('" / "')}"; Loading seen=${sawLoading}, Start reason while loading="${startReason}"`);
  if (!sawLoading) ctx.add('1a', 'not observed', 'the Loading phase was shorter than the 25 ms poll; Start-gating reason not caught');
  // 2 Load .js… with examples/runner.js
  await app.pickSelect('#panel-players select.picker-select', 'file', 0);
  const opened = await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.repoFile("examples/runner.js"));
  await sleep(1500);
  const pl2 = await app.players();
  let rows = await app.logAll();
  const loaded1 = rows.filter((r) => r.cat === 'Runner' && /loaded/i.test(r.text)).length;
  ctx.ok('2', !!opened && pl2.Status[0] === 'OK' && /runner\.js/.test(pl2.Algorithm[0]) && /KB/.test(pl2.Source[0]) && /loaded in [\d.]+ ms/.test(pl2.Source[0]) && loaded1 >= 1,
    `chooser intercepted=${!!opened}; ${pl2.Status[0]}; algorithm "${pl2.Algorithm[0]}"; Source "${pl2.Source[0]}"; Runner loaded rows=${loaded1}`);
  // 3 same file again
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.repoFile("examples/runner.js"));
  await sleep(1500);
  rows = await app.logAll();
  const loaded2 = rows.filter((r) => r.cat === 'Runner' && /loaded/i.test(r.text)).length;
  ctx.ok('3', loaded2 === loaded1 + 1, `Runner "loaded" rows ${loaded1} → ${loaded2}`);
  // 4 virus.js into the Runner slot
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.repoFile("examples/virus.js"));
  await sleep(1500);
  const pl4 = await app.players(); const st4 = await app.btnInfo('Start', '#panel-gm-controls');
  ctx.ok('4', pl4._messages.some((m) => /virus|other role/i.test(m)) && !st4.disabled, `messages ${JSON.stringify(pl4._messages)}; Start enabled=${!st4.disabled}`);
  // 5 syntax error
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture("syntax-error.js"));
  await sleep(1500);
  const pl5 = await app.players();
  ctx.ok('5', pl5.Status[0] === 'Error' && pl5._messages.some((m) => /Syntax error on line 4/.test(m)), `${pl5.Status[0]}; ${JSON.stringify(pl5._messages)}`);
  // 6 import / export
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture("import-statement.js"));
  await sleep(1500);
  const pl6a = await app.players();
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture("export-statement.js"));
  await sleep(1500);
  const pl6b = await app.players();
  ctx.ok('6', pl6a.Status[0] === 'Error' && pl6a._messages.some((m) => /line 1/.test(m) && /ES modules are not supported/.test(m))
    && pl6b.Status[0] === 'Error' && pl6b._messages.some((m) => /ES modules are not supported/.test(m)),
    `import: ${JSON.stringify(pl6a._messages)}; export: ${JSON.stringify(pl6b._messages)}`);
  // 7 big.js (> 256 KB)
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.files.bigJs);
  let sawLoad7 = false;
  for (let i = 0; i < 10; i++) { const s = (await app.players()).Status[0]; if (s === 'Loading') sawLoad7 = true; await sleep(30); }
  await sleep(500);
  const pl7 = await app.players(); const lines7 = await app.statusLines();
  const msg7 = [...pl7._messages, ...pl7._status, ...lines7.map((l) => l.text)].find((m) => /256|too large|KB|size/i.test(m));
  const visible7 = lines7.find((l) => l.text === msg7);
  ctx.ok('7', !!msg7 && !sawLoad7, `message "${msg7}"${visible7 ? ` at y=${visible7.top}–${visible7.bottom}` : ''}; Loading seen=${sawLoad7}`);
  await ctx.shot(p, "big-js-rejected");
  // 8 cancel the picker
  const before8 = JSON.stringify(await app.players());
  const opened8 = await chooseFile(app, 'Load .js file for the Runner', '#panel-players', null);
  await sleep(500);
  ctx.ok('8', !!opened8 && JSON.stringify(await app.players()) === before8, 'chooser opened and dismissed without a file (simulated Cancel): Players unchanged');
  // 9 back to Random
  await app.pickSelect('#panel-players select.picker-select', 'random', 0);
  await app.pickSelect('#panel-players select.picker-select', 'random', 1);
  await sleep(300);
  const pl9 = await app.players();
  ctx.ok('9', pl9.Status[0] === 'Random (default)' && pl9.Status[1] === 'Random (default)', pl9.Status.join(' / '));
  // 10 download the examples from the help line, then load the downloaded runner.js back
  const dl = path.join(ctx.cfg.out, 'downloads', `${ctx.browser}-${ctx.vp}-examples`);
  rmSync(dl, { recursive: true, force: true }); mkdirSync(dl, { recursive: true });
  await p.conn.sendRaw('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, eventsEnabled: true });
  const help10 = await p.ev(`document.querySelector('#panel-players .pickers-help')?.textContent ?? ''`);
  for (const file of ['runner.js', 'virus.js']) {
    await p.click('#panel-players .pickers-help button', file);
    for (let i = 0; i < 40 && !existsSync(path.join(dl, file)); i++) await sleep(100);
  }
  // The downloads are the random-move starters, saved as runner.js and virus.js.
  const same = (file) => existsSync(path.join(dl, file)) && readFileSync(path.join(dl, file), 'utf8') === readFileSync(ctx.repoFile(`examples/starter-${file}`), 'utf8');
  const lines10 = (await app.statusLines()).map((l) => l.text);
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', path.join(dl, 'runner.js'));
  await sleep(1500);
  const pl10 = await app.players();
  ctx.ok('10', /JavaScript file/.test(help10) && /Algorithm API docs/.test(help10) && same('runner.js') && same('virus.js') && lines10.some((t) => /Downloaded virus\.js/.test(t)) && pl10.Status[0] === 'OK',
    `help "${help10.replace(/\s+/g, ' ').slice(0, 160)}"; runner.js identical=${same('runner.js')}, virus.js identical=${same('virus.js')}; message "${lines10.find((t) => /Downloaded/.test(t))}"; loaded back: ${pl10.Status[0]}`);
  await p.close();
}

async function M03(ctx) {
  const { p, app } = await ctx.fresh();
  await app.pickSelect('#panel-players select.picker-select', 'example:runner-nearest-food', 0);
  await app.pickSelect('#panel-players select.picker-select', 'example:virus-shortest-path', 1);
  await sleep(1500);
  await app.btn('Start', '#panel-gm-controls');
  await app.waitTick(20);
  await app.btn('Fallbacks', '#panel-players').catch(() => null); // expand the breakdown if the header is "Fallbacks"
  const pl = await app.players();
  const want = ['Algorithm', 'Status', 'Source', 'Decisions', 'Avg decision', 'Max decision', 'Invalid moves', 'Timeouts', 'Terminations', 'GM manual moves', 'Captures'];
  const missing = want.filter((k) => !pl[k]);
  const oneDp = /^\d+\.\d ms$/.test(pl['Avg decision']?.[0] ?? '') || /^\d+\.\d/.test(pl['Avg decision']?.[0] ?? '');
  ctx.ok('2', missing.length === 0 && oneDp && pl.Captures[0] === '—', `rows present (missing: ${missing.join(', ') || 'none'}); avg "${pl['Avg decision']}", max "${pl['Max decision']}"; captures ${pl.Captures.join(' / ')}; fallbacks disclosure present=${await p.ev(`!!document.querySelector('#panel-players button.disclosure')`)}`);
  const st = await app.status();
  ctx.ok('3', ['state', 'tick', 'score', 'lives', 'food', 'speed', 'seed', 'power'].every((k) => st[k]), JSON.stringify(st));
  // 4 freshness: sample status tick vs Players decisions every 50 ms for 3 s
  let maxLag = 0; let changes = 0; let prev = null;
  for (let i = 0; i < 60; i++) {
    const v = await p.ev(`[document.querySelector('#panel-game-status .status-tick').textContent, [...document.querySelectorAll('#panel-players tbody tr')].find(tr => tr.querySelector('th')?.textContent.trim() === 'Decisions')?.querySelector('td')?.textContent]`);
    const tick = Number(v[0].split('/')[0].replace(/\D/g, '')); const dec = Number(v[1]);
    maxLag = Math.max(maxLag, tick - dec); if (prev !== null && v[1] !== prev) changes += 1; prev = v[1];
    await sleep(50);
  }
  ctx.ok('4', maxLag <= 3 && changes >= 8 && changes <= 16, `max lag tick−decisions ${maxLag} ticks (≈${maxLag * 125} ms at 1×); Decisions text changed ${changes}× in 3 s (expect ≈12 at 4 Hz)`);
  // 5 focus stays on Pause while metrics update
  let found = false;
  for (let i = 0; i < 80 && !found; i++) {
    await p.key('Tab');
    found = await p.ev(`document.activeElement?.querySelector?.('.btn-label')?.textContent.trim() === 'Pause'`);
  }
  await sleep(10000);
  const still = await p.ev(`document.activeElement?.querySelector?.('.btn-label')?.textContent.trim() === 'Pause' && document.activeElement.matches(':focus-visible')`);
  ctx.ok('5', found && still, `reached Pause by Tab=${found}; still focused (focus-visible) after 10 s=${still}`);
  // 6 Restart resets metrics
  await app.btn('Restart', '#panel-gm-controls');
  const dlg = await app.openDialog();
  await app.confirm();
  await sleep(200);
  const pl6 = await app.players();
  ctx.ok('6', !!dlg && Number(pl6.Decisions[0]) <= 3 && (await app.tick()) <= 3, `confirm dialog "${dlg?.title}"; decisions after restart ${pl6.Decisions.join(' / ')}; tick ${await app.tick()}`);
  await p.close();
}

export const cases = [
  { id: "QA-BOOT-01", legacy: "M-01", title: "First load, a game with no student code, back/forward cache", run: M01 },
  { id: "QA-LOAD-01", legacy: "M-02", title: "Loading algorithms (examples, files, errors, size cap, picker)", run: M02 },
  { id: "QA-PLAYERS-01", legacy: "M-03", title: "Players table and Game Status", run: M03 },
];
