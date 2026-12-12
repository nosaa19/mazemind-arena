// QA (Phase 4): Restart resets everything AC-10 lists, including manual control and its direction, which no other
// test asserted (test/runtime/lifecycle.test.js covers lives, the seed, the snapshot and the freeze flag).
// Real session on fake time with the scripted executor (test/support), as the runtime tests do.
import { describe, expect, it } from 'vitest';
import { createTestSession } from '../support/fake-time.js';

const SHA = 'e'.repeat(64);
const file = (text) => ({ kind: 'file', name: 'runner.js', size: 64, text, sha256: SHA });

describe('Restart resets the game (AC-10, AC-51, AC-52)', () => {
  it('tick, score, lives, metrics, freeze, manual control and the manual direction', () => {
    const t = createTestSession({ config: { maxTicks: null, initialLives: 5 } });
    t.session.selectAgent('runner', file('fake:reply'));
    t.time.runAll();
    t.session.start();
    t.runToTick(30);
    t.session.pause();
    expect(t.session.setManual('runner', true)).toMatchObject({ ok: true });
    expect(t.session.setManualDirection('runner', 'UP')).toMatchObject({ ok: true });
    expect(t.session.setFrozen('virus', true)).toMatchObject({ ok: true });
    t.session.step();
    const before = t.view();
    expect(before.game).toMatchObject({ runner: { manual: true, manualDirection: 'UP' } });
    expect(before.game.viruses[0].frozen).toBe(true);
    expect(before.agents.runner.metrics.manualMoves).toBeGreaterThan(0);
    expect(before.agents.runner.metrics.decisions).toBeGreaterThan(0);

    expect(t.session.restart()).toEqual({ ok: true });
    const view = t.view();
    expect(view.lifecycle).toBe('running');
    expect(view.game.runner).toMatchObject({ manual: false, frozen: false });
    expect(view.game.runner.manualDirection).toBeNull();
    for (const virus of view.game.viruses) expect(virus).toMatchObject({ manual: false, frozen: false });
    expect(view.agents.runner.status).not.toBe('manual');
    expect(view.agents.virus.status).not.toBe('frozen');
    for (const role of ['runner', 'virus']) {
      const m = view.agents[role].metrics;
      expect(m, role).toMatchObject({ manualMoves: 0, invalidMoves: 0, timeouts: 0, terminations: 0, captures: 0 });
    }
    expect(view.game.lives).toBe(5);
    expect(view.game.tick).toBeLessThanOrEqual(1);
    expect(t.session.getRecord().interventions).toEqual([]);

    // The next ticks are the algorithm's again, not the GM's manual direction or a frozen STAY.
    t.runToTick(view.game.tick + 5);
    const ticks = t.session.getRecord().ticks;
    expect(ticks.length).toBeGreaterThanOrEqual(5);
    for (const entry of ticks) {
      expect(entry[1]).toBe('algorithm');
      expect(entry[4]).not.toBe('frozen');
    }
    t.session.stop();
  });
});
