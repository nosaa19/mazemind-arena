// Node `vm` executor (api-contract §H.4, AC-82; test-strategy §2 "vm executor").
//
// It runs the REAL composed script: composeAgentScript(harness.js text, mulberry32At.toString(), student text), the
// identical text the browser Worker executor turns into a Blob. Each context is a fresh vm context shaped like a
// dedicated worker global, so the harness lockdown is exercised for real:
//   - operations and interface objects (timers, fetch, importScripts, postMessage, WebSocket, Worker, …) are own
//     properties of the global, and attributes (self, navigator, indexedDB, caches, crypto, performance,
//     onmessage, …) are accessors on a prototype between the global and Object.prototype, as WebIDL places them;
//   - `codeGeneration: { strings: false }` makes eval and Function(...) throw EvalError, like the CSP without
//     'unsafe-eval' (spike S5);
//   - `microtaskMode: "afterEvaluate"` runs each context's promise jobs right after every script run, inside the
//     same CPU `timeout`, like a worker's microtask checkpoint after each task;
//   - every function the student can reach is created inside the context, so no outer-realm Function constructor
//     leaks in, and host messages arrive as objects of the context's own realm.
//
// Port obligations (api-contract §E.1) hold: messages are structuredClone'd in both directions; callbacks are
// delivered through the injected scheduler, never inside post(); after terminate() nothing fires and terminate()
// is idempotent. A context that hits the CPU timeout (an infinite loop) stays "busy" until it is terminated: it
// answers nothing more, like a worker stuck in `while (true) {}`. Lines reported to the host are student lines
// (orchestrator decisions R-1, R-6): executor errors and `booted.line` are mapped with toStudentLine(), and a line
// past the student's text is clamped to its last line.
//
// Time inside the sandbox is VIRTUAL by default: each context's performance.now() starts at 0 and advances exactly
// 1 ms on every read (VIRTUAL_CLOCK_STEP_MS). The harness measures elapsedMs with that clock, so a decision's
// measured time counts clock reads, never wall time, and no outcome depends on how busy the machine is. A normal
// decision measures 1 ms; a fixture that busy-waits on performance.now() (slow-sometimes, call-counter) still
// overruns the timeout, deterministically. Pass `sandboxClock: "real"` for the host's real performance.now().
// The one remaining real-time mechanism is the CPU `timeout` that cuts off infinite loops: keep it generous
// (DEFAULT_CPU_TIMEOUT_MS) and use HANG_CPU_TIMEOUT_MS only in tests that run code which never returns.
//
// Known gap: Node reports a rejected promise that nobody handles to the whole process (Vitest fails the run), while
// the browser harness contains it with its `unhandledrejection` listener. Fixtures therefore handle their own
// floating promises; the browser behaviour is spike check S11.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { types } from 'node:util';
import vm from 'node:vm';
import { deriveStreamKey, mulberry32At } from '../../engine/index.js';
import { describeSyntaxError, utf8ByteLength } from '../../runtime/agent-source.js';
import { composeAgentScript, mapBootedLine, toStudentLine } from '../../runtime/sandbox/compose.js';
import { bootMessage, decideMessage } from '../../runtime/sandbox/protocol.js';
import { TEST_SEED } from './configs.js';
import { createTestSession } from './fake-time.js';

const REPO_ROOT = new URL('../../', import.meta.url);

/** The exact text of runtime/sandbox/harness.js, as the browser reads it with `?raw`. */
export const HARNESS_SOURCE = readFileSync(new URL('runtime/sandbox/harness.js', REPO_ROOT), 'utf8');
/** The embedded PRNG (api-contract §B.2). */
export const RNG_SOURCE = mulberry32At.toString();
/** File name the composed script is compiled under; stack frames and syntax errors name it. */
export const AGENT_FILENAME = 'agent.js';
/**
 * Wall time one script run may take before the context counts as stuck in an infinite loop. Generous, so ordinary
 * code is never cut off on a loaded machine (a cut-off context answers nothing more, like a stuck worker).
 */
