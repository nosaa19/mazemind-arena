// FE-7: maze layout — a 31×31 map fits the centre panel with whole device pixels per cell (AC-45, AC-48; risk R7).
import { describe, expect, it } from 'vitest';
import { MAP_MAX_SIZE, MAP_MIN_SIZE } from '../../engine/contract/constants.js';
import {
  cellAtPoint, cellAtPointUnclamped, cellRect, computeMazeLayout, LAYOUT, mazeAreaForViewport, MIN_COMFORTABLE_CELL_PX, sameLayout,
} from '../../ui/model/layout.js';

const VIEWPORTS = [[1280, 720], [1280, 600]];
const DPRS = [1, 1.25, 2];

describe('the 31×31 target (AC-48)', () => {
  for (const [vw, vh] of VIEWPORTS) {
    for (const dpr of DPRS) {
      it(`${vw}×${vh} at DPR ${dpr}`, () => {
        const area = mazeAreaForViewport({ viewportWidth: vw, viewportHeight: vh });
        const layout = computeMazeLayout({ ...area, dpr, cols: MAP_MAX_SIZE, rows: MAP_MAX_SIZE });
        // R7 early warning: the cell size at the tightest supported layouts.
        console.info(`[R7] ${vw}×${vh} DPR ${dpr}: area ${area.width}×${area.height} CSS px → ${layout.cellDevicePx} device px per cell (${layout.cellCssPx.toFixed(2)} CSS px)`);
        expect(Number.isInteger(layout.cellDevicePx)).toBe(true);
        expect(layout.fits).toBe(true);
        expect(layout.cssWidth).toBeLessThanOrEqual(area.width);
        expect(layout.cssHeight).toBeLessThanOrEqual(area.height);
        expect(layout.canvasWidth).toBe(31 * layout.cellDevicePx);
        expect(Number.isInteger(layout.canvasWidth) && Number.isInteger(layout.canvasHeight)).toBe(true);
        // The canvas is placed on a whole device pixel.
        expect(Number.isInteger(Math.round(layout.offsetX * dpr * 1e9) / 1e9)).toBe(true);
        expect(layout.cellDevicePx).toBeGreaterThanOrEqual(MIN_COMFORTABLE_CELL_PX);
      });
    }
  }

  it('a collapsed Event Log gives the maze more room', () => {
    const open = mazeAreaForViewport({ viewportWidth: 1280, viewportHeight: 600 });
    const collapsed = mazeAreaForViewport({ viewportWidth: 1280, viewportHeight: 600, eventLogCollapsed: true });
    expect(collapsed.height - open.height).toBe(LAYOUT.eventLogHeight - LAYOUT.eventLogCollapsedHeight);
    expect(collapsed.width).toBe(open.width);
  });
});

describe('computeMazeLayout', () => {
  it('uses the largest whole-device-pixel cell that fits, for every map size', () => {
    for (let cols = MAP_MIN_SIZE; cols <= MAP_MAX_SIZE; cols += 1) {
      for (const rows of [MAP_MIN_SIZE, 21, MAP_MAX_SIZE]) {
        for (const dpr of DPRS) {
          const layout = computeMazeLayout({ width: 652, height: 354, dpr, cols, rows });
          expect(layout.fits).toBe(true);
          const w = Math.floor(652 * dpr);
          const h = Math.floor(354 * dpr);
          expect(layout.cellDevicePx * cols).toBeLessThanOrEqual(w);
          expect(layout.cellDevicePx * rows).toBeLessThanOrEqual(h);
          expect((layout.cellDevicePx + 1) * cols > w || (layout.cellDevicePx + 1) * rows > h).toBe(true);
        }
      }
    }
  });

  it('recomputes when the device pixel ratio changes (zoom)', () => {
    const a = computeMazeLayout({ width: 652, height: 354, dpr: 1, cols: 31, rows: 31 });
    const b = computeMazeLayout({ width: 652, height: 354, dpr: 1.25, cols: 31, rows: 31 });
    expect(a.cellDevicePx).toBe(11);
    expect(b.cellDevicePx).toBe(14);
    expect(b.cellCssPx).toBeCloseTo(11.2, 5);
    expect(sameLayout(a, b)).toBe(false);
    expect(sameLayout(a, computeMazeLayout({ width: 652, height: 354, dpr: 1, cols: 31, rows: 31 }))).toBe(true);
    expect(sameLayout(a, null)).toBe(false);
  });

  it('centres the canvas and treats a bad DPR as 1', () => {
    const layout = computeMazeLayout({ width: 300, height: 100, dpr: 0, cols: 10, rows: 10 });
    expect(layout).toMatchObject({ dpr: 1, cellDevicePx: 10, offsetX: 100, offsetY: 0 });
  });

  it('never goes below 1 px per cell, and says when it does not fit', () => {
    const tiny = computeMazeLayout({ width: 10, height: 10, dpr: 1, cols: 31, rows: 31 });
    expect(tiny.cellDevicePx).toBe(1);
    expect(tiny.fits).toBe(false);
  });
});

describe('pointer mapping', () => {
  const layout = computeMazeLayout({ width: 310, height: 310, dpr: 2, cols: 31, rows: 31 }); // 20 device px, 10 CSS px

  it('maps CSS points to cells and back', () => {
    expect(layout.cellDevicePx).toBe(20);
    expect(cellAtPoint(layout, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(cellAtPoint(layout, 9.99, 10)).toEqual({ x: 0, y: 1 });
    expect(cellAtPoint(layout, 309.9, 309.9)).toEqual({ x: 30, y: 30 });
    expect(cellAtPoint(layout, 310, 5)).toBeNull();
    expect(cellAtPoint(layout, -0.1, 5)).toBeNull();
    expect(cellAtPointUnclamped(layout, -0.1, 400)).toEqual([-1, 40]);
    expect(cellRect(layout, 3, 4)).toEqual({ x: 60, y: 80, size: 20 });
  });
});
