// Record → replay (AC-55; api-contract §G). A session game with fallbacks, a wall stroke that displaces an agent, a
// teleport, a rejected teleport, a freeze, manual moves, an undo and a Stop is re-simulated from getRecord() alone:
// byte-identical serializeState, identical engine events and identical outcomes. The record is deep-frozen first,
// and no student code runs during the replay.
import { describe, expect, it } from 'vitest';
import { serializeState } from '../../engine/index.js';
import { replayRecord } from '../../runtime/index.js';
import { engineEventToLog } from '../../runtime/log-events.js';
import { deepFreeze } from '../support/configs.js';
import { createTestSession } from '../support/fake-time.js';

const SHA = '7'.repeat(64);

/** Algorithm moves with a mix of fallbacks: exception, invalid_return and timeout on fixed ticks. */
const MIXED = {
  boot: (sb) => { sb.evaluated(); sb.booted(); },
  decide(sb, m) {
    const n = m.observation.tick;
    const moves = m.observation.availableMoves;
    if (n % 5 === 1) sb.fail(m, 'exception', 'decideMove threw: Error: boom', 1, 1);
    else if (n % 7 === 2) sb.fail(m, 'invalid_return', 'decideMove returned undefined', 1, 1);
    else if (n % 11 === 3) sb.reply(m, 'STAY', 60, 61);
    else sb.reply(m, moves[n % Math.max(1, moves.length)] ?? 'STAY', 2, 3);
  },
};

/**
 * The live GameState, rebuilt from the public view. The games here turn power pellets off, so every collected pellet
 * counts as food (the view has no pellet count).
 * The view gives each Virus's `releaseInTicks`, not its `releaseTick`, so a released Virus's release tick is taken
 * as the current tick; compare it with `released(state)`, which does the same to an engine state.
 */
function stateFromView(view) {
  const g = view.game;
  const agent = (a) => ({ x: a.x, y: a.y, spawnX: a.spawn.x, spawnY: a.spawn.y, frozen: a.frozen, manual: a.manual });
  return {
    tick: g.tick,
    map: { width: g.width, height: g.height, rows: g.rows.slice() },
    runner: agent(g.runner),
    viruses: g.viruses.map((v) => ({ ...agent(v), vulnerable: v.vulnerable, releaseTick: g.tick + v.releaseInTicks })),
    score: g.score,
    lives: g.lives,
    powerTicks: g.power.vulnerableTicksRemaining,
    counters: {
      runnerInvalidMoves: view.agents.runner.metrics.invalidMoves,
      virusInvalidMoves: view.agents.virus.metrics.invalidMoves,
      runnerCaught: view.agents.virus.metrics.captures,
      virusCaught: view.agents.runner.metrics.captures,
      foodCollected: g.foodTotal - g.foodRemaining,
      pelletsCollected: 0,
    },
  };
}

/** An engine state with every released Virus's release tick set to the current tick (what the view can show). */
function released(state) {
  return { ...state, viruses: state.viruses.map((v) => ({ ...v, releaseTick: Math.max(v.releaseTick, state.tick) })) };
}

/** Engine events as the Event Log shows them (the Stop's game_end is the runtime's own). */
function liveEngineEvents(events) {
  return events
    .filter((e) => e.category === 'game' || e.type === 'invalid_move')
    .filter((e) => !(e.type === 'game_end' && e.payload.reason === 'stopped_by_gm'))
    .map((e) => ({ tick: e.tick, category: e.category, type: e.type, payload: e.payload }));
}

function replayedEngineEvents(events) {
  return events.map((e) => ({ tick: e.tick, mapped: engineEventToLog(e) }))
    .filter((e) => e.mapped !== null)
    .map((e) => ({ tick: e.tick, ...e.mapped }));
}

function playScriptedGame() {
  const t = createTestSession({ config: { maxTicks: null, initialLives: 9, powerPelletsEnabled: false }, scripts: { mixed: MIXED } });
  t.session.selectAgent('runner', { kind: 'file', name: 'runner.js', size: 99, text: 'fake:mixed', sha256: SHA });
  t.time.runAll();
  t.session.start();
  t.runToTick(15);
  // Paused: a wall stroke onto the Runner's cell displaces it; a teleport; a rejected teleport; a freeze.
  t.session.pause();
  while (true) {
    const { runner } = t.view().game;
    if (runner.x !== runner.spawn.x || runner.y !== runner.spawn.y) break;
    t.session.step();
    t.time.advance(100);
  }
  const { runner } = t.view().game;
  expect(t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[runner.x, runner.y], [9, 1]] })).toMatchObject({ ok: true, mode: 'immediate' });
  expect(t.eventsOf('game', 'displaced').map((e) => e.payload.cause)).toEqual(['edit']);
  t.session.teleport('virus', 1, 1);
  t.session.teleport('runner', 1, 1);
  t.session.teleport('virus', 19, 1, 2);
  t.session.setFrozen('virus', true);
  t.session.resume();
  // Running: queued interventions, manual moves, an undo.
  t.runToTick(t.view().game.tick + 6);
  t.session.setFrozen('virus', false);
  t.session.setManual('runner', true);
  t.session.setManualDirection('runner', 'LEFT');
  t.runToTick(t.view().game.tick + 4);
  t.session.setManualDirection('runner', 'UP');
  t.session.setManualDirection('runner', 'DOWN');
  t.runToTick(t.view().game.tick + 4);
  t.session.setManual('runner', false);
  t.session.undo();
  t.runToTick(t.view().game.tick + 12);
  // One more stroke, still queued when Stop drops it.
  t.session.edit({ kind: 'fill', tile: 'PATH', x: 1, y: 19 });
  t.session.stop();
  return t;
}