export const DEFAULT_CPU_TIMEOUT_MS = 2000;
/**
 * For tests that deliberately run code that never returns: short enough to keep them quick, long enough that the
 * ordinary calls made by the same contexts are never cut off under CPU contention.
 */
export const HANG_CPU_TIMEOUT_MS = 500;
/** How far the virtual sandbox clock advances on each performance.now() read. */
export const VIRTUAL_CLOCK_STEP_MS = 1;
/** Sandbox clocks: "virtual" (deterministic, the default) or "real" (the host's performance.now). */
export const SANDBOX_CLOCKS = Object.freeze(['virtual', 'real']);
/** Fake-time delay between a message being posted and the other side receiving it. */
export const DEFAULT_LATENCY_MS = 1;

/** api-contract §A.5 "Removed before your code runs". */
export const REMOVED_GLOBALS = Object.freeze(['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
  'queueMicrotask', 'MessageChannel', 'MessagePort']);
/** api-contract §A.5 "Blocked". */
export const BLOCKED_GLOBALS = Object.freeze(['postMessage', 'close', 'importScripts', 'fetch', 'XMLHttpRequest',
  'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'Worker', 'SharedWorker', 'BroadcastChannel',
  'indexedDB', 'caches', 'navigator', 'requestAnimationFrame', 'cancelAnimationFrame', 'onmessage', 'onmessageerror']);
/** Every name the lockdown must make unreachable. */
export const LOCKDOWN_NAMES = Object.freeze([...REMOVED_GLOBALS, ...BLOCKED_GLOBALS]);

/** Where each stand-in capability lives in the worker-like global (WebIDL [Global] placement). */
const STAND_INS = Object.freeze({
  // Operations and interface objects: own properties of the global. postMessage is wired separately.
  own: [...REMOVED_GLOBALS, ...BLOCKED_GLOBALS.filter((n) => !['postMessage', 'indexedDB', 'caches', 'navigator',
    'onmessage', 'onmessageerror'].includes(n))],
  // Attributes: accessors on the prototype. onmessage / onmessageerror are handler attributes (setters).
  accessors: ['indexedDB', 'caches', 'navigator'],
});

const DISPATCH_KEY = '__mazemindVmDispatch';
const MAX_COMPILED = 64;
const MESSAGE_MAX = 500;

/**
 * Builds the worker-like global. Evaluated INSIDE the vm context from its source text, so it must not use anything
 * from module scope: everything arrives through its parameters.
 */
