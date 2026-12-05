// The student contract, run through the REAL harness and composer under the Node `vm` executor (api-contract §A,
// §H.3, §H.4; AC-20, AC-25, AC-26, AC-69, AC-80, AC-81, AC-82), plus the vm executor's own port obligations.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  buildObservation, createGameState, defaultConfig, deriveStreamKey, INIT_TIMEOUT_MS, mulberry32At,
} from '../../engine/index.js';
import { ES_MODULE_HINT } from '../../runtime/agent-source.js';
import { composeAgentScript } from '../../runtime/sandbox/compose.js';
import { DEFAULT_MAP, TEST_SEED } from '../support/configs.js';
import { createFakeTime } from '../support/fake-time.js';
import {
  createVmExecutorFactory, createVmTestSession, fileSelection, HANG_CPU_TIMEOUT_MS, HARNESS_SOURCE, loadAgentSource,
  LOCKDOWN_NAMES, openSandbox, readAgentFixture, RNG_SOURCE, VIRTUAL_CLOCK_STEP_MS,
} from '../support/vm-executor.js';

const CONFIG = defaultConfig();
const STATE = createGameState(DEFAULT_MAP, CONFIG);
const OBS = buildObservation(STATE, 'runner', CONFIG, { lastAction: null });
const INIT_OBS = { ...OBS, reason: 'start' };
const U32 = 4294967296;

/** Loads `text`, boots a game context with init, and answers one decision. */
function play(text, options) {
  const agent = loadAgentSource(text, undefined, options);
  if (!agent.ok) return { agent, booted: null, decision: null };
  const booted = agent.init(INIT_OBS);
  const decision = agent.decide(OBS);
  return { agent, booted, decision };
}

const consoleTexts = (agent) => agent.messages.filter((m) => m.type === 'console').map((m) => m.text);

describe('both executors run the identical composed text (AC-82)', () => {
  it('uses the exact bytes of runtime/sandbox/harness.js and mulberry32At.toString()', () => {
    expect(HARNESS_SOURCE).toBe(readFileSync(new URL('../../runtime/sandbox/harness.js', import.meta.url), 'utf8'));
    expect(RNG_SOURCE).toBe(mulberry32At.toString());
    const text = 'function decideMove() { return "UP"; }';
    const sandbox = openSandbox(text, { onMessage() {}, onError() {} });
    expect(sandbox.studentLineOffset).toBe(composeAgentScript(HARNESS_SOURCE, RNG_SOURCE, text).studentLineOffset);
  });
});

