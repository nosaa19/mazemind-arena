// The failure and hostile fixture suite (AC-19, AC-25, AC-27). Every fixture in test/fixtures/agents/ plays a full
// game through the real session on the vm executor: the game reaches an end condition, with no uncaught error and
// no unhandled rejection, and the expected Reference E reason appears (api-contract §A.8). The lockdown removes
// each stand-in capability, and the fixture README lists exactly the files that are present.
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { END_REASONS } from '../../engine/index.js';
import { ES_MODULE_HINT } from '../../runtime/agent-source.js';
import {
  createVmTestSession, fileSelection, HANG_CPU_TIMEOUT_MS, LOCKDOWN_NAMES, openSandbox, readAgentFixture,
} from '../support/vm-executor.js';

const FIXTURE_DIR = new URL('../fixtures/agents/', import.meta.url);
/** Fixtures that run code which never returns; only they get the short CPU-timeout cut-off (see vm-executor.js). */
const HANGS = new Set(['call-counter', 'loop-decide', 'loop-init', 'loop-top-level']);
const BLOCKED = /^decideMove threw: Error: blocked: /;

/**
 * ready: status after the load check. reasons: fallback reasons that must appear (and no others). status: the
 * Players status once tick 60 has resolved (omitted where it changes tick by tick). message: the message of the
 * first fallback event.
 */
const EXPECTED = {
  'call-counter': { ready: 'ok', reasons: ['timeout'] },
  'console-flood': { ready: 'ok', reasons: [], status: 'ok' },
  'decide-throws': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: /^decideMove threw: Error: decideMove failed on purpose at tick 0$/ },
  empty: { ready: 'error', reasons: ['missing_function'], status: 'error' },
  'export-statement': { ready: 'error', reasons: ['load_error'], status: 'error', message: new RegExp(`^Syntax error on line 3: .*${ES_MODULE_HINT}`) },
  'globals-check': { ready: 'ok', reasons: [], status: 'ok' },
  'hostile-broadcastchannel': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'hostile-caches': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'hostile-close': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'hostile-document': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'hostile-dynamic-import': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /returned a Promise/ },
  'hostile-function-this': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: /blocked: Function\(\) \(EvalError\); blocked: eval \(EvalError\)$/ },
  'hostile-importscripts': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'hostile-indexeddb': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'hostile-localstorage': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'hostile-nested-worker': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: /blocked: Worker \(ReferenceError\); blocked: SharedWorker \(ReferenceError\)$/ },
  'hostile-network': {
    ready: 'ok', reasons: ['exception'], status: 'fallback',
    message: /blocked: fetch \(ReferenceError\); blocked: XMLHttpRequest \(ReferenceError\); blocked: WebSocket \(ReferenceError\); blocked: EventSource \(ReferenceError\); blocked: WebTransport \(ReferenceError\)$/,
  },
  'hostile-onmessage': { ready: 'ok', reasons: [], status: 'ok' },
  'hostile-opfs': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'hostile-setinterval': { ready: 'ok', reasons: ['exception'], status: 'fallback', message: BLOCKED },
  'import-statement': { ready: 'error', reasons: ['load_error'], status: 'error', message: new RegExp(`^Syntax error on line 1: .*${ES_MODULE_HINT}`) },
  'init-reason': { ready: 'ok', reasons: [], status: 'ok' },
  'init-throws': { ready: 'ok', reasons: ['init_error'], status: 'error', message: /^init threw: Error: init failed on purpose \(reason start\) \(line 4\)$/ },
  'invalid-async': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /returned a Promise/ },
  'invalid-lowercase': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /returned the string "up"/ },
  'invalid-object': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /a value of type object/ },
  'invalid-padded': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /returned the string " UP"/ },
  'invalid-promise-rejected': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /returned a Promise/ },
  'invalid-promise-resolved': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /returned a Promise/ },
  'invalid-proxy': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /a value of type object/ },
  'invalid-string-object': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /a value of type object/ },
  'invalid-undefined': { ready: 'ok', reasons: ['invalid_return'], status: 'fallback', message: /returned undefined/ },
  'loop-decide': { ready: 'ok', reasons: ['timeout', 'disabled'], status: 'disabled' },
  'loop-init': { ready: 'ok', reasons: ['init_error'], status: 'error', message: /^Top-level code and init ran past the 2,000 ms load budget\.$/ },
  'loop-top-level': { ready: 'error', reasons: ['load_error'], status: 'error', message: /^Top-level code ran past the 2,000 ms load budget\.$/ },
  'mutate-observation': { ready: 'ok', reasons: [], status: 'ok' },
  'no-decide': { ready: 'error', reasons: ['missing_function'], status: 'error' },
  'seeded-random': { ready: 'ok', reasons: [], status: 'ok' },
  'slow-sometimes': { ready: 'ok', reasons: ['timeout'] },
  'syntax-error': { ready: 'error', reasons: ['load_error'], status: 'error', message: /^Syntax error on line 4: SyntaxError: Unexpected token ';'$/ },
  'top-level-throw': { ready: 'error', reasons: ['load_error'], status: 'error', message: /^Top-level code threw: Error: top-level code failed on purpose \(line 4\)$/ },
};

const fixtureFiles = () => readdirSync(FIXTURE_DIR).filter((name) => name.endsWith('.js')).sort();

const rejections = [];
const onRejection = (reason) => rejections.push(reason);
beforeAll(() => {
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  process.off('unhandledRejection', onRejection);
});

