// Cases: map library, import and export (QA-MAP-02) and settings and seed (QA-SETTINGS-01).
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { sleep } from '../lib/cdp.mjs';
import { chooseFile } from '../lib/app.mjs';

const libOptions = (p) => p.ev(`[...document.querySelectorAll('#map-library-list option')].map(o => o.textContent.trim())`);
const preview = (p) => p.ev(`document.querySelector('#panel-map-preview .panel-body').innerText`);
const working = (p) => p.ev(`document.querySelector('#panel-map-tools .panel-body').innerText.split('\\n')[0]`);
const toolsMsg = async (app) => (await app.statusLines()).filter((l) => l.panel === 'panel-map-tools').map((l) => l.text).join(' | ');

async function nameDialog(app, name) {
  await app.fill('#map-name-input', name);
  await app.confirm();
  await sleep(250);
}

/** Reads a cell through the maze's grid cursor (shared idea with QA-MAP-01, kept local so each case file stands alone). */
async function cell(p, app, x, y) {
  const g = await app.mazeGeom();
  await p.key('Escape'); await p.clickAt(g.left + 1, g.top + 1); await sleep(60);
  for (let i = 0; i < g.cols; i++) await p.key('ArrowLeft');
  for (let i = 0; i < g.rows; i++) await p.key('ArrowUp');
  for (let i = 0; i < x; i++) await p.key('ArrowRight');
  for (let i = 0; i < y; i++) await p.key('ArrowDown');
  await sleep(60);
  const t = await p.ev(`[...document.querySelectorAll('#panel-maze [aria-live]')].map(e => e.textContent).join(' | ')`);
  return (t.match(/Column (\d+), row (\d+): ([^.|]+)/) || []).slice(1, 4).join(':');
}

