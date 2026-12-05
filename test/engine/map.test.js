// Map model (api-contract §D; AC-4, AC-34).
import { describe, expect, it } from 'vitest';
import {
  ACTION_DELTAS, createBlankMap, countFood, floodFillRegion, getTile, MAP_MAX_SIZE, MAP_MIN_SIZE, validateMap,
} from '../../engine/index.js';
import { deepFreeze } from '../support/configs.js';
import { mapFrom } from '../support/engine-game.js';

describe('createBlankMap (AC-34)', () => {
  it('has a Wall border, a Path interior, no spawns, no name and no food', () => {
    const map = createBlankMap(7, 5);
    expect(map).toEqual({
      name: null,
      width: 7,
      height: 5,
      rows: ['#######', '#_____#', '#_____#', '#_____#', '#######'],
      spawns: { runner: null, virus: null },
    });
    expect(countFood(map)).toBe(0);
  });

  it('fails validation until completed', () => {
    const codes = validateMap(createBlankMap(9, 9)).errors.map((e) => e.code);
    expect(codes).toEqual(['runner_spawn_missing', 'virus_spawn_missing', 'no_food']);
  });

  it.each([
    [MAP_MIN_SIZE, MAP_MIN_SIZE],
    [MAP_MAX_SIZE, MAP_MAX_SIZE],
    [MAP_MIN_SIZE, MAP_MAX_SIZE],
    [21, 13],
  ])('accepts %i×%i (bounds 5–31)', (width, height) => {
    const map = createBlankMap(width, height);
    expect(map.width).toBe(width);
    expect(map.height).toBe(height);
    expect(map.rows).toHaveLength(height);
    for (const row of map.rows) expect(row).toHaveLength(width);
  });

  it.each([
    [MAP_MIN_SIZE - 1, 10],
    [10, MAP_MIN_SIZE - 1],
    [MAP_MAX_SIZE + 1, 10],
    [10, MAP_MAX_SIZE + 1],
    [7.5, 7],
    [7, Number.NaN],
    ['7', 7],
    [0, 0],
  ])('throws RangeError for %s×%s', (width, height) => {
    expect(() => createBlankMap(width, height)).toThrow(RangeError);
  });

  it('returns a new map each call (no shared rows array)', () => {
    const a = createBlankMap(5, 5);
    const b = createBlankMap(5, 5);
    expect(a).toEqual(b);
    expect(a.rows).not.toBe(b.rows);
    expect(a.spawns).not.toBe(b.spawns);
  });
});

describe('coordinates and tiles (AC-4)', () => {
  const map = deepFreeze(mapFrom(['#####', '#.o_#', '#_#.#', '#..o#', '#####'], [1, 1], [3, 3]));

  it('reads map[y][x] with x as the column and y as the row, origin top-left', () => {
    expect(getTile(map, 0, 0)).toBe('WALL');
    expect(getTile(map, 1, 1)).toBe('FOOD');
    expect(getTile(map, 2, 1)).toBe('POWER');
    expect(getTile(map, 3, 1)).toBe('PATH');
    expect(getTile(map, 1, 2)).toBe('PATH');
    expect(getTile(map, 2, 2)).toBe('WALL');
    expect(getTile(map, 3, 3)).toBe('POWER');
  });

  it('returns null off the grid, for non-integer coordinates, and never wraps', () => {
    for (const [x, y] of [[-1, 0], [0, -1], [5, 0], [0, 5], [5, 5], [1.5, 1], [1, Number.NaN]]) {
      expect(getTile(map, x, y)).toBeNull();
    }
  });

  it('works on a GameState map (width, height, rows) as well as MapData', () => {
    expect(getTile({ width: 5, height: 5, rows: map.rows }, 2, 1)).toBe('POWER');
  });

  it('uses UP = y−1, DOWN = y+1, LEFT = x−1, RIGHT = x+1, STAY = no change', () => {
    expect(ACTION_DELTAS).toEqual({ UP: [0, -1], DOWN: [0, 1], LEFT: [-1, 0], RIGHT: [1, 0], STAY: [0, 0] });
    const step = (action, from) => [from[0] + ACTION_DELTAS[action][0], from[1] + ACTION_DELTAS[action][1]];
    expect(getTile(map, ...step('RIGHT', [1, 1]))).toBe('POWER');
    expect(getTile(map, ...step('DOWN', [1, 1]))).toBe('PATH');
    expect(getTile(map, ...step('UP', [1, 1]))).toBe('WALL');
    expect(getTile(map, ...step('LEFT', [1, 1]))).toBe('WALL');
  });

  it('counts FOOD plus POWER cells', () => {
    expect(countFood(map)).toBe(6);
    expect(countFood({ rows: ['#####'] })).toBe(0);
  });

  it('exposes no API that changes width or height: every map function returns the same size', () => {
    const region = floodFillRegion(map, 1, 1);
    expect(region.every(([x, y]) => x >= 0 && x < map.width && y >= 0 && y < map.height)).toBe(true);
    expect(map.width).toBe(5);
    expect(map.height).toBe(5);
  });
});

describe('floodFillRegion', () => {
  // FOOD regions: A = (1,1) (2,1) (1,2) (1,3) (2,3); B = (3,2) alone (only diagonal neighbours);
  // C = (4,1) (5,1) (5,2); D = (4,3) alone. (5,3) is PATH. Walls (2,2) and (4,2) are not joined to the border.
  const map = deepFreeze(mapFrom([
    '#######',
    '#..#..#',
    '#.#.#.#',
    '#..#._#',
    '#######',
  ], [1, 1], [5, 3]));

  it('returns the 4-connected region of the same tile, sorted by y then x', () => {
    expect(floodFillRegion(map, 2, 3)).toEqual([[1, 1], [2, 1], [1, 2], [1, 3], [2, 3]]);
    expect(floodFillRegion(map, 5, 2)).toEqual([[4, 1], [5, 1], [5, 2]]);
  });

  it('is 4-connected: diagonal neighbours are not included', () => {
    expect(floodFillRegion(map, 3, 2)).toEqual([[3, 2]]);
    expect(floodFillRegion(map, 4, 3)).toEqual([[4, 3]]);
  });

  it('fills single-cell regions and the wall region', () => {
    expect(floodFillRegion(map, 5, 3)).toEqual([[5, 3]]);
    const walls = floodFillRegion(map, 0, 0);
    expect(walls).toContainEqual([3, 1]);
    expect(walls).toContainEqual([3, 3]);
    expect(walls).toContainEqual([6, 4]);
    expect(walls).not.toContainEqual([2, 2]);
    expect(walls).not.toContainEqual([4, 2]);
    expect(floodFillRegion(map, 2, 2)).toEqual([[2, 2]]);
  });

  it('is empty off the grid', () => {
    expect(floodFillRegion(map, -1, 0)).toEqual([]);
    expect(floodFillRegion(map, 7, 0)).toEqual([]);
    expect(floodFillRegion(map, 0, 5)).toEqual([]);
  });
});
