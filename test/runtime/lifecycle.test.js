// Lifecycle (PRD Reference C; AC-9, AC-10, AC-15, AC-16, AC-34), LogEvent shape (§F) and the match record (§G).
// The first blocks test the pure machine cell by cell; the "session" blocks drive the real createSession on fake
// time (BE-15).
import { describe, expect, it } from 'vitest';
import { LIFECYCLE_STATES, RECORD_FORMAT_VERSION } from '../../engine/index.js';
import { checkCommand, COMMAND_STATES, transition, TRANSITIONS } from '../../runtime/lifecycle.js';
import { createEventLog, engineEventToLog } from '../../runtime/log-events.js';
import { createMatchRecord } from '../../runtime/record.js';
import { DEFAULT_MAP, deepFreeze, TEST_SEED } from '../support/configs.js';
import { createFakeTime, createTestSession } from '../support/fake-time.js';

// Reference C, one row per state. Columns: the Session commands. `true` = allowed.
const Y = true;
const N = false;
const TABLE = {
  //        start pause resume step stop restart edit undo newMap loadMap importMap settings select teleport freeze manual dir  speed
  ready:   [Y,    N,    N,     N,   N,   N,      Y,   Y,   Y,     Y,      Y,        Y,       Y,     N,       N,     N,     N,   Y],
  running: [N,    Y,    N,     N,   Y,   Y,      Y,   Y,   N,     N,      N,        N,       N,     Y,       Y,     Y,     Y,   Y],
  paused:  [N,    N,    Y,     Y,   Y,   Y,      Y,   Y,   N,     N,      N,        N,       N,     Y,       Y,     Y,     Y,   Y],
  ended:   [N,    N,    N,     N,   N,   Y,      N,   N,   Y,     Y,      Y,        Y,       Y,     N,       N,     N,     N,   Y],
};
const COLUMNS = ['start', 'pause', 'resume', 'step', 'stop', 'restart', 'edit', 'undo', 'newMap', 'loadMap', 'importMap',
  'updateSettings', 'selectAgent', 'teleport', 'setFrozen', 'setManual', 'setManualDirection', 'setSpeed'];

const EXPECTED_NEXT = {
  start: { ready: 'running' },
  pause: { running: 'paused' },
  resume: { paused: 'running' },
  step: { paused: 'paused' },
  stop: { running: 'ended', paused: 'ended' },
  end: { running: 'ended', paused: 'ended' },
  restart: { running: 'running', paused: 'running', ended: 'running' },
  newMap: { ready: 'ready', ended: 'ready' },
  loadMap: { ready: 'ready', ended: 'ready' },
  importMap: { ready: 'ready', ended: 'ready' },
};

describe('Reference C: command availability, cell by cell (AC-10, AC-49)', () => {
  for (const state of LIFECYCLE_STATES) {
    for (let i = 0; i < COLUMNS.length; i += 1) {
      const command = COLUMNS[i];
      const allowed = TABLE[state][i];
      it(`${state} × ${command} → ${allowed ? 'allowed' : 'invalid_state'}`, () => {
        const result = checkCommand({ lifecycle: state }, command);
        if (allowed) {
          expect(result).toEqual({ ok: true });
        } else {
          expect(result.ok).toBe(false);
          expect(result.error.code).toBe('invalid_state');
          expect(result.error.details).toEqual({ lifecycle: state });
          expect(result.error.message.length).toBeLessThanOrEqual(500);
        }
      });
    }
  }

  it('allows the read-only and housekeeping commands in every state', () => {
    for (const state of LIFECYCLE_STATES) {
      for (const command of ['getView', 'subscribe', 'getAuthoredMap', 'markSaved', 'logUiEvent', 'getRecord', 'dispose', 'setSpeed']) {
        expect(checkCommand({ lifecycle: state }, command)).toEqual({ ok: true });
      }
    }
  });

  it('refuses Pause while "Pausing…" and Step while a step resolves', () => {
    expect(checkCommand({ lifecycle: 'running', pausePending: true }, 'pause').error.code).toBe('pause_pending');
    expect(checkCommand({ lifecycle: 'running', pausePending: true }, 'stop')).toEqual({ ok: true });
    expect(checkCommand({ lifecycle: 'running', pausePending: true }, 'restart')).toEqual({ ok: true });
    expect(checkCommand({ lifecycle: 'running', pausePending: true }, 'edit')).toEqual({ ok: true });
    expect(checkCommand({ lifecycle: 'paused', stepInProgress: true }, 'step').error.code).toBe('step_in_progress');
  });

  it('covers every Session command in COMMAND_STATES', () => {
    expect(Object.keys(COMMAND_STATES).sort()).toEqual([...COLUMNS, 'getView', 'subscribe', 'getAuthoredMap', 'markSaved',
      'logUiEvent', 'getRecord', 'dispose'].filter((v, i, a) => a.indexOf(v) === i).sort());
  });

  it('returns invalid_argument for an unknown command instead of throwing', () => {
    expect(checkCommand({ lifecycle: 'ready' }, 'fly').error.code).toBe('invalid_argument');
  });
});

