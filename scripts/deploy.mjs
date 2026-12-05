// Deploys MazeMind Arena to a static host over SSH (see docs/deploy.md). Owner tooling: never run by `npm test`
// or CI, and no dependencies beyond Node, git, ssh and tar.
//
// A deploy builds a clean copy of a git ref (a temporary git worktree, so nothing uncommitted can slip in), runs
// the locked checks (`npm ci`, `npm run verify`), uploads `dist/` into <root>/releases/<commit>, switches
// <root>/current to it atomically, and, with --url, checks that the live page is byte-identical to the build and
// carries the production Content-Security-Policy from vite.config.js.
//
//   npm run deploy -- --host=<ssh host> --url=https://<domain>/   [--ref=origin/main] [--root=/srv/mazemind]
//   npm run deploy -- --host=<ssh host> --list
//   npm run deploy -- --host=<ssh host> --rollback=<release>
//   npm run deploy -- --host=<ssh host> --dry-run
//
// Every option can also come from the environment: DEPLOY_HOST, DEPLOY_URL, DEPLOY_REF and DEPLOY_ROOT.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const OPTIONS = ['host', 'url', 'ref', 'root', 'list', 'rollback', 'dry-run', 'help'];
// Every value that reaches a remote shell command is checked against one of these first, so quoting is never an
// issue: no spaces, quotes, `;`, `$` or `..`.
const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;
const ROOT_RE = /^\/[A-Za-z0-9._/-]+$/;
const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const RELEASE_RE = /^[0-9a-f]{7,40}$/;

const USAGE = `Usage: npm run deploy -- --host=<ssh host> [--url=https://<domain>/] [--ref=origin/main] [--root=/srv/mazemind]
       npm run deploy -- --host=<ssh host> --list | --rollback=<release> | --dry-run
See docs/deploy.md.`;

/** Reads the options from CLI flags (`--key=value`, or `--flag`) and DEPLOY_* environment variables. */
export function parseArgs(argv, env = {}) {
  const flags = {};
  for (const arg of argv) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
    if (m === null) throw new Error(`unknown argument: ${arg}`);
    if (!OPTIONS.includes(m[1])) throw new Error(`unknown option: --${m[1]}`);
    flags[m[1]] = m[2] ?? true;
  }
  const opts = {
    host: flags.host ?? env.DEPLOY_HOST ?? null,
    url: flags.url ?? env.DEPLOY_URL ?? null,
    ref: flags.ref ?? env.DEPLOY_REF ?? 'origin/main',
    root: flags.root ?? env.DEPLOY_ROOT ?? '/srv/mazemind',
    list: flags.list === true,
    rollback: flags.rollback ?? null,
    dryRun: flags['dry-run'] === true,
    help: flags.help === true,
  };
  if (opts.help) return opts;
  if (typeof opts.host !== 'string' || !HOST_RE.test(opts.host)) {
    throw new Error('--host (or DEPLOY_HOST) must be an SSH host, for example an alias from ~/.ssh/config');
  }
  if (!ROOT_RE.test(opts.root) || opts.root.split('/').includes('..')) {
    throw new Error('--root must be an absolute path made of letters, digits, ".", "_", "-" and "/", without ".."');
  }
  if (!REF_RE.test(opts.ref) || opts.ref.includes('..')) throw new Error('--ref must be a branch, tag or commit');
  if (opts.rollback !== null && (typeof opts.rollback !== 'string' || !RELEASE_RE.test(opts.rollback))) {
    throw new Error('--rollback takes a release name (a commit id) from --list');
  }
  if (opts.url !== null) {
    let url;
    try { url = new URL(opts.url); } catch { throw new Error('--url must be a full https:// URL'); }
    if (url.protocol !== 'https:') throw new Error('--url must be a full https:// URL');
  }
  if ([opts.list, opts.rollback !== null, opts.dryRun].filter(Boolean).length > 1) {
    throw new Error('use only one of --list, --rollback and --dry-run');
  }
  return opts;
}

/** The remote shell commands, for a validated root and release (see the patterns above). */
export function remoteCommands(root) {
  const releases = `${root}/releases`;
  const current = `${root}/current`;
  return {
    current: `readlink '${current}' || true`,
    exists: (release) => `if [ -e '${releases}/${release}' ]; then echo yes; else echo no; fi`,
    list: `ls -1 '${releases}' 2>/dev/null; echo "current -> $(readlink '${current}' || echo none)"`,
    // Unpacks stdin into <release>.partial and renames it only when tar succeeded, so a broken upload never looks
    // like a release. An existing release is never overwritten.
    upload: (release) => [
      'set -e',
      `R='${releases}/${release}'`,
      'if [ -e "$R" ]; then echo "release $R already exists: use --rollback to make it current" >&2; exit 3; fi',
      'rm -rf "$R.partial"',
      'mkdir -p "$R.partial"',
      'tar -C "$R.partial" --no-same-owner -xf -',
      'mv "$R.partial" "$R"',
    ].join('; '),
    // A new symlink renamed over the old one: `mv -T` is a single rename, so `current` is never missing.
    switch: (release) => [
      'set -e',
      `R='${releases}/${release}'`,
      'if [ ! -f "$R/index.html" ]; then echo "no release at $R" >&2; exit 4; fi',
      `ln -sfn "$R" '${current}.next'`,
      `mv -Tf '${current}.next' '${current}'`,
      `readlink '${current}'`,
    ].join('; '),
  };
}

/** The production policy, read from vite.config.js (the same one `npm run preview` sends). */
export async function expectedCsp() {
  const { default: config } = await import('../vite.config.js');
  return config.preview.headers['Content-Security-Policy'];
}