function setUpWorkerScope(sinks, standIns, dispatchKey, agentFilename) {
  'use strict';
  const global = globalThis;
  const apply = Reflect.apply;
  const defineProperty = Object.defineProperty;
  const parse = JSON.parse;
  const toText = String;
  const regExpExec = RegExp.prototype.exec;
  const post = sinks.post;
  const realNow = sinks.now;
  const frameLine = new RegExp(`${agentFilename.replace('.', '\\.')}:(\\d+)`);

  const listeners = { message: [], unhandledrejection: [] };
  let onmessageHandler = null;
  let onmessageerrorHandler = null;

  function standIn(name) {
    // Callable and constructible; returns a marker, so a capability the lockdown missed is visible in a test.
    const fn = function () {
      return { standIn: name };
    };
    defineProperty(fn, 'name', { value: name });
    return fn;
  }

  const scopePrototype = Object.create(Object.getPrototypeOf(global));
  const accessor = (name, get, set) => defineProperty(scopePrototype, name, { get, set, enumerable: true, configurable: true });
  const performance = { now: function now() { return realNow(); } };
  const nativeCrypto = {
    getRandomValues: function getRandomValues(array) {
      for (let i = 0; i < array.length; i += 1) array[i] = typeof array[i] === 'bigint' ? 7n : 7;
      return array;
    },
    randomUUID: function randomUUID() { return '00000000-0000-4000-8000-000000000000'; },
    subtle: {},
  };
  accessor('self', function self() { return global; });
  accessor('performance', function getPerformance() { return performance; });
  accessor('crypto', function getCrypto() { return nativeCrypto; });
  for (const name of standIns.accessors) {
    const value = name === 'navigator' ? { userAgent: 'mazemind-vm', storage: { getDirectory: standIn('getDirectory') } } : { open: standIn('open') };
    accessor(name, function get() { return value; });
  }
  accessor('onmessage', function get() { return onmessageHandler; }, function set(v) { onmessageHandler = typeof v === 'function' ? v : null; });
  accessor('onmessageerror', function get() { return onmessageerrorHandler; }, function set(v) { onmessageerrorHandler = typeof v === 'function' ? v : null; });
  if (!Reflect.setPrototypeOf(global, scopePrototype)) throw new Error('vm executor: cannot shape the global');

  const own = (name, value) => defineProperty(global, name, { value, writable: true, enumerable: true, configurable: true });
  for (const name of standIns.own) own(name, standIn(name));
  own('postMessage', function postMessage(message) { post(message); });
  own('addEventListener', function addEventListener(type, listener) {
    const list = type === 'message' || type === 'unhandledrejection' ? listeners[type] : null;
    if (list !== null && typeof listener === 'function' && list.indexOf(listener) === -1) list[list.length] = listener;
  });
  own('removeEventListener', function removeEventListener(type, listener) {
    const list = type === 'message' || type === 'unhandledrejection' ? listeners[type] : null;
    const index = list === null ? -1 : list.indexOf(listener);
    if (index !== -1) list.splice(index, 1);
  });
  // A devtools-like console for code that runs before boot replaces it (it prints nothing).
  own('console', { log() {}, info() {}, warn() {}, error() {}, debug() {} });

  // Describes a thrown value with primitives only, inside the context (so under the CPU timeout).
  function describe(error) {
    let message = 'Uncaught exception';
    let line = null;
    try {
      if (error !== null && (typeof error === 'object' || typeof error === 'function')) {
        message = `Uncaught ${toText(error.name)}: ${toText(error.message)}`;
        const stack = error.stack;
        if (typeof stack === 'string') {
          const match = apply(regExpExec, frameLine, [stack]);
          if (match !== null) line = +match[1];
        }
      } else {
        message = `Uncaught ${toText(error)}`;
      }
    } catch {
      // Keep the defaults.
    }
    return { message, line };
  }

  let pending = null;
  function dispatch() {
    const op = pending;
    pending = null;
    if (op === null) return null;
    if (op.kind === 'describe') return describe(op.value);
    let stopped = false;
    const event = {
      type: 'message',
      data: parse(op.text),
      preventDefault() {},
      stopImmediatePropagation() { stopped = true; },
    };
    let failure = null;
    const list = listeners.message;
    const count = list.length;
    const snapshot = [];
    for (let i = 0; i < count; i += 1) snapshot[i] = list[i];
    if (onmessageHandler !== null) snapshot[snapshot.length] = onmessageHandler;
    for (let i = 0; i < snapshot.length && !stopped; i += 1) {
      try {
        apply(snapshot[i], global, [event]);
      } catch (error) {
        // An uncaught error in a listener: a Worker would fire `error` at the host and keep running.
        if (failure === null) failure = describe(error);
      }
    }
    return failure;
  }
  defineProperty(global, dispatchKey, { value: dispatch, writable: false, enumerable: false, configurable: false });

  return {
    deliver(text) { pending = { kind: 'message', text }; },
    hold(value) { pending = { kind: 'describe', value }; },
  };
}

