// FE-3: strokes — Bresenham interpolation, de-duplication, and tool/mode → MapEdit (AC-35).
import { describe, expect, it } from 'vitest';
import { createPointerState, selectMode, selectTool } from '../../ui/model/pointer-mode.js';
import { allowsDrag, beginStroke, bresenhamLine, clickEdit, extendStroke, strokeEdit, strokePreviewCells } from '../../ui/model/stroke.js';
import { createTestSession } from '../support/fake-time.js';

const BOUNDS = { width: 31, height: 31 };
const edit = (tool, mode = 'draw') => selectMode(selectTool(createPointerState(), tool, 'ready'), mode, 'ready');
const place = (tool) => selectTool(createPointerState(), tool, 'ready');

/** Consecutive cells touch (8-connected), so a painted wall has no hole an agent could walk through. */
function expectNoGaps(cells) {
  for (let i = 1; i < cells.length; i += 1) {
    const dx = Math.abs(cells[i][0] - cells[i - 1][0]);
    const dy = Math.abs(cells[i][1] - cells[i - 1][1]);
    expect(Math.max(dx, dy), `gap between ${cells[i - 1]} and ${cells[i]}`).toBe(1);
  }
}

describe('bresenhamLine', () => {
  it('includes both ends and walks one cell at a time in every direction', () => {
    expect(bresenhamLine(2, 2, 2, 2)).toEqual([[2, 2]]);
    expect(bresenhamLine(0, 0, 3, 0)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
    expect(bresenhamLine(3, 3, 0, 0)).toEqual([[3, 3], [2, 2], [1, 1], [0, 0]]);
    for (const [x1, y1] of [[30, 7], [-5, 12], [4, -20], [-13, -13], [0, 25]]) {
      const line = bresenhamLine(0, 0, x1, y1);
      expect(line[0]).toEqual([0, 0]);
      expect(line[line.length - 1]).toEqual([x1, y1]);
      expect(line).toHaveLength(Math.max(Math.abs(x1), Math.abs(y1)) + 1);
      expectNoGaps(line);
    }
  });
});

describe('a fast drag', () => {
  it('leaves no gap between two far-apart pointer samples on a diagonal', () => {
    let stroke = beginStroke(edit('WALL'), [1, 1], BOUNDS);
    stroke = extendStroke(stroke, [27, 19]); // one sample after a very fast diagonal move
    stroke = extendStroke(stroke, [3, 29]);
    expect(stroke.cells[0]).toEqual([1, 1]);
    expect(stroke.cells).toContainEqual([27, 19]);
    expect(stroke.cells[stroke.cells.length - 1]).toEqual([3, 29]);
    expectNoGaps(stroke.cells);
  });

  it('removes duplicate cells and keeps the first-visited order', () => {
    let stroke = beginStroke(edit('FOOD'), [2, 2], BOUNDS);
    for (const cell of [[5, 2], [2, 2], [5, 2], [5, 4]]) stroke = extendStroke(stroke, cell);
    expect(stroke.cells).toEqual([[2, 2], [3, 2], [4, 2], [5, 2], [5, 3], [5, 4]]);
    expect(strokeEdit(stroke).cells).toEqual([[2, 2], [3, 2], [4, 2], [5, 2], [5, 3], [5, 4]]);
  });

  it('a sample in the same cell changes nothing (the same stroke comes back)', () => {
    const stroke = beginStroke(edit('WALL'), [4, 4], BOUNDS);
    expect(extendStroke(stroke, [4, 4])).toBe(stroke);
  });

  it('clips cells outside the map but keeps interpolating through them (pointer capture)', () => {
    let stroke = beginStroke(edit('WALL'), [2, 0], { width: 5, height: 5 });
    stroke = extendStroke(stroke, [2, -3]);
    stroke = extendStroke(stroke, [4, 0]);
    expect(stroke.cells.every(([x, y]) => x >= 0 && y >= 0 && x < 5 && y < 5)).toBe(true);
    expect(stroke.cells).toEqual([[2, 0], [4, 0]]);
    const outside = beginStroke(edit('WALL'), [-1, -1], { width: 5, height: 5 });
    expect(outside.cells).toEqual([]);
    expect(strokeEdit(outside)).toBeNull();
  });

  it('is immutable', () => {
    const stroke = beginStroke(edit('WALL'), [1, 1], BOUNDS);
    const longer = extendStroke(stroke, [3, 1]);
    expect(stroke.cells).toEqual([[1, 1]]);
    expect(longer.cells).toHaveLength(3);
    expect(Object.isFrozen(longer) && Object.isFrozen(longer.cells)).toBe(true);
    expect(strokePreviewCells(longer)).toBe(longer.cells);
    expect(strokePreviewCells(null)).toEqual([]);
  });
});

describe('tool and mode → MapEdit (api-contract §E.4)', () => {
  it('Draw paints the tool tile as one stroke', () => {
    for (const tile of ['WALL', 'PATH', 'FOOD', 'POWER']) {
      const stroke = extendStroke(beginStroke(edit(tile), [1, 1], BOUNDS), [2, 1]);
      expect(strokeEdit(stroke)).toEqual({ kind: 'stroke', tile, cells: [[1, 1], [2, 1]] });
    }
  });

  it('Erase is a PATH stroke whatever the tile tool', () => {
    for (const tile of ['WALL', 'FOOD', 'POWER']) {
      const stroke = extendStroke(beginStroke(edit(tile, 'erase'), [1, 1], BOUNDS), [1, 3]);
      expect(strokeEdit(stroke)).toEqual({ kind: 'stroke', tile: 'PATH', cells: [[1, 1], [1, 2], [1, 3]] });
    }
  });

  it('Fill is a single-click fill edit; dragging adds nothing', () => {
    let stroke = beginStroke(edit('FOOD', 'fill'), [6, 7], BOUNDS);
    expect(stroke.drag).toBe(false);
    expect(extendStroke(stroke, [10, 10])).toBe(stroke);
    stroke = extendStroke(stroke, [10, 10]);
    expect(strokeEdit(stroke)).toEqual({ kind: 'fill', tile: 'FOOD', x: 6, y: 7 });
  });

  it('placement tools take a single click: never a drag and never a fill', () => {
    for (const [tool, role] of [['RUNNER_SPAWN', 'runner'], ['VIRUS_SPAWN', 'virus']]) {
      for (const mode of ['draw', 'erase', 'fill']) {
        const pointer = { ...place(tool), mode };
        expect(allowsDrag(tool, mode)).toBe(false);
        const stroke = beginStroke(pointer, [3, 4], BOUNDS);
        expect(extendStroke(stroke, [9, 9])).toBe(stroke);
        expect(strokeEdit(stroke)).toEqual({ kind: 'spawn', role, x: 3, y: 4 });
      }
    }
  });

  it('only Draw and Erase with a tile tool drag', () => {
    expect(allowsDrag('WALL', 'draw')).toBe(true);
    expect(allowsDrag('PATH', 'erase')).toBe(true);
    expect(allowsDrag('WALL', 'fill')).toBe(false);
    expect(allowsDrag('NOPE', 'draw')).toBe(false);
  });

  it('a single click (or Enter at the grid cursor) is a one-cell edit', () => {
    expect(clickEdit(edit('POWER'), [5, 5], BOUNDS)).toEqual({ kind: 'stroke', tile: 'POWER', cells: [[5, 5]] });
    expect(clickEdit(place('VIRUS_SPAWN'), [2, 9], BOUNDS)).toEqual({ kind: 'spawn', role: 'virus', x: 2, y: 9 });
  });

  it('does nothing outside Edit', () => {
    expect(beginStroke(createPointerState(), [1, 1], BOUNDS)).toBeNull();
    expect(clickEdit(createPointerState(), [1, 1], BOUNDS)).toBeNull();
    expect(extendStroke(null, [1, 1])).toBeNull();
  });
});

describe('with a real session (decision E-6: the UI never sends an invalid_argument edit)', () => {
  it('accepts every kind of edit a stroke produces', () => {
    const t = createTestSession();
    const bounds = { width: t.view().workingMap.map.width, height: t.view().workingMap.map.height };
    let stroke = beginStroke(edit('WALL'), [2, 2], bounds);
    stroke = extendStroke(stroke, [6, 5]);
    stroke = extendStroke(stroke, [-4, 30]); // dragged off the map: clipped
    const edits = [
      strokeEdit(stroke),
      clickEdit(edit('FOOD', 'erase'), [3, 3], bounds),
      clickEdit(edit('POWER', 'fill'), [1, 1], bounds),
      clickEdit(place('VIRUS_SPAWN'), [1, 3], bounds),
    ];
    for (const e of edits) {
      const result = t.session.edit(e);
      expect(result, JSON.stringify(e)).toMatchObject({ ok: true, seq: null, mode: 'session' });
    }
    expect(t.eventsOf('gm', 'edit')).toHaveLength(3);
    expect(t.eventsOf('gm', 'spawn_move')).toHaveLength(1);
  });
});
