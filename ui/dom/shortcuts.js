// Page-level keyboard handling (AC-52, AC-71, AC-86, AC-87). One keydown listener asks ui/model's keyToCommand
// what a key means and dispatches it; a key that is not ours is left completely alone (no preventDefault).
// - P toggles Pause/Resume (matched on event.key, decision F-3), unless a modifier is held, focus is in a form
//   field, a dialog is open, an IME is composing, or the "Keyboard shortcuts" switch is off.
// - Ctrl+Z / Cmd+Z undo the last stroke or fill. Esc returns the maze to Inspect.
// - Maze keys (steering, the grid cursor, Enter) need the maze to have focus; the maze panel (FE-13) provides
//   that through ctx.maze, and handles the cursor and Enter commands itself.
import { keyToCommand, manualAgentOf } from '../model/keyboard.js';
import { cancelPointerMode } from '../model/pointer-mode.js';
import { isFormField } from './dom.js';

/**
 * @param {ReturnType<import('./app-context.js').createAppContext>} ctx
 * @param {Document} [doc]
 */
export function installShortcuts(ctx, doc = document) {
  function onKeyDown(event) {
    if (event.defaultPrevented) return;
    const view = ctx.session.getView();
    const manual = manualAgentOf(view);
    const maze = ctx.maze;
    const command = keyToCommand(
      {
        code: event.code,
        key: event.key,
        repeat: event.repeat,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        isComposing: event.isComposing || event.keyCode === 229,
      },
      {
        mazeFocused: maze !== null && maze.hasFocus(),
        inFormField: isFormField(doc.activeElement),
        dialogOpen: doc.querySelector('dialog[open]') !== null,
        shortcutsEnabled: ctx.ui.shortcutsEnabled,
        manualRole: manual === null ? null : manual.role,
        manualIndex: manual === null ? 0 : manual.index,
        pointer: ctx.ui.pointer.kind,
        cursor: maze === null ? null : maze.cursor(),
        grid: maze === null ? null : maze.grid(),
      },
    );
    if (command === null) return;
    switch (command.type) {
      case 'toggle_pause':
        ctx.actions.togglePause();
        break;
      case 'undo':
        ctx.actions.undo();
        break;
      case 'cancel_mode':
        ctx.ui.setPointer(cancelPointerMode(ctx.ui.pointer));
        break;
      case 'set_manual_direction':
        ctx.session.setManualDirection(command.role, command.action, command.index);
        break;
      default:
        if (maze === null) return;
        maze.handle(command);
    }
    event.preventDefault();
  }
  doc.addEventListener('keydown', onKeyDown);
  return () => doc.removeEventListener('keydown', onKeyDown);
}
