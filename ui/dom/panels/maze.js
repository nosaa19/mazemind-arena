// The Maze panel (AC-14, AC-35, AC-48, AC-50, AC-52, AC-71, AC-74, AC-86).
// - A focusable canvas, sized to whole device pixels per cell (ui/model/layout.js), and re-sized when the panel or
//   the device pixel ratio changes.
// - Pointer modes: Inspect changes nothing. Edit previews a stroke under pointer capture (Bresenham between
//   samples, so fast drags leave no gaps) and commits it as one edit on release; Fill and placement tools act on a
//   single click. Teleport target sends the teleport on click. The hover cell is highlighted while a tool is
//   active. The visible label in the title bar names the mode.
// - Keyboard (through ui/dom/shortcuts.js and ui/model/keyboard.js): a grid cursor moved with the arrow keys
//   (described in a polite live region), Enter to apply the tool or confirm a teleport, steering under manual
//   control. "Describe positions" announces both agents.
// - The steering banner shows while an agent is under manual control; GM Controls moves focus here when it starts.
import { agentLabel } from '../../model/format.js';
import { pendingEditCells } from '../../model/pending.js';
import { cellAtPointUnclamped, computeMazeLayout } from '../../model/layout.js';
import { clampCursor, describeCell, describePositions, initialCursor, steeringBanner } from '../../model/maze-describe.js';
import { pointerModeHint, pointerModeLabel, teleportTarget, toolById } from '../../model/pointer-mode.js';
import { createRenderSnapshot } from '../../model/render-snapshot.js';
import { beginStroke, clickEdit, extendStroke, strokeEdit } from '../../model/stroke.js';
import { el, panelFrame, setAttr, setClass, setCssVar, setHidden, setText, uid } from '../dom.js';
import { icon } from '../icons.js';
import { createMazeRenderer } from '../render/maze-renderer.js';

const TOAST_MS = 4000;
const REJECTION_MS = 3000;

/**
 * @param {HTMLElement} container
 * @param {ReturnType<import('../app-context.js').createAppContext>} ctx
 */
