// Composer (api-contract §H.1) and the shared-core property of AC-82: the composed text is one classic script,
// studentLineOffset maps engine line numbers back to the student file (R-1), and the embedded mulberry32At is
// self-contained. "Lock down first" (SB-1): text that escapes the student factory runs only after the lockdown,
// and Math.random and crypto throw until boot. The last block smoke-tests the harness in a bare vm context; the
// full contract is in harness-contract.test.js.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { deriveStreamKey, mulberry32At } from '../../engine/core/rng.js';
import { composeAgentScript, mapBootedLine, toStudentLine } from '../../runtime/sandbox/compose.js';
import { LOCKDOWN_NAMES, openSandbox } from '../support/vm-executor.js';

const harnessSource = readFileSync(new URL('../../runtime/sandbox/harness.js', import.meta.url), 'utf8');
const rngSource = mulberry32At.toString();
const STUB_HARNESS = '(function agentHarness(scope, rngAt) {\n  "use strict";\n  return function (studentFactory) { return [scope, rngAt, studentFactory]; };\n})';

const SUFFIX =
  '\n;return { decideMove: typeof decideMove === "function" ? decideMove : undefined,\n' +
  '          init: typeof init === "function" ? init : undefined };\n' +
  '});\n';

/** Line reported by V8 for a SyntaxError thrown while compiling `source` as `agent.js`. */
function syntaxErrorLine(source) {
  try {
    new vm.Script(source, { filename: 'agent.js' });
  } catch (error) {
    const match = /agent\.js:(\d+)/.exec(String(error.stack));
    return { name: error.name, line: match ? Number(match[1]) : null };
  }
  return null;
}

describe('composeAgentScript output (§H.1)', () => {
  it('joins harness, PRNG and student text exactly as the contract template', () => {
    const student = 'function decideMove(state) {\n  return "STAY";\n}';
    const { source } = composeAgentScript(STUB_HARNESS, rngSource, student);
    expect(source).toBe(`${STUB_HARNESS}(self, ${rngSource})(function () {\n${student}${SUFFIX}`);
  });

  it('starts with the harness text verbatim and keeps the student text unchanged', () => {
    const student = 'var x = "$& $1 $$";\nfunction decideMove() { return "UP"; }\n';
    const { source } = composeAgentScript(harnessSource, rngSource, student);
    expect(source.startsWith(harnessSource)).toBe(true);
    expect(source).toContain(`function () {\n${student}\n;return {`);
  });

  it('is pure: the same inputs give the same output', () => {
    const a = composeAgentScript(harnessSource, rngSource, 'function decideMove() { return "UP"; }');
    const b = composeAgentScript(harnessSource, rngSource, 'function decideMove() { return "UP"; }');
    expect(b).toEqual(a);
  });

  it('counts the line breaks before the student text as studentLineOffset', () => {
    const { source, studentLineOffset } = composeAgentScript(harnessSource, rngSource, 'STUDENT_MARKER');
    const before = source.slice(0, source.indexOf('STUDENT_MARKER'));
    expect(studentLineOffset).toBe(before.split('\n').length - 1);
    expect(studentLineOffset).toBeGreaterThan(0);
  });

  it('counts CRLF once and U+2028 / U+2029 / lone CR as line breaks, as V8 does', () => {
    const harness = '// one\r\n// two // three // four\r(function agentHarness(scope, rngAt) {\n' +
      '  "use strict"; return function () { return [scope, rngAt]; };\n})';
    const { source, studentLineOffset } = composeAgentScript(harness, rngSource, 'var ok = 1;\nvar broken = ;\n');
    // 4 breaks in the comments + 2 in the function + the template's own line break after "function () {".
    const rngBreaks = rngSource.split('\n').length - 1;
    expect(studentLineOffset).toBe(4 + 2 + rngBreaks + 1);
    expect(syntaxErrorLine(source)).toEqual({ name: 'SyntaxError', line: studentLineOffset + 2 });
  });

  it.each([
    ['a non-string harness', () => composeAgentScript(undefined, rngSource, '')],
    ['a non-string rng source', () => composeAgentScript(harnessSource, mulberry32At, '')],
    ['a non-string student text', () => composeAgentScript(harnessSource, rngSource, null)],
    ['a harness with a trailing semicolon', () => composeAgentScript(`${STUB_HARNESS};\n`, rngSource, '')],
    ['an rng source that is not a function', () => composeAgentScript(harnessSource, '42', '')],
  ])('throws TypeError for %s', (_label, call) => {
    expect(call).toThrow(TypeError);
  });
});