const SETUP_SCRIPT = new vm.Script(`(${setUpWorkerScope.toString()})`, { filename: 'vm-executor-setup.js' });
const DISPATCH_SCRIPT = new vm.Script(`this[${JSON.stringify(DISPATCH_KEY)}]()`, { filename: 'vm-executor-dispatch.js' });

/** @type {Map<string, { script: vm.Script | null, studentLineOffset: number, studentLineCount: number, syntaxError: { message: string, line: number | null } | null }>} */
const compiled = new Map();

function lineInAgent(stack) {
  const match = new RegExp(`${AGENT_FILENAME.replace('.', '\\.')}:(\\d+)`).exec(String(stack));
  return match === null ? null : Number(match[1]);
}

/** Composes and compiles a program once; vm.Script is context-free, so every context of a program reuses it. */
function compileAgent(text, harnessSource) {
  const key = harnessSource === HARNESS_SOURCE ? text : `${harnessSource}\u0000${text}`;
  const cached = compiled.get(key);
  if (cached !== undefined) return cached;
  const { source, studentLineOffset, studentLineCount } = composeAgentScript(harnessSource, RNG_SOURCE, text);
  let entry;
  try {
    entry = { script: new vm.Script(source, { filename: AGENT_FILENAME }), studentLineOffset, studentLineCount, syntaxError: null };
  } catch (error) {
    // Compile errors come from V8 in this realm: reading them runs no student code.
    entry = {
      script: null,
      studentLineOffset,
      studentLineCount,
      // `line` is a composed-script line here; openSandbox maps it like every other line it reports.
      syntaxError: { message: `${error.name}: ${error.message}`, line: lineInAgent(error.stack) },
    };
  }
  if (compiled.size >= MAX_COMPILED) compiled.clear();
  compiled.set(key, entry);
  return entry;
}

/** True for Node's CPU-timeout error; reads no getter of a student-thrown value. */
function isCpuTimeout(error) {
  if (error === null || typeof error !== 'object' || types.isProxy(error)) return false;
  const code = Object.getOwnPropertyDescriptor(error, 'code');
  return code !== undefined && 'value' in code && code.value === 'ERR_SCRIPT_EXECUTION_TIMEOUT';
}

const truncate = (text) => (text.length > MESSAGE_MAX ? text.slice(0, MESSAGE_MAX) : text);

/** A per-context clock that starts at 0 and advances VIRTUAL_CLOCK_STEP_MS on every read. */
function virtualNow() {
  let t = 0;
  return () => {
    t += VIRTUAL_CLOCK_STEP_MS;
    return t;
  };
}

/**
 * One sandbox context, driven synchronously. The building block of both helpers below.
 *
 * @param {string} text the student's script
 * @param {object} options
 * @param {Record<string, unknown>} [options.globals] extra own properties of the global (outer-realm values)
 * @param {number} [options.cpuTimeoutMs]
 * @param {string} [options.harnessSource] test aid: another harness text (default: the real runtime/sandbox/harness.js)
 * @param {'virtual' | 'real'} [options.sandboxClock] what performance.now() reads inside the context (default "virtual")
 * @param {(message: object) => void} options.onMessage each sandbox → host message, structured-cloned, `booted.line`
 *   already a student line; called synchronously while the harness runs
 * @param {(error: { message: string, line: number | null }) => void} options.onError like a Worker `error` event
 *   (a syntax error, a throw outside the harness, an uncaught error in a listener); `line` is a student line
 */
