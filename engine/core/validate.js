// Map validation (AC-40). Errors block Start; warnings never do; saving is allowed either way.
//
// Issues come in a fixed order: errors, then warnings, each in the code order of MAP_ISSUE_CODES. When one code
// applies to both roles (spawn_on_wall), the Runner's issue comes first. Reachability is a BFS over non-Wall
// cells from the Runner spawn; agents never block it.
import { isOpen, isValidSize, FOOD_CHAR, POWER_CHAR, WALL_CHAR } from './map.js';

/**
 * @param {string} code
 * @param {'error' | 'warning'} severity
 * @param {'runner' | 'virus' | null} role
 * @param {number | null} count
 * @param {Array<[number, number]> | null} cells
 * @returns {import('../contract/types.js').MapIssue}
 */
function issue(code, severity, role, count, cells) {
  return { code, severity, role, count, cells };
}

/** A spawn value as a point with integer coordinates, or null when missing or malformed. */
function spawnPoint(spawns, role) {
  const p = spawns !== null && typeof spawns === 'object' ? spawns[role] : null;
  return p !== null && typeof p === 'object' && Number.isInteger(p.x) && Number.isInteger(p.y) ? p : null;
}

function hasConsistentRows(map) {
  if (!Number.isInteger(map.width) || !Number.isInteger(map.height) || map.width < 1 || map.height < 1) return false;
  if (!Array.isArray(map.rows) || map.rows.length !== map.height) return false;
  return map.rows.every((row) => typeof row === 'string' && row.length === map.width);
}

/** Reachability mask from (sx, sy) over non-Wall cells, 4-connected. */
function reachableFrom(map, sx, sy) {
  const { width, height, rows } = map;
  const seen = new Uint8Array(width * height);
  const queue = [sy * width + sx];
  seen[queue[0]] = 1;
  for (let head = 0; head < queue.length; head += 1) {
    const i = queue[head];
    const x = i % width;
    const y = (i - x) / width;
    for (const [nx, ny] of [[x, y - 1], [x, y + 1], [x - 1, y], [x + 1, y]]) {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (seen[j] === 0 && rows[ny][nx] !== WALL_CHAR) {
        seen[j] = 1;
        queue.push(j);
      }
    }
  }
  return seen;
}

/**
 * @param {import('../contract/types.js').MapData} map
 * @returns {{ errors: import('../contract/types.js').MapIssue[], warnings: import('../contract/types.js').MapIssue[] }}
 */
export function validateMap(map) {
  const errors = [];
  const warnings = [];

  if (!isValidSize(map.width) || !isValidSize(map.height)) {
    errors.push(issue('size_out_of_bounds', 'error', null, null, null));
  }
  // The remaining rules need a grid that matches its own width and height. MapData built by the engine always
  // does; a malformed object only gets the size error (or nothing more).
  if (!hasConsistentRows(map)) return { errors, warnings };

  const runner = spawnPoint(map.spawns, 'runner');
  const virus = spawnPoint(map.spawns, 'virus');
  if (runner === null) errors.push(issue('runner_spawn_missing', 'error', 'runner', null, null));
  if (virus === null) errors.push(issue('virus_spawn_missing', 'error', 'virus', null, null));

  const runnerOpen = runner !== null && isOpen(map, runner.x, runner.y);
  const virusOpen = virus !== null && isOpen(map, virus.x, virus.y);
  if (runner !== null && !runnerOpen) errors.push(issue('spawn_on_wall', 'error', 'runner', null, [[runner.x, runner.y]]));
  if (virus !== null && !virusOpen) errors.push(issue('spawn_on_wall', 'error', 'virus', null, [[virus.x, virus.y]]));
  if (runner !== null && virus !== null && runner.x === virus.x && runner.y === virus.y) {
    errors.push(issue('spawns_same_cell', 'error', null, null, [[runner.x, runner.y]]));
  }

  const foodCells = [];
  for (let y = 0; y < map.height; y += 1) {
    const row = map.rows[y];
    for (let x = 0; x < map.width; x += 1) {
      if (row[x] === FOOD_CHAR || row[x] === POWER_CHAR) foodCells.push([x, y]);
    }
  }
  if (foodCells.length === 0) errors.push(issue('no_food', 'error', null, 0, null));

  // Reachability needs an open Runner spawn; without one, the spawn errors above already explain the problem.
  if (runnerOpen) {
    const reach = reachableFrom(map, runner.x, runner.y);
    const unreachable = foodCells.filter(([x, y]) => reach[y * map.width + x] === 0);
    if (foodCells.length > 0 && unreachable.length === foodCells.length) {
      errors.push(issue('no_reachable_food', 'error', 'runner', unreachable.length, unreachable));
    } else if (unreachable.length > 0) {
      warnings.push(issue('unreachable_food', 'warning', 'runner', unreachable.length, unreachable));
    }
    const sameCell = virus !== null && runner.x === virus.x && runner.y === virus.y;
    if (virusOpen && !sameCell && reach[virus.y * map.width + virus.x] === 0) {
      warnings.push(issue('runner_unreachable_from_virus', 'warning', null, null,
        [[runner.x, runner.y], [virus.x, virus.y]]));
    }
  }
  return { errors, warnings };
}