describe('harness.js shape (AC-82, ADR-005)', () => {
  it('is one parenthesized function expression named agentHarness(scope, rngAt), curried (SB-1)', () => {
    const code = harnessSource.replace(/^(?:\s*\/\/[^\n]*\n)*/, '');
    expect(code.startsWith('(function agentHarness(scope, rngAt) {')).toBe(true);
    expect(harnessSource).toMatch(/\n {2}return function receiveStudentFactory\(factory\) \{\n/);
  });

  it('ends with the closing parenthesis and no semicolon, so the composer can call it', () => {
    expect(harnessSource.trimEnd().endsWith('})')).toBe(true);
  });

  it('evaluates to a function, without running anything, as a classic script', () => {
    const value = new vm.Script(harnessSource, { filename: 'harness.js' }).runInNewContext({});
    expect(typeof value).toBe('function');
    expect(value.name).toBe('agentHarness');
    expect(value.length).toBe(2);
  });
});

describe('the composed text is one classic script (AC-20, AC-82)', () => {
  it.each([
    ['a function declaration', 'function decideMove(state) { return "STAY"; }'],
    ['a const binding', 'const decideMove = (state) => "STAY";'],
    ['a let binding', 'let decideMove = function (state) { return "STAY"; };'],
    ['a var binding', 'var decideMove = function (state) { return "STAY"; };'],
    ['no trailing newline and a final line comment', 'function decideMove() { return "UP"; } // done'],
    ['no semicolons (ASI)', 'const a = 1\nconst decideMove = () => "UP"\n(a)'],
    ['an empty file', ''],
  ])('compiles under vm.Script with %s', (_label, student) => {
    const { source } = composeAgentScript(harnessSource, rngSource, student);
    expect(() => new vm.Script(source, { filename: 'agent.js' })).not.toThrow();
  });

  it('maps a student syntax error back to the student line through studentLineOffset', () => {
    const student = '// my agent\nfunction decideMove(state) {\n  return "STAY" +;\n}\n';
    const { source, studentLineOffset } = composeAgentScript(harnessSource, rngSource, student);
    const reported = syntaxErrorLine(source);
    expect(reported.name).toBe('SyntaxError');
    expect(reported.line - studentLineOffset).toBe(3);
  });

  it('rejects a static import, because a classic script cannot contain one (ES-module hint path)', () => {
    const student = 'import { helper } from "./helper.js";\nfunction decideMove() { return helper(); }\n';
    const { source, studentLineOffset } = composeAgentScript(harnessSource, rngSource, student);
    const reported = syntaxErrorLine(source);
    expect(reported.name).toBe('SyntaxError');
    expect(reported.line - studentLineOffset).toBe(1);
  });
});

describe('line mapping to the student file (R-1, R-6)', () => {
  it.each([
    ['an empty text', '', 1],
    ['one line', 'var a;', 1],
    ['one line and a final line break', 'var a;\n', 1],
    ['two lines', 'var a;\nvar b;', 2],
    ['CRLF line breaks', 'var a;\r\nvar b;\r\n', 2],
    ['an empty last line', 'var a;\n\n', 2],
    ['U+2028 and a lone CR', 'var a;\u2028var b;\rvar c;', 3],
  ])('counts the student lines of %s as an editor does', (_label, text, count) => {
    expect(composeAgentScript(STUB_HARNESS, rngSource, text).studentLineCount).toBe(count);
  });

  it('clamps a line past the student text to its last line, and still maps harness lines to null', () => {
    expect(toStudentLine(540, 528, 4)).toBe(4);
    expect(toStudentLine(532, 528, 4)).toBe(4);
    expect(toStudentLine(531, 528, 4)).toBe(3);
    expect(toStudentLine(528, 528, 4)).toBeNull();
    expect(toStudentLine(1.5, 528, 4)).toBeNull();
    expect(toStudentLine(540, 528)).toBe(12);
    expect(mapBootedLine({ v: 1, type: 'booted', ok: false, reason: 'load_error', message: 'x', line: 600 }, 528, 7))
      .toMatchObject({ line: 7 });
  });

  it('maps an unbalanced brace, which V8 reports in the template suffix, to the last student line', () => {
    const student = '// my agent\nfunction decideMove(state) {\n  return "STAY";\n';
    const { source, studentLineOffset, studentLineCount } = composeAgentScript(harnessSource, rngSource, student);
    const reported = syntaxErrorLine(source);
    expect(reported.name).toBe('SyntaxError');
    expect(reported.line - studentLineOffset).toBeGreaterThan(studentLineCount);
    expect(toStudentLine(reported.line, studentLineOffset, studentLineCount)).toBe(3);
  });

  it('subtracts studentLineOffset; 0 or less, or a non-integer, gives null', () => {
    expect(toStudentLine(531, 528)).toBe(3);
    expect(toStudentLine(529, 528)).toBe(1);
    expect(toStudentLine(528, 528)).toBeNull();
    expect(toStudentLine(12, 528)).toBeNull();
    for (const bad of [null, undefined, 0.5, '531', Number.NaN]) expect(toStudentLine(bad, 528)).toBeNull();
    expect(toStudentLine(531, undefined)).toBeNull();
  });

  it('rewrites only the line of a failed booted message', () => {
    const failed = { v: 1, type: 'booted', gameGen: 1, ctxGen: 2, ok: false, reason: 'load_error', message: 'x', line: 532 };
    expect(mapBootedLine(failed, 528)).toEqual({ ...failed, line: 4 });
    expect(failed.line).toBe(532);
    expect(mapBootedLine({ ...failed, line: 100 }, 528)).toEqual({ ...failed, line: null });
    for (const other of [
      { ...failed, line: null },
      { ...failed, line: 'x' },
      { v: 1, type: 'booted', ok: true, line: 600 },
      { v: 1, type: 'decision', ok: false, line: 600 },
      null, 'text', [1, 2],
    ]) {
      expect(mapBootedLine(other, 528)).toBe(other);
    }
    const inherited = Object.assign(Object.create({ type: 'booted', ok: false }), { line: 600 });
    expect(mapBootedLine(inherited, 528)).toBe(inherited);
  });

  it('maps a top-level throw in the real harness to the student line', () => {
    const { source, studentLineOffset } = composeAgentScript(harnessSource, rngSource, 'var a;\nvar b;\nthrow new Error("x");\n');
    expect(source.split('\n')[studentLineOffset + 2]).toBe('throw new Error("x");');
  });
});

describe('lock down first (SB-1): text that escapes the student factory', () => {
  // Runs as an argument expression after the student factory, or as a statement after the call: either way
  // after agentHarness(self, rngAt) has returned. It records what it can still reach in a global.
  const PROBE = [
    '(globalThis.escaped = JSON.stringify((function () {',
    '  var out = { reachable: [], random: null, getRandomValues: null, randomUUID: null, nativeCryptoOnChain: false };',
    `  ${JSON.stringify(LOCKDOWN_NAMES)}.forEach(function (n) {`,
    '    for (var o = globalThis; o; o = Object.getPrototypeOf(o)) {',
    '      if (Object.getOwnPropertyDescriptor(o, n)) { out.reachable.push(n); break; }',
    '    }',
    '  });',
    '  try { out.random = Math.random(); } catch (e) { out.random = e.message; }',
    '  try { crypto.getRandomValues(new Uint8Array(1)); out.getRandomValues = "drew"; } catch (e) { out.getRandomValues = e.message; }',
    '  try { out.randomUUID = crypto.randomUUID(); } catch (e) { out.randomUUID = e.message; }',
    '  for (var p = Object.getPrototypeOf(globalThis); p; p = Object.getPrototypeOf(p)) {',
    '    if (Object.getOwnPropertyDescriptor(p, "crypto")) out.nativeCryptoOnChain = true;',
    '  }',
    '  return out;',
    '})()))',
  ].join('\n');
  const NO_LOCKDOWN = '(function agentHarness(scope, rngAt) {\n  "use strict";\n  return function () {};\n})';

  function open(studentText, options = {}) {
    const messages = [];
    const errors = [];
    const sandbox = openSandbox(studentText, { ...options, onMessage: (m) => messages.push(m), onError: (e) => errors.push(e) });
    const boot = () => {
      const studentKey = deriveStreamKey(7, 'runner.student', 0);
      sandbox.post({ v: 1, type: 'boot', gameGen: 1, ctxGen: 1, mode: 'game', studentKey, rngCheck: mulberry32At(studentKey, 0),
        consoleLimits: { lines: 5, chars: 200 }, init: null });
    };
    return { sandbox, messages, errors, boot, escaped: () => JSON.parse(sandbox.evaluate('globalThis.escaped')) };
  }

  it('`}, expr, function () {` runs after the lockdown, and Math.random and crypto throw before boot', () => {
    const run = open(`}, ${PROBE}, function () {\nfunction decideMove() { return "UP"; }`);
    expect(run.errors).toEqual([]);
    expect(run.messages).toEqual([]);
    const seen = run.escaped();
    expect(seen.reachable).toEqual([]);
    expect(seen.random).toBe('Math.random is not available until the agent has booted');
    expect(seen.getRandomValues).toBe('crypto.getRandomValues is not available until the agent has booted');
    expect(seen.randomUUID).toBe('crypto.randomUUID is not available until the agent has booted');
    expect(seen.nativeCryptoOnChain).toBe(false);
    // The factory the harness received is the empty function before the escape.
    run.boot();
    expect(run.messages.map((m) => [m.type, m.reason])).toEqual([['evaluated', undefined], ['booted', 'missing_function']]);
  });

  it('control: the same probe sees every capability under a harness that does not lock down', () => {
    const run = open(`}, ${PROBE}, function () {\nfunction decideMove() { return "UP"; }`, { harnessSource: NO_LOCKDOWN });
    const seen = run.escaped();
    expect([...seen.reachable].sort()).toEqual([...LOCKDOWN_NAMES].sort());
    expect(typeof seen.random).toBe('number');
    expect(seen.getRandomValues).toBe('drew');
    expect(seen.nativeCryptoOnChain).toBe(true);
  });

  it('a statement after the call (`}); expr; (function () {`) also runs after the lockdown', () => {
    const run = open(`});\n${PROBE};\n(function () {\nfunction decideMove() { return "UP"; }`);
    expect(run.errors).toEqual([]);
    const seen = run.escaped();
    expect(seen.reachable).toEqual([]);
    expect(seen.random).toMatch(/not available until the agent has booted/);
  });

  it('references saved before boot keep throwing; the seeded stream is used after boot', () => {
    const run = open([
      'function decideMove() {',
      '  var early;',
      '  try { globalThis.earlyRandom(); early = "drew"; } catch (e) { early = "threw"; }',
      '  console.log(early + " " + Math.random() + " " + (crypto === globalThis.earlyCrypto));',
      '  return "UP";',
      '}',
      'return { decideMove: decideMove };',
      '}, (globalThis.earlyRandom = Math.random, globalThis.earlyCrypto = crypto), function () {',
    ].join('\n'));
    run.boot();
    expect(run.messages.find((m) => m.type === 'booted')).toMatchObject({ ok: true, lockdownGaps: [] });
    run.sandbox.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 1, reqId: 1, observation: { tick: 0 } });
    const line = run.messages.find((m) => m.type === 'console').text;
    const studentKey = deriveStreamKey(7, 'runner.student', 0);
    expect(line).toBe(`threw ${mulberry32At(studentKey, 0) / 4294967296} false`);
    expect(run.messages.find((m) => m.type === 'decision')).toMatchObject({ ok: true, action: 'UP' });
  });

  it('calling the harness result (`})(function () {`) gets nothing callable: the script stops before boot', () => {
    const run = open('})(function () {\nfunction decideMove() { return "UP"; }');
    expect(run.errors).toHaveLength(1);
    expect(run.errors[0].message).toMatch(/^Uncaught TypeError: /);
    expect(run.sandbox.state).toBe('dead');
  });
});