describe('the decideMove entry point (AC-20, §A.1)', () => {
  it.each([
    ['a function declaration', 'function decideMove(state) { return state.availableMoves[0]; }'],
    ['a const binding', 'const decideMove = (state) => state.availableMoves[0];'],
    ['a let binding', 'let decideMove = function (state) { return state.availableMoves[0]; };'],
    ['a var binding', 'var decideMove = function (state) { return state.availableMoves[0]; };'],
    ['a top-level return of the entries (SB-3)', 'return { decideMove: function () { return "' + OBS.availableMoves[0] + '"; } };'],
  ])('works as %s', (_label, text) => {
    const { agent, booted, decision } = play(text);
    expect(agent.ok).toBe(true);
    expect(booted).toMatchObject({ ok: true, hasInit: false, initMs: null, lockdownGaps: [], rngMismatch: false });
    expect(decision).toMatchObject({ type: 'decision', reqId: 1, ok: true, action: OBS.availableMoves[0] });
  });

  it('ignores reassigning decideMove after load (SB-3)', () => {
    const { agent, decision } = play('var n = 0;\nfunction decideMove() { n += 1; decideMove = function () { return "DOWN"; }; return "UP"; }');
    expect(decision.action).toBe('UP');
    expect(agent.decide(OBS).action).toBe('UP');
  });

  it.each([
    ['an empty file', ''],
    ['a decideMove that is not a function', 'var decideMove = "UP";'],
    ['a different name', 'function decide() { return "UP"; }'],
  ])('gives missing_function for %s', (_label, text) => {
    expect(loadAgentSource(text)).toMatchObject({ ok: false, reason: 'missing_function', line: null });
  });

  it.each([
    ['import', 'import { a } from "./a.js";\nfunction decideMove() { return a; }', 1],
    ['export', '// mine\nexport function decideMove() { return "UP"; }', 2],
  ])('adds the ES-module hint to a static %s (load_error, student line)', (_label, text, line) => {
    const result = loadAgentSource(text);
    expect(result).toMatchObject({ ok: false, reason: 'load_error', line });
    expect(result.message).toContain(`Syntax error on line ${line}`);
    expect(result.message).toContain(ES_MODULE_HINT);
  });

  it('shows the hint in the Players view through a session', () => {
    const t = createVmTestSession();
    t.session.selectAgent('runner', fileSelection('runner.js', readAgentFixture('import-statement')));
    t.time.runAll();
    expect(t.view().agents.runner).toMatchObject({ status: 'error', reason: 'load_error' });
    expect(t.view().agents.runner.message).toMatch(/^Syntax error on line 1: SyntaxError: Cannot use import statement/);
    expect(t.view().agents.runner.message).toContain(ES_MODULE_HINT);
  });

  it('reports an unbalanced brace on the last student line (R-6)', () => {
    const result = loadAgentSource('function decideMove(state) {\n  return "UP";\n');
    expect(result).toMatchObject({ ok: false, reason: 'load_error', line: 2 });
    expect(result.message).toMatch(/^Syntax error on line 2: SyntaxError: /);
  });

  it('reports a top-level throw as load_error with the student line, and require as a ReferenceError', () => {
    expect(loadAgentSource('var a = 1;\n\nthrow new RangeError("nope");')).toEqual({
      ok: false, reason: 'load_error', message: 'Top-level code threw: RangeError: nope', line: 3,
    });
    expect(loadAgentSource('const fs = require("fs");\nfunction decideMove() {}')).toMatchObject({
      ok: false, reason: 'load_error', line: 1, message: expect.stringContaining('ReferenceError'),
    });
  });
});

describe('top-level console output is logged once, from the game context (R-7)', () => {
  it('shows nothing from the load check, then each top-level line once per game context', () => {
    const t = createVmTestSession({ config: { maxTicks: 100 } });
    t.session.selectAgent('runner', fileSelection('runner.js',
      'console.log("top-level line");\nconsole.warn("second line");\nfunction decideMove(s) { return s.availableMoves[0]; }'));
    t.time.runAll();
    expect(t.view().agents.runner.status).toBe('ok');
    expect(t.events.filter((e) => e.category === 'runner').map((e) => e.type)).toEqual(['loaded']);
    t.session.start();
    t.runToTick(3);
    const lines = t.eventsOf('runner', 'console');
    expect(lines.map((e) => [e.payload.level, e.payload.text])).toEqual([['log', 'top-level line'], ['warn', 'second line']]);
    expect(lines.every((e) => e.gameGen === 1)).toBe(true);
  });
});

describe('init (AC-80, §A.4)', () => {
  it('runs once per context, after top-level code, with the observation plus reason; never in the load check', () => {
    const text = [
      'var order = ["top"];',
      'function init(state) { order.push("init:" + state.reason + ":" + state.tick); console.log(order.join(",")); }',
      'function decideMove(state) { order.push("decide"); console.log(order.join(",")); return "STAY"; }',
    ].join('\n');
    const agent = loadAgentSource(text);
    expect(agent).toMatchObject({ ok: true, hasInit: true });
    expect(agent.checkMessages.map((m) => m.type)).toEqual(['evaluated', 'booted']);
    expect(agent.checkMessages[1]).toMatchObject({ ok: true, hasInit: true, initMs: null });
    const booted = agent.init({ ...OBS, reason: 'recovered' });
    expect(booted).toMatchObject({ ok: true, hasInit: true });
    expect(booted.initMs).toBeGreaterThanOrEqual(0);
    agent.decide(OBS);
    expect(consoleTexts(agent)).toEqual(['top,init:recovered:0', 'top,init:recovered:0,decide']);
  });

  it('a throwing init gives init_error with the student line; decide is then never answered', () => {
    const agent = loadAgentSource('function init() {\n  throw new Error("bad init");\n}\nfunction decideMove() { return "UP"; }');
    expect(agent.ok).toBe(true);
    expect(agent.init(INIT_OBS)).toMatchObject({ ok: false, reason: 'init_error', message: 'init threw: Error: bad init', line: 2 });
    expect(agent.decide(OBS)).toBeNull();
  });

  it('shares the 2,000 ms budget with top-level code: an init that never returns is init_error at Start', () => {
    const t = createVmTestSession({ cpuTimeoutMs: HANG_CPU_TIMEOUT_MS, config: { maxTicks: 100 } });
    t.session.selectAgent('runner', fileSelection('runner.js', readAgentFixture('loop-init')));
    t.time.runAll();
    expect(t.view().agents.runner.status).toBe('ok');
    t.session.start();
    t.time.advance(INIT_TIMEOUT_MS - 1);
    expect(t.view().game.tick).toBe(0);
    t.time.advance(1);
    expect(t.view().agents.runner).toMatchObject({ status: 'error', reason: 'init_error' });
    expect(t.view().agents.runner.message).toBe('Top-level code and init ran past the 2,000 ms load budget.');
  });
});

