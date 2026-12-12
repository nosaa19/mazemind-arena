// The tick scheduler (AC-11): with a fake clock and instant agents, (a) the gap between tick starts is
// 1000 / (8 × speed) ms within 1 ms over 240 ticks at each speed; (b) a speed change applies from the next tick;
// (c) a game played at mixed speeds produces the same state and events as the same game played headless (AC-3).
import { describe, expect, it } from 'vitest';
import { serializeState, SPEEDS } from '../../engine/index.js';
import { engineEventToLog } from '../../runtime/log-events.js';
import { replayRecord } from '../../runtime/index.js';
import { tickIntervalMs } from '../../runtime/tick-loop.js';
import { STANDARD_TEST_CONFIG } from '../support/configs.js';
import { fallbackResolved, playEngineGame } from '../support/engine-game.js';
import { createTestSession } from '../support/fake-time.js';

/** A session on the standard test config whose tick starts are recorded (Random agents resolve at the boundary). */
function timedSession() {
  const t = createTestSession({ config: STANDARD_TEST_CONFIG.config, seed: STANDARD_TEST_CONFIG.seed });
  const starts = [];
  let lastTick = -1;
  t.session.subscribe({
    onChange() {
      const game = t.session.getView().game;
      if (game !== null && game.tick !== lastTick) {
        lastTick = game.tick;
        starts.push(t.time.now);
      }
    },
  });
  return { ...t, starts };
}

const gaps = (starts) => starts.slice(1).map((s, i) => s - starts[i]);

describe('tick gaps (AC-11a)', () => {
  for (const speed of SPEEDS) {
    it(`speed ${speed}×: every gap over 240 ticks is ${1000 / (8 * speed)} ms ± 1`, () => {
      const t = timedSession();
      t.session.setSpeed(speed);
      t.session.start();
      t.runToTick(241);
      const g = gaps(t.starts.slice(0, 241));
      expect(g).toHaveLength(240);
      for (const gap of g) expect(Math.abs(gap - tickIntervalMs(speed))).toBeLessThanOrEqual(1);
      t.session.stop();
    });
  }

  it('keeps the gap when agents answer within the interval (it is measured from the tick start)', () => {
    const t = createTestSession({ config: { maxTicks: null, initialLives: 9 } });
    t.session.selectAgent('runner', { kind: 'file', name: 'r.js', size: 9, text: 'fake:reply-after:30', sha256: 'a'.repeat(64) });
    t.session.selectAgent('virus', { kind: 'file', name: 'v.js', size: 9, text: 'fake:reply-after:12', sha256: 'a'.repeat(64) });
    t.time.runAll();
    t.session.start();
    t.runToTick(30);
    const ctx = t.factory.contextsFor('runner').find((c) => c.mode === 'game');
    const sends = ctx.posted.filter((p) => p.message.type === 'decide').map((p) => p.at);
    for (const gap of gaps(sends)) expect(gap).toBe(125);
    t.session.stop();
  });

  it('is driven by the injected scheduler only: nothing happens unless fake time moves', () => {
    const t = timedSession();
    t.session.start();
    const tick = t.view().game.tick;
    expect(tick).toBe(1);
    expect(t.view().game.tick).toBe(tick);
    t.time.advance(124);
    expect(t.view().game.tick).toBe(1);
    t.time.advance(1);
    expect(t.view().game.tick).toBe(2);
    t.session.stop();
  });
});

describe('speed changes (AC-11b)', () => {
  it('a change mid-gap applies from the next tick', () => {
    const t = timedSession();
    t.session.start();
    t.runToTick(10);
    const lastStart = t.starts.at(-1);
    t.time.advance(40);
    expect(t.session.setSpeed(4)).toEqual({ ok: true });
    expect(t.eventsOf('gm', 'speed').map((e) => e.payload)).toEqual([{ from: 1, to: 4 }]);
    // starts[i] is the start of boundary i. Boundary 10 was due at +125; at 4× it is due at +31.25, already past.
    t.runToTick(14);
    expect(t.starts[10] - lastStart).toBe(40);
    expect(gaps(t.starts.slice(10, 14))).toEqual([31.25, 31.25, 31.25]);
    t.time.advance(10);
    t.session.setSpeed(0.25);
    t.runToTick(15);
    expect(t.starts[14] - t.starts[13]).toBe(500);
    t.session.stop();
  });

  it('accepts only the five speeds, in every state', () => {
    const t = createTestSession({});
    expect(t.session.setSpeed(3).error.code).toBe('invalid_argument');
    expect(t.session.setSpeed('2').error.code).toBe('invalid_argument');
    expect(t.session.setSpeed(2)).toEqual({ ok: true });
    t.session.start();
    t.session.pause();
    expect(t.session.setSpeed(0.5)).toEqual({ ok: true });
    t.session.stop();
    expect(t.session.setSpeed(1)).toEqual({ ok: true });
    expect(t.view().speed).toBe(1);
  });
});

describe('mixed speeds equal the headless game (AC-11c)', () => {
  it('gives the same final state and the same engine events', () => {
    const { map, config, seed } = STANDARD_TEST_CONFIG;
    const t = createTestSession({ config, seed });
    t.session.start();
    for (let i = 0; i < 12; i += 1) {
      t.session.setSpeed(SPEEDS[i % SPEEDS.length]);
      t.runToTick((i + 1) * 40);
    }
    t.session.stop();
    const ticks = t.session.getRecord().ticks.length;
    const headless = playEngineGame({ map, config, seed, maxTicks: ticks, decide: (state, role, _seed, index) => fallbackResolved(state, role, seed, 'none', index) });
    expect(ticks).toBe(480);
    expect(serializeState(replayRecord(t.session.getRecord()).state)).toBe(serializeState(headless.state));
    const live = t.events
      .filter((e) => e.category === 'game' || e.type === 'invalid_move')
      .filter((e) => !(e.type === 'game_end' && e.payload.reason === 'stopped_by_gm'))
      .map((e) => ({ tick: e.tick, category: e.category, type: e.type, payload: e.payload }));
    const expected = headless.events.map((e) => ({ tick: e.tick, ...engineEventToLog(e) })).filter((e) => e.category !== undefined);
    expect(live).toEqual(expected);
    // The live state itself, as the view shows it, equals the headless engine state.
    const game = t.view().game;
    const h = headless.state;
    expect(game.tick).toBe(h.tick);
    expect(game.rows).toEqual(h.map.rows);
    expect([game.runner.x, game.runner.y]).toEqual([h.runner.x, h.runner.y]);
    expect(game.viruses.map((v) => [v.x, v.y])).toEqual(h.viruses.map((v) => [v.x, v.y]));
    expect([game.score, game.lives, game.power.vulnerableTicksRemaining]).toEqual([h.score, h.lives, h.powerTicks]);
  });
});