describe('Reference C: transitions', () => {
  for (const [action, targets] of Object.entries(EXPECTED_NEXT)) {
    for (const state of LIFECYCLE_STATES) {
      const next = targets[state];
      it(`${action} from ${state} → ${next ?? 'invalid_state (unchanged)'}`, () => {
        let result;
        expect(() => { result = transition(state, action); }).not.toThrow();
        if (next === undefined) {
          expect(result).toMatchObject({ ok: false, error: { code: 'invalid_state', details: { lifecycle: state } } });
        } else {
          expect(result).toEqual({ ok: true, lifecycle: next });
        }
      });
    }
  }

  it('has exactly the documented transition table', () => {
    expect(JSON.parse(JSON.stringify(TRANSITIONS))).toEqual(EXPECTED_NEXT);
  });

  it('"Pausing…" is not a fifth state', () => {
    expect(LIFECYCLE_STATES).toEqual(['ready', 'running', 'paused', 'ended']);
  });
});

describe('LogEvent shape (§F)', () => {
  it('numbers events from 1 across the session, stamps clock.wallTimeIso() and sets actor only for gm', () => {
    const time = createFakeTime();
    const log = createEventLog({ clock: time.clock });
    const a = log.emit('gm', 'start', { seed: 1 }, { tick: null, gameGen: 1 });
    time.advance(1500);
    const b = log.emit('game', 'capture', { swap: false }, { tick: 7, gameGen: 1 });
    const c = log.emit('runner', 'fallback', { reason: 'timeout', message: 'late' }, { tick: 7, gameGen: 1 });
    const d = log.emit('system', 'host_stall', { role: 'runner', lateMs: 40 });
    expect(a).toEqual({ seq: 1, tick: null, at: '2026-11-22T00:00:00.000Z', category: 'gm', type: 'start', actor: 'gm', gameGen: 1, payload: { seed: 1 } });
    expect(b).toMatchObject({ seq: 2, tick: 7, at: '2026-11-22T00:00:01.500Z', category: 'game', actor: null });
    expect(c).toMatchObject({ seq: 3, category: 'runner', type: 'fallback', actor: null });
    expect(d).toMatchObject({ seq: 4, tick: null, gameGen: null, actor: null });
    expect(Object.keys(a)).toEqual(['seq', 'tick', 'at', 'category', 'type', 'actor', 'gameGen', 'payload']);
    expect(log.drain()).toEqual([a, b, c, d]);
    expect(log.drain()).toEqual([]);
  });

  it('copies and freezes payloads, so no event shares state with its producer', () => {
    const log = createEventLog({ clock: createFakeTime().clock });
    const payload = { cells: [[1, 2, 'PATH', 'WALL']] };
    const event = log.emit('gm', 'edit', payload);
    payload.cells[0][0] = 99;
    expect(event.payload.cells[0][0]).toBe(1);
    expect(Object.isFrozen(event.payload.cells[0])).toBe(true);
  });

  it('rejects a type outside the closed catalogue (a programming error)', () => {
    const log = createEventLog({ clock: createFakeTime().clock });
    expect(() => log.emit('gm', 'capture', {})).toThrow(TypeError);
    expect(() => log.emit('nobody', 'start', {})).toThrow(TypeError);
  });

  it('maps engine events: game types get data + role, invalid_move goes to its agent, manual (E-1) is internal', () => {
    expect(engineEventToLog({ tick: 3, phase: 'tick', indexInTick: 0, type: 'life_lost', role: 'runner', data: { livesLeft: 2 } }))
      .toEqual({ category: 'game', type: 'life_lost', payload: { livesLeft: 2, role: 'runner' } });
    expect(engineEventToLog({ tick: 3, phase: 'tick', indexInTick: 0, type: 'invalid_move', role: 'virus', data: { action: 'UP', source: 'fallback', at: { x: 1, y: 1 } } }))
      .toEqual({ category: 'virus', type: 'invalid_move', payload: { action: 'UP', source: 'fallback', at: { x: 1, y: 1 } } });
    expect(engineEventToLog({ tick: 3, phase: 'boundary', indexInTick: 0, type: 'manual', role: 'runner', data: { on: true, otherTurnedOff: false } }))
      .toBeNull();
  });
});

