// FE-1: control availability and visible reasons (PRD Reference C; AC-12, AC-15, AC-30, AC-40, AC-49, AC-70, AC-87).
import { describe, expect, it } from 'vitest';
import { SPEEDS } from '../../engine/contract/constants.js';
import { validateMap } from '../../engine/index.js';
import { confirmationFor, controlStates, REASONS, virusChoices } from '../../ui/model/controls.js';
import { createTestSession } from '../support/fake-time.js';
import { FILE_SELECTION, makeView, slowGame } from './fixtures.js';

/** The six situations of Reference C: four states plus the two pending flags. */
const STATES = {
  ready: () => makeView('ready', { undoAvailable: true }),
  running: () => makeView('running', { undoAvailable: true }),
  pausing: () => makeView('running', { pausePending: true, undoAvailable: true }),
  paused: () => makeView('paused', { undoAvailable: true }),
  stepping: () => makeView('paused', { stepInProgress: true, undoAvailable: true }),
  ended: () => makeView('ended', { undoAvailable: true }),
};

const ON = null; // enabled: no reason

/**
 * Expected [enabled-or-reason] per control and situation. A string is the visible disabled reason.
 * Columns: ready, running, pausing, paused, stepping, ended.
 */
const MATRIX = {
  start: [ON, REASONS.gameInProgress, REASONS.gameInProgress, REASONS.gameInProgress, REASONS.gameInProgress, REASONS.gameOver],
  pauseResume: [REASONS.noGame, ON, REASONS.pausing, ON, ON, REASONS.gameEnded],
  step: [REASONS.noGame, REASONS.pauseFirst, REASONS.pausing, ON, REASONS.stepping, REASONS.gameEnded],
  stop: [REASONS.noGame, ON, ON, ON, ON, REASONS.gameEnded],
  restart: [REASONS.noGame, ON, ON, ON, ON, ON],
  speed: [ON, ON, ON, ON, ON, ON],
  settings: [ON, ON, ON, ON, ON, ON],
  editMap: [ON, ON, ON, ON, ON, REASONS.editEnded],
  undo: [ON, ON, ON, ON, ON, REASONS.editEnded],
  newMap: [ON, REASONS.setupOnly, REASONS.setupOnly, REASONS.setupOnly, REASONS.setupOnly, ON],
  loadMap: [ON, REASONS.setupOnly, REASONS.setupOnly, REASONS.setupOnly, REASONS.setupOnly, ON],
  importMap: [ON, REASONS.setupOnly, REASONS.setupOnly, REASONS.setupOnly, REASONS.setupOnly, ON],
  save: [ON, ON, ON, ON, ON, ON],
  saveAs: [ON, ON, ON, ON, ON, ON],
  export: [ON, ON, ON, ON, ON, ON],
  describePositions: [REASONS.noGame, ON, ON, ON, ON, ON],
};
const PER_ROLE = {
  loadAlgorithm: [ON, REASONS.setupOnly, REASONS.setupOnly, REASONS.setupOnly, REASONS.setupOnly, ON],
  teleport: [REASONS.inGameOnly, ON, ON, ON, ON, REASONS.inGameOnly],
  freeze: [REASONS.inGameOnly, ON, ON, ON, ON, REASONS.inGameOnly],
  manual: [REASONS.inGameOnly, ON, ON, ON, ON, REASONS.inGameOnly],
};

const names = Object.keys(STATES);

function expectState(control, expected, where) {
  if (expected === ON) {
    expect(control.enabled, where).toBe(true);
    expect(control.reason, where).toBeNull();
  } else {
    expect(control.enabled, where).toBe(false);
    expect(control.reason, where).toBe(expected);
  }
}

describe('controlStates — every control in every Reference C state', () => {
  names.forEach((situation, column) => {
    it(`${situation}`, () => {
      const controls = controlStates(STATES[situation]());
      for (const [name, row] of Object.entries(MATRIX)) expectState(controls[name], row[column], `${name} in ${situation}`);
      for (const [name, row] of Object.entries(PER_ROLE)) {
        for (const role of ['runner', 'virus']) expectState(controls[name][role], row[column], `${name}.${role} in ${situation}`);
      }
    });
  });

  it('every disabled control carries a non-empty visible reason (aria-disabled, AC-49)', () => {
    for (const situation of names) {
      const controls = controlStates(STATES[situation]());
      const all = [...Object.keys(MATRIX).map((k) => controls[k]), ...Object.keys(PER_ROLE).flatMap((k) => [controls[k].runner, controls[k].virus])];
      for (const control of all) {
        if (!control.enabled) expect(typeof control.reason === 'string' && control.reason.length > 0).toBe(true);
      }
    }
  });
});

