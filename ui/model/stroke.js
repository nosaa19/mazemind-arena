// Strokes: pointer samples → cells → one MapEdit (AC-35, api-contract §E.4).
//
// A drag is interpolated with Bresenham's line between consecutive pointer samples, so a fast drag leaves no gap.
// Cells are de-duplicated in first-visited order and clipped to the map. Draw paints the tool's tile, Erase paints
// PATH, Fill is a single-click `fill` edit (its region is computed when it applies), and a placement tool is a
// single-click `spawn` edit. Only Draw and Erase with a tile tool ever drag.
//
// A stroke is an immutable value: extendStroke returns a new stroke, or the same one when nothing changed.
import { toolById } from './pointer-mode.js';

/**
 * The cells on the line from (x0, y0) to (x1, y1), both ends included, 4- or 8-connected as Bresenham gives them.
 * @returns {Array<[number, number]>}
 */
export function bresenhamLine(x0, y0, x1, y1) {
  const cells = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    cells.push([x, y]);
    if (x === x1 && y === y1) return cells;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/**
 * Whether this tool and mode paint along a drag. Fill and placement tools act on a single click (AC-35).
 * @param {string} toolId
 * @param {string} mode
 */
export function allowsDrag(toolId, mode) {
  const tool = toolById(toolId);
  return tool !== null && tool.kind === 'tile' && (mode === 'draw' || mode === 'erase');
}

/**
 * @typedef {object} Stroke
 * @property {string} tool
 * @property {string} mode
 * @property {boolean} drag      false: later samples are ignored
 * @property {number} width
 * @property {number} height
 * @property {ReadonlyArray<[number, number]>} cells   in-bounds, unique, in visiting order
 * @property {[number, number]} last                   the last pointer sample (may be off the map)
 */

const inBounds = (s, x, y) => x >= 0 && y >= 0 && x < s.width && y < s.height;
const has = (cells, x, y) => cells.some((c) => c[0] === x && c[1] === y);

/**
 * Starts a stroke at the pointer-down cell. Null unless the pointer state is Edit with a known tool.
 * @param {import('./pointer-mode.js').PointerState} pointer
 * @param {[number, number]} cell
 * @param {{ width: number, height: number }} bounds   the map size, for clipping
 * @returns {Stroke | null}
 */
export function beginStroke(pointer, cell, bounds) {
  if (pointer === null || pointer.kind !== 'edit' || toolById(pointer.tool) === null) return null;
  const [x, y] = cell;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  const base = { width: bounds.width, height: bounds.height };
  const cells = inBounds(base, x, y) ? [Object.freeze([x, y])] : [];
  return Object.freeze({
    tool: pointer.tool,
    mode: pointer.mode,
    drag: allowsDrag(pointer.tool, pointer.mode),
    width: bounds.width,
    height: bounds.height,
    cells: Object.freeze(cells),
    last: Object.freeze([x, y]),
  });
}

/**
 * Adds a pointer-move sample. Every cell on the line from the previous sample is added, so no gap is left.
 * @param {Stroke} stroke
 * @param {[number, number]} cell
 * @returns {Stroke}
 */
export function extendStroke(stroke, cell) {
  if (stroke === null || !stroke.drag) return stroke;
  const [x, y] = cell;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return stroke;
  if (stroke.last[0] === x && stroke.last[1] === y) return stroke;
  const added = [];
  for (const [cx, cy] of bresenhamLine(stroke.last[0], stroke.last[1], x, y)) {
    if (inBounds(stroke, cx, cy) && !has(stroke.cells, cx, cy) && !has(added, cx, cy)) added.push(Object.freeze([cx, cy]));
  }
  return Object.freeze({
    ...stroke,
    cells: added.length === 0 ? stroke.cells : Object.freeze([...stroke.cells, ...added]),
    last: Object.freeze([x, y]),
  });
}

/**
 * The MapEdit a finished stroke commits (one intervention, AC-35), or null when it touched no cell of the map.
 * Draw → stroke of the tool's tile; Erase → stroke of PATH; Fill → fill at the first cell; placement → spawn.
 * @param {Stroke} stroke
 * @returns {import('../../engine/contract/types.js').MapEdit | null}
 */
export function strokeEdit(stroke) {
  if (stroke === null || stroke.cells.length === 0) return null;
  const tool = toolById(stroke.tool);
  if (tool === null) return null;
  const [x, y] = stroke.cells[0];
  if (tool.kind === 'spawn') return Object.freeze({ kind: 'spawn', role: tool.role, x, y });
  if (stroke.mode === 'fill') return Object.freeze({ kind: 'fill', tile: tool.tile, x, y });
  const tile = stroke.mode === 'erase' ? 'PATH' : tool.tile;
  return Object.freeze({ kind: 'stroke', tile, cells: stroke.cells.map(([cx, cy]) => [cx, cy]) });
}

/**
 * A single click or Enter on one cell (AC-71: Enter applies the active tool at the grid cursor).
 * @param {import('./pointer-mode.js').PointerState} pointer
 * @param {[number, number]} cell
 * @param {{ width: number, height: number }} bounds
 */
export function clickEdit(pointer, cell, bounds) {
  return strokeEdit(beginStroke(pointer, cell, bounds));
}

/** The cells to preview while the stroke is in progress (the maze outlines them). */
export function strokePreviewCells(stroke) {
  return stroke === null ? [] : stroke.cells;
}