describe('match record 0.2.0 (§G)', () => {
  const config = deepFreeze({ initialLives: 3, maxTicks: 3000, virusCount: 2, virusSpeedPercent: 75, virusReleaseTicks: 8, foodPoints: 10,
    powerPelletsEnabled: false, pelletPoints: 50, vulnerableTicks: 40, virusCapturePoints: 200, decisionTimeoutMs: 50 });
  const agents = {
    runner: { kind: 'file', name: 'runner.js', sha256: 'a'.repeat(64), size: 10, text: 'secret student text' },
    virus: { kind: 'random', name: 'Random (default)', sha256: null },
  };

  it('holds inputs only: versions, seed, config, a deep-copied initial map, identities, ticks and interventions', () => {
    const map = { ...DEFAULT_MAP, rows: DEFAULT_MAP.rows.slice(), spawns: { runner: { ...DEFAULT_MAP.spawns.runner }, virus: { ...DEFAULT_MAP.spawns.virus } } };
    const record = createMatchRecord({ seed: TEST_SEED, config, initialMap: map, agents });
    map.rows[1] = 'changed';
    map.spawns.runner.x = 99;
    record.addTick({ runner: { action: 'UP', source: 'algorithm', reason: null }, viruses: [
      { action: 'LEFT', source: 'fallback', reason: 'timeout' }, { action: 'STAY', source: 'resting', reason: null }] });
    record.addIntervention({ seq: 1, boundary: 1, type: 'freeze', role: 'virus', index: 1, on: true, outcome: 'applied', reason: null });
    record.setEnd(1, 'stopped_by_gm');
    record.setEnd(5, 'time_limit');
    const snap = record.snapshot();
    expect(Object.keys(snap)).toEqual(['recordFormatVersion', 'experimental', 'versions', 'seed', 'config', 'initialMap', 'agents', 'ticks', 'interventions', 'end']);
    expect(snap.recordFormatVersion).toBe(RECORD_FORMAT_VERSION);
    expect(snap.experimental).toBe(true);
    expect(snap.recordFormatVersion).toBe('0.2.0');
    expect(snap.versions).toEqual({ api: '1.1.0', rules: '2.0.0', mapFormat: 1, prng: 'mulberry32-ctr/fmix32@1' });
    expect(snap.seed).toBe(TEST_SEED);
    expect(Object.keys(snap.config)).toEqual(['initialLives', 'maxTicks', 'virusCount', 'virusSpeedPercent', 'virusReleaseTicks',
      'foodPoints', 'powerPelletsEnabled', 'pelletPoints', 'vulnerableTicks', 'virusCapturePoints', 'decisionTimeoutMs']);
    expect(snap.initialMap.formatVersion).toBe(1);
    expect(snap.initialMap.rows).toEqual(DEFAULT_MAP.rows);
    expect(snap.initialMap.spawns.runner).toEqual(DEFAULT_MAP.spawns.runner);
    expect(snap.agents).toEqual({
      runner: { source: 'file', name: 'runner.js', sha256: 'a'.repeat(64) },
      virus: { source: 'random', name: 'Random (default)', sha256: null },
    });
    expect(JSON.stringify(snap)).not.toContain('secret student text');
    // The Runner's triple, then one per Virus.
    expect(snap.ticks).toEqual([['UP', 'algorithm', null, 'LEFT', 'fallback', 'timeout', 'STAY', 'resting', null]]);
    expect(snap.ticks[0]).toHaveLength(9);
    expect(snap.interventions[0]).toMatchObject({ type: 'freeze', role: 'virus', index: 1 });
    expect(snap.end).toEqual({ boundary: 1, reason: 'stopped_by_gm' });
  });

  it('returns a deep copy from snapshot()', () => {
    const record = createMatchRecord({ seed: 0, config, initialMap: DEFAULT_MAP, agents });
    const first = record.snapshot();
    first.ticks.push(['x']);
    first.initialMap.rows[0] = 'x';
    expect(record.snapshot().ticks).toEqual([]);
    expect(record.snapshot().initialMap.rows[0]).toBe(DEFAULT_MAP.rows[0]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Session cases (BE-15): the real createSession on fake time.
// ---------------------------------------------------------------------------------------------------------------

const SHA = 'f'.repeat(64);
const fileSel = (text, name = 'runner.js') => ({ kind: 'file', name, size: 9, text, sha256: SHA });
const ROOM_ROWS = Object.freeze(['#######', '#.....#', '#.___.#', '#.___.#', '#.___.#', '#.....#', '#######']);
const roomFile = (extra = {}) => JSON.stringify({ formatVersion: 1, name: 'Room', width: 7, height: 7, rows: ROOM_ROWS, spawns: { runner: { x: 1, y: 1 }, virus: { x: 5, y: 5 } }, ...extra });

describe('session: Start (AC-10, AC-40, AC-30)', () => {
  it('starts in Ready with the default map, both agents Random, and no game', () => {
    const t = createTestSession({});
    const view = t.view();
    expect(view).toMatchObject({ lifecycle: 'ready', pausePending: false, stepInProgress: false, starting: false, endReason: null, gameGen: 0, speed: 1, game: null, pending: [], undoAvailable: false });
    expect(view.settings).toEqual({ ...JSON.parse(JSON.stringify(view.settings)), seed: TEST_SEED });
    expect(view.workingMap).toMatchObject({ name: 'Pinwheel', origin: 'bundled', bundledId: 'default', dirty: false });
    expect(view.validation).toEqual({ errors: [], warnings: [] });
    expect(view.agents.runner).toMatchObject({ status: 'random', reason: 'none', selection: { kind: 'random', name: 'Random (default)' } });
    expect(t.session.getRecord()).toBeNull();
  });

  it('is refused with validation_errors {count} on an invalid working map', () => {
    const t = createTestSession({});
    expect(t.session.newMap(7, 5)).toEqual({ ok: true });
    const result = t.session.start();
    expect(result).toMatchObject({ ok: false, error: { code: 'validation_errors', details: { count: 3 } } });
    expect(t.view().lifecycle).toBe('ready');
    expect(t.eventsOf('gm', 'start')).toEqual([]);
  });

  it('logs gm start {seed, config} and creates the record with the Start snapshot', () => {
    const t = createTestSession({ config: { initialLives: 5 } });
    t.session.start();
    const [start] = t.eventsOf('gm', 'start');
    expect(start).toMatchObject({ actor: 'gm', tick: null, gameGen: 1, payload: { seed: TEST_SEED, config: { initialLives: 5, maxTicks: 3000 } } });
    const record = t.session.getRecord();
    expect(record.initialMap.name).toBe('Pinwheel');
    expect(record.config.initialLives).toBe(5);
    expect(t.view().game.lives).toBe(5);
    t.session.stop();
  });
});

describe('session: Restart semantics (AC-10, AC-16)', () => {
  it('uses the settings, seed and agents as they are now, on the snapshot from the last Start', () => {
    const t = createTestSession({ map: { ...DEFAULT_MAP }, config: { maxTicks: null } });
    t.session.start();
    t.runToTick(30);
    t.session.pause();
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[1, 1]] });
    t.session.setFrozen('virus', true);
    t.session.stop();
    // A lives change while Ended applies at Restart.
    expect(t.session.updateSettings({ initialLives: 7 })).toEqual({ ok: true });
    expect(t.eventsOf('gm', 'settings')[0].payload).toEqual({ changes: { initialLives: [3, 7] } });
    expect(t.session.restart()).toEqual({ ok: true });
    const view = t.view();
    expect(view.lifecycle).toBe('running');
    expect(view.game).toMatchObject({ tick: 1, score: expect.any(Number), lives: 7 });
    expect(view.game.viruses.every((v) => !v.frozen)).toBe(true);
    expect(view.game.rows[1]).toBe(DEFAULT_MAP.rows[1]);
    const record = t.session.getRecord();
    expect(record.seed).toBe(TEST_SEED);
    expect(record.config.initialLives).toBe(7);
    expect(record.interventions).toEqual([]);
    expect(record.ticks).toHaveLength(1);
    expect(view.agents.runner.metrics.fallbacksTotal).toBe(1);
    t.session.stop();
  });

  it('keeps the seed across Restart; a seed change while Ended applies at the next Restart', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.start();
    t.runToTick(10);
    const firstTicks = t.session.getRecord().ticks.slice(0, 10);
    t.session.restart();
    t.runToTick(10);
    expect(t.session.getRecord().ticks.slice(0, 10)).toEqual(firstTicks);
    t.session.stop();
    expect(t.session.updateSettings({ seed: 0 })).toEqual({ ok: true });
    t.session.restart();
    expect(t.session.getRecord().seed).toBe(0);
    expect(t.view().settings.seed).toBe(0);
    t.session.stop();
  });

  it('accepts seeds 0 and 4294967295 and rejects out-of-range or fractional ones (nothing applied)', () => {
    const t = createTestSession({});
    expect(t.session.updateSettings({ seed: 4294967295 })).toEqual({ ok: true });
    expect(t.session.updateSettings({ seed: 0 })).toEqual({ ok: true });
    const bad = t.session.updateSettings({ seed: 4294967296, initialLives: 2 });
    expect(bad).toMatchObject({ ok: false, error: { code: 'invalid_settings', details: { fields: [{ field: 'seed', code: 'out_of_range', min: 0, max: 4294967295 }] } } });
    expect(t.view().settings.initialLives).toBe(3);
    expect(t.session.updateSettings({ maxTicks: 99.5 }).error.details.fields[0].code).toBe('not_integer');
    expect(t.session.updateSettings({ maxTicks: null })).toEqual({ ok: true });
    expect(t.view().settings.maxTicks).toBeNull();
  });
});

describe('session: settings only in Ready and Ended; speed always (AC-15)', () => {
  it('refuses updateSettings while Running and Paused, but allows setSpeed', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.start();
    expect(t.session.updateSettings({ foodPoints: 5 })).toMatchObject({ ok: false, error: { code: 'invalid_state', details: { lifecycle: 'running' } } });
    expect(t.session.setSpeed(2)).toEqual({ ok: true });
    t.session.pause();
    expect(t.session.updateSettings({ foodPoints: 5 }).error.code).toBe('invalid_state');
    t.session.stop();
    expect(t.session.updateSettings({ foodPoints: 5 })).toEqual({ ok: true });
    expect(t.session.updateSettings({ colour: 'red' }).error.code).toBe('invalid_argument');
    expect(t.session.updateSettings(null).error.code).toBe('invalid_argument');
  });
});

