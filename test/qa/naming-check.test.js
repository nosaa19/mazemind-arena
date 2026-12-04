// QA (Phase 4): the red and green paths of `npm run check:naming` (AC-57). CI only ever runs the script on the real
// repo, which proves the green path; the red path was manual only (test plan M-16 / OW-4). Here the real script
// runs in a throwaway git repository under the OS temp directory, removed after each test.
//
// This file must pass the check itself, so the legacy name is only ever built from fragments at run time.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../scripts/check-naming.mjs', import.meta.url));
const FIRST = ['p', 'a', 'c'].join('');
const SECOND = ['m', 'a', 'n'].join('');
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// "All its common spellings" (AC-57): joined, hyphenated, spaced, underscored, camel-cased and upper-cased.
const SPELLINGS = {
  joined: FIRST + SECOND,
  hyphenated: `${cap(FIRST)}-${cap(SECOND)}`,
  spaced: `${cap(FIRST)} ${cap(SECOND)}`,
  underscored: `${FIRST}_${SECOND}`,
  camel: cap(FIRST) + cap(SECOND),
  upper: `${FIRST}-${SECOND}`.toUpperCase(),
};

let repo;

function git(...args) {
  const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
}

function write(relative, content) {
  const file = path.join(repo, ...relative.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** Runs the real check in the throwaway repo, as `npm run check:naming` does (`node scripts/check-naming.mjs`). */
function check() {
  const r = spawnSync(process.execPath, ['scripts/check-naming.mjs'], { cwd: repo, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'mazemind-naming-'));
  git('init', '-q');
  mkdirSync(path.join(repo, 'scripts'));
  copyFileSync(SCRIPT, path.join(repo, 'scripts', 'check-naming.mjs'));
  write('README.md', '# MazeMind Arena\n\nThe Runner collects food; the Virus chases it.\n');
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('green path', () => {
  it('passes a clean tree and says how many files it scanned', () => {
    git('add', '-A');
    const r = check();
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/Naming check passed \(2 files scanned\)/);
  });

  it('the allowlist is exactly the recon docs, state.json and the check itself', () => {
    write('docs/features/some-feature/00-recon/source-prd.md', `The ${SPELLINGS.hyphenated} role.\n`);
    write('docs/features/some-feature/state.json', `{"note": "${SPELLINGS.joined}"}\n`);
    git('add', '-A');
    expect(check().status).toBe(0);
  });

  it('ignores a git-ignored file (only tracked and untracked, non-ignored files count)', () => {
    write('.gitignore', 'local-notes.txt\n');
    write('local-notes.txt', `${SPELLINGS.joined}\n`);
    expect(check().status).toBe(0);
  });
});

describe('red path: a branch that adds the legacy name shows a red check (AC-57)', () => {
  it.each(Object.entries(SPELLINGS))('fails on the %s spelling in a tracked file, naming file:line', (_label, name) => {
    write('docs/notes.md', `line one\nthe ${name} agent\n`);
    git('add', '-A');
    const r = check();
    expect(r.status).toBe(1);
    expect(r.out).toContain('Naming check failed');
    expect(r.out).toContain('docs/notes.md:2');
  });

  it('fails on a file path that contains the name, even when its contents are clean', () => {
    write(`assets/${SPELLINGS.joined}-sprite.svg`, '<svg xmlns="http://www.w3.org/2000/svg"/>\n');
    git('add', '-A');
    const r = check();
    expect(r.status).toBe(1);
    expect(r.out).toContain(`assets/${SPELLINGS.joined}-sprite.svg: (file path)`);
  });

  it('also scans untracked, non-ignored files, so a local run catches files not yet committed', () => {
    write('ui/new-panel.js', `// ${SPELLINGS.camel}\n`);
    const r = check();
    expect(r.status).toBe(1);
    expect(r.out).toContain('ui/new-panel.js:1');
  });

  it('checks only the path of a binary file', () => {
    write('img/clean.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]), Buffer.from(SPELLINGS.joined)]));
    git('add', '-A');
    expect(check().status).toBe(0);
    write(`img/${SPELLINGS.underscored}.png`, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]));
    git('add', '-A');
    expect(check().status).toBe(1);
  });

  it.each([
    'docs/features/some-feature/01-grooming/prd.md',
    'docs/features/some-feature/00-recon-notes/a.md',
    'docs/features/00-recon/a.md',
    'docs/state.json',
    'scripts/other-check.mjs',
  ])('a path next to the allowlist is not allowlisted: %s', (file) => {
    write(file, `${SPELLINGS.spaced}\n`);
    git('add', '-A');
    expect(check().status).toBe(1);
  });
});
