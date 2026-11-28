// SHARED — written by the orchestrator. Spec: docs/features/algorithm-battle-arena/02-planning/test-strategy.md §3
// Proves every layer boundary rule fires on a violation and stays quiet on clean code, so no rule is vacuous.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const at = (relative) => path.join(repoRoot, relative);

/** @type {ESLint} */
let eslint;
beforeAll(() => {
  eslint = new ESLint({ cwd: repoRoot });
});

async function ruleIds(code, relativePath) {
  const [result] = await eslint.lintText(code, { filePath: at(relativePath) });
  return result.messages.map((m) => m.ruleId);
}

async function expectViolation(code, relativePath, expected) {
  const ids = await ruleIds(code, relativePath);
  const wanted = Array.isArray(expected) ? expected : [expected];
  expect(ids.some((id) => wanted.includes(id)), `${relativePath}: ${code}\n  got ${JSON.stringify(ids)}`).toBe(true);
}

async function expectClean(code, relativePath) {
  const [result] = await eslint.lintText(code, { filePath: at(relativePath) });
  expect(result.messages, `${relativePath} should lint clean`).toEqual([]);
}

const UNDEF_OR_RESTRICTED = ['no-undef', 'no-restricted-globals'];

describe('engine/ boundaries (AC-1)', () => {
  const file = 'engine/core/__probe__.js';

  it('bans Math.random', () => expectViolation('export const r = Math.random();', file, 'no-restricted-properties'));

  it.each([
    'export const t = Date.now();',
    'export const t = performance.now();',
    'export const t = crypto.getRandomValues(new Uint32Array(1));',
    'export const g = globalThis.x;',
    'export const p = new Promise((r) => r());',
  ])('bans non-deterministic or async globals: %s', (code) => expectViolation(code, file, 'no-restricted-globals'));

  it.each([
    'export async function f() {}',
    'export const u = import.meta.url;',
    'export const m = import("./x.js");',
  ])('bans async and module-meta syntax: %s', (code) => expectViolation(code, file, 'no-restricted-syntax'));

  it.each([
    'export const s = (1).toLocaleString();',
    'export const c = "a".localeCompare("b");',
  ])('bans locale-dependent methods: %s', (code) => expectViolation(code, file, 'no-restricted-properties'));

  it.each([
    'import x from "../../runtime/index.js"; export { x };',
    'import x from "./x"; export { x };',
    'import x from "./x.js?raw"; export { x };',
    'import x from "node:fs"; export { x };',
  ])('restricts imports: %s', (code) => expectViolation(code, file, 'local/import-boundary'));

  it('has no DOM', () => expectViolation('export const t = document.title;', file, UNDEF_OR_RESTRICTED));

  it('accepts clean engine code', () =>
    expectClean('import { ACTIONS } from "../contract/constants.js";\nexport const first = ACTIONS[0];\n', file));
});

describe('runtime/ boundaries (AC-77)', () => {
  const file = 'runtime/__probe__.js';

  it.each([
    'setTimeout(() => {}, 1);',
    'export const v = localStorage.x;',
    'postMessage(1);',
    'export const t = Date.now();',
  ])('bans browser and clock globals: %s', (code) => expectViolation(code, file, 'no-restricted-globals'));

  it.each([
    'import x from "../browser/platform/clock.js"; export { x };',
    'import x from "../engine/core/step.js"; export { x };',
  ])('reaches the engine only through its public entry: %s', (code) =>
    expectViolation(code, file, 'local/import-boundary'));

  it('accepts clean runtime code', () =>
    expectClean('import { ACTIONS } from "../engine/contract/constants.js";\nexport const n = ACTIONS.length;\n', file));
});

describe('runtime/sandbox/harness.js shape (AC-82, curried per SB-1)', () => {
  const file = 'runtime/sandbox/harness.js';

  it('allows exactly one parenthesized function expression', () =>
    expectClean(
      '(function agentHarness(scope, rngAt) {\n  "use strict";\n  return function receiveStudentFactory(studentFactory) {\n' +
        '    return [scope, rngAt, studentFactory];\n  };\n});\n',
      file,
    ));

  it('rejects a second top-level statement', () =>
    expectViolation('(function agentHarness(scope) { return scope; });\nvar extra = 1;\n', file, 'no-restricted-syntax'));

  it('rejects a free self (must use the scope parameter)', () =>
    expectViolation('(function agentHarness(scope) { return self || scope; });\n', file, 'no-undef'));
});