describe('session: New, Load and Import return the game to Ready (AC-34, AC-41, AC-42)', () => {
  function ended() {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.start();
    t.runToTick(3);
    t.session.stop();
    expect(t.view().lifecycle).toBe('ended');
    return t;
  }

  it('newMap: a blank map of the chosen size, which fails validation; bounds enforced', () => {
    const t = ended();
    expect(t.session.newMap(4, 10)).toMatchObject({ ok: false, error: { code: 'invalid_argument', details: { min: 5, max: 31 } } });
    expect(t.session.newMap(9, 32).error.code).toBe('invalid_argument');
    expect(t.session.newMap(9, 7)).toEqual({ ok: true });
    const view = t.view();
    expect(view.lifecycle).toBe('ready');
    expect(view.game).toBeNull();
    expect(view.workingMap).toMatchObject({ name: null, origin: 'new', bundledId: null, dirty: false });
    expect(view.workingMap.map.rows[0]).toBe('#########');
    expect(view.workingMap.map.rows[1]).toBe('#_______#');
    expect(view.validation.errors.map((e) => e.code)).toEqual(['runner_spawn_missing', 'virus_spawn_missing', 'no_food']);
    expect(t.eventsOf('gm', 'map_new').map((e) => e.payload)).toEqual([{ width: 9, height: 7 }]);
    expect(t.session.getRecord()).not.toBeNull();
  });

  it('loadMap: validates the map and the meta, and returns to Ready', () => {
    const t = ended();
    expect(t.session.loadMap({ width: 7 }, { name: 'Bad', origin: 'library' }).error.code).toBe('invalid_argument');
    expect(t.session.loadMap(DEFAULT_MAP, { name: '', origin: 'library' }).error.code).toBe('invalid_argument');
    expect(t.session.loadMap(DEFAULT_MAP, { name: 'X', origin: 'bundled' }).error.code).toBe('invalid_argument');
    expect(t.session.loadMap(DEFAULT_MAP, { name: 'X', origin: 'import' }).error.code).toBe('invalid_argument');
    expect(t.view().lifecycle).toBe('ended');
    expect(t.session.loadMap(DEFAULT_MAP, { name: '  Saved one ', origin: 'library' })).toEqual({ ok: true });
    expect(t.view()).toMatchObject({ lifecycle: 'ready', game: null, workingMap: { name: 'Saved one', origin: 'library', bundledId: null, dirty: false } });
    expect(t.eventsOf('gm', 'map_load').map((e) => e.payload)).toEqual([{ name: 'Saved one', origin: 'library' }]);
  });

  it('importMap: a parse failure is map_parse_error (state unchanged); success names the map from the file or its name', () => {
    const t = ended();
    const failed = t.session.importMap('{"formatVersion": 2}', 'old.json');
    expect(failed).toMatchObject({ ok: false, error: { code: 'map_parse_error', details: { code: 'unsupported_format_version' } } });
    expect(t.view().lifecycle).toBe('ended');
    expect(t.eventsOf('gm', 'map_import')[0].payload).toEqual({ name: null, fileName: 'old.json', outcome: 'rejected', reason: 'unsupported_format_version' });
    expect(t.session.importMap(roomFile({ name: undefined }), 'C:\\maps\\my-room.JSON')).toEqual({ ok: true });
    expect(t.view()).toMatchObject({ lifecycle: 'ready', workingMap: { name: 'my-room', origin: 'import', dirty: false } });
    expect(t.session.importMap(roomFile(), 'x.json')).toEqual({ ok: true });
    expect(t.view().workingMap.name).toBe('Room');
    expect(t.eventsOf('gm', 'map_import').at(-1).payload).toEqual({ name: 'Room', fileName: 'x.json', outcome: 'applied', reason: null });
    expect(t.session.importMap(roomFile({ name: '' }), `${'n'.repeat(60)}.json`)).toEqual({ ok: true });
    expect(t.view().workingMap.name).toBe('n'.repeat(40));
    expect(t.session.importMap(roomFile(), 42).error.code).toBe('invalid_argument');
  });

  it('a gameplay-invalid import loads with its validation errors shown (AC-42)', () => {
    const t = createTestSession({});
    expect(t.session.importMap(roomFile({ spawns: { runner: { x: 0, y: 0 }, virus: null } }), 'broken.json')).toEqual({ ok: true });
    expect(t.view().validation.errors.map((e) => e.code)).toEqual(['virus_spawn_missing', 'spawn_on_wall']);
    expect(t.session.start().error.code).toBe('validation_errors');
  });
});