export function openSandbox(text, {
  globals = undefined, cpuTimeoutMs = DEFAULT_CPU_TIMEOUT_MS, harnessSource = HARNESS_SOURCE, sandboxClock = 'virtual',
  onMessage, onError,
}) {
  if (!SANDBOX_CLOCKS.includes(sandboxClock)) throw new TypeError(`sandboxClock must be one of ${SANDBOX_CLOCKS.join(', ')}`);
  const entry = compileAgent(text, harnessSource);
  const offset = entry.studentLineOffset;
  const lineCount = entry.studentLineCount;
  /** "running" | "busy" (hit the CPU timeout) | "dead" (the script never ran) | "closed" (terminated) */
  let state = 'running';
  let context = null;
  let control = null;

  const report = (error) => {
    if (state === 'closed') return;
    onError({ message: truncate(String(error.message)), line: toStudentLine(error.line, offset, lineCount) });
  };

  const handle = {
    studentLineOffset: offset,
    studentLineCount: lineCount,
    get state() {
      return state;
    },
    /** Delivers one host → sandbox message (already structured-cloned) and runs the harness on it. */
    post(message) {
      if (state !== 'running') return;
      control.deliver(JSON.stringify(message));
      let failure;
      try {
        failure = DISPATCH_SCRIPT.runInContext(context, { timeout: cpuTimeoutMs });
      } catch (error) {
        if (isCpuTimeout(error)) {
          state = 'busy';
          return;
        }
        state = 'dead';
        report({ message: 'The sandbox stopped unexpectedly', line: null });
        return;
      }
      if (failure !== null && failure !== undefined) report({ message: failure.message, line: failure.line });
    },
    /** Test aid: runs `code` in the context (under the CPU timeout) and returns its completion value. */
    evaluate(code) {
      if (context === null) throw new Error('vm executor: the context is not available');
      return new vm.Script(code, { filename: 'probe.js' }).runInContext(context, { timeout: cpuTimeoutMs });
    },
    terminate() {
      state = 'closed';
      context = null;
      control = null;
    },
  };

  if (entry.syntaxError !== null) {
    state = 'dead';
    report(entry.syntaxError);
    return handle;
  }

  context = vm.createContext({}, {
    name: 'mazemind-agent',
    codeGeneration: { strings: false, wasm: false },
    microtaskMode: 'afterEvaluate',
  });
  const sinks = {
    post(message) {
      if (state === 'closed') return;
      onMessage(mapBootedLine(structuredClone(message), offset, lineCount));
    },
    now: sandboxClock === 'real' ? () => performance.now() : virtualNow(),
  };
  control = SETUP_SCRIPT.runInContext(context)(sinks, STAND_INS, DISPATCH_KEY, AGENT_FILENAME);
  if (globals !== undefined && globals !== null) {
    for (const [name, value] of Object.entries(globals)) context[name] = value;
  }

  try {
    entry.script.runInContext(context, { timeout: cpuTimeoutMs });
  } catch (error) {
    if (isCpuTimeout(error)) {
      state = 'busy';
    } else {
      // Code outside the harness threw (text that escaped the student factory): describe it inside the context.
      let description = { message: 'Uncaught exception', line: null };
      try {
        control.hold(error);
        const described = DISPATCH_SCRIPT.runInContext(context, { timeout: cpuTimeoutMs });
        description = { message: described.message, line: described.line };
      } catch {
        // Keep the generic description.
      }
      state = 'dead';
      report(description);
    }
  }
  return handle;
}

/**
 * The Node executor behind the ExecutorFactory port (api-contract §E.1, §H.4).
 *
 * @param {object} options
 * @param {import('../../engine/contract/types.js').Scheduler} options.scheduler delivery of every callback
 * @param {import('../../engine/contract/types.js').Clock} [options.clock] timestamps in the context records only
 * @param {number} [options.cpuTimeoutMs] CPU time per script run before a context counts as stuck
 * @param {number} [options.latencyMs] fake-time delay of each delivered message and error
 * @param {Record<string, unknown>} [options.globals] extra globals for every context
 * @param {'virtual' | 'real'} [options.sandboxClock] performance.now() inside each context (default "virtual")
 */