describe('record → replay (AC-55)', () => {
  it('re-simulates the game from the record alone: same state, same engine events, same outcomes', () => {
    const t = playScriptedGame();
    const record = deepFreeze(t.session.getRecord());
    // One [action, source, reason] triple for the Runner, then one per Virus (4 by default).
    expect(record.ticks.every((e) => e.length === 15)).toBe(true);
    const reasons = new Set(record.ticks.flatMap((e) => [e[2], e[5]]));
    for (const reason of ['exception', 'invalid_return', 'timeout', 'none']) expect(reasons.has(reason)).toBe(true);
    expect(record.ticks.some((e) => e[1] === 'manual')).toBe(true);
    expect(record.ticks.some((e) => e[4] === 'frozen')).toBe(true);
    expect(record.ticks.some((e) => e[13] === 'resting')).toBe(true);
    expect(record.interventions.map((e) => e.type)).toEqual(['setCells', 'teleport', 'teleport', 'teleport', 'freeze', 'freeze',
      'manual', 'manualDirection', 'manualDirection', 'manualDirection', 'manual', 'setCells', 'stop']);
    expect(record.interventions[3]).toMatchObject({ type: 'teleport', role: 'virus', index: 2, outcome: 'applied' });
    expect(record.interventions[11]).toMatchObject({ type: 'setCells', origin: 'undo', outcome: 'applied' });
    expect(record.end).toMatchObject({ reason: 'stopped_by_gm' });
    expect(t.eventsOf('system', 'intervention_dropped')).toHaveLength(1);

    const contextsBefore = t.factory.contexts.length;
    const replay = replayRecord(record);
    expect(t.factory.contexts.length).toBe(contextsBefore);

    expect(replay.endReason).toBe('stopped_by_gm');
    expect(serializeState(released(replay.state))).toBe(serializeState(stateFromView(t.view())));
    expect(replayedEngineEvents(replay.events)).toEqual(liveEngineEvents(t.events));

    expect(replay.outcomes).toHaveLength(record.interventions.length);
    record.interventions.forEach((entry, i) => {
      expect(replay.outcomes[i].status, `intervention ${entry.seq}`).toBe(entry.outcome);
      expect(replay.outcomes[i].reason, `intervention ${entry.seq}`).toBe(entry.reason);
      if (entry.type === 'setCells') expect(replay.outcomes[i].rejectedCells).toEqual(entry.rejectedCells);
    });
    const rejectedTeleport = record.interventions[2];
    expect(rejectedTeleport).toMatchObject({ type: 'teleport', role: 'runner', outcome: 'rejected', reason: 'occupied' });
    // The live gm events carry the same applied cells as the replayed outcomes.
    const gmCells = t.eventsOf('gm').filter((e) => e.type === 'edit' || e.type === 'undo').map((e) => e.payload.cells);
    const replayCells = record.interventions.map((e, i) => (e.type === 'setCells' ? replay.outcomes[i].appliedCells : null)).filter((c) => c !== null);
    expect(replayCells).toEqual(gmCells);
  });

  it('is pure and repeatable: two replays of one frozen record are identical', () => {
    const t = playScriptedGame();
    const record = deepFreeze(t.session.getRecord());
    const a = replayRecord(record);
    const b = replayRecord(record);
    expect(serializeState(a.state)).toBe(serializeState(b.state));
    expect(a.events).toEqual(b.events);
    expect(Object.isFrozen(record.initialMap.rows)).toBe(true);
  });

  it('replays a natural end to the same end reason and final tick', () => {
    const t = createTestSession({ config: { maxTicks: 250, initialLives: 2, powerPelletsEnabled: false } });
    t.session.start();
    t.runUntilLifecycle('ended');
    const record = deepFreeze(t.session.getRecord());
    const replay = replayRecord(record);
    expect(replay.endReason).toBe(t.view().endReason);
    expect(replay.state.tick).toBe(t.view().game.tick);
    expect(record.end).toEqual({ boundary: t.view().game.tick, reason: t.view().endReason });
    expect(serializeState(released(replay.state))).toBe(serializeState(stateFromView(t.view())));
  });

  it('replays a record taken while the game is still running (end null)', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.start();
    t.runToTick(30);
    const record = deepFreeze(t.session.getRecord());
    expect(record.end).toBeNull();
    const replay = replayRecord(record);
    expect(replay.endReason).toBeNull();
    expect(replay.state.tick).toBe(30);
    t.session.stop();
  });

  it('re-derives an undo with nothing to revert as rejected nothing_to_undo', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.start();
    t.session.pause();
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[40, 40]] });
    t.session.undo();
    t.session.stop();
    const record = deepFreeze(t.session.getRecord());
    const replay = replayRecord(record);
    expect(replay.outcomes.map((o) => [o.status, o.reason])).toEqual([
      ['rejected', 'all_cells_rejected'], ['rejected', 'nothing_to_undo'], ['applied', null],
    ]);
  });
});
