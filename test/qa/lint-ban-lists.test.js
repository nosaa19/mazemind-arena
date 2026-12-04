// QA (Phase 4): every name in the AC-1, AC-77 and AC-88 ban lists, and the AC-89 dialog ban in every source
// directory, is enforced by lint. test/lint/boundaries.test.js proves each rule fires on a sample; this walks the
// full PRD lists, so dropping one name from a ban list in eslint.config.js fails `npm test`.
//
// For a global, the ban itself (`no-restricted-globals`) must fire, not just `no-undef`. Otherwise ES built-ins
// such as Intl, Date or Promise would pass silently if they left the list.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** @type {ESLint} */
let eslint;
beforeAll(() => {
  eslint = new ESLint({ cwd: repoRoot });
});

async function ruleIds(code, relativePath) {
  const [result] = await eslint.lintText(code, { filePath: path.join(repoRoot, relativePath) });
  return result.messages.map((m) => m.ruleId);
}

async function expectRule(code, relativePath, ruleId) {
  const ids = await ruleIds(code, relativePath);
  expect(ids, `${relativePath}: ${code}`).toContain(ruleId);
}

// AC-1, verbatim from the PRD (Math.random, toLocale* and import.meta are syntax or property bans, below).
const AC1_GLOBALS = ['window', 'document', 'self', 'globalThis', 'navigator', 'Worker', 'postMessage', 'setTimeout',
  'setInterval', 'setImmediate', 'queueMicrotask', 'requestAnimationFrame', 'Date', 'performance', 'crypto', 'process',
  'require', 'Buffer', 'fetch', 'Intl'];
// AC-77, verbatim.
const AC77_GLOBALS = ['window', 'document', 'self', 'navigator', 'Worker', 'postMessage', 'requestAnimationFrame',
  'setTimeout', 'setInterval', 'localStorage', 'indexedDB'];
// AC-88, verbatim (the named globals; DOM types are checked separately).
const AC88_GLOBALS = ['window', 'document', 'navigator', 'localStorage', 'requestAnimationFrame'];
const DOM_TYPES = ['HTMLElement', 'HTMLCanvasElement', 'KeyboardEvent', 'PointerEvent', 'Event', 'Node', 'Element'];

const LOCALE_METHODS = ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'toLocaleUpperCase',
  'toLocaleLowerCase', 'localeCompare'];

describe('engine/: every AC-1 name is banned', () => {
  const file = 'engine/core/__qa_probe__.js';

  it.each(AC1_GLOBALS)('%s', (name) => expectRule(`export const v = ${name};`, file, 'no-restricted-globals'));

  it('Math.random', () => expectRule('export const v = Math.random();', file, 'no-restricted-properties'));

  it.each(LOCALE_METHODS)('every toLocale* method and localeCompare: %s', (method) =>
    expectRule(`export const v = (x) => x.${method}();`, file, 'no-restricted-properties'));

  it.each([
    ['an async function', 'export async function f() {}'],
    ['an async arrow', 'export const f = async () => 1;'],
    ['import.meta', 'export const u = import.meta.url;'],
  ])('no async and no import.meta: %s', (_label, code) => expectRule(code, file, 'no-restricted-syntax'));

  it('no Promise', () => expectRule('export const p = Promise.resolve(1);', file, 'no-restricted-globals'));
});

describe('runtime/: every AC-77 name is banned', () => {
  const file = 'runtime/__qa_probe__.js';

  it.each(AC77_GLOBALS)('%s', (name) => expectRule(`export const v = ${name};`, file, 'no-restricted-globals'));

  it('and the purity extras that keep it deterministic: Math.random', () =>
    expectRule('export const v = Math.random();', file, 'no-restricted-properties'));
});

describe('ui/model/: every AC-88 name is banned', () => {
  const file = 'ui/model/__qa_probe__.js';

  it.each(AC88_GLOBALS)('%s', (name) => expectRule(`export const v = ${name};`, file, 'no-restricted-globals'));

  it.each(DOM_TYPES)('no DOM type: %s', (name) => expectRule(`export const v = ${name};`, file, 'no-undef'));

  it('never imports from browser/', () =>
    expectRule('import x from "../../browser/files/read-file.js"; export { x };', file, 'local/import-boundary'));
});

describe('no blocking dialogs in any source directory (AC-89)', () => {
  const SOURCE_PROBES = [
    'engine/core/__qa_probe__.js',
    'runtime/__qa_probe__.js',
    'runtime/sandbox/__qa_probe__.js',
    'browser/platform/__qa_probe__.js',
    'ui/model/__qa_probe__.js',
    'ui/dom/__qa_probe__.js',
    'ui/dom/panels/__qa_probe__.js',
    'examples/__qa_probe__.js',
    'scripts/__qa_probe__.mjs',
    'spike/sandbox/__qa_probe__.js',
    '__qa_probe__.config.js',
  ];
  const CALLS = ['alert("x");', 'confirm("x");', 'prompt("x");'];
  const cases = SOURCE_PROBES.flatMap((file) => CALLS.map((call) => [file, call]));

  it.each(cases)('%s: %s', (file, call) => expectRule(call, file, 'no-alert'));

  it.each(['browser/platform/__qa_probe__.js', 'ui/dom/__qa_probe__.js', 'spike/sandbox/__qa_probe__.js'])(
    'also through window in %s, where window exists',
    async (file) => {
      for (const call of ['window.alert("x");', 'window.confirm("x");', 'window.prompt("x");']) {
        await expectRule(call, file, 'no-alert');
      }
    },
  );
});