describe('globals (AC-81, §A.5)', () => {
  it('the globals-check fixture passes: removed timers absent, seeded APIs present, Arena undefined', () => {
    const { agent, booted, decision } = play(readAgentFixture('globals-check'));
    expect(booted.ok).toBe(true);
    expect(consoleTexts(agent)[0]).toBe('globals-check: ok');
    expect(decision.ok).toBe(true);
  });

  it('Arena is an undefined, configurable, non-enumerable own global', () => {
    const agent = loadAgentSource('function decideMove() { return "UP"; }');
    agent.init(INIT_OBS);
    expect(JSON.parse(agent.evaluate('JSON.stringify(Object.getOwnPropertyDescriptor(globalThis, "Arena"))')))
      .toEqual({ writable: false, enumerable: false, configurable: true });
    expect(agent.evaluate('"Arena" in globalThis && Arena === undefined')).toBe(true);
  });

  it('eval and Function(...) throw EvalError, as under the CSP (spike S5)', () => {
    const { decision } = play('function decideMove() { return Function("return this")(); }');
    expect(decision).toMatchObject({ ok: false, reason: 'exception' });
    expect(decision.message).toMatch(/^decideMove threw: EvalError: /);
  });

  it('every denylisted name is a stand-in before the harness runs and unreachable after it (AC-25)', () => {
    const control = openSandbox('function decideMove() {}', {
      harnessSource: '(function agentHarness(scope, rngAt) {\n  return function () {};\n})', onMessage() {}, onError() {},
    });
    const reach = (sandbox) => JSON.parse(sandbox.evaluate(`JSON.stringify(${JSON.stringify(LOCKDOWN_NAMES)}.filter(function (n) {
      for (var o = globalThis; o; o = Object.getPrototypeOf(o)) if (Object.getOwnPropertyDescriptor(o, n)) return true;
      return false;
    }))`));
    expect(reach(control)).toEqual([...LOCKDOWN_NAMES]);
    const real = openSandbox('function decideMove() {}', { onMessage() {}, onError() {} });
    expect(reach(real)).toEqual([]);
  });
});

