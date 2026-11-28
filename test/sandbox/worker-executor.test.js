// Browser Worker executor (BE-21; api-contract §E.1, §H; ADR-004 Option A with fallback F-S10), unit-tested in Node
// with injected fake Worker, Blob and URL (TB-2). Real-browser behaviour is the spike (S1–S12) and M-09 / M-12.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createWorkerExecutorFactory } from '../../browser/sandbox/worker-executor.js';
import { mulberry32At } from '../../engine/index.js';
import { ES_MODULE_HINT } from '../../runtime/agent-source.js';
import { composeAgentScript } from '../../runtime/sandbox/compose.js';
import { createTestSession } from '../support/fake-time.js';
import { fileSelection } from '../support/vm-executor.js';

const HARNESS = readFileSync(new URL('../../runtime/sandbox/harness.js', import.meta.url), 'utf8');
const RUNNER = 'function decideMove(state) { return state.availableMoves[0]; }';
const OFFSET = composeAgentScript(HARNESS, mulberry32At.toString(), RUNNER).studentLineOffset;

/** Fake browser globals that record everything; `echo` makes postMessage answer synchronously (non-conforming). */
function fakeBrowser({ failWorker = false, failBlob = false, failUrl = false } = {}) {
  const env = { workers: [], blobs: [], created: [], revoked: [] };
  class FakeBlob {
    constructor(parts, options) {
      if (failBlob) throw new Error('no Blob');
      this.parts = parts;
      this.type = options && options.type;
      env.blobs.push(this);
    }
  }
  const FakeURL = {
    createObjectURL(blob) {
      if (failUrl) throw new Error('no blob URLs');
      const url = `blob:fake/${env.created.length + 1}`;
      env.created.push({ url, blob });
      return url;
    },
    revokeObjectURL(url) {
      env.revoked.push(url);
    },
  };
  class FakeWorker {
    constructor(url, options) {
      if (failWorker) throw new Error('worker-src refused');
      this.url = url;
      this.options = options;
      this.listeners = { message: [], error: [] };
      this.posted = [];
      this.terminated = 0;
      this.echo = false;
      env.workers.push(this);
    }

    addEventListener(type, fn) {
      if (this.listeners[type]) this.listeners[type].push(fn);
    }

    removeEventListener(type, fn) {
      if (this.listeners[type]) this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
    }

    postMessage(message) {
      this.posted.push(structuredClone(message));
      if (this.echo) this.emitMessage({ v: 1, type: 'echo', of: message.type });
    }

    terminate() {
      this.terminated += 1;
    }

    emitMessage(data) {
      for (const fn of [...this.listeners.message]) fn({ data: structuredClone(data) });
    }

    emitError(fields) {
      const event = { ...fields, defaultPrevented: false, preventDefault() { event.defaultPrevented = true; } };
      for (const fn of [...this.listeners.error]) fn(event);
      return event;
    }
  }
  env.deps = { Worker: FakeWorker, Blob: FakeBlob, URL: FakeURL };
  return env;
}

function create(env, text = RUNNER, role = 'runner') {
  const received = [];
  const errors = [];
  const executor = createWorkerExecutorFactory(env.deps).create({
    role, program: { text }, onMessage: (m) => received.push(m), onError: (e) => errors.push(e),
  });
  return { executor, received, errors, worker: env.workers[env.workers.length - 1] };
}

describe('composition and Workers', () => {
  it('builds one classic Worker from a text/javascript Blob of the composed script', () => {
    const env = fakeBrowser();
    const { worker } = create(env);
    expect(env.blobs).toHaveLength(1);
    expect(env.blobs[0].type).toBe('text/javascript');
    expect(env.blobs[0].parts).toEqual([composeAgentScript(HARNESS, mulberry32At.toString(), RUNNER).source]);
    expect(worker.url).toBe(env.created[0].url);
    expect(worker.options).toEqual({ type: 'classic', name: 'mazemind-runner' });
  });

  it('uses the harness text byte for byte (Vite ?raw), so it composes what the vm executor composes (AC-82)', () => {
    const env = fakeBrowser();
    create(env, 'STUDENT');
    expect(env.blobs[0].parts[0].startsWith(`${HARNESS}(self, `)).toBe(true);
  });

  it('reuses one blob URL per program and creates a fresh Worker per context', () => {
    const env = fakeBrowser();
    const factory = createWorkerExecutorFactory(env.deps);
    const spec = (text) => ({ role: 'runner', program: { text }, onMessage() {}, onError() {} });
    factory.create(spec(RUNNER));
    factory.create(spec(RUNNER));
    factory.create(spec('function decideMove() { return "UP"; }'));
    expect(env.created).toHaveLength(2);
    expect(env.workers.map((w) => w.url)).toEqual(['blob:fake/1', 'blob:fake/1', 'blob:fake/2']);
    expect(new Set(env.workers).size).toBe(3);
  });

  it('revokes the least recently used URL beyond four programs', () => {
    const env = fakeBrowser();
    const factory = createWorkerExecutorFactory(env.deps);
    const spec = (text) => ({ role: 'virus', program: { text }, onMessage() {}, onError() {} });
    for (const n of [1, 2, 3, 4]) factory.create(spec(`// program ${n}`));
    factory.create(spec('// program 1'));
    factory.create(spec('// program 5'));
    expect(env.revoked).toEqual(['blob:fake/2']);
    factory.create(spec('// program 1'));
    expect(env.created).toHaveLength(5);
  });
});

