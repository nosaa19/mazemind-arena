// Lifecycle machine (PRD Reference C; AC-10, AC-49). Pure: no state of its own.
//
// Four states: ready, running, paused, ended. "Pausing…" (pausePending) and a resolving step (stepInProgress)
// are flags on Running and Paused, not states. A disallowed command or transition returns an `invalid_state`
// result and changes nothing; nothing here throws for an expected failure.
import { LIFECYCLE_STATES } from '../engine/contract/constants.js';

const ALL = LIFECYCLE_STATES;
const GAME = Object.freeze(['running', 'paused']);
const SETUP = Object.freeze(['ready', 'ended']);
const EDITABLE = Object.freeze(['ready', 'running', 'paused']);

/** The states in which each Session command is allowed (Reference C, api-contract §E.3). */
export const COMMAND_STATES = Object.freeze({
  getView: ALL,
  subscribe: ALL,
  start: Object.freeze(['ready']),
  pause: Object.freeze(['running']),
  resume: Object.freeze(['paused']),
  step: Object.freeze(['paused']),
  stop: GAME,
  restart: Object.freeze(['running', 'paused', 'ended']),
  setSpeed: ALL,
  updateSettings: SETUP,
  selectAgent: SETUP,
  newMap: SETUP,
  loadMap: SETUP,
  importMap: SETUP,
  edit: EDITABLE,
  undo: EDITABLE,
  teleport: GAME,
  setFrozen: GAME,
  setManual: GAME,
  setManualDirection: GAME,
  getAuthoredMap: ALL,
  markSaved: ALL,
  logUiEvent: ALL,
  getRecord: ALL,
  dispose: ALL,
});

/**
 * Lifecycle-changing actions and their transitions (Reference C "Transitions"). `end` is an end condition; `step`
 * stays Paused. Running → Paused happens once any tick in progress has resolved (the caller decides when).
 */
export const TRANSITIONS = Object.freeze({
  start: Object.freeze({ ready: 'running' }),
  pause: Object.freeze({ running: 'paused' }),
  resume: Object.freeze({ paused: 'running' }),
  step: Object.freeze({ paused: 'paused' }),
  stop: Object.freeze({ running: 'ended', paused: 'ended' }),
  end: Object.freeze({ running: 'ended', paused: 'ended' }),
  restart: Object.freeze({ running: 'running', paused: 'running', ended: 'running' }),
  newMap: Object.freeze({ ready: 'ready', ended: 'ready' }),
  loadMap: Object.freeze({ ready: 'ready', ended: 'ready' }),
  importMap: Object.freeze({ ready: 'ready', ended: 'ready' }),
});

const LABELS = Object.freeze({ ready: 'Ready', running: 'Running', paused: 'Paused', ended: 'Ended' });

function invalidState(lifecycle, what) {
  const label = Object.prototype.hasOwnProperty.call(LABELS, lifecycle) ? LABELS[lifecycle] : String(lifecycle);
  return {
    ok: false,
    error: { code: 'invalid_state', message: `${what} is not available while the game is ${label}.`, details: { lifecycle } },
  };
}

/**
 * Whether a Session command may run now.
 * @param {{ lifecycle: string, pausePending?: boolean, stepInProgress?: boolean }} status
 * @param {string} command a COMMAND_STATES key
 * @returns {{ ok: true } | { ok: false, error: { code: string, message: string, details?: object } }}
 */
export function checkCommand(status, command) {
  const { lifecycle } = status;
  const allowed = Object.prototype.hasOwnProperty.call(COMMAND_STATES, command) ? COMMAND_STATES[command] : null;
  if (allowed === null) {
    return { ok: false, error: { code: 'invalid_argument', message: `Unknown command: ${String(command)}` } };
  }
  if (!allowed.includes(lifecycle)) return invalidState(lifecycle, command);
  if (command === 'pause' && status.pausePending === true) {
    return { ok: false, error: { code: 'pause_pending', message: 'The game is already pausing.' } };
  }
  if (command === 'step' && status.stepInProgress === true) {
    return { ok: false, error: { code: 'step_in_progress', message: 'A step is still resolving.' } };
  }
  return { ok: true };
}

/**
 * The state after a lifecycle-changing action.
 * @param {string} lifecycle
 * @param {string} action a TRANSITIONS key
 * @returns {{ ok: true, lifecycle: string } | { ok: false, error: { code: string, message: string, details?: object } }}
 */
export function transition(lifecycle, action) {
  const table = Object.prototype.hasOwnProperty.call(TRANSITIONS, action) ? TRANSITIONS[action] : null;
  if (table === null) {
    return { ok: false, error: { code: 'invalid_argument', message: `Unknown lifecycle action: ${String(action)}` } };
  }
  if (!Object.prototype.hasOwnProperty.call(table, lifecycle)) return invalidState(lifecycle, action);
  return { ok: true, lifecycle: table[lifecycle] };
}