async function library(ctx) {
  const { p, app } = await ctx.fresh();
  const dl = path.join(ctx.cfg.out, 'downloads', `${ctx.browser}-${ctx.vp}`);
  rmSync(dl, { recursive: true, force: true }); mkdirSync(dl, { recursive: true }); // a fresh folder, so the export is new
  await p.conn.sendRaw('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, eventsEnabled: true });
  // Start from an empty library so names are predictable.
  for (const opt of (await libOptions(p)).filter((o) => /^QA /.test(o))) {
    await app.pickSelect('#map-library-list', await p.ev(`[...document.querySelectorAll('#map-library-list option')].find(o => o.textContent.trim() === ${JSON.stringify(opt)}).value`));
    await app.btn('Delete', '#panel-map-preview'); await app.confirm();
  }
  // 1
  const pv = await preview(p); const del = await app.btnInfo('Delete', '#panel-map-preview');
  ctx.ok('1', /Pinwheel/.test(pv) && /21\s*[×x]\s*21/.test(pv) && /food/i.test(pv) && del.disabled && (await libOptions(p))[0].startsWith('Pinwheel'),
    `preview "${pv.replace(/\s+/g, ' ').slice(0, 160)}"; Delete disabled ("${del.reason}")`);
  await ctx.shot(p, 'library');
  // 2 edit, Save as "QA one", badge
  await app.btn('Food', '#panel-map-tools'); await app.clickCell(1, 10);
  await app.btn('Save as', '#panel-map-tools'); await sleep(200); await nameDialog(app, 'QA one');
  const w2a = await working(p);
  await app.clickCell(19, 10); const w2b = await working(p);
  ctx.ok('2', (await libOptions(p)).some((o) => /^QA one\b/.test(o)) && /Loaded/.test(w2a) && /Modified/.test(w2b), `library ${JSON.stringify(await libOptions(p))}; badge "${w2a}" → "${w2b}"`);
  // 3 Save as "QA one" again → replace dialog
  await app.btn('Save as', '#panel-map-tools'); await sleep(200); await app.fill('#map-name-input', 'QA one'); await app.confirm(); await sleep(250);
  const d3 = await app.openDialog(); if (d3) await app.confirm(); await sleep(200);
  ctx.ok('3', /Replace saved map/.test(d3?.title ?? '') && (await libOptions(p)).filter((o) => /^QA one\b(?! copy)/.test(o)).length === 1, `dialog "${d3?.title}"; one "QA one" entry`);
  // 4 Duplicate twice
  const val = async (label) => p.ev(`[...document.querySelectorAll('#map-library-list option')].find(o => o.textContent.trim().startsWith(${JSON.stringify(label)}))?.value`);
  await app.pickSelect('#map-library-list', await val('QA one')); await app.btn('Duplicate', '#panel-map-preview'); await sleep(200);
  await app.pickSelect('#map-library-list', await val('QA one')); await app.btn('Duplicate', '#panel-map-preview'); await sleep(200);
  const l4 = await libOptions(p);
  ctx.ok('4', l4.some((o) => o.startsWith('QA one copy')) && l4.some((o) => o.startsWith('QA one copy 2')), JSON.stringify(l4));
  // 5 Delete "QA one copy 2"
  await app.pickSelect('#map-library-list', await val('QA one copy 2')); await app.btn('Delete', '#panel-map-preview'); await sleep(150);
  const d5 = await app.openDialog(); await app.confirm(); await sleep(200);
  ctx.ok('5', /Delete this map/.test(d5?.title ?? '') && !(await libOptions(p)).some((o) => o.startsWith('QA one copy 2')), `dialog "${d5?.title}"; library ${JSON.stringify(await libOptions(p))}`);
  // 6 reload keeps the library
  await p.send('Page.reload'); await sleep(2500);
  const l6 = await libOptions(p);
  ctx.ok('6', l6.some((o) => /^QA one\b(?! copy)/.test(o)) && l6.some((o) => o.startsWith('QA one copy')), JSON.stringify(l6));
  // 7 authored map: start on "QA one", eat food, live Wall on Path (1,10)... use (10,1), Save as "QA authored"
  await app.pickSelect('#map-library-list', await val('QA one')); await app.btn('Load', '#panel-map-preview'); await sleep(250);
  if (/dialog-confirm/.test((await app.openDialog())?.cls ?? '')) await app.confirm();
  const food0 = (await preview(p)).match(/Food\s+([\d,]+)/)?.[1];
  await app.speed('4'); await app.btn('Start', '#panel-gm-controls'); await app.waitTick(40);
  const foodLeft = (await app.status()).food;
  await app.btn('Wall', '#panel-map-tools'); await app.btn('Draw', '#panel-map-tools'); await app.clickCell(10, 1); await sleep(300);
  await app.btn('Pause', '#panel-gm-controls'); await app.waitState('Paused');
  await app.btn('Save as', '#panel-map-tools'); await sleep(200); await nameDialog(app, 'QA authored');
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200);
  await app.pickSelect('#map-library-list', await val('QA authored')); await sleep(200);
  const pv7 = await preview(p);
  await app.btn('Load', '#panel-map-preview'); await sleep(250);
  if (/dialog-confirm/.test((await app.openDialog())?.cls ?? '')) await app.confirm();
  const wall = await cell(p, app, 10, 1);
  const food7 = pv7.match(/Food\s+([\d,]+)/)?.[1];
  ctx.ok('7', /Wall$/.test(wall) && food7 === food0, `"QA one" had ${food0} food; during play Food left ${foodLeft}; saved "QA authored" lists ${food7} food (eaten food restored); cell 10,1 = ${wall}`);
  // 8 Export → Import round trip
  const before = new Set((() => { try { return readdirSync(dl); } catch { return []; } })());
  await app.btn('Export', '#panel-map-tools'); await sleep(300);
  if (await app.openDialog()) await app.confirm();
  let file = null;
  for (let i = 0; i < 40 && !file; i++) { await sleep(100); try { file = readdirSync(dl).find((f) => !before.has(f) && f.endsWith('.json')); } catch { /* not yet */ } }
  const exported = file ? readFileSync(path.join(dl, file), 'utf8') : '';
  if (file) await chooseFile(app, 'Import', '#panel-map-tools', path.join(dl, file));
  await sleep(300); if (/dialog-confirm/.test((await app.openDialog())?.cls ?? '')) { await app.confirm(); await sleep(300); }
  const w8 = await toolsMsg(app); const wall8 = await cell(p, app, 10, 1); const st8 = (await app.status()).state;
  ctx.ok('8', !!file && /"formatVersion": 1/.test(exported) && /Imported|import/i.test(w8) && /Wall$/.test(wall8) && st8 === 'Ready',
    `downloaded ${file ?? 'nothing'} (${exported.length} bytes); after Import: "${w8}", ${st8}, cell 10,1 ${wall8}`);
  // 9 unsaved changes → dialog before Load
  await app.btn('Food', '#panel-map-tools'); await app.clickCell(19, 10);
  await app.btn('Load', '#panel-map-preview'); await sleep(250);
  const d9 = await app.openDialog(); if (d9) await app.btn('Cancel', 'dialog[open]');
  ctx.ok('9', /dialog-confirm/.test(d9?.cls ?? '') && /unsaved|discard|changes/i.test(d9?.text ?? ''), `dialog "${d9?.title}": ${d9?.text.replace(/\s+/g, ' ').slice(0, 120)}`);
  // 10 bad.json, big.json rejected whole; proto.json imports without pollution
  const res10 = [];
  for (const [label, f] of [['bad', ctx.files.badJson], ['big', ctx.files.bigJson]]) {
    const wBefore = await working(p);
    await chooseFile(app, 'Import', '#panel-map-tools', f); await sleep(300);
    if (/dialog-confirm/.test((await app.openDialog())?.cls ?? '')) { await app.confirm(); await sleep(300); }
    res10.push({ label, msg: await toolsMsg(app), unchanged: (await working(p)) === wBefore });
  }
  await chooseFile(app, 'Import', '#panel-map-tools', ctx.files.protoJson); await sleep(300);
  if (/dialog-confirm/.test((await app.openDialog())?.cls ?? '')) { await app.confirm(); await sleep(300); }
  const polluted = await p.ev(`({}).polluted`); const w10 = await working(p);
  ctx.ok('10', res10.every((r) => r.unchanged && r.msg.length > 0) && polluted === undefined && /Pinwheel|import/i.test(w10),
    `${res10.map((r) => `${r.label}.json: "${r.msg}" (map unchanged=${r.unchanged})`).join('; ')}; proto.json → "${w10}", ({}).polluted=${polluted}`);
  await ctx.shot(p, 'import-rejected');
  ctx.na('11', 'blocking site data needs a browser content setting (Chrome/Edge settings UI or a pre-seeded profile); not driven in this run, left to the owner');
  // Clean up the QA entries this case created.
  for (const opt of (await libOptions(p)).filter((o) => /^QA /.test(o))) {
    await app.pickSelect('#map-library-list', await p.ev(`[...document.querySelectorAll('#map-library-list option')].find(o => o.textContent.trim() === ${JSON.stringify(opt)}).value`));
    await app.btn('Delete', '#panel-map-preview'); await app.confirm();
  }
  await app.speed('1');
  await p.close();
}

