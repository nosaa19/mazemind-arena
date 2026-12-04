// Run configuration for the browser QA suite. Everything comes from CLI flags (--key=value) or environment variables
// (QA_KEY); nothing machine-specific is hard-coded beyond the standard install locations probed as defaults.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir, tmpdir, platform } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BINARIES = {
  darwin: {
    chrome: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    edge: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  },
  linux: { chrome: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'], edge: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'] },
  win32: {
    chrome: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'],
    edge: ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'],
  },
};
const DEFAULT_PORTS = { chrome: 9350, edge: 9351 };

function args(argv) {
  const out = {};
  for (const a of argv) { const m = a.match(/^--([\w-]+)(?:=(.*))?$/); if (m) out[m[1]] = m[2] ?? 'true'; }
  return out;
}

function repoRoot() {
  try { return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..'); }
}

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  const a = args(argv);
  const pick = (key, envKey, fallback) => a[key] ?? env[envKey] ?? fallback;
  const browser = pick('browser', 'QA_BROWSER', 'chrome');
  const repo = path.resolve(pick('repo', 'QA_REPO', repoRoot()));
  const out = path.resolve(pick('out', 'QA_OUT', path.join(tmpdir(), 'mazemind-qa')));
  const [width, height] = pick('viewport', 'QA_VIEWPORT', '1280x720').split('x').map(Number);
  const binary = pick('binary', 'QA_BROWSER_BIN', (BINARIES[platform()]?.[browser] ?? []).find((b) => existsSync(b)) ?? null);
  const cfg = {
    browser, binary, repo, out, width, height,
    port: Number(pick('port', 'QA_PORT', DEFAULT_PORTS[browser] ?? 9350)),
    baseUrl: pick('base-url', 'QA_BASE_URL', 'http://localhost:5173/'),
    fixtures: path.resolve(pick('fixtures', 'QA_FIXTURES', path.join(repo, 'test', 'fixtures', 'agents'))),
    cases: (pick('cases', 'QA_CASES', '') || '').split(',').filter(Boolean),
    launch: pick('launch', 'QA_LAUNCH', 'false') === 'true',
  };
  for (const d of ['shots', 'files', 'downloads', 'results', 'events']) mkdirSync(path.join(out, d), { recursive: true });
  return cfg;
}

/** Strips machine-specific paths from anything written to the output (results, events, notes). */
export function sanitizer(cfg) {
  const pairs = [[cfg.out, '<out>'], [cfg.repo, '<repo>'], [tmpdir(), '<tmp>'], [homedir(), '~']]
    .filter(([p]) => p && p.length > 1).sort((x, y) => y[0].length - x[0].length);
  return (value) => {
    let s = typeof value === 'string' ? value : JSON.stringify(value);
    for (const [p, r] of pairs) { s = s.split(p).join(r); s = s.split(encodeURI(p)).join(r); }
    return typeof value === 'string' ? s : JSON.parse(s);
  };
}