describe('session: Stop and end conditions (AC-9)', () => {
  it('Stop ends with stopped_by_gm; natural ends report their reason', () => {
    const t = createTestSession({ config: { maxTicks: 100 } });
    t.session.start();
    t.runUntilLifecycle('ended');
    expect(t.view()).toMatchObject({ lifecycle: 'ended', endReason: 'time_limit' });
    expect(t.view().game.tick).toBe(100);
    expect(t.session.getRecord().end).toEqual({ boundary: 100, reason: 'time_limit' });
    expect(t.eventsOf('game', 'game_end').map((e) => e.payload.reason)).toEqual(['time_limit']);
    t.session.restart();
    t.runToTick(4);
    t.session.stop();
    expect(t.view().endReason).toBe('stopped_by_gm');
  });
});

describe('session: the view (§E.5)', () => {
  it('is frozen and replaced on change; unchanged sub-objects keep their identity', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    const a = t.session.getView();
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.workingMap.map.rows)).toBe(true);
    expect(t.session.getView()).toBe(a);
    t.session.setSpeed(2);
    const b = t.session.getView();
    expect(b).not.toBe(a);
    expect(b.workingMap).toBe(a.workingMap);
    expect(b.settings).toBe(a.settings);
    expect(b.validation).toBe(a.validation);
    expect(b.agents).toBe(a.agents);
    expect(b.tickRate).not.toBe(a.tickRate);
    t.session.start();
    t.runToTick(3);
    const c = t.session.getView();
    t.runToTick(4);
    const d = t.session.getView();
    expect(d.game).not.toBe(c.game);
    // Random agents' fallback counts change every tick; their selection does not.
    expect(d.agents.runner).not.toBe(c.agents.runner);
    expect(d.agents.runner.selection).toBe(c.agents.runner.selection);
    expect(d.workingMap).toBe(c.workingMap);
    expect(d.game.power).toBe(c.game.power);
    expect(d.settings).toBe(c.settings);
    t.session.stop();
  });

  it('reports pending interventions and the authored map as the working map during a game', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.start();
    t.session.setFrozen('runner', true);
    expect(t.view().pending).toEqual([{ seq: 1, kind: 'freeze', role: 'runner', index: null, cells: null, on: true }]);
    expect(Object.isFrozen(t.view().pending)).toBe(true);
    t.runToTick(2);
    expect(t.view().pending).toEqual([]);
    expect(t.view().game.runner.frozen).toBe(true);
    expect(t.view().agents.runner.status).toBe('frozen');
    t.session.stop();
  });
});

