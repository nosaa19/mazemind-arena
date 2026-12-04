#!/usr/bin/env node
// Builds a Markdown summary from <out>/results/*.json. For each (browser, viewport, base URL, case) the latest run
// wins; a filtered re-check (QA_ONLY) only replaces the steps it ran. Paste the result into a docs/qa/runs/ report.
//   node scripts/qa/report.mjs [--out=<dir>] [--since=<ISO time>] > summary.md
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from './lib/config.mjs';

const cfg = loadConfig();
const since = (process.argv.find((a) => a.startsWith('--since=')) ?? '').slice(8);
const runs = readdirSync(path.join(cfg.out, 'results')).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(path.join(cfg.out, 'results', f), 'utf8')))
  .filter((r) => !since || r.startedAt >= since)
  .sort((a, b) => a.startedAt.localeCompare(b.startedAt));

const latest = new Map(); // key browser|viewport|case → { run, case }
const verdictOf = (steps) => { const v = steps.map((s) => s.verdict); return v.includes('error') ? 'error' : v.includes('fail') ? 'fail' : v.some((x) => !['pass', 'note'].includes(x)) ? 'pass (partly manual)' : 'pass'; };
for (const run of runs) for (const c of run.cases) {
  const key = `${run.browser.name}|${run.viewport}|${run.baseUrl}|${c.id}`;
  const prev = latest.get(key);
  if (c.partial && prev) { // a filtered re-check replaces only the steps it ran
    const steps = prev.c.steps.map((s) => c.steps.find((n) => n.step === s.step) ?? s);
    for (const n of c.steps) if (!steps.some((s) => s.step === n.step)) steps.push(n);
    latest.set(key, { run: prev.run, c: { ...prev.c, steps, verdict: verdictOf(steps), screenshots: [...prev.c.screenshots, ...c.screenshots], errors: [...prev.c.errors, ...c.errors] } });
  } else latest.set(key, { run, c });
}

const groups = new Map();
for (const { run, c } of latest.values()) {
  const k = `${run.browser.name} ${run.browser.version} @ ${run.viewport} — ${run.baseUrl}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push({ run, c });
}

const out = [];
for (const [k, list] of [...groups.entries()].sort()) {
  out.push(`### ${k}`, '', '| Case | Legacy | Verdict | Steps (pass / fail / manual) | Notes on failures and manual steps |', '|---|---|---|---|---|');
  for (const { c } of list.sort((a, b) => a.c.id.localeCompare(b.c.id))) {
    const n = (v) => c.steps.filter((s) => s.verdict === v).length;
    const notes = c.steps.filter((s) => !['pass', 'note'].includes(s.verdict)).map((s) => `**${s.step}** ${s.verdict}: ${s.note}`).join('<br>');
    out.push(`| ${c.id} | ${c.legacy ?? '—'} | ${c.verdict} | ${n('pass')} / ${n('fail') + n('error')} / ${n('not automatable') + n('not observed')} | ${notes.replace(/\|/g, '\\|')} |`);
  }
  out.push('');
}
out.push('### Screenshots', '');
for (const { c } of latest.values()) for (const s of c.screenshots) out.push(`- ${s}`);
out.push('', '### Console errors, exceptions, CSP reports and failed requests', '');
for (const { run, c } of latest.values()) for (const e of c.errors) out.push(`- ${run.browser.name} ${run.viewport} ${new URL(run.baseUrl).port || "file"} ${c.id}: \`${e.kind}\` (${e.where}) ${e.text.replace(/\s+/g, ' ').slice(0, 220)}`);
console.log(out.join('\n'));