describe('mulberry32At.toString() is self-contained (AC-82, ADR-006)', () => {
  it('gives the engine values when evaluated in a fresh vm context', () => {
    const embedded = vm.runInNewContext(`(${rngSource})`, Object.create(null));
    for (const key of [0, 12345, 0x5af8808e, 0x99f05f70, 4294967295]) {
      for (let i = 0; i < 100; i += 1) expect(embedded(key, i)).toBe(mulberry32At(key, i));
    }
    expect([0, 1, 2].map((i) => embedded(12345, i))).toEqual([4207900869, 1317490944, 2079646450]);
    expect(embedded(deriveStreamKey(0, 'runner.student', 1), 0)).toBe(2299843243);
  });
});

/**
 * Minimal local runner for the smoke block below (stubs as plain own properties of a bare context). The Node
 * executor with the worker-like global (`loadAgentSource`, `createVmExecutorFactory`) is test/support/vm-executor.js.
 */
function runComposed(studentText, { consoleLimits = { lines: 5, chars: 200 } } = {}) {
  const { source, studentLineOffset } = composeAgentScript(harnessSource, rngSource, studentText);
  const sent = [];
  const listeners = new Map();
  const context = vm.createContext({});
  const inner = vm.runInContext('globalThis', context);
  Object.assign(context, {
    postMessage: (message) => sent.push(structuredClone(message)),
    addEventListener: (type, listener) => listeners.set(type, listener),
    performance: { now: () => performance.now() },
    // Stub capabilities that the lockdown must remove (AC-25).
    setTimeout: () => 0,
    setInterval: () => 0,
    clearTimeout: () => undefined,
    clearInterval: () => undefined,
    queueMicrotask: () => undefined,
    fetch: () => undefined,
    importScripts: () => undefined,
    navigator: { userAgent: 'stub' },
  });
  context.self = inner;
  new vm.Script(source, { filename: 'agent.js' }).runInContext(context, { timeout: 1000 });
  const deliver = (message) => listeners.get('message')({ data: structuredClone(message) });
  const studentKey = deriveStreamKey(42, 'runner.student', 0);
  return {
    sent,
    context,
    studentKey,
    studentLineOffset,
    deliver,
    boot(mode = 'game', init = { observation: { tick: 0, reason: 'start' } }, rngCheck = mulberry32At(studentKey, 0)) {
      deliver({ v: 1, type: 'boot', gameGen: 3, ctxGen: 7, mode, studentKey, rngCheck, consoleLimits, init });
    },
    decide(reqId, observation) {
      deliver({ v: 1, type: 'decide', gameGen: 3, ctxGen: 7, reqId, observation });
    },
    ofType: (type) => sent.filter((m) => m.type === type),
  };
}