describe('session: subscriptions (§E.6)', () => {
  it('delivers events once, in seq order, once per turn, followed by onChange; unsubscribe stops both', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.start();
    t.runToTick(5);
    const seqs = t.events.map((e) => e.seq);
    expect(seqs).toEqual([...Array(seqs.length).keys()].map((i) => i + 1));
    for (const batch of t.batches) expect(Object.isFrozen(batch)).toBe(true);
    const seen = [];
    const unsubscribe = t.session.subscribe({ onEvents: (events) => seen.push(...events), onChange: () => seen.push('change') });
    t.session.pause();
    expect(seen.map((e) => (e === 'change' ? e : e.type))).toEqual(['pause', 'change']);
    unsubscribe();
    t.session.resume();
    expect(seen).toHaveLength(2);
    t.session.stop();
  });

  it('catches a throwing listener, logs one listener_error per session, and carries on', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.subscribe({ onChange: () => { throw new Error('view broke'); }, onEvents: () => { throw new Error('log broke'); } });
    expect(() => t.session.start()).not.toThrow();
    t.runToTick(5);
    const errors = t.eventsOf('system', 'listener_error');
    expect(errors).toHaveLength(1);
    expect(errors[0].payload.message).toBe('log broke');
    expect(t.view().game.tick).toBe(5);
    t.session.stop();
  });
});

