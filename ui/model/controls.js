// Control availability (PRD Reference C; AC-12, AC-15, AC-30, AC-40, AC-41, AC-49, AC-51, AC-70, AC-87).
//
// controlStates(view) says, for every GM control, whether it is enabled now and, if not, the visible reason shown
// next to it (the view uses aria-disabled, never removes the control). It also says which actions must be
// confirmed in a <dialog> first: Stop, Restart while Running or Paused, and replacing a working map that has
// unsaved changes. The rules mirror the runtime's own checks (runtime/lifecycle.js), so a control that is enabled
// here is a command the session accepts.
import { ROLES, SPEEDS } from '../../engine/contract/constants.js';
import { quoted, speedLabel } from './format.js';
import { freezeToggle, manualToggle, teleportLabel } from './pending.js';
import { editAllowed, EDIT_UNAVAILABLE_REASON, teleportOffered, TELEPORT_UNAVAILABLE_REASON } from './pointer-mode.js';
import { mapErrorsReason } from './validation-messages.js';

export const REASONS = Object.freeze({
  agentLoading: 'Agent loading',
  gameInProgress: 'A game is in progress',
  gameOver: 'The game has ended — use Restart',
  noGame: 'Start a game first',
  gameEnded: 'The game has ended',
  pausing: 'Pausing…',
  pauseFirst: 'Pause the game first',
  stepping: 'A step is still resolving',
  setupOnly: 'Available in Ready or Ended',
  settingsLocked: 'Settings can be changed in Ready or Ended',
  inGameOnly: TELEPORT_UNAVAILABLE_REASON,
  editEnded: EDIT_UNAVAILABLE_REASON,
  nothingToUndo: 'Nothing to undo',
  libraryUnavailable: 'Map library unavailable — use Export',
});

const enabled = (extra = {}) => Object.freeze({ enabled: true, reason: null, ...extra });
const disabled = (reason, extra = {}) => Object.freeze({ enabled: false, reason, ...extra });

/**
 * Which actions need a confirmation <dialog> first (AC-49, AC-70, AC-89), and its wording. Null means "do it now".
 * Saving over an existing library name also needs one; the library reports that (`confirm_overwrite`).
 * @param {'stop' | 'restart' | 'newMap' | 'loadMap' | 'importMap' | 'deleteMap'} action
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {{ mapName?: string }} [context]   the library entry, for deleteMap
 */
export function confirmationFor(action, view, context = {}) {
  const inGame = view.lifecycle === 'running' || view.lifecycle === 'paused';
  switch (action) {
    case 'stop':
      return inGame ? Object.freeze({
        action,
        title: 'Stop the game?',
        message: 'The game ends now and cannot be resumed. Queued interventions are dropped.',
        confirmLabel: 'Stop game',
        destructive: true,
      }) : null;
    case 'restart':
      return inGame ? Object.freeze({
        action,
        title: 'Restart the game?',
        message: 'This game is discarded and a new one starts on the map from the last Start, with the current settings and algorithms.',
        confirmLabel: 'Restart',
        destructive: true,
      }) : null;
    case 'newMap':
    case 'loadMap':
    case 'importMap': {
      if (!view.workingMap.dirty) return null;
      const name = view.workingMap.name === null ? 'The working map' : quoted(view.workingMap.name);
      return Object.freeze({
        action,
        title: 'Discard unsaved changes?',
        message: `${name} has unsaved changes. Save it first if you want to keep them.`,
        confirmLabel: 'Discard changes',
        destructive: true,
      });
    }
    case 'deleteMap':
      return Object.freeze({
        action,
        title: 'Delete this map?',
        message: `${context.mapName === undefined ? 'This map' : quoted(context.mapName)} is removed from the map library. This cannot be undone.`,
        confirmLabel: 'Delete',
        destructive: true,
      });
    default:
      return null;
  }
}

function startControl(view) {
  switch (view.lifecycle) {
    case 'ready': {
      const errors = view.validation.errors.length;
      if (errors > 0) return disabled(mapErrorsReason(errors), { label: 'Start' });
      if (ROLES.some((role) => view.agents[role].status === 'loading')) return disabled(REASONS.agentLoading, { label: 'Start' });
      return enabled({ label: 'Start' });
    }
    case 'ended': return disabled(REASONS.gameOver, { label: 'Start' });
    default: return disabled(REASONS.gameInProgress, { label: 'Start' });
  }
}

/** The single Pause/Resume toggle (AC-12, AC-49). `action` is the command a click sends. */
function pauseResumeControl(view) {
  switch (view.lifecycle) {
    case 'running':
      return view.pausePending
        ? disabled(REASONS.pausing, { label: 'Pausing…', action: null, pending: true })
        : enabled({ label: 'Pause', action: 'pause', pending: false });
    case 'paused': return enabled({ label: 'Resume', action: 'resume', pending: false });
    case 'ended': return disabled(REASONS.gameEnded, { label: 'Pause', action: null, pending: false });
    default: return disabled(REASONS.noGame, { label: 'Pause', action: null, pending: false });
  }
}

