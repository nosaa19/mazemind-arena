// AC-29: Math.random and crypto draw from one sequential stream per context, seeded from (game seed, role, context
// index), so the same seed gives the same moves after Restart. seeded-random.js logs every draw.
import { describe, expect, it } from 'vitest';
import { deriveStreamKey, mulberry32At } from '../../engine/index.js';
import { ONE_VIRUS, TEST_SEED } from '../support/configs.js';
import { bootMessageOf } from '../support/fake-executor.js';
import { createVmTestSession, fileSelection, HANG_CPU_TIMEOUT_MS, readAgentFixture } from '../support/vm-executor.js';

const U32 = 4294967296;
const SEEDED = readAgentFixture('seeded-random');
const texts = (t, role) => t.eventsOf(role, 'console').map((e) => e.payload.text);
const actions = (t, role) => t.session.getRecord().ticks.map((row) => (role === 'runner' ? row.slice(0, 3) : row.slice(3)));

// One Virus that moves every tick, so each tick is one decision on the `virus.student` stream (the Virus team's
// streams are covered in test/runtime/virus-team.test.js).
function session(role, { seed = TEST_SEED, text = SEEDED, ...options } = {}) {
  const t = createVmTestSession({ seed, config: { ...ONE_VIRUS, maxTicks: 100 }, ...options });
  t.session.selectAgent(role, fileSelection(`${role}.js`, text));
  t.time.runAll();
  expect(t.session.start()).toEqual({ ok: true });
  return t;
}

describe('seeded randomness (AC-29)', () => {
  it('draws value n of the stream keyed by (seed, role, context 0), in call order, top level first', () => {
    for (const role of ['runner', 'virus']) {
      const t = session(role);
      t.runToTick(5);
      const at = (n) => mulberry32At(deriveStreamKey(TEST_SEED, `${role}.student`, 0), n);
      // The load check's own output is discarded (R-7), so this is the game context's.
      expect(texts(t, role).slice(0, 6)).toEqual([
        `top-level draw ${at(0) / U32}`,
        ...[0, 1, 2, 3, 4].map((tick) => `tick ${tick} random ${at(1 + 2 * tick) / U32} u32 ${at(2 + 2 * tick)}`),
      ]);
      expect(t.fallbacks(role)).toEqual([]);
    }
  });

  it('makes the same moves after Restart with the same seed', () => {
    const t = session('runner');
    t.runToTick(40);
    const first = actions(t, 'runner').slice(0, 30);
    // The game context's top-level draw and ticks 0 to 29.
    const firstTexts = texts(t, 'runner').slice(0, 31);
    t.session.restart();
    const before = texts(t, 'runner').length;
    t.runToTick(40);
    expect(actions(t, 'runner').slice(0, 30)).toEqual(first);
    expect(texts(t, 'runner').slice(before, before + 31)).toEqual(firstTexts);
    expect(first.every(([, source]) => source === 'algorithm')).toBe(true);
  });

  it('makes different moves with a different seed', () => {
    const a = session('runner');
    a.runToTick(40);
    const b = session('runner', { seed: TEST_SEED + 1 });
    b.runToTick(40);
    expect(actions(b, 'runner')).not.toEqual(actions(a, 'runner'));
  });

  it('a recovered context uses context index 1, then 2', () => {
    // Hangs on its 4th call in every context, so each context is terminated and replaced.
    const hanging = SEEDED.replace('function decideMove(state) {',
      'var calls = 0;\nfunction decideMove(state) {\n  calls += 1;\n  if (calls === 4) { while (true) {} }');
    const t = session('runner', { text: hanging, cpuTimeoutMs: HANG_CPU_TIMEOUT_MS });
    t.time.runUntil(() => t.eventsOf('runner', 'recovered').length === 2);
    t.runToTick(t.view().game.tick + 1);
    const game = t.factory.contextsFor('runner').slice(1);
    expect(game.map((c) => bootMessageOf(c).studentKey)).toEqual(
      [0, 1, 2].map((index) => deriveStreamKey(TEST_SEED, 'runner.student', index)));
    const tops = texts(t, 'runner').filter((line) => line.startsWith('top-level draw'));
    // Game contexts 0, 1 and 2 (the load check's output is discarded, R-7).
    expect(tops).toEqual([0, 1, 2].map((index) => `top-level draw ${mulberry32At(deriveStreamKey(TEST_SEED, 'runner.student', index), 0) / U32}`));
    expect(t.eventsOf('runner', 'recovered').map((e) => e.payload.contextIndex)).toEqual([1, 2]);
  });
});