describe('the Virus picker (several Viruses)', () => {
  const team = (overrides = {}) => makeView('paused', {
    game: { viruses: [{}, { frozen: true }, {}, { manual: true, manualDirection: 'UP' }], ...overrides },
  });

  it('offers one choice per Virus: of the game, or of the settings before one', () => {
    expect(virusChoices(makeView('ready'))).toBe(4);
    expect(virusChoices(makeView('ready', { settings: { virusCount: 2 } }))).toBe(2);
    expect(virusChoices(team())).toBe(4);
  });

  it('points the Virus controls at the picked Virus, and keeps the pick inside the team', () => {
    const second = controlStates(team(), { virusIndex: 1 });
    expect(second.virusIndex).toBe(1);
    expect(second.freeze.virus).toMatchObject({ enabled: true, index: 1, pressed: true, label: 'Unfreeze', nextOn: false });
    expect(second.manual.virus).toMatchObject({ index: 1, pressed: false, label: 'Take control' });
    const fourth = controlStates(team(), { virusIndex: 3 });
    expect(fourth.manual.virus).toMatchObject({ index: 3, pressed: true, label: 'Release control' });
    expect(fourth.teleport.virus).toMatchObject({ index: 3, label: 'Teleport' });
    expect(controlStates(team(), { virusIndex: 9 }).virusIndex).toBe(3);
    expect(controlStates(team(), { virusIndex: -2 }).virusIndex).toBe(0);
    expect(controlStates(team()).freeze.runner.index).toBe(0);
  });

  it('a queued toggle shows its pending label on its own Virus only', () => {
    const view = makeView('running', {
      game: { viruses: [{}, {}] },
      pending: [{ seq: 1, kind: 'freeze', role: 'virus', index: 1, cells: null, on: true }],
    });
    expect(controlStates(view, { virusIndex: 1 }).freeze.virus).toMatchObject({ label: 'Freezing…', pending: true });
    expect(controlStates(view, { virusIndex: 0 }).freeze.virus).toMatchObject({ label: 'Freeze', pending: false });
  });
});

describe('Start (AC-30, AC-40, AC-49)', () => {
  it('is disabled with "Fix 2 map errors" when the map has two errors', () => {
    const map = { name: 'No spawns', width: 5, height: 5, rows: ['#####', '#...#', '#___#', '#___#', '#####'], spawns: { runner: null, virus: null } };
    const validation = validateMap(map);
    expect(validation.errors.map((e) => e.code)).toEqual(['runner_spawn_missing', 'virus_spawn_missing']);
    const start = controlStates(makeView('ready', { map, validation })).start;
    expect(start).toMatchObject({ enabled: false, reason: 'Fix 2 map errors' });
  });

  it('uses the singular for one error', () => {
    const view = makeView('ready', { validation: { errors: [{ code: 'no_food', severity: 'error', role: null, count: 0, cells: null }], warnings: [] } });
    expect(controlStates(view).start.reason).toBe('Fix 1 map error');
  });

  it('warnings never block Start', () => {
    const view = makeView('ready', { validation: { errors: [], warnings: [{ code: 'unreachable_food', severity: 'warning', role: 'runner', count: 2, cells: [[1, 1], [2, 2]] }] } });
    expect(controlStates(view).start.enabled).toBe(true);
  });

  it('is disabled with "Agent loading" while either agent is Loading', () => {
    for (const role of ['runner', 'virus']) {
      const view = makeView('ready', { agents: { [role]: { status: 'loading', reason: null, selection: FILE_SELECTION } } });
      expect(controlStates(view).start).toMatchObject({ enabled: false, reason: 'Agent loading' });
    }
  });

  it('names the map errors before the loading agent, as the session does', () => {
    const view = makeView('ready', {
      validation: { errors: [{ code: 'no_food', severity: 'error', role: null, count: 0, cells: null }], warnings: [] },
      agents: { runner: { status: 'loading' } },
    });
    expect(controlStates(view).start.reason).toBe('Fix 1 map error');
  });
});