export function mountMaze(container, ctx) {
  const { session } = ctx;
  const modeLabel = el('span', { class: 'pointer-mode-badge', attrs: { 'aria-live': 'polite' } });
  const banner = el('span', { class: 'steering-banner', hidden: true });
  const describeButton = el('button', { class: 'btn btn-title', attrs: { type: 'button' } }, [icon('inspect'), el('span', { text: 'Describe positions' })]);
  const { body } = panelFrame(container, {
    title: 'Maze',
    extra: [el('div', { class: 'title-extras' }, [banner, modeLabel, describeButton])],
  });
  body.classList.add('maze-body');

  const help = el('p', { class: 'visually-hidden', id: uid('maze-help') });
  const canvas = el('canvas', {
    class: 'maze-canvas',
    attrs: {
      width: 1, height: 1, tabindex: 0, role: 'application', 'aria-roledescription': 'maze',
      'aria-label': 'Maze', 'aria-describedby': help.id,
    },
  });
  const live = el('p', { class: 'visually-hidden', attrs: { role: 'status', 'aria-live': 'polite' } });
  const toast = el('p', { class: 'maze-toast', attrs: { role: 'status', 'aria-live': 'polite' }, hidden: true });
  const stage = el('div', { class: 'maze-stage' }, [canvas, toast]);
  body.append(stage, help, live);

  const renderer = createMazeRenderer(canvas, { onError: (error) => ctx.reportRenderError(error) });

  /** The content box of the panel body, in CSS pixels (ResizeObserver). */
  let area = null;
  const observer = new ResizeObserver((entries) => {
    const box = entries[entries.length - 1].contentRect;
    area = { width: box.width, height: box.height };
    ctx.markDirty();
  });
  observer.observe(body);
  globalThis.addEventListener('resize', () => ctx.markDirty());
  // AC-48: a device-pixel-ratio change alone (zoom, moving to another screen) leaves the CSS size unchanged, so it
  // is watched separately; the query is re-armed for the new ratio after every change.
  function watchPixelRatio() {
    if (typeof globalThis.matchMedia !== 'function') return;
    const query = globalThis.matchMedia(`(resolution: ${globalThis.devicePixelRatio}dppx)`);
    query.addEventListener('change', () => {
      ctx.markDirty();
      watchPixelRatio();
    }, { once: true });
  }
  watchPixelRatio();
  // Not every browser fires that change event (or the resize) on every ratio change, so a cheap check once a
  // second backs it up; it only asks for a frame when the ratio really changed.
  let seenRatio = globalThis.devicePixelRatio;
  setInterval(() => {
    if (globalThis.devicePixelRatio !== seenRatio) {
      seenRatio = globalThis.devicePixelRatio;
      ctx.markDirty();
    }
  }, 1000);

  let snapshot = null;
  let layout = null;
  let cursor = null;
  let hover = null;
  let stroke = null;
  let pendingTeleport = null;
  let toastUntil = 0;
  let rejectionSeq = null;
  let rejectionUntil = 0;
  let liveToggle = false;
  /** Log events since the last snapshot: a capture, a teleport and a displacement are jumps, not walks. */
  const events = [];
  ctx.onEvents((batch) => events.push(...batch));

  function announce(text) {
    // A trailing no-break space alternates, so the same sentence twice is still announced.
    liveToggle = !liveToggle;
    setText(live, liveToggle ? text : `${text}\u00a0`);
  }

  function showToast(text) {
    setText(toast, text);
    setHidden(toast, false);
    // Timed from now on the requestAnimationFrame clock (performance.now), not from the last frame, which may
    // be long ago after an idle stretch.
    toastUntil = performance.now() + TOAST_MS;
    ctx.markDirty();
  }

  function bounds() {
    return snapshot === null ? null : { width: snapshot.width, height: snapshot.height };
  }

  function inGrid(x, y) {
    return snapshot !== null && x >= 0 && y >= 0 && x < snapshot.width && y < snapshot.height;
  }

  function cellOf(event) {
    if (layout === null) return null;
    const rect = canvas.getBoundingClientRect();
    return cellAtPointUnclamped(layout, event.clientX - rect.left, event.clientY - rect.top);
  }

  function sendEdit(edit) {
    if (edit === null) return;
    const control = ctx.controls().editMap;
    if (!control.enabled) {
      showToast(control.reason);
      return;
    }
    const result = session.edit(edit);
    if (!result.ok) showToast(result.error.message);
    else if (result.mode === 'queued') showToast('Edit queued: it applies at the next tick.');
    ctx.markDirty();
  }

  function sendTeleport(x, y) {
    const target = teleportTarget(ctx.ui.pointer, x, y);
    if (target === null) return;
    const control = ctx.controls().teleport[target.command.role];
    ctx.ui.setPointer(target.next);
    if (!control.enabled) {
      showToast(control.reason);
      return;
    }
    const result = session.teleport(target.command.role, x, y, target.command.index);
    if (!result.ok) showToast(`Teleport: ${result.error.message}`);
    else if (result.mode === 'queued') {
      const name = target.command.role === 'runner' ? 'the Runner' : agentLabel('virus', target.command.index);
      showToast(`Teleport of ${name} queued for the next tick.`);
    }
    ctx.markDirty();
  }

  function setCursor(next, speak) {
    cursor = next;
    if (speak && snapshot !== null && cursor !== null) announce(describeCell(snapshot, cursor.x, cursor.y));
    ctx.markDirty();
  }

  // --- pointer -----------------------------------------------------------------------------------------------------
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || snapshot === null) return;
    const cell = cellOf(event);
    if (cell === null) return;
    const [x, y] = cell;
    if (inGrid(x, y)) setCursor({ x, y }, false);
    const pointer = ctx.ui.pointer;
    if (pointer.kind === 'edit' && inGrid(x, y)) {
      stroke = beginStroke(pointer, [x, y], bounds());
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
    } else if (pointer.kind === 'teleport' && inGrid(x, y)) {
      pendingTeleport = { x, y };
      event.preventDefault();
    }
    ctx.markDirty();
  });
  canvas.addEventListener('pointermove', (event) => {
    const cell = cellOf(event);
    if (cell === null) return;
    if (stroke !== null && (event.buttons & 1) === 1) {
      const samples = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
      for (const sample of samples.length > 0 ? samples : [event]) {
        const c = cellOf(sample);
        if (c !== null) stroke = extendStroke(stroke, c);
      }
    }
    const [x, y] = cell;
    const next = inGrid(x, y) && ctx.ui.pointer.kind !== 'inspect' ? { x, y } : null;
    if ((next === null) !== (hover === null) || (next !== null && (next.x !== hover.x || next.y !== hover.y))) {
      hover = next;
      ctx.markDirty();
    } else if (stroke !== null) {
      ctx.markDirty();
    }
  });
  canvas.addEventListener('pointerup', (event) => {
    if (stroke !== null) {
      const edit = strokeEdit(stroke);
      stroke = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      sendEdit(edit);
    }
    if (pendingTeleport !== null) {
      const cell = cellOf(event);
      const target = pendingTeleport;
      pendingTeleport = null;
      if (cell !== null && cell[0] === target.x && cell[1] === target.y) sendTeleport(target.x, target.y);
    }
    ctx.markDirty();
  });
  canvas.addEventListener('pointercancel', () => {
    stroke = null;
    pendingTeleport = null;
    ctx.markDirty();
  });
  canvas.addEventListener('pointerleave', () => {
    if (stroke === null && hover !== null) {
      hover = null;
      ctx.markDirty();
    }
  });
  canvas.addEventListener('focus', () => {
    if (cursor === null && snapshot !== null) setCursor(initialCursor(snapshot), true);
    ctx.markDirty();
  });
  canvas.addEventListener('blur', () => ctx.markDirty());
  describeButton.addEventListener('click', () => {
    if (snapshot !== null) announce(describePositions(snapshot, cursor));
  });

  // --- the hook used by shortcuts.js and GM Controls --------------------------------------------------------------
  ctx.maze = {
    hasFocus: () => canvas.ownerDocument.activeElement === canvas,
    focus: () => canvas.focus(),
    cursor: () => cursor,
    grid: bounds,
    handle(command) {
      if (snapshot === null) return;
      if (command.type === 'move_cursor') setCursor({ x: command.x, y: command.y }, true);
      else if (command.type === 'apply_tool') sendEdit(clickEdit(ctx.ui.pointer, [command.x, command.y], bounds()));
      else if (command.type === 'confirm_teleport') sendTeleport(command.x, command.y);
    },
  };

  return {
    /** @param {{ view: import('../../../engine/contract/types.js').SessionView, now: number }} frame */
    update({ view, now }) {
      snapshot = createRenderSnapshot(view, snapshot, events.splice(0));
      cursor = clampCursor(cursor, snapshot);
      const pointer = ctx.ui.pointer;
      if (pointer.kind !== 'edit') stroke = null;
      if (pointer.kind === 'inspect') hover = null;

      // Labels: the pointer mode (AC-86), the steering banner (AC-52), the canvas description.
      setText(modeLabel, pointerModeLabel(pointer));
      setClass(canvas, 'mode-edit', pointer.kind === 'edit');
      setClass(canvas, 'mode-teleport', pointer.kind === 'teleport');
      const focused = canvas.ownerDocument.activeElement === canvas;
      const steering = steeringBanner(view, focused);
      setHidden(banner, steering === null);
      setText(banner, steering === null ? '' : steering.text);
      setAttr(banner, 'title', steering === null ? null : steering.text);
      setClass(banner, 'role-runner', steering !== null && steering.role === 'runner');
      setClass(banner, 'role-virus', steering !== null && steering.role === 'virus');
      const hint = pointerModeHint(pointer);
      setAttr(canvas, 'aria-label', `Maze, ${snapshot.width} by ${snapshot.height}. ${pointerModeLabel(pointer)}.`);
      setText(help, [
        hint ?? 'Inspect: clicks change nothing.',
        steering === null ? 'Arrow keys move the cursor.' : 'Arrow keys and W A S D steer, Space stays.',
        'Enter applies the active tool or confirms a teleport at the cursor. Esc returns to Inspect.',
      ].join(' '));
      setAttr(canvas, 'title', hint);

      // Whole device pixels per cell (AC-48); the canvas box goes through CSS custom properties (CSP-safe).
      const dpr = globalThis.devicePixelRatio > 0 ? globalThis.devicePixelRatio : 1;
      if (area !== null) {
        layout = computeMazeLayout({ width: area.width, height: area.height, dpr, cols: snapshot.width, rows: snapshot.height });
        setCssVar(stage, '--maze-w', `${layout.cssWidth}px`);
        setCssVar(stage, '--maze-h', `${layout.cssHeight}px`);
        setCssVar(stage, '--maze-x', `${layout.offsetX}px`);
        setCssVar(stage, '--maze-y', `${layout.offsetY}px`);
      }
      if (layout === null) return false;

      // A new rejection is outlined for a few seconds (steady, never blinking).
      const rejection = ctx.ui.lastRejection;
      if (rejection !== null && rejection.seq !== rejectionSeq) {
        rejectionSeq = rejection.seq;
        rejectionUntil = now + REJECTION_MS;
      }
      const showRejection = rejection !== null && now < rejectionUntil;
      if (toastUntil !== 0 && now >= toastUntil) {
        toastUntil = 0;
        setHidden(toast, true);
      }

      let previewFill = null;
      if (stroke !== null) {
        const tool = toolById(stroke.tool);
        if (tool !== null) previewFill = tool.kind === 'spawn' ? tool.role : (stroke.mode === 'erase' ? 'PATH' : tool.tile);
      }
      const moving = renderer.draw({
        snapshot,
        layout,
        now,
        overlays: {
          pendingCells: pendingEditCells(view),
          previewCells: stroke === null ? [] : stroke.cells,
          previewFill,
          rejectedCells: showRejection ? rejection.cells : [],
          hover,
          hoverKind: pointer.kind === 'teleport' ? 'teleport' : (pointer.kind === 'edit' ? 'edit' : null),
          cursor: focused ? cursor : null,
        },
      });
      return moving || showRejection || toastUntil !== 0;
    },
  };
}