function stepControl(view) {
  switch (view.lifecycle) {
    case 'paused': return view.stepInProgress ? disabled(REASONS.stepping, { label: 'Step' }) : enabled({ label: 'Step' });
    case 'running': return disabled(view.pausePending ? REASONS.pausing : REASONS.pauseFirst, { label: 'Step' });
    case 'ended': return disabled(REASONS.gameEnded, { label: 'Step' });
    default: return disabled(REASONS.noGame, { label: 'Step' });
  }
}

function stopControl(view) {
  const confirm = confirmationFor('stop', view);
  if (view.lifecycle === 'running' || view.lifecycle === 'paused') return enabled({ label: 'Stop', confirm, destructive: true });
  return disabled(view.lifecycle === 'ended' ? REASONS.gameEnded : REASONS.noGame, { label: 'Stop', confirm: null, destructive: true });
}

function restartControl(view) {
  if (view.lifecycle === 'ready') return disabled(REASONS.noGame, { label: 'Restart', confirm: null });
  return enabled({ label: 'Restart', confirm: confirmationFor('restart', view) });
}

function setupControl(view, extra = {}) {
  return view.lifecycle === 'ready' || view.lifecycle === 'ended' ? enabled(extra) : disabled(REASONS.setupOnly, extra);
}

function mapReplaceControl(view, action) {
  const confirm = confirmationFor(action, view);
  return setupControl(view, { confirm });
}

/**
 * The Viruses the GM can pick between in GM Controls: one per Virus of the game, or of the settings before one.
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @returns {number}
 */
export function virusChoices(view) {
  return view.game === null ? view.settings.virusCount : view.game.viruses.length;
}

/**
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {{ libraryAvailable?: boolean, virusIndex?: number }} [options]   `virusIndex` is the Virus picked in GM
 *   Controls; the Virus's Teleport, Freeze and Manual controls act on it (clamped to the Viruses of the game)
 */
export function controlStates(view, { libraryAvailable = true, virusIndex = 0 } = {}) {
  const lifecycle = view.lifecycle;
  const inGame = teleportOffered(lifecycle);
  const named = view.workingMap.name !== null;

  const editMap = editAllowed(lifecycle)
    ? enabled({ mode: lifecycle === 'ready' ? 'session' : (lifecycle === 'paused' ? 'immediate' : 'queued') })
    : disabled(REASONS.editEnded, { mode: null });

  let undo;
  if (!editAllowed(lifecycle)) undo = disabled(REASONS.editEnded);
  else if (!view.undoAvailable) undo = disabled(REASONS.nothingToUndo);
  else undo = enabled();

  // Save and Save as work in every state (Reference C). A map must be named before it is saved (decision E-5),
  // and a bundled map is read-only, so Save then asks for a name like Save as. Saving a library map back under its
  // own name overwrites it without asking; any other existing name needs confirmation (the library reports it).
  const save = libraryAvailable
    ? enabled({ needsName: !named || view.workingMap.origin === 'bundled', overwrite: named && view.workingMap.origin === 'library' })
    : disabled(REASONS.libraryUnavailable, { needsName: false, overwrite: false });
  const saveAs = libraryAvailable ? enabled() : disabled(REASONS.libraryUnavailable);
  // Export always works; an unnamed map asks for a name first, so the file is never written with "name": null.
  const exportMap = enabled({ needsName: !named });

  const perRole = (build) => Object.freeze({ runner: build('runner'), virus: build('virus') });
  const picked = Math.min(Math.max(Number.isInteger(virusIndex) ? virusIndex : 0, 0), Math.max(0, virusChoices(view) - 1));
  const indexOf = (role) => (role === 'virus' ? picked : 0);

  return Object.freeze({
    start: startControl(view),
    pauseResume: pauseResumeControl(view),
    step: stepControl(view),
    stop: stopControl(view),
    restart: restartControl(view),
    speed: enabled({
      value: view.speed,
      options: Object.freeze(SPEEDS.map((s) => Object.freeze({ value: s, label: speedLabel(s), selected: s === view.speed }))),
    }),
    // The dialog always opens; outside Ready and Ended its fields are read-only (AC-15).
    settings: enabled({ editable: lifecycle === 'ready' || lifecycle === 'ended', lockedReason: lifecycle === 'ready' || lifecycle === 'ended' ? null : REASONS.settingsLocked }),
    loadAlgorithm: perRole(() => setupControl(view)),
    editMap,
    undo,
    newMap: mapReplaceControl(view, 'newMap'),
    loadMap: mapReplaceControl(view, 'loadMap'),
    importMap: mapReplaceControl(view, 'importMap'),
    save,
    saveAs,
    export: exportMap,
    virusIndex: picked,
    teleport: perRole((role) => {
      const label = { ...teleportLabel(view, role, indexOf(role)), index: indexOf(role) };
      return inGame ? enabled(label) : disabled(REASONS.inGameOnly, label);
    }),
    freeze: perRole((role) => {
      const toggle = { ...freezeToggle(view, role, indexOf(role)), index: indexOf(role) };
      return inGame ? enabled(toggle) : disabled(REASONS.inGameOnly, toggle);
    }),
    manual: perRole((role) => {
      const toggle = { ...manualToggle(view, role, indexOf(role)), index: indexOf(role) };
      return inGame ? enabled(toggle) : disabled(REASONS.inGameOnly, toggle);
    }),
    describePositions: view.game === null ? disabled(REASONS.noGame) : enabled(),
  });
}