describe('seeded Math.random and crypto (§A.7, AC-29)', () => {
  const studentKey = deriveStreamKey(TEST_SEED, 'runner.student', 0);
  const at = (n) => mulberry32At(studentKey, n);
  const big = (hi, lo) => (BigInt(at(hi)) << 32n) | BigInt(at(lo));

  function uuidFrom(first) {
    const bytes = [];
    for (let w = 0; w < 4; w += 1) {
      const v = at(first + w);
      bytes.push(v >>> 24, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF);
    }
    bytes[6] = (bytes[6] & 0x0F) | 0x40;
    bytes[8] = (bytes[8] & 0x3F) | 0x80;
    const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  it('follows the exact draw rules for every integer TypedArray, randomUUID and the errors', () => {
    const probe = [
      'function decideMove() {',
      '  var out = {};',
      '  out.random = Math.random();',
      '  out.i8 = Array.from(crypto.getRandomValues(new Int8Array(2)));',
      '  out.u8 = Array.from(crypto.getRandomValues(new Uint8Array(1)));',
      '  out.u8c = Array.from(crypto.getRandomValues(new Uint8ClampedArray(1)));',
      '  out.i16 = Array.from(crypto.getRandomValues(new Int16Array(1)));',
      '  out.u16 = Array.from(crypto.getRandomValues(new Uint16Array(1)));',
      '  out.i32 = Array.from(crypto.getRandomValues(new Int32Array(1)));',
      '  out.u32 = Array.from(crypto.getRandomValues(new Uint32Array(1)));',
      '  out.b64 = crypto.getRandomValues(new BigUint64Array(1))[0].toString();',
      '  out.bi64 = crypto.getRandomValues(new BigInt64Array(1))[0].toString();',
      '  var a = new Uint8Array(3); out.same = crypto.getRandomValues(a) === a; out.a = Array.from(a);',
      '  out.uuid = crypto.randomUUID();',
      '  try { crypto.getRandomValues(new Float64Array(1)); } catch (e) { out.float = e.name; }',
      '  try { crypto.getRandomValues(new DataView(new ArrayBuffer(4))); } catch (e) { out.view = e.name; }',
      '  try { crypto.getRandomValues(new Uint8Array(65537)); } catch (e) { out.quota = e.name + ":" + (e instanceof Error); }',
      '  out.after = Math.random();',
      '  out.keys = Object.keys(crypto).sort();',
      '  globalThis.report = JSON.stringify(out);',
      '  return "STAY";',
      '}',
    ].join('\n');
    const agent = loadAgentSource(probe);
    agent.init(INIT_OBS);
    expect(agent.decide(OBS)).toMatchObject({ ok: true, action: 'STAY' });
    const out = JSON.parse(agent.evaluate('globalThis.report'));
    expect(out).toEqual({
      random: at(0) / U32,
      i8: [((at(1) & 0xFF) << 24) >> 24, ((at(2) & 0xFF) << 24) >> 24],
      u8: [at(3) & 0xFF],
      u8c: [at(4) & 0xFF],
      i16: [((at(5) & 0xFFFF) << 16) >> 16],
      u16: [at(6) & 0xFFFF],
      i32: [at(7) | 0],
      u32: [at(8)],
      b64: big(9, 10).toString(),
      bi64: BigInt.asIntN(64, big(11, 12)).toString(),
      same: true,
      a: [at(13) & 0xFF, at(14) & 0xFF, at(15) & 0xFF],
      uuid: uuidFrom(16),
      float: 'TypeError',
      view: 'TypeError',
      quota: 'QuotaExceededError:true',
      after: at(20) / U32,
      keys: ['getRandomValues', 'randomUUID'],
    });
  });

  it('seeds top-level code too, from the key of (seed, role, context index)', () => {
    const agent = loadAgentSource('var first = Math.random();\nfunction decideMove() { console.log(String(first)); return "UP"; }',
      undefined, { seed: 99, role: 'virus', contextIndex: 2 });
    expect(agent.studentKey).toBe(deriveStreamKey(99, 'virus.student', 2));
    agent.init({ ...OBS, reason: 'recovered' });
    agent.decide(OBS);
    expect(consoleTexts(agent)).toEqual([String(mulberry32At(agent.studentKey, 0) / U32)]);
  });

  it('flags a host rngCheck that does not match the embedded generator (sandbox_diagnostic input)', () => {
    const messages = [];
    const sandbox = openSandbox('function decideMove() { return "UP"; }', { onMessage: (m) => messages.push(m), onError() {} });
    sandbox.post({ v: 1, type: 'boot', gameGen: 1, ctxGen: 1, mode: 'check', studentKey, rngCheck: (at(0) ^ 1) >>> 0,
      consoleLimits: { lines: 5, chars: 200 }, init: null });
    expect(messages.find((m) => m.type === 'booted')).toMatchObject({ ok: true, rngMismatch: true });
  });
});

describe('crypto is removed from the prototype chain (SB-2, §H.3 step 2)', () => {
  it('after boot, crypto is the seeded own property and no prototype holds the native getter', () => {
    const agent = loadAgentSource('function decideMove() { return "UP"; }');
    expect(agent.init(INIT_OBS)).toMatchObject({ ok: true, lockdownGaps: [] });
    const seen = JSON.parse(agent.evaluate(`JSON.stringify({
      own: (function () { var d = Object.getOwnPropertyDescriptor(globalThis, "crypto"); return !!d && "value" in d; })(),
      onChain: (function () { for (var p = Object.getPrototypeOf(globalThis); p; p = Object.getPrototypeOf(p)) {
        if (Object.getOwnPropertyDescriptor(p, "crypto")) return true; } return false; })(),
      subtle: typeof crypto.subtle,
    })`));
    expect(seen).toEqual({ own: true, onChain: false, subtle: 'undefined' });
  });

  /** A bare context whose crypto lives where the test puts it, to reach the harness's fallback paths. */
  function bareContext(setup) {
    const sent = [];
    const listeners = [];
    const context = vm.createContext({});
    vm.runInContext(setup, context);
    Object.assign(context, {
      postMessage: (m) => sent.push(structuredClone(m)),
      addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); },
      performance: { now: () => performance.now() },
    });
    context.self = vm.runInContext('globalThis', context);
    const { source } = composeAgentScript(HARNESS_SOURCE, RNG_SOURCE, 'function decideMove() { return "STAY"; }');
    new vm.Script(source).runInContext(context);
    const key = deriveStreamKey(1, 'runner.student', 0);
    for (const fn of listeners) {
      fn({ data: { v: 1, type: 'boot', gameGen: 1, ctxGen: 1, mode: 'game', studentKey: key, rngCheck: mulberry32At(key, 0),
        consoleLimits: { lines: 5, chars: 200 }, init: null } });
    }
    return { sent, context, key };
  }

  it('reports crypto as a lockdown gap when a prototype refuses to give up its getter', () => {
    const run = bareContext(`
      var proto = Object.create(Object.getPrototypeOf(globalThis));
      Object.defineProperty(proto, "crypto", { get: function () { return { getRandomValues: function (a) { return a; } }; },
        configurable: false });
      Object.setPrototypeOf(globalThis, proto);`);
    expect(run.sent.find((m) => m.type === 'booted')).toMatchObject({ ok: true, lockdownGaps: ['crypto'] });
  });

  it('falls back to patching the native object when the global crypto cannot be shadowed (spike S8 fallback)', () => {
    const run = bareContext(`
      Object.defineProperty(globalThis, "crypto", { value: { getRandomValues: null, randomUUID: null }, writable: false,
        configurable: false });`);
    expect(run.sent.find((m) => m.type === 'booted')).toMatchObject({ ok: true, lockdownGaps: ['crypto'] });
    const drawn = vm.runInContext('crypto.getRandomValues(new Uint32Array(1))[0]', run.context);
    expect(drawn).toBe(mulberry32At(run.key, 0));
  });
});

