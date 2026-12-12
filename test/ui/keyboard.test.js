// FE-2: keyToCommand (AC-52, AC-71, AC-86, AC-87).
import { describe, expect, it } from 'vitest';
import { keyToCommand, manualRoleOf, STEERING_CODES } from '../../ui/model/keyboard.js';
import { makeView } from './fixtures.js';

const key = (code, keyValue, extra = {}) => ({ code, key: keyValue, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, ...extra });

const MAZE_MANUAL = Object.freeze({
  mazeFocused: true, inFormField: false, dialogOpen: false, shortcutsEnabled: true, manualRole: 'runner', pointer: 'inspect',
  cursor: { x: 3, y: 3 }, grid: { width: 21, height: 21 },
});
const MAZE = Object.freeze({ ...MAZE_MANUAL, manualRole: null });
const ELSEWHERE = Object.freeze({ ...MAZE, mazeFocused: false });

describe('steering under manual control (AC-52)', () => {
  it('arrows, WASD and Space set the direction for the manual agent', () => {
    const cases = [
      ['ArrowUp', 'ArrowUp', 'UP'], ['ArrowDown', 'ArrowDown', 'DOWN'], ['ArrowLeft', 'ArrowLeft', 'LEFT'], ['ArrowRight', 'ArrowRight', 'RIGHT'],
      ['KeyW', 'w', 'UP'], ['KeyA', 'a', 'LEFT'], ['KeyS', 's', 'DOWN'], ['KeyD', 'd', 'RIGHT'], ['Space', ' ', 'STAY'],
    ];
    for (const [code, value, action] of cases) {
      expect(keyToCommand(key(code, value), MAZE_MANUAL), code).toEqual({ type: 'set_manual_direction', role: 'runner', index: 0, action });
    }
    expect(Object.keys(STEERING_CODES)).toHaveLength(9);
    expect(keyToCommand(key('KeyD', 'd'), { ...MAZE_MANUAL, manualRole: 'virus' })).toEqual({ type: 'set_manual_direction', role: 'virus', index: 0, action: 'RIGHT' });
    // A Virus under manual control is steered by its index.
    expect(keyToCommand(key('KeyD', 'd'), { ...MAZE_MANUAL, manualRole: 'virus', manualIndex: 2 })).toEqual({ type: 'set_manual_direction', role: 'virus', index: 2, action: 'RIGHT' });
  });

  it('matches on event.code, so AZERTY steers from the same keys (code KeyW, key "z")', () => {
    expect(keyToCommand(key('KeyW', 'z'), MAZE_MANUAL)).toEqual({ type: 'set_manual_direction', role: 'runner', index: 0, action: 'UP' });
    expect(keyToCommand(key('KeyA', 'q'), MAZE_MANUAL)).toEqual({ type: 'set_manual_direction', role: 'runner', index: 0, action: 'LEFT' });
    // A key that prints "w" somewhere else on the board does not steer.
    expect(keyToCommand(key('KeyZ', 'w'), MAZE_MANUAL)).toBeNull();
  });

  it('ignores auto-repeat', () => {
    expect(keyToCommand(key('ArrowUp', 'ArrowUp', { repeat: true }), MAZE_MANUAL)).toBeNull();
    expect(keyToCommand(key('Space', ' ', { repeat: true }), MAZE_MANUAL)).toBeNull();
  });

  it('steers only while the maze has focus', () => {
    expect(keyToCommand(key('ArrowUp', 'ArrowUp'), { ...MAZE_MANUAL, mazeFocused: false })).toBeNull();
    expect(keyToCommand(key('KeyW', 'w'), { ...MAZE_MANUAL, mazeFocused: false })).toBeNull();
  });

  it('does nothing with WASD or Space when manual control is off', () => {
    expect(keyToCommand(key('KeyW', 'w'), MAZE)).toBeNull();
    expect(keyToCommand(key('Space', ' '), MAZE)).toBeNull();
  });

  it('ignores steering with Ctrl, Cmd, Alt or Shift held', () => {
    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey']) {
      expect(keyToCommand(key('ArrowLeft', 'ArrowLeft', { [mod]: true }), MAZE_MANUAL), mod).toBeNull();
    }
  });
});

describe('the grid cursor and Enter (AC-71, AC-86)', () => {
  it('arrow keys move the cursor when manual control is off, clamped to the grid', () => {
    expect(keyToCommand(key('ArrowRight', 'ArrowRight'), MAZE)).toEqual({ type: 'move_cursor', x: 4, y: 3 });
    expect(keyToCommand(key('ArrowUp', 'ArrowUp'), MAZE)).toEqual({ type: 'move_cursor', x: 3, y: 2 });
    expect(keyToCommand(key('ArrowLeft', 'ArrowLeft'), { ...MAZE, cursor: { x: 0, y: 5 } })).toBeNull();
    expect(keyToCommand(key('ArrowDown', 'ArrowDown'), { ...MAZE, cursor: { x: 20, y: 20 } })).toBeNull();
    expect(keyToCommand(key('ArrowDown', 'ArrowDown'), { ...MAZE, cursor: null })).toEqual({ type: 'move_cursor', x: 0, y: 1 });
  });

  it('holding an arrow key keeps moving the cursor (only steering ignores repeat)', () => {
    expect(keyToCommand(key('ArrowRight', 'ArrowRight', { repeat: true }), MAZE)).toEqual({ type: 'move_cursor', x: 4, y: 3 });
  });

  it('Enter applies the tool in Edit, confirms the target in Teleport target, and does nothing in Inspect', () => {
    expect(keyToCommand(key('Enter', 'Enter'), { ...MAZE, pointer: 'edit' })).toEqual({ type: 'apply_tool', x: 3, y: 3 });
    expect(keyToCommand(key('NumpadEnter', 'Enter'), { ...MAZE, pointer: 'teleport' })).toEqual({ type: 'confirm_teleport', x: 3, y: 3 });
    expect(keyToCommand(key('Enter', 'Enter'), MAZE)).toBeNull();
    expect(keyToCommand(key('Enter', 'Enter'), { ...ELSEWHERE, pointer: 'edit' })).toBeNull();
    expect(keyToCommand(key('Enter', 'Enter', { repeat: true }), { ...MAZE, pointer: 'edit' })).toBeNull();
  });
});

