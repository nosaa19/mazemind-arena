// Nearest free cell (AC-38), used for edit displacement (Reference B step 1) and for a return to an occupied
// spawn (step 5).
//
// "Nearest" is the smallest Manhattan distance; ties go to the lowest y, then the lowest x. The distance ignores
// walls, so an agent can land in a sealed pocket (accepted and documented, AC-32).
import { WALL_CHAR } from './map.js';

/**
 * The nearest non-Wall cell to `from` that is none of `avoid`, or null when there is none.
 * @param {{ width: number, height: number, rows: string[] }} map
 * @param {{ x: number, y: number }} from
 * @param {Array<{ x: number, y: number }>} avoid the cells of the agents this one may not share a cell with
 * @returns {{ x: number, y: number } | null}
 */
export function nearestFreeCell(map, from, avoid) {
  let best = null;
  let bestDistance = Infinity;
  // Row-major scan with a strict "<" keeps the first cell found at each distance: lowest y, then lowest x.
  for (let y = 0; y < map.height; y += 1) {
    const row = map.rows[y];
    for (let x = 0; x < map.width; x += 1) {
      if (row[x] === WALL_CHAR) continue;
      if (avoid.some((p) => p.x === x && p.y === y)) continue;
      const distance = Math.abs(x - from.x) + Math.abs(y - from.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { x, y };
      }
    }
  }
  return best;
}
