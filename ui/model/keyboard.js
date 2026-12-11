// Keyboard decisions (AC-52, AC-71, AC-86, AC-87): a pure keyToCommand(key, context).
//
// The view passes a plain description of the key event and of where focus is; this module never sees a DOM event.
// - Steering (manual control): the arrow keys and KeyW/KeyA/KeyS/KeyD set a direction and Space sets STAY, matched
//   on `code` so they sit in the same place on AZERTY. Only while the maze has focus and one agent is under manual
//   control. Auto-repeat is ignored, so holding a key is one GM event.
// - The arrow keys move the grid cursor when manual control is off; Enter applies the active tool, or confirms a
//   teleport, at the cursor.
// - `P` toggles Pause/Resume. It is ignored with a modifier held, in a form field, while a dialog is open, during
//   IME composition, and when the "Keyboard shortcuts" switch is off (WCAG 2.1.4).
// - Ctrl+Z / Cmd+Z undo the last stroke or fill. Esc returns the maze to Inspect.
// Every key also ignores IME composition. A null result means "not ours": the view must not preventDefault.

/** Steering keys by `event.code` (layout-independent position). */
export const STEERING_CODES = Object.freeze({
  ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
  KeyW: 'UP', KeyS: 'DOWN', KeyA: 'LEFT', KeyD: 'RIGHT',
  Space: 'STAY',
});

const CURSOR_DELTAS = Object.freeze({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] });

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/**
 * @typedef {object} KeyInput   the fields of a KeyboardEvent this module reads
 * @property {string} code
 * @property {string} key
 * @property {boolean} [repeat]
 * @property {boolean} [ctrlKey]
 * @property {boolean} [metaKey]
 * @property {boolean} [altKey]
 * @property {boolean} [shiftKey]
 * @property {boolean} [isComposing]
 */

/**
 * @typedef {object} KeyContext
 * @property {boolean} mazeFocused       focus is on the maze canvas
 * @property {boolean} inFormField       focus is in an input, select, textarea or contenteditable
 * @property {boolean} dialogOpen        a modal <dialog> is open
 * @property {boolean} shortcutsEnabled  the "Keyboard shortcuts" switch
 * @property {'runner' | 'virus' | null} manualRole   the role of the agent under manual control, if any
 * @property {number} [manualIndex]   which Virus is under manual control (0 for the Runner)
 * @property {'inspect' | 'edit' | 'teleport'} pointer   the maze pointer mode
 * @property {{ x: number, y: number } | null} cursor    the grid cursor
 * @property {{ width: number, height: number } | null} grid   the map size
 */

/**
 * @typedef {{ type: 'set_manual_direction', role: 'runner' | 'virus', index: number, action: string }
 *   | { type: 'toggle_pause' }
 *   | { type: 'undo' }
 *   | { type: 'cancel_mode' }
 *   | { type: 'move_cursor', x: number, y: number }
 *   | { type: 'apply_tool', x: number, y: number }
 *   | { type: 'confirm_teleport', x: number, y: number }} KeyCommand
 */

function composing(key) {
  return key.isComposing === true || key.key === 'Process' || key.key === 'Dead';
}

function anyModifier(key) {
  return key.ctrlKey === true || key.metaKey === true || key.altKey === true || key.shiftKey === true;
}

/**
 * @param {KeyInput} key
 * @param {KeyContext} context
 * @returns {KeyCommand | null}
 */
export function keyToCommand(key, context) {
  if (key === null || typeof key !== 'object' || composing(key)) return null;
  const code = typeof key.code === 'string' ? key.code : '';
  const letter = typeof key.key === 'string' ? key.key.toLowerCase() : '';
  const ctx = context ?? {};

  // A modal dialog handles its own keys (Esc closes it natively).
  if (ctx.dialogOpen === true) return null;

  // Undo: Ctrl+Z (Cmd+Z on macOS). Shift would mean Redo, which does not exist; a text field keeps its own undo.
  if (letter === 'z' && (key.ctrlKey === true || key.metaKey === true) && key.altKey !== true && key.shiftKey !== true) {
    if (ctx.inFormField === true || key.repeat === true) return null;
    return { type: 'undo' };
  }

  if (code === 'Escape' || key.key === 'Escape') {
    if (anyModifier(key) || ctx.pointer === undefined || ctx.pointer === 'inspect') return null;
    return { type: 'cancel_mode' };
  }

  if (letter === 'p') {
    if (anyModifier(key) || key.repeat === true || ctx.inFormField === true || ctx.shortcutsEnabled !== true) return null;
    return { type: 'toggle_pause' };
  }

  // Everything below acts on the maze and needs its focus.
  if (ctx.mazeFocused !== true || ctx.inFormField === true) return null;
  if (key.ctrlKey === true || key.metaKey === true || key.altKey === true) return null;

  const manualRole = ctx.manualRole === 'runner' || ctx.manualRole === 'virus' ? ctx.manualRole : null;
  if (manualRole !== null && hasOwn(STEERING_CODES, code)) {
    if (key.repeat === true || key.shiftKey === true) return null;
    const index = manualRole === 'virus' && Number.isInteger(ctx.manualIndex) ? ctx.manualIndex : 0;
    return { type: 'set_manual_direction', role: manualRole, index, action: STEERING_CODES[code] };
  }

  const cursor = ctx.cursor ?? null;
  if (manualRole === null && hasOwn(CURSOR_DELTAS, code)) {
    if (key.shiftKey === true || ctx.grid === null || ctx.grid === undefined) return null;
    const [dx, dy] = CURSOR_DELTAS[code];
    const from = cursor ?? { x: 0, y: 0 };
    const x = Math.min(Math.max(from.x + dx, 0), ctx.grid.width - 1);
    const y = Math.min(Math.max(from.y + dy, 0), ctx.grid.height - 1);
    // Holding an arrow key moves the cursor on; only steering ignores auto-repeat.
    return cursor === null || x !== cursor.x || y !== cursor.y ? { type: 'move_cursor', x, y } : null;
  }

  if ((code === 'Enter' || code === 'NumpadEnter' || key.key === 'Enter') && cursor !== null && key.repeat !== true && key.shiftKey !== true) {
    if (ctx.pointer === 'edit') return { type: 'apply_tool', x: cursor.x, y: cursor.y };
    if (ctx.pointer === 'teleport') return { type: 'confirm_teleport', x: cursor.x, y: cursor.y };
  }
  return null;
}

/**
 * The agent under manual control in a view, as `{role, index}`, or null.
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @returns {{ role: 'runner' | 'virus', index: number } | null}
 */
export function manualAgentOf(view) {
  if (view.game === null) return null;
  if (view.game.runner.manual) return { role: 'runner', index: 0 };
  const index = view.game.viruses.findIndex((v) => v.manual);
  return index < 0 ? null : { role: 'virus', index };
}

/**
 * The role of the agent under manual control in a view, or null.
 * @param {import('../../engine/contract/types.js').SessionView} view
 */
export function manualRoleOf(view) {
  const agent = manualAgentOf(view);
  return agent === null ? null : agent.role;
}