describe('harness end to end in a bare vm context (smoke; full contract in harness-contract.test.js)', () => {
  it('removes stub capabilities, defines Arena, and keeps working after deleting postMessage (S6, S7)', () => {
    const run = runComposed('function decideMove() { return "UP"; }');
    const probe = vm.runInContext(
      '[typeof setTimeout, typeof fetch, typeof importScripts, typeof navigator, typeof postMessage, ' +
        'Object.getOwnPropertyDescriptor(globalThis, "Arena")]',
      run.context,
    );
    expect(probe.slice(0, 5)).toEqual(['undefined', 'undefined', 'undefined', 'undefined', 'undefined']);
    expect(probe[5]).toMatchObject({ value: undefined, configurable: true });
    run.boot();
    run.decide(1, { tick: 0 });
    expect(run.ofType('booted')).toEqual([
      expect.objectContaining({ v: 1, gameGen: 3, ctxGen: 7, ok: true, lockdownGaps: [], rngMismatch: false }),
    ]);
    expect(run.ofType('decision')).toEqual([expect.objectContaining({ reqId: 1, ok: true, action: 'UP' })]);
  });

  it('posts evaluated then booted, and runs init only in game mode', () => {
    const student = 'var inits = 0;\nfunction init(state) { inits += 1; console.log("init", state.reason, inits); }\n' +
      'function decideMove() { return "STAY"; }';
    const check = runComposed(student);
    check.boot('check', null);
    expect(check.sent.map((m) => m.type)).toEqual(['evaluated', 'booted']);
    expect(check.ofType('booted')[0]).toMatchObject({ ok: true, hasInit: true, initMs: null });

    const game = runComposed(student);
    game.boot('game', { observation: { tick: 0, reason: 'recovered' } });
    expect(game.sent.map((m) => m.type)).toEqual(['evaluated', 'console', 'booted']);
    expect(game.ofType('console')[0]).toMatchObject({ reqId: null, level: 'log', text: 'init recovered 1' });
  });

  it('reports missing_function, load_error with the student line, and init_error', () => {
    const missing = runComposed('var notTheEntryPoint = 1;');
    missing.boot();
    expect(missing.ofType('booted')[0]).toMatchObject({ ok: false, reason: 'missing_function' });

    const throwing = runComposed('var a = 1;\nvar b = 2;\nthrow new Error("top-level failure");\n');
    throwing.boot();
    const failed = throwing.ofType('booted')[0];
    expect(failed).toMatchObject({ ok: false, reason: 'load_error' });
    expect(failed.message).toContain('top-level failure');
    expect(failed.line - throwing.studentLineOffset).toBe(3);

    const badInit = runComposed('function init() { throw new Error("no"); }\nfunction decideMove() { return "UP"; }');
    badInit.boot();
    expect(badInit.ofType('booted')[0]).toMatchObject({ ok: false, reason: 'init_error' });
  });

  it('reduces decideMove results to an action, invalid_return or exception (AC-19, AC-26)', () => {
    const run = runComposed([
      'const answers = ["LEFT", "up", undefined, 3, new String("UP"), Promise.reject(new Error("x"))];',
      'function decideMove(state) {',
      '  if (state.tick === 6) throw new TypeError("boom");',
      '  return answers[state.tick];',
      '}',
    ].join('\n'));
    run.boot();
    for (let tick = 0; tick <= 6; tick += 1) run.decide(tick + 1, { tick });
    const decisions = run.ofType('decision');
    expect(decisions.map((d) => [d.reqId, d.ok, d.ok ? d.action : d.reason])).toEqual([
      [1, true, 'LEFT'],
      [2, false, 'invalid_return'],
      [3, false, 'invalid_return'],
      [4, false, 'invalid_return'],
      [5, false, 'invalid_return'],
      [6, false, 'invalid_return'],
      [7, false, 'exception'],
    ]);
    expect(decisions[5].message).toContain('Promise');
    expect(decisions[6].message).toContain('boom');
    for (const d of decisions) expect(Number.isFinite(d.elapsedMs) && d.elapsedMs >= 0).toBe(true);
  });

  it('seeds Math.random and crypto from one sequential stream (§A.7, S8)', () => {
    const run = runComposed([
      'function decideMove() {',
      '  const u32 = new Uint32Array(2);',
      '  console.log(JSON.stringify({ r: [Math.random(), Math.random()], u32: Array.from(crypto.getRandomValues(u32)),',
      '    uuid: crypto.randomUUID(), keys: Object.keys(crypto).sort() }));',
      '  return "STAY";',
      '}',
    ].join('\n'), { consoleLimits: { lines: 5, chars: 10000 } });
    run.boot();
    run.decide(1, { tick: 0 });
    const report = JSON.parse(run.ofType('console')[0].text);
    const at = (n) => mulberry32At(run.studentKey, n);
    expect(report.r).toEqual([at(0) / 4294967296, at(1) / 4294967296]);
    expect(report.u32).toEqual([at(2), at(3)]);
    expect(report.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(report.uuid.slice(0, 8)).toBe(at(4).toString(16).padStart(8, '0'));
    expect(report.keys).toEqual(['getRandomValues', 'randomUUID']);
  });

  it('flags a host rngCheck that does not match (sandbox_diagnostic input)', () => {
    const run = runComposed('function decideMove() { return "UP"; }');
    run.boot('game', null, 12345);
    expect(run.ofType('booted')[0]).toMatchObject({ ok: true, rngMismatch: true });
  });

  it('caps console output per request and reports dropped lines before the decision (AC-69)', () => {
    const run = runComposed('function decideMove() { for (let i = 0; i < 8; i += 1) console.log("x".repeat(250)); return "UP"; }');
    run.boot();
    run.decide(9, { tick: 0 });
    const types = run.sent.filter((m) => m.reqId === 9).map((m) => m.type);
    expect(types).toEqual(['console', 'console', 'console', 'console', 'console', 'console_dropped', 'decision']);
    expect(run.ofType('console')[0]).toMatchObject({ truncated: true, text: 'x'.repeat(200) });
    expect(run.ofType('console_dropped')[0]).toMatchObject({ reqId: 9, count: 3 });
  });

  it('hides harness locals from student code', () => {
    const run = runComposed(
      'function decideMove() { console.log([typeof scope, typeof rngAt, typeof studentFactory, typeof post, ' +
        'typeof agentHarness].join(",")); return "UP"; }',
    );
    run.boot();
    run.decide(1, { tick: 0 });
    expect(run.ofType('console')[0].text).toBe('undefined,undefined,undefined,undefined,undefined');
  });

  it('ignores a second boot, stale generations, other protocol versions and unknown types', () => {
    const run = runComposed('var calls = 0;\nfunction decideMove() { calls += 1; return calls === 1 ? "UP" : "DOWN"; }');
    run.boot();
    const afterBoot = run.sent.length;
    run.boot();
    run.deliver({ v: 1, type: 'decide', gameGen: 2, ctxGen: 7, reqId: 1, observation: { tick: 0 } });
    run.deliver({ v: 1, type: 'decide', gameGen: 3, ctxGen: 6, reqId: 1, observation: { tick: 0 } });
    run.deliver({ v: 2, type: 'decide', gameGen: 3, ctxGen: 7, reqId: 1, observation: { tick: 0 } });
    run.deliver({ v: 1, type: 'shutdown', gameGen: 3, ctxGen: 7 });
    run.deliver(null);
    expect(run.sent.length).toBe(afterBoot);
    run.decide(1, { tick: 0 });
    expect(run.ofType('decision')).toEqual([expect.objectContaining({ reqId: 1, ok: true, action: 'UP' })]);
  });

  it('never calls decideMove for a context booted in check mode', () => {
    const run = runComposed('function decideMove() { console.log("called"); return "UP"; }');
    run.boot('check', null);
    run.decide(1, { tick: 0 });
    expect(run.ofType('decision')).toEqual([]);
    expect(run.ofType('console')).toEqual([]);
  });
});