async function settings(ctx) {
  const { p, app } = await ctx.fresh();
  const errText = () => p.ev(`[...document.querySelectorAll('dialog[open] .field-error')].map(e => e.textContent.trim()).filter(Boolean).join(' | ')`);
  // 1 invalid lives
  const res1 = [];
  for (const v of ['0', '10', '2.5', '']) {
    await app.settings({ initialLives: v });
    res1.push({ v, err: await errText(), open: !!(await app.openDialog()) });
    await app.closeDialog(); await sleep(150);
  }
  const lives = (await app.status()).lives;
  ctx.ok('1', res1.every((r) => r.open && /1 to 9/.test(r.err)) && lives === '3', `${res1.map((r) => `"${r.v}" → "${r.err}"`).join('; ')}; lives still ${lives}`);
  // 2 seed bounds
  const r0 = await app.settings({ seed: 0 }); const s0 = (await app.status()).seed;
  const rMax = await app.settings({ seed: 4294967295 }); const sMax = (await app.status()).seed;
  await app.settings({ seed: 4294967296 }); const e2 = await errText(); await app.closeDialog(); await sleep(150);
  ctx.ok('2', !r0.open && s0 === '0' && !rMax.open && sMax === '4294967295' && /0 to 4,294,967,295/.test(e2), `0 → ${s0}; 4294967295 → ${sMax}; 4294967296 → "${e2}"`);
  // 3 unlimited max ticks
  await app.settings({ 'maxTicks-unlimited': true });
  await app.btn('Start', '#panel-gm-controls'); await app.waitTick(2);
  const t3 = (await app.status()).tick;
  ctx.ok('3', /no limit|unlimited/i.test(t3) || !/\//.test(t3), `tick shown as "${t3}" (no maximum)`);
  // 4 read-only while Running; speed applies
  await app.btn('View settings', '#panel-gm-controls'); await sleep(200);
  const ro = await p.ev(`({ ro: document.querySelector('#setting-initialLives').readOnly || document.querySelector('#setting-initialLives').disabled, note: document.querySelector('dialog[open]').innerText.match(/Settings can be changed[^\\n]*/)?.[0] })`);
  await app.closeDialog();
  await app.speed('2'); await sleep(300); const a = await app.tick(); await sleep(2000); const b = await app.tick();
  ctx.ok('4', ro.ro && /Ready or Ended/.test(ro.note ?? '') && (await app.status()).speed === '2×' && b - a >= 29 && b - a <= 35, `read-only=${ro.ro}, "${ro.note}"; at 2×: ${b - a} ticks in 2 s (expect ≈32)`);
  // 5 lives 7 while Ended → Restart keeps the seed
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200);
  const seed5 = (await app.status()).seed;
  await app.settings({ initialLives: 7 });
  await app.btn('Restart', '#panel-gm-controls'); await app.waitTick(1);
  const s5 = await app.status();
  ctx.ok('5', s5.lives === '7' && s5.seed === seed5, `lives ${s5.lives}, seed ${seed5} → ${s5.seed}`);
  // 6 the same moves after Restart: step five ticks from tick 0 twice, recording positions
  const run = async () => {
    await app.speed('0.25'); await app.btn('Restart', '#panel-gm-controls'); await sleep(150);
    if (await app.openDialog()) await app.confirm();
    await app.btn('Pause', '#panel-gm-controls'); await app.waitState('Paused');
    const seq = [];
    for (let i = 0; i < 6; i++) {
      await app.btn('Describe positions', '#panel-maze'); await sleep(200);
      const t = await p.ev(`[...document.querySelectorAll('.visually-hidden')].map(e => e.textContent).find(s => /Runner/.test(s) && /column/.test(s)) || ''`);
      seq.push({ tick: await app.tick(), pos: t.replace(/\s+/g, ' ').slice(0, 120) });
      await app.btn('Step', '#panel-gm-controls'); await sleep(250);
    }
    return seq;
  };
  const first = await run(); const second = await run();
  const align = (s) => Object.fromEntries(s.map((x) => [x.tick, x.pos]));
  const A = align(first); const B = align(second); const common = Object.keys(A).filter((k) => k in B);
  ctx.ok('6', common.length >= 3 && common.every((k) => A[k] === B[k]), `${common.length} common ticks (${common.join(',')}) with identical positions=${common.every((k) => A[k] === B[k])}; e.g. tick ${common[1]}: "${A[common[1]]}"`);
  // restore defaults
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(150);
  await app.settings({ initialLives: 3, 'maxTicks-unlimited': false, maxTicks: 3000 });
  await app.speed('1');
  await p.close();
}

export const cases = [
  { id: 'QA-MAP-02', legacy: 'M-07', title: 'Map library, import and export', run: library },
  { id: 'QA-SETTINGS-01', legacy: 'M-08', title: 'Settings dialog and seed', run: settings },
];
