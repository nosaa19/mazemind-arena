#!/usr/bin/env node
// Browser QA suite runner: optional and on demand, never part of `npm test` or CI. See docs/qa/README.md.
//
//   npm run qa:browser                                   lists the cases and launches nothing
//   npm run qa:browser -- --browser=chrome --launch --cases=QA-BOOT-01,QA-LOAD-01 [--viewport=1280x600] [--base-url=…] [--out=…]
//
// Each case is one function keyed by a stable ID (see cases/*.mjs). A run writes <out>/results/<runId>.json with the
// case ID, browser and version, viewport, verdict, step notes and screenshot paths; console errors, exceptions, CSP
// reports and network failures go to <out>/events/<runId>-<caseId>.json. Paths in the output are sanitized.
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, sanitizer } from './lib/config.mjs';
import { connect, openPage, sleep } from './lib/cdp.mjs';
import { App } from './lib/app.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = loadConfig();
const clean = sanitizer(cfg);

// ---- case registry -------------------------------------------------------------------------------------------
const registry = new Map();
for (const f of readdirSync(path.join(here, 'cases')).filter((n) => n.endsWith('.mjs')).sort()) {
  const mod = await import(path.join(here, 'cases', f));
  for (const c of mod.cases ?? []) registry.set(c.id, { legacy: '—', ...c }); // legacy: the old checklist ID, if any
}
if (cfg.cases.length === 0) {
  console.log('Cases (run with: npm run qa:browser -- --browser=chrome|edge --launch --cases=ID[,ID…]):');
  for (const c of registry.values()) console.log(`  ${c.id.padEnd(16)} ${c.legacy.padEnd(5)} ${c.title}`);
  process.exit(0);
}

// ---- negative-test files, generated at run time (never stored in the repo) -----------------------------------
const files = {
  bigJs: path.join(cfg.out, 'files', 'big.js'),
  badJson: path.join(cfg.out, 'files', 'bad.json'),
  bigJson: path.join(cfg.out, 'files', 'big.json'),
  protoJson: path.join(cfg.out, 'files', 'proto.json'),
};
writeFileSync(files.bigJs, `function decideMove() { return "STAY"; }\n//${'x'.repeat(262200)}`);
writeFileSync(files.badJson, '{"formatVersion": 1,');
writeFileSync(files.bigJson, ' '.repeat(1048577));
writeFileSync(files.protoJson, readFileSync(path.join(cfg.repo, 'maps', 'default.json'), 'utf8').replace('{', '{"__proto__":{"polluted":true},'));

// ---- browser ------------------------------------------------------------------------------------------------
let child = null;
async function alive() { try { return await (await fetch(`http://127.0.0.1:${cfg.port}/json/version`)).json(); } catch { return null; } }
if (!(await alive())) {
  if (!cfg.launch || !cfg.binary) { console.error(`No browser on port ${cfg.port}. Use: npm run qa:browser -- --launch (and --binary=… if the browser is not found).`); process.exit(2); }
  const profile = mkdtempSync(path.join(cfg.out, `profile-${cfg.browser}-`));
  child = spawn(cfg.binary, ['--headless=new', `--remote-debugging-port=${cfg.port}`, `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 100 && !(await alive()); i++) await sleep(100);
}
const version = (await alive()).Browser;
const conn = await connect(cfg.port, cfg.browser);

// ---- run ----------------------------------------------------------------------------------------------------
const vp = `${cfg.width}x${cfg.height}`;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const runId = `${cfg.browser}-${vp}-${stamp}`;
const report = { runId, startedAt: new Date().toISOString(), browser: { name: cfg.browser, version }, viewport: vp, baseUrl: cfg.baseUrl, cases: [] };
const ERROR_KINDS = /exception|console\.error|log\.[a-z]+\.error|security|violation|request\.failed/;

for (const id of cfg.cases) {
  const c = registry.get(id);
  if (!c) { console.error(`unknown case ${id}`); continue; }
  const rec = { id: c.id, legacy: c.legacy, title: c.title, verdict: 'pass', steps: [], screenshots: [], errors: [], ...(process.env.QA_ONLY ? { partial: process.env.QA_ONLY } : {}) };
  const step = (s, verdict, note = '') => {
    rec.steps.push({ step: String(s), verdict, note: clean(note) });
    console.log(`[${cfg.browser} ${vp}] ${c.id} (${c.legacy}) ${s}: ${verdict}${note ? ` — ${clean(note)}` : ''}`);
  };
  const ctx = {
    cfg, conn, files, vp, browser: cfg.browser,
    fixture: (name) => path.join(cfg.fixtures, name),
    repoFile: (rel) => path.join(cfg.repo, ...rel.split('/')),
    async fresh(url = cfg.baseUrl, viewport = { width: cfg.width, height: cfg.height }) {
      const p = await openPage(conn, viewport);
      await p.goto(url, 2500);
      return { p, app: new App(p) };
    },
    add: step,
    ok(s, cond, note = '') { step(s, cond ? 'pass' : 'fail', note); return cond; },
    na(s, why) { step(s, 'not automatable', why); },
    async shot(p, what) {
      const name = `${cfg.browser}-${vp}-${c.id}-${what}.png`;
      await p.screenshot(path.join(cfg.out, 'shots', name));
      rec.screenshots.push(`shots/${name}`);
      return name;
    },
    async clip(p, what, clip) {
      const name = `${cfg.browser}-${vp}-${c.id}-${what}.png`;
      await p.clipShot(path.join(cfg.out, 'shots', name), clip);
      rec.screenshots.push(`shots/${name}`);
      return name;
    },
  };
  const from = conn.events.length;
  try { await c.run(ctx); }
  catch (e) { step('harness', 'error', String(e.message).slice(0, 400)); }
  const ev = clean(conn.events.slice(from));
  writeFileSync(path.join(cfg.out, 'events', `${runId}-${c.id}.json`), JSON.stringify(ev, null, 1));
  rec.errors = ev.filter((e) => ERROR_KINDS.test(e.kind));
  const verdicts = rec.steps.map((s) => s.verdict);
  rec.verdict = verdicts.includes('error') ? 'error' : verdicts.includes('fail') ? 'fail'
    : verdicts.some((v) => v !== 'pass') ? 'pass (partly manual)' : 'pass';
  report.cases.push(rec);
  console.log(`  => ${c.id}: ${rec.verdict}; ${ev.length} events, ${rec.errors.length} error/exception/CSP/failed-request entries`);
  // Close any tabs the case left open.
  const { result } = await conn.sendRaw('Target.getTargets');
  for (const t of result.targetInfos.filter((t) => t.type === 'page' && t.url !== 'about:blank')) await conn.sendRaw('Target.closeTarget', { targetId: t.targetId });
}

report.finishedAt = new Date().toISOString();
writeFileSync(path.join(cfg.out, 'results', `${runId}.json`), JSON.stringify(clean(report), null, 1));
console.log(`results: <out>/results/${runId}.json`);
conn.close();
if (child) child.kill();
process.exit(0);