describe('Pause/Resume toggle (AC-12, AC-49)', () => {
  it('is one toggle: Pause while Running, "Pausing…" while a pause is pending, Resume while Paused', () => {
    expect(controlStates(STATES.running()).pauseResume).toMatchObject({ enabled: true, label: 'Pause', action: 'pause', pending: false });
    expect(controlStates(STATES.pausing()).pauseResume).toMatchObject({ enabled: false, label: 'Pausing…', action: null, pending: true, reason: 'Pausing…' });
    expect(controlStates(STATES.paused()).pauseResume).toMatchObject({ enabled: true, label: 'Resume', action: 'resume' });
  });

  it('keeps Stop and Restart available while pausing', () => {
    const controls = controlStates(STATES.pausing());
    expect(controls.stop.enabled).toBe(true);
    expect(controls.restart.enabled).toBe(true);
  });
});

describe('map editing, Undo and the edit mode (AC-37, AC-87)', () => {
  it('reports how an edit applies in each state', () => {
    expect(controlStates(STATES.ready()).editMap.mode).toBe('session');
    expect(controlStates(STATES.running()).editMap.mode).toBe('queued');
    expect(controlStates(STATES.pausing()).editMap.mode).toBe('queued');
    expect(controlStates(STATES.paused()).editMap.mode).toBe('immediate');
    expect(controlStates(STATES.ended()).editMap.mode).toBeNull();
  });

  it('Undo is "Nothing to undo" until a stroke or fill is committed', () => {
    for (const lifecycle of ['ready', 'running', 'paused']) {
      expect(controlStates(makeView(lifecycle, { undoAvailable: false })).undo).toMatchObject({ enabled: false, reason: 'Nothing to undo' });
      expect(controlStates(makeView(lifecycle, { undoAvailable: true })).undo.enabled).toBe(true);
    }
  });
});

describe('settings and speed (AC-11, AC-15)', () => {
  it('the dialog always opens, but its fields are editable only in Ready and Ended', () => {
    expect(controlStates(STATES.ready()).settings).toMatchObject({ enabled: true, editable: true, lockedReason: null });
    expect(controlStates(STATES.ended()).settings.editable).toBe(true);
    for (const s of ['running', 'pausing', 'paused', 'stepping']) {
      expect(controlStates(STATES[s]()).settings).toMatchObject({ enabled: true, editable: false, lockedReason: REASONS.settingsLocked });
    }
  });

  it('speed offers every SPEEDS value and marks the current one', () => {
    const speed = controlStates(makeView('running', { speed: 2 })).speed;
    expect(speed.options.map((o) => o.value)).toEqual([...SPEEDS]);
    expect(speed.options.map((o) => o.label)).toEqual(['0.25×', '0.5×', '1×', '2×', '4×']);
    expect(speed.options.filter((o) => o.selected).map((o) => o.value)).toEqual([2]);
  });
});

describe('Save, Save as and Export (Reference C; decision E-5)', () => {
  it('a bundled map saves through the name dialog (it is read-only)', () => {
    expect(controlStates(STATES.ready()).save).toMatchObject({ enabled: true, needsName: true, overwrite: false });
  });

  it('an unnamed new map must be named before Save or Export', () => {
    const view = makeView('ready', { workingMap: { name: null, origin: 'new', bundledId: null } });
    const controls = controlStates(view);
    expect(controls.save.needsName).toBe(true);
    expect(controls.export).toMatchObject({ enabled: true, needsName: true });
  });

  it('a library map saves back under its own name without asking', () => {
    const view = makeView('paused', { workingMap: { name: 'Mine', origin: 'library', bundledId: null } });
    expect(controlStates(view).save).toMatchObject({ enabled: true, needsName: false, overwrite: true });
    expect(controlStates(view).export.needsName).toBe(false);
  });

  it('an imported map saves under its own name, and the library asks before replacing an existing one', () => {
    const view = makeView('ready', { workingMap: { name: 'From file', origin: 'import', bundledId: null } });
    expect(controlStates(view).save).toMatchObject({ needsName: false, overwrite: false });
  });

  it('with the library unavailable, Save and Save as say so and Export still works', () => {
    const controls = controlStates(STATES.running(), { libraryAvailable: false });
    expect(controls.save).toMatchObject({ enabled: false, reason: 'Map library unavailable — use Export' });
    expect(controls.saveAs).toMatchObject({ enabled: false, reason: 'Map library unavailable — use Export' });
    expect(controls.export.enabled).toBe(true);
  });
});

