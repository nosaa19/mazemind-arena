// Maze pointer modes and the editing toolbox (AC-35, AC-86).
//
// The maze has exactly one pointer mode at a time: Inspect (the default; clicks change nothing), Edit (with its
// tool and mode) or Teleport target (with its agent). The toolbox always has a selected tool and mode, so both
// stay visibly marked even in Inspect; choosing a tool or a mode enters Edit. Esc returns to Inspect. Teleport
// target is offered only while Running or Paused, and Edit only where map editing is allowed (Reference C).
//
// Every function is pure and returns the same object when nothing changes, so the view can compare identities.
import { agentLabel } from './format.js';

/** Tile tools paint a tile; placement tools move a spawn with a single click (AC-35). */
export const TOOLS = Object.freeze([
  Object.freeze({ id: 'WALL', label: 'Wall', kind: 'tile', tile: 'WALL', role: null }),
  Object.freeze({ id: 'PATH', label: 'Path', kind: 'tile', tile: 'PATH', role: null }),
  Object.freeze({ id: 'FOOD', label: 'Food', kind: 'tile', tile: 'FOOD', role: null }),
  Object.freeze({ id: 'POWER', label: 'Power Pellet', kind: 'tile', tile: 'POWER', role: null }),
  Object.freeze({ id: 'RUNNER_SPAWN', label: 'Runner spawn', kind: 'spawn', tile: null, role: 'runner' }),
  Object.freeze({ id: 'VIRUS_SPAWN', label: 'Virus spawn', kind: 'spawn', tile: null, role: 'virus' }),
]);

export const MODES = Object.freeze([
  Object.freeze({ id: 'draw', label: 'Draw' }),
  Object.freeze({ id: 'erase', label: 'Erase' }),
  Object.freeze({ id: 'fill', label: 'Fill' }),
]);

export const DEFAULT_TOOL = 'WALL';
export const DEFAULT_MODE = 'draw';

const EDIT_STATES = Object.freeze(['ready', 'running', 'paused']);
const TELEPORT_STATES = Object.freeze(['running', 'paused']);

export const PLACEMENT_MODE_REASON = 'Placement tools place with a single click';
export const EDIT_UNAVAILABLE_REASON = 'Map editing is not available after the game ends';
export const TELEPORT_UNAVAILABLE_REASON = 'Available while Running or Paused';

/** @param {string} id */
export function toolById(id) {
  return TOOLS.find((t) => t.id === id) ?? null;
}

/** @param {string} id */
export function modeById(id) {
  return MODES.find((m) => m.id === id) ?? null;
}

/** True for the Runner and Virus spawn tools. */
export function isPlacementTool(id) {
  const tool = toolById(id);
  return tool !== null && tool.kind === 'spawn';
}

/** Map editing (and Undo) is allowed in Ready, Running and Paused (Reference C). */
export function editAllowed(lifecycle) {
  return EDIT_STATES.includes(lifecycle);
}

/** Teleport target is offered only while Running or Paused (AC-86). */
export function teleportOffered(lifecycle) {
  return TELEPORT_STATES.includes(lifecycle);
}

/**
 * @typedef {object} PointerState
 * @property {'inspect' | 'edit' | 'teleport'} kind
 * @property {string} tool   the selected tool id (kept in every mode, so it stays marked)
 * @property {string} mode   the selected mode id
 * @property {'runner' | 'virus' | null} role   the agent to teleport, in Teleport target only
 * @property {number} index   which Virus to teleport (0 otherwise)
 */

/** @returns {PointerState} */
export function createPointerState() {
  return Object.freeze({ kind: 'inspect', tool: DEFAULT_TOOL, mode: DEFAULT_MODE, role: null, index: 0 });
}

function make(kind, tool, mode, role, index = 0) {
  return Object.freeze({ kind, tool, mode, role, index });
}

/**
 * Choosing a tool enters Edit with that tool (the selected mode is kept).
 * @param {PointerState} state
 * @param {string} toolId
 * @param {string} lifecycle
 * @returns {PointerState}
 */
export function selectTool(state, toolId, lifecycle) {
  if (toolById(toolId) === null || !editAllowed(lifecycle)) return state;
  if (state.kind === 'edit' && state.tool === toolId) return state;
  return make('edit', toolId, state.mode, null);
}

/**
 * Choosing a mode enters Edit with the selected tool. Modes do not apply to placement tools (AC-35: dragging and
 * Fill are disabled for them), so the call changes nothing then.
 * @param {PointerState} state
 * @param {string} modeId
 * @param {string} lifecycle
 * @returns {PointerState}
 */
export function selectMode(state, modeId, lifecycle) {
  if (modeById(modeId) === null || !editAllowed(lifecycle) || isPlacementTool(state.tool)) return state;
  if (state.kind === 'edit' && state.mode === modeId) return state;
  return make('edit', state.tool, modeId, null);
}

/**
 * Choosing Teleport for an agent enters Teleport target. Choosing it again for the same agent cancels it.
 * @param {PointerState} state
 * @param {'runner' | 'virus'} role
 * @param {string} lifecycle
 * @param {number} [index] which Virus
 * @returns {PointerState}
 */