describe('ui/model/ boundaries (AC-88)', () => {
  const file = 'ui/model/__probe__.js';

  it.each([
    'export const b = document.body;',
    'export const w = window.x;',
    'requestAnimationFrame(() => {});',
    'export const e = new KeyboardEvent("k");',
  ])('has no DOM: %s', (code) => expectViolation(code, file, UNDEF_OR_RESTRICTED));

  it.each([
    'import x from "../../browser/storage/local-storage.js"; export { x };',
    'import x from "../dom/dom.js"; export { x };',
  ])('never imports browser/ or ui/dom: %s', (code) => expectViolation(code, file, 'local/import-boundary'));

  it('accepts clean ui/model code', () =>
    expectClean('import { SPEEDS } from "../../engine/contract/constants.js";\nexport const fastest = SPEEDS[SPEEDS.length - 1];\n', file));
});

describe('browser/ boundaries', () => {
  it('accepts the raw harness import and browser globals', () =>
    expectClean(
      'import harness from "../../runtime/sandbox/harness.js?raw";\nexport const size = harness.length + performance.now();\n',
      'browser/sandbox/__probe__.js',
    ));

  it('reaches the runtime only through its public entry or the sandbox folder', () =>
    expectViolation('import x from "../../runtime/agent-host.js"; export { x };', 'browser/sandbox/__probe__.js', 'local/import-boundary'));
});

describe('ui/dom/ boundaries (AC-89)', () => {
  const file = 'ui/dom/__probe__.js';

  it.each(['alert(1);', 'confirm("x");', 'window.prompt("x");'])('bans blocking dialogs: %s', (code) =>
    expectViolation(code, file, 'no-alert'));

  it('reaches the runtime only through runtime/index.js', () =>
    expectViolation('import x from "../../runtime/agent-host.js"; export { x };', file, 'local/import-boundary'));

  it('accepts docs, maps and the repository URL', () =>
    expectClean(
      'import docs from "../../docs/algorithm-api.md?raw";\nimport map from "../../maps/default.json";\n' +
        'export const info = [docs, map, document.title, __APP_REPOSITORY_URL__];\n',
      file,
    ));
});

describe('examples/ as student scripts (AC-33)', () => {
  const file = 'examples/__probe__.js';

  it.each(['fetch("x");', 'setTimeout(() => {});'])('only guaranteed globals: %s', (code) =>
    expectViolation(code, file, 'no-undef'));

  it('accepts a clean student file', () =>
    expectClean(
      'function decideMove(state) {\n  console.log(state.tick);\n  return state.availableMoves[0] || "STAY";\n}\n',
      file,
    ));
});

describe('repository hygiene', () => {
  const pkg = JSON.parse(readFileSync(at('package.json'), 'utf8'));

  it('keeps the locked verification scripts (AC-64)', () => {
    expect(pkg.scripts.test).toBe('vitest run');
    expect(pkg.scripts.lint).toBe('eslint . --max-warnings=0');
    expect(pkg.scripts.build).toBe('vite build');
  });

  it('uses no POSIX-only script syntax (AC-63)', () => {
    for (const [name, script] of Object.entries(pkg.scripts)) {
      expect(script, name).not.toMatch(/rm -rf|rimraf/);
      expect(script, name).not.toMatch(/^\s*[A-Z_][A-Z0-9_]*=\S*\s/);
    }
  });

  it('declares the Node version (AC-63)', () => {
    expect(pkg.engines?.node).toBeTruthy();
    expect(existsSync(at('.nvmrc'))).toBe(true);
  });

  it('uses Vitest and no other test framework (AC-64)', () => {
    const dev = Object.keys(pkg.devDependencies ?? {});
    const all = [...dev, ...Object.keys(pkg.dependencies ?? {})];
    expect(dev).toContain('vitest');
    for (const banned of ['playwright', '@playwright/test', 'jsdom', 'happy-dom']) expect(all).not.toContain(banned);
    expect(all.filter((name) => name.startsWith('@vitest/browser'))).toEqual([]);
  });

  it('is MIT licensed (AC-59)', () => {
    expect(pkg.license).toBe('MIT');
    expect(readFileSync(at('LICENSE'), 'utf8')).toContain('Copyright (c) 2026 MazeMind Arena contributors');
  });
});
