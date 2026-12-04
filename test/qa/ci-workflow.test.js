// QA (Phase 4): the CI workflow text (AC-62, AC-64, AC-75, and the AC-57 wiring). Whether GitHub turns it red on a
// failing branch stays manual (test plan M-16 / OW-4). This pins what the workflow runs, so a step that is dropped
// or a script that drifts from what CI calls fails `npm test`. Plain text checks: no YAML parser is added (AC-64).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const WORKFLOW = read('.github/workflows/ci.yml');
const PKG = JSON.parse(read('package.json'));
const LINES = WORKFLOW.split(/\r?\n/);

/** The `run:` commands of the workflow, in order. */
const RUNS = LINES.map((l) => l.match(/^\s*-?\s*run:\s*(.+?)\s*$/)).filter(Boolean).map((m) => m[1]);

/** The `uses:` references, in order. */
const USES = LINES.map((l) => l.match(/^\s*-?\s*uses:\s*(\S+)(.*)$/)).filter(Boolean).map((m) => ({ ref: m[1], rest: m[2] }));

describe('the CI workflow runs the locked recipe (AC-62, AC-64)', () => {
  it('runs exactly the five verification commands, in the recipe order', () => {
    expect(RUNS).toEqual(['npm ci', 'npm run lint', 'npm test', 'npm run build', 'npm run check:naming']);
  });

  it('the scripts CI calls are exactly the package scripts (AC-64 "exactly the commands CI runs")', () => {
    expect(PKG.scripts).toMatchObject({
      lint: 'eslint . --max-warnings=0',
      test: 'vitest run',
      build: 'vite build',
      'check:naming': 'node scripts/check-naming.mjs',
    });
  });

  it('installs from the lockfile (npm ci, never npm install)', () => {
    expect(RUNS.join('\n')).not.toMatch(/npm (install|i)\b/);
    expect(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8').length).toBeGreaterThan(0);
  });
});

describe('triggers and permissions (AC-62)', () => {
  it('runs on every pull request and on pushes to main', () => {
    expect(WORKFLOW).toMatch(/^on:\s*$/m);
    expect(WORKFLOW).toMatch(/^ {2}pull_request:\s*$/m);
    expect(WORKFLOW).toMatch(/^ {2}push:\s*\n {4}branches: \[main\]\s*$/m);
  });

  it('never uses pull_request_target, so fork PRs run without access to secrets', () => {
    expect(WORKFLOW).not.toMatch(/pull_request_target/);
  });

  it('uses a read-only token and no repository secrets', () => {
    expect(WORKFLOW).toMatch(/^permissions:\s*\n {2}contents: read\s*$/m);
    expect(WORKFLOW).not.toMatch(/\bwrite\b/);
    expect(WORKFLOW).not.toMatch(/secrets\./);
  });

  it('checks out without persisting credentials', () => {
    expect(WORKFLOW).toMatch(/actions\/checkout@[^\n]+\n\s+with:\n\s+persist-credentials: false/);
  });

  it('pins every action to a full commit SHA with a version comment', () => {
    expect(USES.length).toBeGreaterThan(0);
    for (const { ref, rest } of USES) {
      expect(ref, ref).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
      expect(rest, ref).toMatch(/#\s*v\d/);
    }
  });
});

describe('the matrix (AC-62, AC-75)', () => {
  const include = LINES.map((l) => l.match(/^\s*-\s*\{\s*os:\s*([\w-]+),\s*node:\s*'([^']*)'\s*\}/)).filter(Boolean)
    .map((m) => ({ os: m[1], node: m[2] }));

  it('runs ubuntu, windows and macos on the .nvmrc Node, plus ubuntu on the engines floor', () => {
    expect(include).toEqual([
      { os: 'ubuntu-latest', node: '' },
      { os: 'windows-latest', node: '' },
      { os: 'macos-latest', node: '' },
      { os: 'ubuntu-latest', node: '22.13' },
    ]);
  });

  it('the floor leg matches package.json engines, and the default legs read .nvmrc', () => {
    expect(PKG.engines.node).toBe('>=22.13.0');
    expect(WORKFLOW).toMatch(/node-version: \$\{\{ matrix\.node \}\}/);
    expect(WORKFLOW).toMatch(/node-version-file: \.nvmrc/);
    expect(read('.nvmrc').trim()).toBe('26');
  });

  it('does not cancel the other legs when one fails', () => {
    expect(WORKFLOW).toMatch(/fail-fast: false/);
  });
});