describe('console streaming (AC-69, §A.9)', () => {
  it('formats values, caps 5 lines × 200 characters per request, and counts the dropped lines', () => {
    const { agent, decision } = play(readAgentFixture('console-flood'));
    expect(decision.ok).toBe(true);
    const lines = agent.messages.filter((m) => m.reqId === 1 && m.type !== 'decision');
    expect(lines.map((m) => [m.type, m.level, m.text, m.truncated, m.count])).toEqual([
      ['console', 'log', 'x'.repeat(200), true, undefined],
      ['console', 'info', 'info 42 true null undefined', false, undefined],
      ['console', 'warn', `{"tick":${OBS.tick},"nested":{"ok":true}}`, false, undefined],
      ['console', 'error', '[Function namedHelper]', false, undefined],
      ['console', 'debug', '[object Object]', false, undefined],
      ['console_dropped', undefined, undefined, undefined, 5],
    ]);
    // Each request gets a fresh allowance.
    agent.decide(OBS);
    expect(agent.messages.filter((m) => m.reqId === 2 && m.type === 'console')).toHaveLength(5);
  });

  it('streams lines as they are produced, so output from a decision that never finishes still arrives', () => {
    const agent = loadAgentSource('function decideMove() { console.log("before the loop"); while (true) {} }', undefined, { cpuTimeoutMs: HANG_CPU_TIMEOUT_MS });
    agent.init(INIT_OBS);
    expect(agent.decide(OBS)).toBeNull();
    expect(agent.busy).toBe(true);
    expect(agent.messages.filter((m) => m.type === 'console')).toEqual([expect.objectContaining({ reqId: 1, text: 'before the loop' })]);
  });

  it('attributes boot-time output to reqId null', () => {
    const agent = loadAgentSource('console.warn("top");\nfunction init() { console.info("init"); }\nfunction decideMove() { return "UP"; }');
    agent.init(INIT_OBS);
    expect(agent.messages.filter((m) => m.type === 'console').map((m) => [m.reqId, m.level, m.text]))
      .toEqual([[null, 'warn', 'top'], [null, 'info', 'init']]);
  });
});