export function createVmExecutorFactory({
  scheduler, clock = null, cpuTimeoutMs = DEFAULT_CPU_TIMEOUT_MS, latencyMs = DEFAULT_LATENCY_MS, globals,
  sandboxClock = 'virtual',
} = {}) {
  if (scheduler === null || typeof scheduler !== 'object') throw new TypeError('createVmExecutorFactory needs { scheduler }');
  const at = () => (clock === null ? null : clock.now());
  /** @type {Array<object>} */
  const contexts = [];

  const factory = {
    /** "ok" (default), "null" (create returns null) or "throw" (create throws): sandbox_unavailable paths. */
    mode: 'ok',
    /** Every context created so far, in order. */
    contexts,
    contextsFor(role) {
      return contexts.filter((c) => c.role === role);
    },
    live() {
      return contexts.filter((c) => !c.terminated);
    },
    create(spec) {
      if (factory.mode === 'null') return null;
      if (factory.mode === 'throw') throw new Error('vm executor: no isolated context available');
      const record = {
        index: contexts.length,
        role: spec.role,
        posted: [],
        delivered: [],
        errors: [],
        terminated: false,
        createdAt: at(),
        terminatedAt: null,
        sandbox: null,
        get state() {
          return record.sandbox.state;
        },
        evaluate(code) {
          return record.sandbox.evaluate(code);
        },
      };
      contexts.push(record);
      const later = (fn) => scheduler.setTimeout(() => {
        if (!record.terminated) fn();
      }, latencyMs);
      record.sandbox = openSandbox(spec.program.text, {
        globals,
        cpuTimeoutMs,
        sandboxClock,
        onMessage(message) {
          later(() => {
            record.delivered.push(message);
            spec.onMessage(structuredClone(message));
          });
        },
        onError(error) {
          record.errors.push(error);
          later(() => spec.onError(structuredClone(error)));
        },
      });
      return {
        post(message) {
          if (record.terminated) return;
          const copy = structuredClone(message);
          record.posted.push({ at: at(), message: copy });
          record.sandbox.post(copy);
        },
        terminate() {
          if (record.terminated) return;
          record.terminated = true;
          record.terminatedAt = at();
          record.sandbox.terminate();
        },
      };
    },
  };
  return factory;
}

/**
 * The AC-82 helper with the PRD's name and signature. Synchronous: it runs a throwaway load check (top-level code
 * only, like the host's check at selection time), then creates the game context on the first init() or decide().
 *
 * @param {string} text the student's script
 * @param {Record<string, unknown>} [globals] extra globals (see openSandbox)
 * @param {{ seed?: number, role?: 'runner' | 'virus', contextIndex?: number, gameGen?: number, cpuTimeoutMs?: number,
 *           sandboxClock?: 'virtual' | 'real' }} [options]
 * @returns {{ ok: false, reason: string, message: string, line: number | null }
 *   | { ok: true, hasInit: boolean, lockdownGaps: string[], rngMismatch: boolean, studentKey: number,
 *       checkMessages: object[], messages: object[], errors: object[], busy: boolean,
 *       init(observation: object): object | null, decide(observation: object): object | null,
 *       evaluate(code: string): unknown, terminate(): void }}
 */
