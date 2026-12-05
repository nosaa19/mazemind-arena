// Maze layout arithmetic (AC-45, AC-48; risk R7).
//
// The maze canvas shows every cell of a map up to 31×31 in the centre panel without scrolling, each cell a whole
// number of device pixels, and is recomputed when the size or the device pixel ratio changes. The view measures the
// panel's content box and calls computeMazeLayout(); LAYOUT holds the page metrics the stylesheet uses, so
// mazeAreaForViewport() can check the 1280×720 and 1280×600 targets in Node.

/**
 * Page metrics in CSS pixels, shared with ui/dom/styles/app.css. The body is a header row, a main row of three
 * columns, and the Event Log row, separated (and surrounded horizontally) by `gap`.
 */
export const LAYOUT = Object.freeze({
  headerHeight: 40,
  eventLogHeight: 150,
  eventLogCollapsedHeight: 32,
  leftColumnWidth: 280,
  rightColumnWidth: 300,
  gap: 6,
  panelTitleHeight: 24,
  panelPadding: 6,
  panelBorder: 1,
});

/** Below this many device pixels per cell, layout is getting cramped (the R7 early-warning threshold). */
export const MIN_COMFORTABLE_CELL_PX = 10;

/**
 * The maze panel's content box at a viewport size, per LAYOUT.
 * @param {{ viewportWidth: number, viewportHeight: number, eventLogCollapsed?: boolean }} viewport
 * @returns {{ width: number, height: number }} CSS pixels
 */
export function mazeAreaForViewport({ viewportWidth, viewportHeight, eventLogCollapsed = false }) {
  const L = LAYOUT;
  const logHeight = eventLogCollapsed ? L.eventLogCollapsedHeight : L.eventLogHeight;
  const centreWidth = viewportWidth - L.leftColumnWidth - L.rightColumnWidth - 4 * L.gap;
  const mainHeight = viewportHeight - L.headerHeight - logHeight - 3 * L.gap;
  const chrome = 2 * (L.panelPadding + L.panelBorder);
  return {
    width: Math.max(0, centreWidth - chrome),
    height: Math.max(0, mainHeight - L.panelTitleHeight - chrome),
  };
}

/**
 * @typedef {object} MazeLayout
 * @property {number} cols
 * @property {number} rows
 * @property {number} dpr
 * @property {number} cellDevicePx   whole device pixels per cell (≥ 1)
 * @property {number} cellCssPx      cellDevicePx / dpr
 * @property {number} canvasWidth    backing-store width, device pixels (cols × cellDevicePx)
 * @property {number} canvasHeight   backing-store height, device pixels
 * @property {number} cssWidth       canvas CSS width (canvasWidth / dpr)
 * @property {number} cssHeight      canvas CSS height
 * @property {number} offsetX        CSS offset that centres the canvas on a whole device pixel
 * @property {number} offsetY
 * @property {boolean} fits          every cell is visible inside the area
 */

/**
 * The largest whole-device-pixel cell that fits the area.
 * @param {{ width: number, height: number, dpr: number, cols: number, rows: number }} input
 *   width and height are the available CSS pixels
 * @returns {MazeLayout}
 */
export function computeMazeLayout({ width, height, dpr, cols, rows }) {
  const ratio = typeof dpr === 'number' && Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const w = Math.max(0, Math.floor(width * ratio));
  const h = Math.max(0, Math.floor(height * ratio));
  const fitting = Math.floor(Math.min(w / cols, h / rows));
  const cellDevicePx = Math.max(1, fitting);
  const canvasWidth = cols * cellDevicePx;
  const canvasHeight = rows * cellDevicePx;
  return Object.freeze({
    cols,
    rows,
    dpr: ratio,
    cellDevicePx,
    cellCssPx: cellDevicePx / ratio,
    canvasWidth,
    canvasHeight,
    cssWidth: canvasWidth / ratio,
    cssHeight: canvasHeight / ratio,
    offsetX: Math.floor(Math.max(0, w - canvasWidth) / 2) / ratio,
    offsetY: Math.floor(Math.max(0, h - canvasHeight) / 2) / ratio,
    fits: fitting >= 1 && canvasWidth <= w && canvasHeight <= h,
  });
}

/** True when two layouts would draw identically (the view re-sizes the canvas only when this is false). */
export function sameLayout(a, b) {
  return a !== null && b !== null && a.cols === b.cols && a.rows === b.rows && a.dpr === b.dpr
    && a.cellDevicePx === b.cellDevicePx && a.offsetX === b.offsetX && a.offsetY === b.offsetY;
}

/**
 * The cell under a point given in CSS pixels relative to the canvas's top-left corner, or null outside the grid.
 * @param {MazeLayout} layout
 */
export function cellAtPoint(layout, cssX, cssY) {
  const x = Math.floor((cssX * layout.dpr) / layout.cellDevicePx);
  const y = Math.floor((cssY * layout.dpr) / layout.cellDevicePx);
  return x >= 0 && y >= 0 && x < layout.cols && y < layout.rows ? { x, y } : null;
}

/**
 * The cell under a point even when it is outside the grid (pointer capture keeps a drag going past the edge; the
 * stroke clips it).
 * @param {MazeLayout} layout
 */
export function cellAtPointUnclamped(layout, cssX, cssY) {
  return [Math.floor((cssX * layout.dpr) / layout.cellDevicePx), Math.floor((cssY * layout.dpr) / layout.cellDevicePx)];
}

/** A cell's rectangle on the canvas, in device pixels. */
export function cellRect(layout, x, y) {
  const s = layout.cellDevicePx;
  return { x: x * s, y: y * s, size: s };
}