describe('decision results are reduced to primitives (AC-19, AC-26, §H.3 step 5)', () => {
  it.each([
    ['invalid-lowercase', 'invalid_return', 'the string "up"'],
    ['invalid-padded', 'invalid_return', 'the string " UP"'],
    ['invalid-undefined', 'invalid_return', 'undefined (is a return statement missing?)'],
    ['invalid-object', 'invalid_return', 'a value of type object'],
    ['invalid-string-object', 'invalid_return', 'a value of type object'],
    ['invalid-proxy', 'invalid_return', 'a value of type object'],
    ['invalid-promise-resolved', 'invalid_return', 'a Promise'],
    ['invalid-promise-rejected', 'invalid_return', 'a Promise'],
    ['invalid-async', 'invalid_return', 'a Promise'],
    ['decide-throws', 'exception', 'decideMove threw: Error: decideMove failed on purpose at tick 0'],
  ])('%s → %s', (name, reason, text) => {
    const { decision } = play(readAgentFixture(name));
    expect(decision).toMatchObject({ ok: false, reason });
    expect(decision.message).toContain(text);
    expect(decision.message.length).toBeLessThanOrEqual(500);
    expect(decision.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('cuts an exception message to 500 characters', () => {
    const { decision } = play('function decideMove() { throw new Error("e".repeat(2000)); }');
    expect(decision.message).toHaveLength(500);
  });
});

describe('the sandbox clock (vm executor)', () => {
  it('is virtual by default: each read advances it by one step, so elapsedMs counts reads, not wall time', () => {
    const { agent, booted, decision } = play('function decideMove() { for (var i = 0; i < 5; i += 1) performance.now(); return "UP"; }');
    expect(booted.ok).toBe(true);
    // The harness reads the clock before and after decideMove; the student reads it 5 times in between.
    expect(decision.elapsedMs).toBe(6 * VIRTUAL_CLOCK_STEP_MS);
    expect(agent.decide(OBS).elapsedMs).toBe(6 * VIRTUAL_CLOCK_STEP_MS);
    expect(play('function decideMove() { return "UP"; }').decision.elapsedMs).toBe(VIRTUAL_CLOCK_STEP_MS);
  });

  it('makes a busy-wait on performance.now() overrun the timeout deterministically (slow-sometimes, call-counter)', () => {
    const { decision } = play('function decideMove(s) { var t = performance.now(); while (performance.now() - t <= s.limits.decisionTimeoutMs + 10) {} return "UP"; }');
    expect(decision.elapsedMs).toBe(63);
  });

  it('can be the real clock instead, which measures wall time', () => {
    const { decision } = play('function decideMove() { var t = performance.now(); while (performance.now() - t < 20) {} return "UP"; }',
      { sandboxClock: 'real' });
    expect(decision.elapsedMs).toBeGreaterThanOrEqual(20);
    expect(() => loadAgentSource('function decideMove() {}', undefined, { sandboxClock: 'wall' })).toThrow(TypeError);
  });
});

describe('the vm executor port (§E.1, §H.4)', () => {
  function setup(options = {}) {
    const time = createFakeTime();
    const factory = createVmExecutorFactory({ clock: time.clock, scheduler: time.scheduler, ...options });
    const received = [];
    const errors = [];
    const spec = (text) => ({
      role: 'runner', program: { text }, onMessage: (m) => received.push(m), onError: (e) => errors.push(e),
    });
    return { time, factory, received, errors, spec };
  }
  const key = deriveStreamKey(TEST_SEED, 'runner.student', 0);
  const boot = (fields = {}) => ({ v: 1, type: 'boot', gameGen: 1, ctxGen: 1, mode: 'game', studentKey: key,
    rngCheck: mulberry32At(key, 0), consoleLimits: { lines: 5, chars: 200 }, init: null, ...fields });

  it('delivers every callback through the scheduler, never inside post(), as structured clones', () => {
    const t = setup();
    const executor = t.factory.create(t.spec('function decideMove(s) { return s.availableMoves[0]; }'));
    executor.post(boot());
    expect(t.received).toEqual([]);
    t.time.advance(1);
    expect(t.received.map((m) => m.type)).toEqual(['evaluated', 'booted']);
    expect(t.received[1]).not.toBe(t.factory.contexts[0].delivered[1]);
    executor.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 1, reqId: 1, observation: OBS });
    expect(t.received).toHaveLength(2);
    t.time.advance(1);
    expect(t.received[2]).toMatchObject({ type: 'decision', reqId: 1, ok: true, action: OBS.availableMoves[0] });
  });

  it('host messages arrive as objects of the context realm, and mutating them does not touch the host copy', () => {
    const t = setup();
    const executor = t.factory.create(t.spec('function decideMove(s) { s.map.length = 0; return s.map instanceof Array ? "UP" : "DOWN"; }'));
    executor.post(boot());
    const observation = structuredClone(OBS);
    executor.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 1, reqId: 1, observation });
    t.time.runAll();
    expect(t.received.find((m) => m.type === 'decision').action).toBe('UP');
    expect(observation.map).toHaveLength(OBS.height);
  });

  it('terminate() is idempotent and stops every later callback, including queued ones', () => {
    const t = setup();
    const executor = t.factory.create(t.spec('function decideMove() { return "UP"; }'));
    executor.post(boot());
    executor.terminate();
    executor.terminate();
    executor.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 1, reqId: 1, observation: OBS });
    t.time.runAll();
    expect(t.received).toEqual([]);
    expect(t.factory.contexts[0]).toMatchObject({ terminated: true, state: 'closed' });
    expect(t.factory.contexts[0].posted).toHaveLength(1);
  });

  it('a context stuck in a loop stays busy until terminated: later requests are not answered', () => {
    const t = setup({ cpuTimeoutMs: HANG_CPU_TIMEOUT_MS });
    const executor = t.factory.create(t.spec('var n = 0;\nfunction decideMove() { n += 1; if (n === 1) while (true) {} return "UP"; }'));
    executor.post(boot());
    executor.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 1, reqId: 1, observation: OBS });
    executor.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 1, reqId: 2, observation: OBS });
    t.time.runAll();
    expect(t.factory.contexts[0].state).toBe('busy');
    expect(t.received.filter((m) => m.type === 'decision')).toEqual([]);
  });

  it('reports a syntax error asynchronously as onError with the student line (R-1)', () => {
    const t = setup();
    t.factory.create(t.spec('// one\n// two\nfunction decideMove() {\n  return "UP" +;\n}'));
    expect(t.errors).toEqual([]);
    t.time.advance(1);
    expect(t.errors).toEqual([{ message: "SyntaxError: Unexpected token ';'", line: 4 }]);
  });

  it('rewrites booted.line to a student line (R-1)', () => {
    const t = setup();
    const executor = t.factory.create(t.spec('var a;\nvar b;\nthrow new Error("x");'));
    executor.post(boot());
    t.time.runAll();
    expect(t.received.find((m) => m.type === 'booted')).toMatchObject({ ok: false, reason: 'load_error', line: 3 });
  });

  it('reports an uncaught error in a student listener like a Worker error event (the host treats it as a crash)', () => {
    const t = setup();
    const executor = t.factory.create(t.spec([
      'function decideMove() { return "UP"; }',
      'addEventListener("message", function (e) {',
      '  if (e.data.type === "decide") throw new Error("listener failed");',
      '});',
    ].join('\n')));
    executor.post(boot());
    executor.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 1, reqId: 1, observation: OBS });
    t.time.runAll();
    expect(t.received.find((m) => m.type === 'decision')).toMatchObject({ ok: true });
    expect(t.errors).toEqual([{ message: 'Uncaught Error: listener failed', line: 3 }]);
  });

  it.each([['null'], ['throw']])('mode "%s" makes create() fail, which the session shows as sandbox_unavailable', (mode) => {
    const t = createVmTestSession();
    t.factory.mode = mode;
    t.session.selectAgent('runner', fileSelection('runner.js', 'function decideMove() { return "UP"; }'));
    t.time.runAll();
    expect(t.view().agents.runner).toMatchObject({ status: 'sandbox_unavailable', reason: 'sandbox_unavailable' });
  });
});
