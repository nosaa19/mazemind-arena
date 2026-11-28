// Map model (api-contract §D; AC-4, AC-34). A map is `height` row strings of tile characters (TILE_TO_CHAR):
// the same representation in MapData, map file v1, GameState and the serialized state (ADR-007).
//
// Rows are immutable strings. A change replaces the changed row string and the `rows` array (copy-on-write),
// so no function here mutates its arguments. `map` may be a MapData or a GameState's `map`: both carry
// `width`, `height` and `rows`.
import { CHAR_TO_TILE, MAP_MAX_SIZE, MAP_MIN_SIZE, TILE_TO_CHAR } from '../contract/constants.js';

export const WALL_CHAR = TILE_TO_CHAR.WALL;
export const PATH_CHAR = TILE_TO_CHAR.PATH;
export const FOOD_CHAR = TILE_TO_CHAR.FOOD;
export const POWER_CHAR = TILE_TO_CHAR.POWER;

/**
 * @param {unknown} n
 * @returns {boolean} `n` is an integer map dimension within Reference D bounds (5–31)
 */
export function isValidSize(n) {
  return Number.isInteger(n) && n >= MAP_MIN_SIZE && n <= MAP_MAX_SIZE;
}

/**
 * A new map: Wall border, Path interior, no spawns and no food (AC-34). It fails validation until completed.
 * @param {number} width
 * @param {number} height
 * @returns {import('../contract/types.js').MapData}
 */
export function createBlankMap(width, height) {
  if (!isValidSize(width) || !isValidSize(height)) {
    throw new RangeError(`Map size must be integers from ${MAP_MIN_SIZE} to ${MAP_MAX_SIZE}, got ${String(width)}×${String(height)}`);
  }
  const border = WALL_CHAR.repeat(width);
  const inner = WALL_CHAR + PATH_CHAR.repeat(width - 2) + WALL_CHAR;
  const rows = [];
  for (let y = 0; y < height; y += 1) rows.push(y === 0 || y === height - 1 ? border : inner);
  return { name: null, width, height, rows, spawns: { runner: null, virus: null } };
}

/**
 * @param {{ width: number, height: number }} map
 * @param {unknown} x
 * @param {unknown} y
 * @returns {boolean} (x, y) is an integer cell on the grid
 */
export function inBounds(map, x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < map.width && y < map.height;
}

/**
 * The tile character at (x, y), or null off the grid.
 * @param {{ width: number, height: number, rows: string[] }} map
 * @param {number} x
 * @param {number} y
 * @returns {string | null}
 */
export function charAt(map, x, y) {
  return inBounds(map, x, y) ? map.rows[y][x] : null;
}

/**
 * @param {{ width: number, height: number, rows: string[] }} map
 * @param {number} x
 * @param {number} y
 * @returns {boolean} (x, y) is on the grid and is not a Wall
 */
export function isOpen(map, x, y) {
  const c = charAt(map, x, y);
  return c !== null && c !== WALL_CHAR;
}

/**
 * @param {{ width: number, height: number, rows: string[] }} map
 * @param {number} x
 * @param {number} y
 * @returns {import('../contract/types.js').TileName | null} null off the grid
 */
export function getTile(map, x, y) {
  const c = charAt(map, x, y);
  return c === null ? null : charToTile(c);
}

/**
 * @param {string} c
 * @returns {import('../contract/types.js').TileName | null}
 */
export function charToTile(c) {
  return Object.prototype.hasOwnProperty.call(CHAR_TO_TILE, c) ? CHAR_TO_TILE[c] : null;
}

/**
 * Number of FOOD plus POWER cells.
 * @param {{ rows: string[] }} map
 * @returns {number}
 */
export function countFood(map) {
  let n = 0;
  for (const row of map.rows) {
    for (let x = 0; x < row.length; x += 1) {
      const c = row[x];
      if (c === FOOD_CHAR || c === POWER_CHAR) n += 1;
    }
  }
  return n;
}

/**
 * The 4-connected region of cells sharing the tile at (x, y), sorted by y, then x. Empty off the grid.
 * Used by Fill, which the runtime computes at apply time (AC-35).
 * @param {{ width: number, height: number, rows: string[] }} map
 * @param {number} x
 * @param {number} y
 * @returns {Array<[number, number]>}
 */
export function floodFillRegion(map, x, y) {
  const target = charAt(map, x, y);
  if (target === null) return [];
  const { width, height } = map;
  const seen = new Uint8Array(width * height);
  const stack = [y * width + x];
  seen[y * width + x] = 1;
  while (stack.length > 0) {
    const i = stack.pop();
    const cx = i % width;
    const cy = (i - cx) / width;
    for (const [nx, ny] of [[cx, cy - 1], [cx, cy + 1], [cx - 1, cy], [cx + 1, cy]]) {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (seen[j] === 0 && map.rows[ny][nx] === target) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  // Row-major collection yields the contract order (y, then x) without a sort.
  const cells = [];
  for (let i = 0; i < seen.length; i += 1) {
    if (seen[i] === 1) cells.push([i % width, Math.floor(i / width)]);
  }
  return cells;
}

/**
 * A new rows array with (x, y) set to `ch`. Only the changed row string is rebuilt.
 * @param {string[]} rows
 * @param {number} x
 * @param {number} y
 * @param {string} ch one tile character
 * @returns {string[]}
 */
export function withChar(rows, x, y, ch) {
  const next = rows.slice();
  const row = rows[y];
  next[y] = row.slice(0, x) + ch + row.slice(x + 1);
  return next;
}

/**
 * @param {import('../contract/types.js').Point | null | undefined} p
 * @returns {import('../contract/types.js').Point | null}
 */
export function copyPoint(p) {
  return p === null || p === undefined ? null : { x: p.x, y: p.y };
}