describe('callbacks', () => {
  it('forwards Worker messages to onMessage', () => {
    const env = fakeBrowser();
    const { worker, received } = create(env);
    worker.emitMessage({ v: 1, type: 'evaluated', hasDecideMove: true, hasInit: false, evalMs: 1 });
    expect(received).toEqual([{ v: 1, type: 'evaluated', hasDecideMove: true, hasInit: false, evalMs: 1 }]);
  });

  it('never calls back inside post(), even if a Worker answers synchronously; order is kept', async () => {
    const env = fakeBrowser();
    const { executor, worker, received } = create(env);
    worker.echo = true;
    executor.post({ v: 1, type: 'boot' });
    executor.post({ v: 1, type: 'decide' });
    expect(received).toEqual([]);
    expect(worker.posted.map((m) => m.type)).toEqual(['boot', 'decide']);
    await Promise.resolve();
    expect(received.map((m) => m.of)).toEqual(['boot', 'decide']);
    worker.emitMessage({ v: 1, type: 'later' });
    expect(received.map((m) => m.type)).toEqual(['echo', 'echo', 'later']);
  });
});

describe('terminate()', () => {
  it('is idempotent, removes the listeners and stops every later callback', () => {
    const env = fakeBrowser();
    const { executor, worker, received, errors } = create(env);
    executor.terminate();
    executor.terminate();
    expect(worker.terminated).toBe(1);
    expect(worker.listeners).toEqual({ message: [], error: [] });
    worker.emitMessage({ v: 1, type: 'late' });
    worker.emitError({ message: 'late', lineno: OFFSET + 1 });
    executor.post({ v: 1, type: 'decide' });
    expect(received).toEqual([]);
    expect(errors).toEqual([]);
    expect(worker.posted).toEqual([]);
  });

  it('drops callbacks held back during post() when terminated before they are delivered', async () => {
    const env = fakeBrowser();
    const { executor, worker, received } = create(env);
    worker.echo = true;
    executor.post({ v: 1, type: 'boot' });
    executor.terminate();
    await Promise.resolve();
    expect(received).toEqual([]);
  });
});