describe('session: logUiEvent, markSaved and dirty (§E.3)', () => {
  it('logs the UI event types with the session seq and validates them', () => {
    const t = createTestSession({});
    expect(t.session.logUiEvent('map_saved', { name: 'Mine' })).toEqual({ ok: true });
    expect(t.session.logUiEvent('render_error', { message: 'x'.repeat(900) })).toEqual({ ok: true });
    expect(t.session.logUiEvent('start', {}).error.code).toBe('invalid_argument');
    expect(t.session.logUiEvent('map_saved', 'Mine').error.code).toBe('invalid_argument');
    const saved = t.eventsOf('gm', 'map_saved');
    expect(saved[0]).toMatchObject({ actor: 'gm', tick: null, payload: { name: 'Mine' } });
    expect(t.eventsOf('system', 'render_error')[0].payload.message).toHaveLength(500);
  });

  it('dirty becomes true on an applied edit and false on markSaved, New, Load and Import', () => {
    const t = createTestSession({});
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[1, 2]] });
    expect(t.view().workingMap.dirty).toBe(true);
    t.session.markSaved('Mine');
    expect(t.view().workingMap).toMatchObject({ dirty: false, name: 'Mine', origin: 'library' });
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[1, 2]] });
    expect(t.view().workingMap.dirty).toBe(true);
    t.session.newMap(5, 5);
    expect(t.view().workingMap.dirty).toBe(false);
  });
});

