// AC-1: the engine (and the runtime around it) is pure and deterministic. Math.random, Date, performance.now and
// crypto.getRandomValues are replaced with functions that throw, then the AC-2 game (default map, default config,
// both agents on the seeded fallback) is played through the real session on fake time, and replayed from its
// record. Nothing may call the stubs, and the result must be the plain-node headless game, byte for byte.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { serializeState } from '../../engine/index.js';
import { replayRecord } from '../../runtime/index.js';
import { TEST_SEED } from '../support/configs.js';
import { createTestSession } from '../support/fake-time.js';
import { playHeadless } from '../support/headless-game.mjs';

/** Replaces the four non-deterministic APIs with throwing stubs; restore() puts the originals back. */
function stubNonDeterminism() {
  const calls = [];
  const thrower = (name) => function stub() {
    calls.push(name);
    throw new Error(`${name} must not be called by the engine or the runtime (AC-1)`);
  };
  const saved = {
    random: Math.random,
    Date: globalThis.Date,
    now: Object.getOwnPropertyDescriptor(performance, 'now'),
    getRandomValues: Object.getOwnPropertyDescriptor(crypto, 'getRandomValues'),
  };
  const ThrowingDate = thrower('Date');
  ThrowingDate.now = thrower('Date.now');
  ThrowingDate.parse = thrower('Date.parse');
  ThrowingDate.UTC = thrower('Date.UTC');
  Math.random = thrower('Math.random');
  globalThis.Date = ThrowingDate;
  Object.defineProperty(performance, 'now', { value: thrower('performance.now'), configurable: true, writable: true });
  Object.defineProperty(crypto, 'getRandomValues', { value: thrower('crypto.getRandomValues'), configurable: true, writable: true });
  return {
    calls,
    restore() {
      Math.random = saved.random;
      globalThis.Date = saved.Date;
      if (saved.now === undefined) delete performance.now;
      else Object.defineProperty(performance, 'now', saved.now);
      if (saved.getRandomValues === undefined) delete crypto.getRandomValues;
      else Object.defineProperty(crypto, 'getRandomValues', saved.getRandomValues);
    },
  };
}

describe('purity (AC-1)', () => {
  it('the stubs really throw while installed, and are fully restored afterwards', () => {
    const originals = [Math.random, globalThis.Date, performance.now, crypto.getRandomValues];
    const stubs = stubNonDeterminism();
    try {
      expect(() => Math.random()).toThrow(/AC-1/);
      expect(() => Date.now()).toThrow(/AC-1/);
      expect(() => new Date()).toThrow(/AC-1/);
      expect(() => performance.now()).toThrow(/AC-1/);
      expect(() => crypto.getRandomValues(new Uint8Array(1))).toThrow(/AC-1/);
    } finally {
      stubs.restore();
    }
    expect([Math.random, globalThis.Date, performance.now, crypto.getRandomValues]).toEqual(originals);
    expect(typeof Date.now()).toBe('number');
  });

  it('plays the AC-2 game through the session and the engine without touching them, matching the headless game', () => {
    const headless = playHeadless(TEST_SEED);
    let result;
    const stubs = stubNonDeterminism();
    try {
      const t = createTestSession({ seed: TEST_SEED });
      expect(t.session.start()).toEqual({ ok: true });
      t.runUntilLifecycle('ended');
      const view = t.view();
      const replay = replayRecord(t.session.getRecord());
      result = {
        lifecycle: view.lifecycle,
        endReason: view.endReason,
        tick: view.game.tick,
        replayEnd: replay.endReason,
        serialized: serializeState(replay.state),
        listenerErrors: t.eventsOf('system', 'listener_error').length,
      };
    } finally {
      stubs.restore();
    }
    expect(stubs.calls).toEqual([]);
    expect(result).toMatchObject({
      lifecycle: 'ended', endReason: headless.endReason, tick: headless.tick, replayEnd: headless.endReason, listenerErrors: 0,
    });
    expect(createHash('sha256').update(result.serialized, 'utf8').digest('hex')).toBe(headless.hash);
  });
});
