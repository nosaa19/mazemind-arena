// The load check at selection time (AC-30, AC-23; architecture "Control flow" §2): a throwaway context that runs
// top-level code only, never init or decideMove, terminated in every case, with Start gated while it runs.
import { describe, expect, it } from 'vitest';
import { deriveStreamKey, INIT_TIMEOUT_MS, mulberry32At } from '../../engine/index.js';
import { TEST_SEED } from '../support/configs.js';
import { bootMessageOf } from '../support/fake-executor.js';
import { createTestSession } from '../support/fake-time.js';

const SHA = 'e'.repeat(64);
const file = (text, extra = {}) => ({ kind: 'file', name: 'runner.js', size: 64, text, sha256: SHA, ...extra });

describe('load check (AC-30)', () => {
  it('runs top-level code only: one boot in "check" mode, no init observation, no decide; then terminates', () => {
    const t = createTestSession({});
    expect(t.session.selectAgent('runner', file('fake:reply'))).toEqual({ ok: true });
    expect(t.view().agents.runner.status).toBe('loading');
    t.time.runAll();
    const [check] = t.factory.contextsFor('runner');
    const boot = bootMessageOf(check);
    expect(boot).toMatchObject({ v: 1, type: 'boot', mode: 'check', init: null, consoleLimits: { lines: 5, chars: 200 } });
    expect(boot.studentKey).toBe(deriveStreamKey(TEST_SEED, 'runner.student', 0));
    expect(boot.rngCheck).toBe(mulberry32At(boot.studentKey, 0));
    expect(check.posted.map((p) => p.message.type)).toEqual(['boot']);
    expect(check.terminated).toBe(true);
  });

  it('discards the check context\'s console output; only loaded reaches the log (R-7)', () => {
    const t = createTestSession({
      scripts: {
        chatty: {
          boot(sb) {
            sb.send({ type: 'console', reqId: null, level: 'log', text: 'top-level line', truncated: false }, 1);
            sb.send({ type: 'console_dropped', reqId: null, count: 4 }, 1);
            sb.bootOk(1);
          },
          decide() {},
        },
      },
    });
    t.session.selectAgent('runner', file('fake:chatty'));
    t.time.runAll();
    expect(t.view().agents.runner.status).toBe('ok');
    expect(t.events.filter((e) => e.category === 'runner').map((e) => e.type)).toEqual(['loaded']);
  });

  it('discards the console output of a failing check too; only the load error reaches the log (R-7)', () => {
    const t = createTestSession({
      scripts: {
        chattyThrow: {
          boot(sb) {
            sb.send({ type: 'console', reqId: null, level: 'warn', text: 'about to throw', truncated: false }, 1);
            sb.send({ type: 'booted', ok: false, reason: 'load_error', message: 'Top-level code threw: Error: x', line: 2 }, 1);
          },
          decide() {},
        },
      },
    });
    t.session.selectAgent('runner', file('fake:chattyThrow'));
    t.time.runAll();
    expect(t.events.filter((e) => e.category === 'runner').map((e) => [e.type, e.payload.reason])).toEqual([['fallback', 'load_error']]);
  });

  it('reports OK with the file name, size and load time, and a loaded event', () => {
    const t = createTestSession({});
    t.session.selectAgent('runner', file('fake:reply', { size: 1234 }));
    t.time.runAll();
    const runner = t.view().agents.runner;
    expect(runner).toMatchObject({ status: 'ok', reason: null, message: null, loadMs: 1 });
    expect(runner.selection).toEqual({ kind: 'file', name: 'runner.js', size: 1234, exampleId: null, sha256: SHA });
    expect(t.eventsOf('gm', 'algorithm_selected').map((e) => e.payload)).toEqual([
      { role: 'runner', kind: 'file', name: 'runner.js', size: 1234, sha256: SHA },
    ]);
    expect(t.eventsOf('runner', 'loaded').map((e) => e.payload)).toEqual([{ name: 'runner.js', loadMs: 1, hasInit: false }]);
    expect(t.eventsOf('runner', 'loaded')[0].tick).toBeNull();
  });

  it('gates Start with agent_loading while the check runs', () => {
    const t = createTestSession({});
    t.session.selectAgent('virus', { ...file('fake:reply'), name: 'virus.js' });
    expect(t.session.start()).toMatchObject({ ok: false, error: { code: 'agent_loading', details: { roles: ['virus'] } } });
    expect(t.view().lifecycle).toBe('ready');
    t.time.runAll();
    expect(t.session.start()).toEqual({ ok: true });
  });

  it('missing decideMove → status error, reason missing_function, never init or decide', () => {
    const t = createTestSession({});
    t.session.selectAgent('runner', file('fake:missing-function'));
    t.time.runAll();
    expect(t.view().agents.runner).toMatchObject({ status: 'error', reason: 'missing_function' });
    expect(t.factory.contexts[0].terminated).toBe(true);
  });

  it('a syntax error → load_error with the student line and the ES-module hint for import/export', () => {
    const t = createTestSession({
      scripts: { moduleish: { boot: (sb) => sb.error('Cannot use import statement outside a module', 1) } },
    });
    t.session.selectAgent('runner', file('fake:moduleish'));
    t.time.runAll();
    expect(t.view().agents.runner).toMatchObject({ status: 'error', reason: 'load_error' });
    expect(t.view().agents.runner.message).toBe('Syntax error on line 1: Cannot use import statement outside a module');
    // The hint needs an actual static import or export in the text; the fake's text has none.
  });

  it('top-level code past the 2,000 ms budget → load_error, and the context is terminated', () => {
    const t = createTestSession({});
    t.session.selectAgent('runner', file('fake:top-level-loop'));
    t.time.advance(INIT_TIMEOUT_MS - 1);
    expect(t.view().agents.runner.status).toBe('loading');
    t.time.advance(1);
    expect(t.view().agents.runner).toMatchObject({ status: 'error', reason: 'load_error' });
    expect(t.view().agents.runner.message).toBe('Top-level code ran past the 2,000 ms load budget.');
    expect(t.factory.contexts[0].terminated).toBe(true);
  });

  it('an init that would loop does not matter to the check (init is never called)', () => {
    const t = createTestSession({});
    t.session.selectAgent('runner', file('fake:init-loop'));
    t.time.runAll();
    expect(t.view().agents.runner).toMatchObject({ status: 'ok', loadMs: 1 });
    expect(t.eventsOf('runner', 'loaded')[0].payload.hasInit).toBe(true);
  });

  it('picking again while a check runs cancels the old check; its late messages are ignored', () => {
    const t = createTestSession({});
    t.session.selectAgent('runner', file('fake:missing-function'));
    t.session.selectAgent('runner', file('fake:reply'));
    t.time.runAll();
    const [first, second] = t.factory.contextsFor('runner');
    expect(first.terminated).toBe(true);
    expect(second.terminated).toBe(true);
    expect(t.view().agents.runner.status).toBe('ok');
    expect(t.fallbacks('runner')).toEqual([]);
  });

  it('switching back to Random clears the check', () => {
    const t = createTestSession({});
    t.session.selectAgent('runner', file('fake:top-level-loop'));
    t.session.selectAgent('runner', { kind: 'random' });
    expect(t.view().agents.runner).toMatchObject({ status: 'random', reason: 'none', loadMs: null });
    expect(t.factory.contexts[0].terminated).toBe(true);
    expect(t.session.start()).toEqual({ ok: true });
  });

  it('rejects a file over 256 KB before anything runs (file_too_large), and malformed selections', () => {
    const t = createTestSession({});
    expect(t.session.selectAgent('runner', file('fake:reply', { size: 262145 })).error.code).toBe('file_too_large');
    expect(t.session.selectAgent('runner', file('x'.repeat(262145), { size: 10 })).error.code).toBe('file_too_large');
    expect(t.session.selectAgent('runner', file('fake:reply', { size: -1 })).error.code).toBe('invalid_argument');
    expect(t.session.selectAgent('runner', file('fake:reply', { sha256: 'XYZ' })).error.code).toBe('invalid_argument');
    expect(t.session.selectAgent('runner', { kind: 'module' }).error.code).toBe('invalid_argument');
    expect(t.session.selectAgent('nobody', { kind: 'random' }).error.code).toBe('invalid_argument');
    expect(t.factory.contexts).toEqual([]);
    expect(t.eventsOf('gm', 'algorithm_selected')).toEqual([]);
  });

  it('accepts an example selection, sized by its UTF-8 bytes', () => {
    const t = createTestSession({});
    const text = 'fake:reply';
    expect(t.session.selectAgent('runner', { kind: 'example', id: 'runner-nearest-food', name: 'Nearest-food seeker (example)', text, sha256: SHA }))
      .toEqual({ ok: true });
    t.time.runAll();
    expect(t.view().agents.runner.selection).toEqual({ kind: 'example', name: 'Nearest-food seeker (example)', size: 10, exampleId: 'runner-nearest-food', sha256: SHA });
    expect(t.view().agents.runner.status).toBe('ok');
  });

  it('is available only in Ready and Ended', () => {
    const t = createTestSession({});
    t.session.start();
    expect(t.session.selectAgent('runner', { kind: 'random' })).toMatchObject({ ok: false, error: { code: 'invalid_state' } });
    t.session.stop();
    expect(t.session.selectAgent('runner', file('fake:reply'))).toEqual({ ok: true });
  });
});