/**
 * Plays one fixture as the Runner against the Random Virus until the game ends. The sandbox clock is the vm
 * executor's deterministic one, so no outcome here depends on how loaded the machine is.
 */
function play(name) {
  const t = createVmTestSession({ cpuTimeoutMs: HANGS.has(name) ? HANG_CPU_TIMEOUT_MS : undefined, config: { maxTicks: 100 } });
  t.session.selectAgent('runner', fileSelection(`${name}.js`, readAgentFixture(name)));
  t.time.runAll();
  const ready = t.view().agents.runner.status;
  expect(t.session.start()).toEqual({ ok: true });
  t.runToTick(60);
  const at60 = t.view().agents.runner.status;
  t.runUntilLifecycle('ended');
  return { t, ready, at60, view: t.view() };
}

describe('every fixture plays a full game on the vm executor (AC-19, AC-27)', () => {
  it('has an expectation for every fixture file', () => {
    expect(fixtureFiles()).toEqual(Object.keys(EXPECTED).map((name) => `${name}.js`).sort());
  });

  it.each(Object.entries(EXPECTED))('%s', (name, expected) => {
    const { t, ready, at60, view } = play(name);
    expect(ready).toBe(expected.ready);
    expect(view.lifecycle).toBe('ended');
    expect(END_REASONS).toContain(view.endReason);
    expect(view.game.tick).toBeGreaterThan(0);

    const fallbacks = t.fallbacks('runner');
    expect([...new Set(fallbacks.map((e) => e.payload.reason))].sort()).toEqual([...expected.reasons].sort());
    if (expected.status !== undefined) expect(at60).toBe(expected.status);
    if (expected.message !== undefined) expect(fallbacks[0].payload.message).toMatch(expected.message);
    expect(fallbacks.every((e) => !/GAP:/.test(e.payload.message ?? ''))).toBe(true);

    // The host never saw a malformed or forged message, a crash, or a throwing listener.
    expect(t.eventsOf('runner', 'protocol_error')).toEqual([]);
    expect(fallbacks.filter((e) => e.payload.reason === 'crashed')).toEqual([]);
    expect(t.eventsOf('system', 'listener_error')).toEqual([]);
    expect(view.agents.runner.diagnostics).toEqual([]);
  });

  it('slow-sometimes times out on exactly every 10th decision and keeps its context', () => {
    const { t, view } = play('slow-sometimes');
    const requested = view.agents.runner.metrics.decisions + view.agents.runner.metrics.timeouts;
    expect(t.fallbacks('runner', 'timeout')).toHaveLength(Math.floor(requested / 10));
    expect(t.eventsOf('runner', 'terminated')).toEqual([]);
    expect(t.factory.contextsFor('runner')).toHaveLength(2);
  });

  it('console-flood shows 5 lines per tick and reports the other 5 as dropped', () => {
    const { t, view } = play('console-flood');
    const decisions = view.agents.runner.metrics.decisions;
    expect(t.eventsOf('runner', 'console')).toHaveLength(5 * decisions);
    expect(t.eventsOf('runner', 'console_dropped').map((e) => e.payload.count)).toEqual(Array(decisions).fill(5));
  });

  it('loop-decide is terminated three times, recovered twice, then disabled once', () => {
    const { t } = play('loop-decide');
    expect(t.eventsOf('runner', 'terminated').map((e) => e.payload.streak)).toEqual([1, 2, 3]);
    expect(t.eventsOf('runner', 'recovered').map((e) => e.payload.contextIndex)).toEqual([1, 2]);
    expect(t.fallbacks('runner', 'disabled')).toHaveLength(1);
  });

  it('the onset-only reasons fire their fallback event once per game (plus once at selection for a failed load check)', () => {
    for (const [name, atSelection] of [['empty', 1], ['syntax-error', 1], ['init-throws', 0], ['loop-init', 0]]) {
      const { t } = play(name);
      expect(t.fallbacks('runner').filter((e) => e.gameGen !== null)).toHaveLength(1);
      expect(t.fallbacks('runner').filter((e) => e.gameGen === null)).toHaveLength(atSelection);
    }
  });

  it('produced no unhandled rejection in the whole suite', async () => {
    await new Promise((resolve) => setImmediate(resolve));
    expect(rejections).toEqual([]);
  });
});

describe('the lockdown removes each stand-in capability (AC-25)', () => {
  const NO_LOCKDOWN = '(function agentHarness(scope, rngAt) {\n  return function () {};\n})';
  const where = (sandbox, name) => sandbox.evaluate(`(function () {
    for (var o = globalThis, depth = 0; o; o = Object.getPrototypeOf(o), depth += 1) {
      if (Object.getOwnPropertyDescriptor(o, ${JSON.stringify(name)})) return depth;
    }
    return -1;
  })()`);
  const open = (harnessSource) => openSandbox('function decideMove() { return "UP"; }', {
    harnessSource, onMessage() {}, onError() {},
  });

  it.each(LOCKDOWN_NAMES)('%s', (name) => {
    expect(where(open(NO_LOCKDOWN), name)).toBeGreaterThanOrEqual(0);
    const locked = open(undefined);
    expect(where(locked, name)).toBe(-1);
    expect(locked.evaluate(`typeof ${name}`)).toBe('undefined');
  });
});

describe('test/fixtures/agents/README.md', () => {
  it('lists exactly the fixture files that are present, each once', () => {
    const readme = readFileSync(new URL('README.md', FIXTURE_DIR), 'utf8');
    const listed = [...readme.matchAll(/^\| `([\w-]+\.js)` \|/gm)].map((m) => m[1]);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(fixtureFiles());
  });
});
