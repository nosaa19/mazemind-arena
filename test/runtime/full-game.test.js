// AC-77: a full game through the runtime, in Node, with an in-process executor running both reference examples
// (AC-33) and a fake clock, until the game ends under the default config. The runtime gets only injected ports:
// fake time for the clock and scheduler, and the vm executor for the sandbox.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { END_REASONS, serializeState } from '../../engine/index.js';
import { replayRecord } from '../../runtime/index.js';
import { TEST_SEED } from '../support/configs.js';
import { createVmTestSession } from '../support/vm-executor.js';

const REPO_ROOT = new URL('../../', import.meta.url);
const CATALOG = JSON.parse(readFileSync(new URL('examples/catalog.json', REPO_ROOT), 'utf8')).examples;

function exampleSelection(role) {
  const entry = CATALOG.find((e) => e.role === role);
  const text = readFileSync(new URL(`examples/${entry.file}`, REPO_ROOT), 'utf8');
  return { kind: 'example', id: entry.id, name: entry.name, text, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

function playExamples(seed) {
  const t = createVmTestSession({ seed });
  expect(t.session.selectAgent('runner', exampleSelection('runner'))).toEqual({ ok: true });
  expect(t.session.selectAgent('virus', exampleSelection('virus'))).toEqual({ ok: true });
  t.time.runAll();
  expect(t.session.start()).toEqual({ ok: true });
  t.runUntilLifecycle('ended');
  return t;
}

describe('a full game through the runtime with both examples (AC-77)', () => {
  const t = playExamples(TEST_SEED);
  const view = t.view();

  it('reaches an end condition under the default config', () => {
    expect(view.lifecycle).toBe('ended');
    expect(END_REASONS).toContain(view.endReason);
    expect(view.endReason).not.toBe('stopped_by_gm');
    expect(view.settings.maxTicks).toBe(3000);
    expect(view.game.tick).toBeGreaterThan(0);
    expect(view.game.tick).toBeLessThanOrEqual(3000);
  });

  it('every tick is decided by the algorithms: no fallbacks, invalid moves or protocol errors', () => {
    const ticks = t.session.getRecord().ticks;
    // The Runner decides every tick; each Virus decides on its moving ticks and rests on the others.
    const virusSources = ticks.flatMap((row) => row.filter((_, i) => i >= 3 && i % 3 === 1));
    expect(ticks.every((row) => row.length === 3 + 3 * view.settings.virusCount)).toBe(true);
    expect(ticks.every((row) => row[1] === 'algorithm')).toBe(true);
    expect(virusSources.every((source) => source === 'algorithm' || source === 'resting')).toBe(true);
    expect(virusSources.filter((source) => source === 'resting').length).toBeGreaterThan(0);
    const decisions = { runner: view.game.tick, virus: virusSources.filter((source) => source === 'algorithm').length };
    for (const role of ['runner', 'virus']) {
      expect(view.agents[role].metrics).toMatchObject({ decisions: decisions[role], fallbacksTotal: 0, invalidMoves: 0, terminations: 0 });
      expect(t.fallbacks(role)).toEqual([]);
      expect(t.eventsOf(role, 'protocol_error')).toEqual([]);
    }
    expect(t.eventsOf('system', 'listener_error')).toEqual([]);
  });

  it('the record replays to the same end, and the same seed plays the same game again', () => {
    const record = t.session.getRecord();
    const replay = replayRecord(record);
    expect(replay.endReason).toBe(view.endReason);
    expect(replay.state.tick).toBe(view.game.tick);
    expect(replay.state.score).toBe(view.game.score);
    const again = playExamples(TEST_SEED);
    expect(serializeState(replayRecord(again.session.getRecord()).state)).toBe(serializeState(replay.state));
    expect(again.session.getRecord().ticks).toEqual(record.ticks);
  });
});