// ---------------------------------------------------------------------------------------------------------------

const WINDOWS = platform() === 'win32';

function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: WINDOWS && cmd === 'npm', ...options });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (exit ${r.status ?? r.signal})`);
}

function capture(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...options });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (exit ${r.status ?? r.signal})`);
  return r.stdout.trim();
}

/** Runs `from | to` and resolves when both exit 0. */
function pipe([fromCmd, fromArgs, fromOptions = {}], [toCmd, toArgs, toOptions = {}]) {
  return new Promise((resolve, reject) => {
    const from = spawn(fromCmd, fromArgs, { stdio: ['ignore', 'pipe', 'inherit'], ...fromOptions });
    const to = spawn(toCmd, toArgs, { stdio: ['pipe', 'inherit', 'inherit'], ...toOptions });
    from.stdout.pipe(to.stdin);
    const codes = {};
    const done = (name) => (code) => {
      codes[name] = code;
      if (!('from' in codes) || !('to' in codes)) return;
      if (codes.from === 0 && codes.to === 0) resolve();
      else reject(new Error(`${fromCmd} | ${toCmd} failed (exit ${codes.from} | ${codes.to})`));
    };
    from.on('error', reject).on('close', done('from'));
    to.on('error', reject).on('close', done('to'));
  });
}

const ssh = (host, command) => ['ssh', ['-o', 'BatchMode=yes', host, command]];

/** tar that writes no macOS metadata files (._*) or extended attributes into the archive. */
function tarCreate(dir) {
  const macFlags = platform() === 'darwin' ? ['--no-xattrs', '--no-mac-metadata'] : [];
  return ['tar', [...macFlags, '-cf', '-', '-C', dir, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } }];
}

async function checkLive(url, builtIndex) {
  const csp = await expectedCsp();
  const res = await fetch(url, { cache: 'no-store', redirect: 'follow' });
  const body = await res.text();
  const problems = [];
  if (res.status !== 200) problems.push(`HTTP ${res.status}`);
  const got = res.headers.get('content-security-policy');
  if (got !== csp) problems.push(`Content-Security-Policy is ${got === null ? 'missing' : `"${got}"`}, expected "${csp}"`);
  if (body !== builtIndex) problems.push('the served index.html differs from the build (stale cache or wrong release?)');
  return problems;
}

async function deploy(opts, repo) {
  const cmds = remoteCommands(opts.root);
  if (opts.ref.startsWith('origin/')) run('git', ['fetch', '--quiet', 'origin'], { cwd: repo });
  const release = capture('git', ['rev-parse', '--short=7', `${opts.ref}^{commit}`], { cwd: repo });
  const before = capture(...ssh(opts.host, cmds.current));
  console.log(`deploy: ${opts.ref} = ${release} → ${opts.host}:${opts.root} (current: ${before || 'none'})`);
  if (capture(...ssh(opts.host, cmds.exists(release))) === 'yes') {
    throw new Error(`release ${release} is already on the host: use --rollback=${release} to make it current`);
  }
  if (opts.dryRun) {
    console.log('deploy: dry run, nothing built or uploaded');
    return;
  }

  // A temporary worktree at the exact commit: only committed files, and still a git checkout, which the naming
  // check in `npm run verify` needs (`git ls-files`).
  const work = mkdtempSync(path.join(tmpdir(), 'mazemind-deploy-'));
  try {
    console.log(`deploy: building a clean copy of ${release}`);
    run('git', ['worktree', 'add', '--quiet', '--detach', work, release], { cwd: repo });
    run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: work });
    run('npm', ['run', 'verify'], { cwd: work });
    const dist = path.join(work, 'dist');
    const builtIndex = readFileSync(path.join(dist, 'index.html'), 'utf8');

    console.log(`deploy: uploading to ${opts.root}/releases/${release}`);
    await pipe(tarCreate(dist), ssh(opts.host, cmds.upload(release)));
    const now = capture(...ssh(opts.host, cmds.switch(release)));
    console.log(`deploy: current → ${now}`);

    const back = before ? `npm run deploy -- --host=${opts.host} --rollback=${path.posix.basename(before)}` : null;
    if (opts.url !== null) {
      const problems = await checkLive(opts.url, builtIndex);
      if (problems.length > 0) {
        for (const p of problems) console.error(`deploy: LIVE CHECK FAILED: ${p}`);
        if (back) console.error(`deploy: to roll back: ${back}`);
        process.exitCode = 1;
        return;
      }
      console.log(`deploy: ${opts.url} serves this build with the production CSP`);
    }
    console.log('deploy: done. Now run the hosted QA checks (docs/deploy.md, "Check the live site").');
    if (back) console.log(`deploy: to roll back: ${back}`);
  } finally {
    const removed = spawnSync('git', ['worktree', 'remove', '--force', work], { cwd: repo, stdio: 'ignore' });
    if (removed.status !== 0) {
      rmSync(work, { recursive: true, force: true });
      spawnSync('git', ['worktree', 'prune'], { cwd: repo, stdio: 'ignore' });
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2), process.env);
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const cmds = remoteCommands(opts.root);
  if (opts.list) {
    console.log(capture(...ssh(opts.host, cmds.list)));
  } else if (opts.rollback !== null) {
    console.log(`deploy: current → ${capture(...ssh(opts.host, cmds.switch(opts.rollback)))}`);
  } else {
    await deploy(opts, repo);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`deploy: ${err.message}`);
    console.error(USAGE);
    process.exitCode = 1;
  });
}