describe('confirmations (AC-49, AC-70, AC-89)', () => {
  it('Stop always confirms while Running or Paused', () => {
    for (const s of ['running', 'pausing', 'paused', 'stepping']) {
      const view = STATES[s]();
      expect(confirmationFor('stop', view)).toMatchObject({ action: 'stop', destructive: true });
      expect(controlStates(view).stop.confirm).not.toBeNull();
    }
  });

  it('Restart confirms while Running or Paused, but not from Ended', () => {
    for (const s of ['running', 'pausing', 'paused', 'stepping']) expect(controlStates(STATES[s]()).restart.confirm).toMatchObject({ action: 'restart' });
    expect(controlStates(STATES.ended()).restart.confirm).toBeNull();
    expect(confirmationFor('restart', STATES.ended())).toBeNull();
  });

  it('New, Load and Import confirm only when the working map has unsaved changes', () => {
    for (const lifecycle of ['ready', 'ended']) {
      const clean = makeView(lifecycle);
      const dirty = makeView(lifecycle, { workingMap: { dirty: true } });
      for (const action of ['newMap', 'loadMap', 'importMap']) {
        expect(controlStates(clean)[action].confirm, `${action} clean`).toBeNull();
        const confirm = controlStates(dirty)[action].confirm;
        expect(confirm, `${action} dirty`).toMatchObject({ action, title: 'Discard unsaved changes?' });
        expect(confirm.message).toContain('“Pinwheel”');
      }
    }
  });

  it('Delete always confirms and names the map', () => {
    expect(confirmationFor('deleteMap', STATES.ready(), { mapName: 'Mine' }).message).toContain('“Mine”');
  });

  it('nothing else asks', () => {
    expect(confirmationFor('start', STATES.ready())).toBeNull();
    expect(confirmationFor('stop', STATES.ready())).toBeNull();
  });
});

describe('agrees with a real session', () => {
  it('an enabled command is accepted and a disabled one is refused', () => {
    const t = createTestSession();
    let controls = controlStates(t.view());
    expect(controls.start.enabled).toBe(true);
    expect(controls.pauseResume.enabled).toBe(false);
    expect(t.session.pause().ok).toBe(false);
    expect(t.session.start().ok).toBe(true);
    t.runToTick(2);

    controls = controlStates(t.view());
    expect(controls.pauseResume).toMatchObject({ enabled: true, action: 'pause' });
    expect(controls.newMap.enabled).toBe(false);
    expect(t.session.newMap(7, 7).error.code).toBe('invalid_state');
    expect(t.session.pause().ok).toBe(true);
    t.runUntilLifecycle('paused');

    controls = controlStates(t.view());
    expect(controls.pauseResume).toMatchObject({ enabled: true, action: 'resume' });
    expect(controls.step.enabled).toBe(true);
    expect(controls.stop.confirm).not.toBeNull();
    expect(t.session.stop().ok).toBe(true);

    controls = controlStates(t.view());
    expect(t.view().lifecycle).toBe('ended');
    expect(controls.restart).toMatchObject({ enabled: true, confirm: null });
    expect(controls.loadAlgorithm.runner.enabled).toBe(true);
    expect(controls.editMap.enabled).toBe(false);
    expect(t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[1, 1]] }).error.code).toBe('invalid_state');
  });

  it('shows "Pausing…" while a tick is still resolving, then Resume', () => {
    const t = slowGame();
    t.midTick();
    expect(t.session.pause().ok).toBe(true);
    expect(t.view()).toMatchObject({ lifecycle: 'running', pausePending: true });
    const controls = controlStates(t.view());
    expect(controls.pauseResume).toMatchObject({ enabled: false, label: 'Pausing…', reason: 'Pausing…' });
    expect(controls.step).toMatchObject({ enabled: false, reason: 'Pausing…' });
    expect(t.session.pause().error.code).toBe('pause_pending');
    t.runUntilLifecycle('paused');
    expect(controlStates(t.view()).pauseResume).toMatchObject({ enabled: true, label: 'Resume' });
  });

  it('shows "Agent loading" while a file is being checked', () => {
    const t = createTestSession();
    t.session.selectAgent('virus', { kind: 'file', name: 'v.js', size: 9, text: 'fake:reply', sha256: 'c'.repeat(64) });
    expect(t.view().agents.virus.status).toBe('loading');
    expect(controlStates(t.view()).start).toMatchObject({ enabled: false, reason: 'Agent loading' });
    expect(t.session.start().error.code).toBe('agent_loading');
    t.time.runAll();
    expect(controlStates(t.view()).start.enabled).toBe(true);
  });
});