describe('line mapping (R-1) and the Firefox fallback (F-S10)', () => {
  it('maps an error event line to the student line and cancels the event', () => {
    const env = fakeBrowser();
    const { worker, errors } = create(env, '// one\n// two\nfunction decideMove() { return "UP" +; }\n');
    const event = worker.emitError({ message: "Uncaught SyntaxError: Unexpected token ';'", lineno: OFFSET + 3, colno: 18 });
    expect(errors).toEqual([{ message: "Uncaught SyntaxError: Unexpected token ';'", line: 3 }]);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each([
    ['inside the harness', { message: 'Uncaught TypeError: x', lineno: 12 }, { message: 'Uncaught TypeError: x', line: null }],
    ['Firefox: empty message, no lineno', { message: '', lineno: 0 }, { message: '', line: null }],
    ['Firefox: no fields at all', {}, { message: '', line: null }],
    ['a non-integer lineno', { message: 'x', lineno: '7' }, { message: 'x', line: null }],
    ['a long message', { message: 'm'.repeat(800), lineno: OFFSET + 1 }, { message: 'm'.repeat(500), line: 1 }],
    ['past the student text (R-6: the last student line)', { message: 'Uncaught SyntaxError: x', lineno: OFFSET + 3 },
      { message: 'Uncaught SyntaxError: x', line: 1 }],
  ])('%s', (_label, fields, expected) => {
    const env = fakeBrowser();
    const { worker, errors } = create(env);
    worker.emitError(fields);
    expect(errors).toEqual([expected]);
  });

  it('rewrites the line of a failed booted message and leaves every other message as sent', () => {
    const env = fakeBrowser();
    const { worker, received } = create(env, 'a;\nb;\nc;\nd;\nfunction decideMove() { return "UP"; }');
    const failed = { v: 1, type: 'booted', gameGen: 1, ctxGen: 1, ok: false, reason: 'load_error', message: 'x', line: OFFSET + 4 };
    const ok = { v: 1, type: 'booted', gameGen: 1, ctxGen: 1, ok: true, hasInit: false, evalMs: 0, initMs: null, lockdownGaps: [], rngMismatch: false };
    const decision = { v: 1, type: 'decision', gameGen: 1, ctxGen: 1, reqId: 1, ok: true, action: 'UP', elapsedMs: 0 };
    for (const data of [failed, ok, decision]) worker.emitMessage(data);
    expect(received).toEqual([{ ...failed, line: 4 }, ok, decision]);
  });

  /** The whole path: a fake browser Worker behind the real session and agent host. */
  function selectWithError(text, fields) {
    const env = fakeBrowser();
    const t = createTestSession({ executors: createWorkerExecutorFactory(env.deps) });
    t.session.selectAgent('runner', fileSelection('runner.js', text));
    const offset = composeAgentScript(HARNESS, mulberry32At.toString(), text).studentLineOffset;
    env.workers[0].emitError(typeof fields === 'function' ? fields(offset) : fields);
    t.time.runAll();
    return { t, env };
  }

  it('shows a Firefox syntax error as "Syntax error (line unknown)" (F-S10)', () => {
    const { t, env } = selectWithError('function decideMove() { return "UP" +; }', { message: '', lineno: 0, filename: '' });
    expect(t.view().agents.runner).toMatchObject({ status: 'error', reason: 'load_error', message: 'Syntax error (line unknown)' });
    expect(env.workers[0].terminated).toBe(1);
  });

  it('keeps the ES-module hint when Firefox gives no message for a static import', () => {
    const { t } = selectWithError('import x from "./x.js";\nfunction decideMove() { return x; }', { message: '' });
    expect(t.view().agents.runner.message).toBe(`Syntax error (line unknown). ${ES_MODULE_HINT}: remove import and export statements and define decideMove at the top level.`);
  });

  it('shows an unbalanced brace reported past the end of the file on the last student line (R-6)', () => {
    const { t } = selectWithError('function decideMove() {\n  return "UP";\n', (offset) => ({
      message: "Uncaught SyntaxError: Unexpected token ')'", lineno: offset + 5,
    }));
    expect(t.view().agents.runner.message).toBe("Syntax error on line 2: Uncaught SyntaxError: Unexpected token ')'");
  });

  it('shows the student line where the browser reports one (Chrome, Edge, Safari)', () => {
    const { t } = selectWithError('// a\n// b\nfunction decideMove() { return "UP" +; }', (offset) => ({
      message: "Uncaught SyntaxError: Unexpected token ';'", lineno: offset + 3,
    }));
    expect(t.view().agents.runner.message).toBe("Syntax error on line 3: Uncaught SyntaxError: Unexpected token ';'");
  });
});

describe('no isolated context → null (AC-23)', () => {
  const spec = { role: 'runner', program: { text: RUNNER }, onMessage() {}, onError() {} };

  it.each([
    ['the Worker constructor throws', { failWorker: true }],
    ['Blob throws', { failBlob: true }],
    ['URL.createObjectURL throws', { failUrl: true }],
  ])('returns null when %s', (_label, options) => {
    const env = fakeBrowser(options);
    expect(createWorkerExecutorFactory(env.deps).create(spec)).toBeNull();
  });

  it('returns null when the environment has no Worker (Node has none)', () => {
    expect(typeof globalThis.Worker).toBe('undefined');
    expect(createWorkerExecutorFactory().create(spec)).toBeNull();
  });

  it('returns null for a spec without program text', () => {
    const env = fakeBrowser();
    expect(createWorkerExecutorFactory(env.deps).create({ role: 'runner', program: {}, onMessage() {}, onError() {} })).toBeNull();
    expect(env.workers).toEqual([]);
  });

  it('shows sandbox_unavailable in the session', () => {
    const env = fakeBrowser({ failWorker: true });
    const t = createTestSession({ executors: createWorkerExecutorFactory(env.deps) });
    t.session.selectAgent('runner', fileSelection('runner.js', RUNNER));
    t.time.runAll();
    expect(t.view().agents.runner).toMatchObject({ status: 'sandbox_unavailable', reason: 'sandbox_unavailable' });
  });
});