export function startTeleport(state, role, lifecycle, index = 0) {
  if ((role !== 'runner' && role !== 'virus') || !teleportOffered(lifecycle)) return state;
  const i = role === 'virus' && Number.isInteger(index) && index >= 0 ? index : 0;
  if (state.kind === 'teleport' && state.role === role && state.index === i) return make('inspect', state.tool, state.mode, null);
  return make('teleport', state.tool, state.mode, role, i);
}

/** Esc: back to Inspect (AC-86). The tool and mode stay selected. */
export function cancelPointerMode(state) {
  return state.kind === 'inspect' ? state : make('inspect', state.tool, state.mode, null);
}

/**
 * Drops a mode the lifecycle no longer allows: Teleport target outside Running/Paused, Edit after the game ends.
 * Call it once per frame with the current view's lifecycle.
 * @param {PointerState} state
 * @param {string} lifecycle
 * @returns {PointerState}
 */
export function syncPointerState(state, lifecycle) {
  if (state.kind === 'teleport' && !teleportOffered(lifecycle)) return cancelPointerMode(state);
  if (state.kind === 'edit' && !editAllowed(lifecycle)) return cancelPointerMode(state);
  return state;
}

/** What one click or drag does in this mode: 'mode' (Edit: draw, erase or fill), 'place', 'teleport' or 'none'. */
export function effectiveAction(state) {
  if (state.kind === 'teleport') return 'teleport';
  if (state.kind !== 'edit') return 'none';
  return isPlacementTool(state.tool) ? 'place' : state.mode;
}

/**
 * The visible pointer-mode label (AC-86): "Inspect", "Edit — Wall · Draw", "Edit — Runner spawn",
 * "Teleport target — Virus 2".
 * @param {PointerState} state
 */
export function pointerModeLabel(state) {
  if (state.kind === 'teleport') return `Teleport target — ${agentLabel(state.role, state.role === 'virus' ? state.index : null)}`;
  if (state.kind !== 'edit') return 'Inspect';
  const tool = toolById(state.tool);
  if (tool === null) return 'Edit';
  if (tool.kind === 'spawn') return `Edit — ${tool.label}`;
  return `Edit — ${tool.label} · ${modeById(state.mode)?.label ?? state.mode}`;
}

/** A short hint for the maze while a mode is active, or null in Inspect. */
export function pointerModeHint(state) {
  switch (effectiveAction(state)) {
    case 'draw': return 'Click or drag to paint. Esc returns to Inspect.';
    case 'erase': return 'Click or drag to set cells to Path. Esc returns to Inspect.';
    case 'fill': return 'Click a cell to fill its region. Esc returns to Inspect.';
    case 'place': return 'Click a cell to move the spawn there. Esc returns to Inspect.';
    case 'teleport': return 'Click a cell, or press Enter on the cursor cell, to teleport. Esc cancels.';
    default: return null;
  }
}

/**
 * The tool buttons: each with its selected state and availability (aria-disabled with a visible reason).
 * @param {PointerState} state
 * @param {string} lifecycle
 */
export function toolOptions(state, lifecycle) {
  const allowed = editAllowed(lifecycle);
  return TOOLS.map((tool) => Object.freeze({
    id: tool.id,
    label: tool.label,
    kind: tool.kind,
    selected: state.tool === tool.id,
    active: state.kind === 'edit' && state.tool === tool.id,
    enabled: allowed,
    reason: allowed ? null : EDIT_UNAVAILABLE_REASON,
  }));
}

/**
 * The Draw · Erase · Fill segmented control. Every mode is unavailable while a placement tool is selected.
 * @param {PointerState} state
 * @param {string} lifecycle
 */
export function modeOptions(state, lifecycle) {
  const allowed = editAllowed(lifecycle);
  const placement = isPlacementTool(state.tool);
  return MODES.map((mode) => {
    let reason = null;
    if (!allowed) reason = EDIT_UNAVAILABLE_REASON;
    else if (placement) reason = PLACEMENT_MODE_REASON;
    return Object.freeze({
      id: mode.id,
      label: mode.label,
      selected: state.mode === mode.id,
      active: state.kind === 'edit' && !placement && state.mode === mode.id,
      enabled: reason === null,
      reason,
    });
  });
}

/**
 * The command for a confirmed teleport target (a click, or Enter on the cursor cell), and the mode afterwards:
 * a teleport is one action, so the maze returns to Inspect. Null outside Teleport target.
 * @param {PointerState} state
 * @param {number} x
 * @param {number} y
 * @returns {{ command: { kind: 'teleport', role: 'runner' | 'virus', index: number, x: number, y: number }, next: PointerState } | null}
 */
export function teleportTarget(state, x, y) {
  if (state.kind !== 'teleport' || !Number.isInteger(x) || !Number.isInteger(y)) return null;
  return { command: Object.freeze({ kind: 'teleport', role: state.role, index: state.index, x, y }), next: cancelPointerMode(state) };
}
