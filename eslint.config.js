// SHARED — written by the orchestrator. Spec: docs/features/algorithm-battle-arena/02-planning/adr/005-lint-boundaries.md
// Layer boundaries are mechanical: each block below is one row of the ADR-005 rule matrix.
// Changing a boundary is a contract change — raise it with the maintainers, do not edit it in passing.
import js from '@eslint/js';
import globals from 'globals';
import importBoundary from './scripts/eslint/import-boundary.js';

const DIALOGS = ['alert', 'confirm', 'prompt'];

const ENGINE_BANNED_GLOBALS = [
  'window', 'document', 'self', 'globalThis', 'navigator', 'Worker', 'postMessage', 'setTimeout', 'setInterval',
  'setImmediate', 'queueMicrotask', 'requestAnimationFrame', 'Date', 'performance', 'crypto', 'process', 'require',
  'Buffer', 'fetch', 'Intl', 'Promise', 'console',
];

// The AC-77 list plus the purity extras (ADR-005, ADR-008).
const RUNTIME_BANNED_GLOBALS = [
  'window', 'document', 'self', 'navigator', 'Worker', 'postMessage', 'requestAnimationFrame', 'setTimeout',
  'setInterval', 'localStorage', 'indexedDB',
  'globalThis', 'Date', 'performance', 'crypto', 'fetch', 'process', 'require', 'Buffer', 'setImmediate',
  'queueMicrotask', 'Intl', 'Promise', 'console',
];

const UI_MODEL_BANNED_GLOBALS = [
  'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'requestAnimationFrame', 'self',
  'globalThis', 'Worker', 'fetch', 'console',
];

const PURE_RESTRICTED_PROPERTIES = [
  { object: 'Math', property: 'random', message: 'Use the seeded PRNG (engine/core/rng.js); Math.random breaks determinism (AC-1).' },
  ...['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'toLocaleUpperCase', 'toLocaleLowerCase', 'localeCompare']
    .map((property) => ({ property, message: 'Locale-dependent output breaks determinism (AC-1).' })),
];

const PURE_RESTRICTED_SYNTAX = [
  { selector: ':function[async=true]', message: 'No async functions in pure layers (AC-1, ADR-008).' },
  { selector: 'AwaitExpression', message: 'No await in pure layers (AC-1, ADR-008).' },
  { selector: 'ForOfStatement[await=true]', message: 'No for-await in pure layers (AC-1, ADR-008).' },
  { selector: "MetaProperty[meta.name='import']", message: 'No import.meta in pure layers (AC-1, AC-2).' },
  { selector: 'ImportExpression', message: 'No dynamic import() in pure layers (AC-1).' },
];

const HARNESS_RESTRICTED_SYNTAX = [
  ...PURE_RESTRICTED_SYNTAX,
  { selector: 'Program > :not(ExpressionStatement)', message: 'harness.js must be exactly one parenthesized function expression.' },
  { selector: 'Program > ExpressionStatement > :not(FunctionExpression)', message: 'harness.js must be exactly one parenthesized function expression.' },
];

const banned = (names) => ['error', ...[...new Set([...DIALOGS, ...names])]];
const boundary = (options) => ['error', options];

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'test/fixtures/agents/**'],
  },

  // Base layer, inherited by every block.
  js.configs.recommended,
  {
    plugins: { local: { rules: { 'import-boundary': importBoundary } } },
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: {} },
    rules: {
      'no-alert': 'error',
      'no-restricted-globals': banned([]),
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'prefer-const': 'error',
      eqeqeq: ['error', 'always'],
    },
  },

  // engine/ — pure, synchronous, deterministic (AC-1, AC-2).
  {
    files: ['engine/**/*.js'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': banned(ENGINE_BANNED_GLOBALS),
      'no-restricted-properties': ['error', ...PURE_RESTRICTED_PROPERTIES],
      'no-restricted-syntax': ['error', ...PURE_RESTRICTED_SYNTAX],
      'local/import-boundary': boundary({ allow: ['engine/'] }),
    },
  },

  // runtime/ — injected ports only, callback model, no browser globals (AC-77, ADR-008).
  {
    files: ['runtime/**/*.js'],
    ignores: ['runtime/sandbox/harness.js'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': banned(RUNTIME_BANNED_GLOBALS),
      'no-restricted-properties': ['error', ...PURE_RESTRICTED_PROPERTIES],
      'no-restricted-syntax': ['error', ...PURE_RESTRICTED_SYNTAX],
      'local/import-boundary': boundary({ allow: ['engine/index.js', 'engine/contract/', 'runtime/'] }),
    },
  },

  // runtime/sandbox/harness.js — one function expression, run as a classic script inside each sandbox (AC-82).
  {
    files: ['runtime/sandbox/harness.js'],
    languageOptions: { sourceType: 'script', globals: {} },
    rules: {
      'no-restricted-globals': banned(RUNTIME_BANNED_GLOBALS),
      'no-restricted-properties': ['error', ...PURE_RESTRICTED_PROPERTIES],
      'no-restricted-syntax': ['error', ...HARNESS_RESTRICTED_SYNTAX],
      'no-unused-expressions': 'off',
    },
  },

  // ui/model/ — UI decisions without the DOM (AC-88).
  {
    files: ['ui/model/**/*.js'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': banned(UI_MODEL_BANNED_GLOBALS),
      'local/import-boundary': boundary({ allow: ['engine/index.js', 'engine/contract/', 'ui/model/'] }),
    },
  },

  // browser/ — platform adapters (Worker, storage, files, clock).
  {
    files: ['browser/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      'local/import-boundary': boundary({
        allow: ['engine/index.js', 'engine/contract/', 'runtime/index.js', 'runtime/sandbox/', 'browser/'],
        allowQuery: ['raw'],
      }),
    },
  },

  // ui/dom/ — views; reach the backend only through its public entries.
  {
    files: ['ui/dom/**/*.js'],
    languageOptions: { globals: { ...globals.browser, __APP_REPOSITORY_URL__: 'readonly' } },
    rules: {
      'local/import-boundary': boundary({
        allow: ['engine/index.js', 'engine/contract/', 'runtime/index.js', 'browser/', 'ui/', 'maps/', 'examples/', 'docs/'],
        allowQuery: ['raw'],
        allowExtensions: ['.js', '.json', '.md'],
      }),
    },
  },

  // examples/ — the student-script view of the API (AC-33): classic script, guaranteed globals only.
  {
    files: ['examples/*.js'],
    languageOptions: { sourceType: 'script', globals: { console: 'readonly' } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^(decideMove|init)$' }],
    },
  },

  // spike/ — the cross-browser sandbox diagnostic page (ADR-004).
  {
    files: ['spike/**/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.worker } },
  },

  // Tooling and tests run in Node.
  {
    files: ['test/**/*.{js,mjs}', 'scripts/**/*.{js,mjs}', '*.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
];
