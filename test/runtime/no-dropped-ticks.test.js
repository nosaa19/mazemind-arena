// Slow decisions never cause dropped ticks (AC-13): a tick resolves only once both actions are known; it is
// delayed, never skipped, and never resolved with an earlier tick's decision.
import { describe, expect, it } from 'vitest';
import { decideMessages } from '../support/fake-executor.js';
import { createTestSession } from '../support/fake-time.js';

const SHA = 'a'.repeat(64);

/** Answers each request after `delay` ms with an action derived from that request's own observation tick. */
const tickTagged = (delay) => ({
  boot: (sb) => { sb.evaluated(); sb.booted(); },
  decide(sb, m) {
    const moves = m.observation.availableMoves;
    const action = m.observation.tick % 3 === 0 || moves.length === 0 ? 'STAY' : moves[m.observation.tick % moves.length];
    sb.reply(m, action, Math.min(delay, 40), delay);
  },
});

function slowGame(delay, speed) {
  const t = createTestSession({ config: { maxTicks: null, initialLives: 9 }, scripts: { tagged: tickTagged(delay) } });
  t.session.selectAgent('runner', { kind: 'file', name: 'r.js', size: 9, text: 'fake:tagged', sha256: SHA });
  t.time.runAll();
  t.session.setSpeed(speed);
  t.session.start();
  return t;
}

describe('slow decisions delay ticks but never skip them (AC-13)', () => {
  it('at 4× (31.25 ms) with 40 ms decisions: every tick waits for its own decision', () => {
    const t = slowGame(40, 4);
    t.runToTick(50);
    const ctx = t.factory.contextsFor('runner').find((c) => c.mode === 'game');
    const sent = decideMessages(ctx);
    expect(sent.map((p) => p.message.observation.tick)).toEqual([...Array(51).keys()].slice(0, sent.length));
    const record = t.session.getRecord().ticks;
    expect(record).toHaveLength(50);
    for (let i = 0; i < 50; i += 1) {
      const obs = sent[i].message.observation;
      const moves = obs.availableMoves;
      const expected = i % 3 === 0 || moves.length === 0 ? 'STAY' : moves[i % moves.length];
      expect(record[i].slice(0, 3)).toEqual([expected, 'algorithm', null]);
    }
    // Each tick started when the previous one resolved: 40 ms apart, slower than the 31.25 ms target.
    for (let i = 1; i < 50; i += 1) expect(sent[i].at - sent[i - 1].at).toBe(40);
    expect(new Set(sent.map((p) => p.message.reqId)).size).toBe(sent.length);
    t.session.stop();
  });

  it('a decision measured over T is a timeout as soon as it arrives; every tick is still resolved, in order', () => {
    const t = createTestSession({ config: { maxTicks: null, initialLives: 9 } });
    t.session.selectAgent('runner', { kind: 'file', name: 'r.js', size: 9, text: 'fake:reply-after:60:70', sha256: SHA });
    t.time.runAll();
    t.session.setSpeed(4);
    t.session.start();
    t.runToTick(20);
    const record = t.session.getRecord().ticks;
    expect(record).toHaveLength(20);
    // Each reply (elapsed 60 > T) arrives at +70, before the T + 25 deadline: it is judged timeout on arrival,
    // frees the context, and the next tick (already overdue at 4×) starts at once with a new request.
    expect(record.every((e) => e[1] === 'fallback' && e[2] === 'timeout')).toBe(true);
    const ctx = t.factory.contextsFor('runner').find((c) => c.mode === 'game');
    const sent = decideMessages(ctx);
    for (let i = 1; i < 20; i += 1) expect(sent[i].at - sent[i - 1].at).toBe(70);
    t.session.stop();
  });

  it('never resolves a tick with the previous tick\'s decision', () => {
    const t = slowGame(100, 1);
    t.runToTick(10);
    const record = t.session.getRecord().ticks;
    const ctx = t.factory.contextsFor('runner').find((c) => c.mode === 'game');
    const sent = decideMessages(ctx);
    // 100 ms replies are on time by sandbox measure (40 ms) but arrive after T + 25: each tick is `timeout`, and
    // the late reply is never carried into the next tick.
    expect(record.every((e) => e[2] === 'timeout')).toBe(true);
    expect(sent.length).toBeGreaterThanOrEqual(5);
    t.session.stop();
  });
});