export function loadAgentSource(text, globals = undefined, options = {}) {
  const {
    seed = TEST_SEED, role = 'runner', contextIndex = 0, gameGen = 1, cpuTimeoutMs = DEFAULT_CPU_TIMEOUT_MS,
    sandboxClock = 'virtual',
  } = options;
  let ctxGenCounter = 0;
  const keyFor = (index) => deriveStreamKey(seed, `${role}.student`, index);

  function open() {
    const ctx = { ctxGen: ++ctxGenCounter, messages: [], errors: [], sandbox: null, booted: null };
    ctx.sandbox = openSandbox(text, {
      globals,
      cpuTimeoutMs,
      sandboxClock,
      onMessage: (m) => ctx.messages.push(m),
      onError: (e) => ctx.errors.push(e),
    });
    return ctx;
  }

  function boot(ctx, mode, studentKey, init) {
    ctx.sandbox.post(bootMessage({ gameGen, ctxGen: ctx.ctxGen, mode, studentKey, rngCheck: mulberry32At(studentKey, 0), init }));
    ctx.booted = ctx.messages.find((m) => m.type === 'booted') ?? null;
    return ctx.booted;
  }

  function failure(ctx) {
    if (ctx.booted !== null) return { ok: false, reason: ctx.booted.reason, message: ctx.booted.message, line: ctx.booted.line };
    const evaluated = ctx.messages.some((m) => m.type === 'evaluated');
    if (!evaluated && ctx.errors.length > 0) {
      const error = ctx.errors[0];
      return { ok: false, reason: 'load_error', message: describeSyntaxError(error, text), line: error.line };
    }
    return {
      ok: false,
      reason: evaluated ? 'init_error' : 'load_error',
      message: `${evaluated ? 'init' : 'Top-level code'} did not finish within the ${cpuTimeoutMs} ms CPU timeout.`,
      line: null,
    };
  }

  const check = open();
  boot(check, 'check', keyFor(0), null);
  check.sandbox.terminate();
  if (check.booted === null || !check.booted.ok) return failure(check);

  const studentKey = keyFor(contextIndex);
  let game = null;
  let reqId = 0;
  function startGame(init) {
    if (game !== null) throw new Error('loadAgentSource: the game context has already booted');
    game = open();
    boot(game, 'game', studentKey, init);
    return game.booted;
  }

  return {
    ok: true,
    hasInit: check.booted.hasInit,
    lockdownGaps: check.booted.lockdownGaps,
    rngMismatch: check.booted.rngMismatch,
    studentKey,
    checkMessages: check.messages,
    get messages() {
      return game === null ? [] : game.messages;
    },
    get errors() {
      return game === null ? [] : game.errors;
    },
    get busy() {
      return game !== null && game.sandbox.state === 'busy';
    },
    /** Boots the game context with `init: {observation}` (include `reason`); returns the `booted` message. */
    init(observation) {
      return startGame({ observation });
    },
    /** Sends one decide request (booting first, without init, if needed); returns the `decision` or null. */
    decide(observation) {
      if (game === null) startGame(null);
      if (game.booted === null || !game.booted.ok) return null;
      reqId += 1;
      const before = game.messages.length;
      game.sandbox.post(decideMessage({ gameGen, ctxGen: game.ctxGen, reqId, observation }));
      return game.messages.slice(before).find((m) => m.type === 'decision' && m.reqId === reqId) ?? null;
    },
    evaluate(code) {
      if (game === null) startGame(null);
      return game.sandbox.evaluate(code);
    },
    terminate() {
      if (game !== null) game.sandbox.terminate();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Agent fixtures and sessions
// ---------------------------------------------------------------------------------------------------------------

/** Text of `test/fixtures/agents/<name>.js`. */
export function readAgentFixture(name) {
  return readFileSync(new URL(`test/fixtures/agents/${name}.js`, REPO_ROOT), 'utf8');
}

/** A `{kind: "file"}` AgentSelection for `text`, with its real size and SHA-256 (api-contract §E.4). */
export function fileSelection(name, text) {
  return {
    kind: 'file',
    name,
    size: utf8ByteLength(text),
    text,
    sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
  };
}

/**
 * createTestSession() on the vm executor: the real session, fake time, real student code.
 * @param {Parameters<typeof createTestSession>[0] & { cpuTimeoutMs?: number, latencyMs?: number, globals?: object,
 *   sandboxClock?: 'virtual' | 'real' }} [options]
 */
export function createVmTestSession({ cpuTimeoutMs, latencyMs, globals, sandboxClock, ...options } = {}) {
  return createTestSession({
    ...options,
    executors: ({ clock, scheduler }) => createVmExecutorFactory({ clock, scheduler, cpuTimeoutMs, latencyMs, globals, sandboxClock }),
  });
}