describe('P toggles Pause and Resume (AC-71, WCAG 2.1.4)', () => {
  it('works from anywhere that is not a form field, including the maze under manual control', () => {
    expect(keyToCommand(key('KeyP', 'p'), ELSEWHERE)).toEqual({ type: 'toggle_pause' });
    expect(keyToCommand(key('KeyP', 'p'), MAZE_MANUAL)).toEqual({ type: 'toggle_pause' });
    expect(keyToCommand(key('KeyP', 'P'), ELSEWHERE)).toEqual({ type: 'toggle_pause' }); // Caps Lock
  });

  it('is ignored with a modifier held', () => {
    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey']) {
      expect(keyToCommand(key('KeyP', 'p', { [mod]: true }), ELSEWHERE), mod).toBeNull();
    }
  });

  it('is ignored in a form field, while a dialog is open, during IME composition, and with shortcuts off', () => {
    expect(keyToCommand(key('KeyP', 'p'), { ...ELSEWHERE, inFormField: true })).toBeNull();
    expect(keyToCommand(key('KeyP', 'p'), { ...ELSEWHERE, dialogOpen: true })).toBeNull();
    expect(keyToCommand(key('KeyP', 'p', { isComposing: true }), ELSEWHERE)).toBeNull();
    expect(keyToCommand(key('KeyP', 'Process'), ELSEWHERE)).toBeNull();
    expect(keyToCommand(key('KeyP', 'p'), { ...ELSEWHERE, shortcutsEnabled: false })).toBeNull();
  });

  it('ignores auto-repeat, so holding P does not flicker the game', () => {
    expect(keyToCommand(key('KeyP', 'p', { repeat: true }), ELSEWHERE)).toBeNull();
  });
});

describe('Undo and Esc (AC-86, AC-87)', () => {
  it('Ctrl+Z and Cmd+Z undo, wherever focus is outside a text field', () => {
    expect(keyToCommand(key('KeyZ', 'z', { ctrlKey: true }), ELSEWHERE)).toEqual({ type: 'undo' });
    expect(keyToCommand(key('KeyZ', 'z', { metaKey: true }), MAZE)).toEqual({ type: 'undo' });
    expect(keyToCommand(key('KeyW', 'z', { ctrlKey: true }), MAZE)).toEqual({ type: 'undo' }); // AZERTY Z
    expect(keyToCommand(key('KeyZ', 'z', { ctrlKey: true }), { ...ELSEWHERE, shortcutsEnabled: false })).toEqual({ type: 'undo' });
  });

  it('Undo is left to text fields and dialogs, and Shift (redo) does nothing', () => {
    expect(keyToCommand(key('KeyZ', 'z', { ctrlKey: true }), { ...ELSEWHERE, inFormField: true })).toBeNull();
    expect(keyToCommand(key('KeyZ', 'z', { ctrlKey: true }), { ...ELSEWHERE, dialogOpen: true })).toBeNull();
    expect(keyToCommand(key('KeyZ', 'Z', { ctrlKey: true, shiftKey: true }), ELSEWHERE)).toBeNull();
    expect(keyToCommand(key('KeyZ', 'z', { ctrlKey: true, repeat: true }), ELSEWHERE)).toBeNull();
    expect(keyToCommand(key('KeyZ', 'z'), ELSEWHERE)).toBeNull();
  });

  it('Esc cancels Edit or Teleport target, and is left alone in Inspect or a dialog', () => {
    expect(keyToCommand(key('Escape', 'Escape'), { ...ELSEWHERE, pointer: 'edit' })).toEqual({ type: 'cancel_mode' });
    expect(keyToCommand(key('Escape', 'Escape'), { ...MAZE, pointer: 'teleport' })).toEqual({ type: 'cancel_mode' });
    expect(keyToCommand(key('Escape', 'Escape'), MAZE)).toBeNull();
    expect(keyToCommand(key('Escape', 'Escape'), { ...MAZE, pointer: 'edit', dialogOpen: true })).toBeNull();
  });
});

describe('manualRoleOf', () => {
  it('finds the agent under manual control', () => {
    expect(manualRoleOf(makeView('ready'))).toBeNull();
    expect(manualRoleOf(makeView('running'))).toBeNull();
    expect(manualRoleOf(makeView('running', { game: { virus: { manual: true } } }))).toBe('virus');
    expect(manualRoleOf(makeView('paused', { game: { runner: { manual: true } } }))).toBe('runner');
  });
});

describe('robustness', () => {
  it('returns null for keys it does not own and for missing input', () => {
    expect(keyToCommand(key('KeyQ', 'q'), MAZE)).toBeNull();
    expect(keyToCommand(key('Tab', 'Tab'), MAZE)).toBeNull();
    expect(keyToCommand(null, MAZE)).toBeNull();
    expect(keyToCommand(key('ArrowUp', 'ArrowUp'), { ...MAZE, grid: null })).toBeNull();
  });
});