describe('session: dispose', () => {
  it('terminates contexts, clears timers, and later commands return disposed', () => {
    const t = createTestSession({ config: { maxTicks: null } });
    t.session.selectAgent('runner', fileSel('fake:never'));
    t.time.runAll();
    t.session.start();
    t.runToTick(2);
    t.session.dispose();
    expect(t.factory.live()).toEqual([]);
    expect(t.time.pendingCount).toBe(0);
    expect(t.session.start()).toMatchObject({ ok: false, error: { code: 'disposed' } });
    expect(t.session.setSpeed(2).error.code).toBe('disposed');
    expect(() => t.session.getView()).not.toThrow();
    expect(() => t.session.dispose()).not.toThrow();
  });
});

describe('session: every §E.3 error code is a result, never a throw', () => {
  const ROOM_MAP = { name: 'Room', width: 7, height: 7, rows: [...ROOM_ROWS], spawns: { runner: { x: 1, y: 1 }, virus: { x: 5, y: 5 } } };
  const cases = [
    ['invalid_state', (s) => s.pause()],
    ['validation_errors', (s) => { s.newMap(5, 5); return s.start(); }],
    ['agent_loading', (s) => { s.selectAgent('runner', fileSel('fake:top-level-loop')); return s.start(); }],
    ['pause_pending', (s, t) => { s.selectAgent('runner', fileSel('fake:never')); t.time.runAll(); s.start(); t.time.advance(5); s.pause(); return s.pause(); }],
    ['step_in_progress', (s, t) => { s.selectAgent('runner', fileSel('fake:reply-after:30')); t.time.runAll(); s.start(); t.time.advance(40); s.pause(); s.step(); return s.step(); }],
    ['invalid_argument', (s) => s.setSpeed(3)],
    ['invalid_settings', (s) => s.updateSettings({ initialLives: 10 })],
    ['file_too_large', (s) => s.selectAgent('virus', { kind: 'file', name: 'v.js', size: 300000, text: '', sha256: SHA })],
    ['map_parse_error', (s) => s.importMap('not json', 'a.json')],
    ['nothing_to_undo', (s) => s.undo()],
    ['disposed', (s) => { s.dispose(); return s.start(); }],
  ];
  for (const [code, run] of cases) {
    it(code, () => {
      const t = createTestSession({ map: ROOM_MAP, mapMeta: { name: 'Room', origin: 'bundled', bundledId: 'room' }, config: { maxTicks: null } });
      let result;
      expect(() => { result = run(t.session, t); }).not.toThrow();
      expect(result.ok).toBe(false);
      expect(result.error.code).toBe(code);
      expect(typeof result.error.message).toBe('string');
      expect(result.error.message.length).toBeLessThanOrEqual(500);
    });
  }

  it('garbage arguments to every command give results, not exceptions', () => {
    const t = createTestSession({});
    const garbage = [undefined, null, 42, 'x', {}, [], () => {}, Symbol('s')];
    const commands = ['setSpeed', 'updateSettings', 'selectAgent', 'newMap', 'loadMap', 'importMap', 'edit', 'markSaved', 'logUiEvent'];
    for (const name of commands) {
      for (const a of garbage) {
        for (const b of garbage) {
          let result;
          expect(() => { result = t.session[name](a, b, a); }).not.toThrow();
          expect(typeof result.ok).toBe('boolean');
        }
      }
    }
    t.session.start();
    for (const name of ['teleport', 'setFrozen', 'setManual', 'setManualDirection', 'edit']) {
      for (const a of garbage) {
        let result;
        expect(() => { result = t.session[name](a, a, a); }).not.toThrow();
        expect(result.ok).toBe(false);
      }
    }
  });
});
