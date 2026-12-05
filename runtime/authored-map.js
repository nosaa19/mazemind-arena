// The authored map (data-model §3.2; AC-41, AC-42; FQ4): the Start snapshot plus the GM's applied edits, with eaten
// food restored. Only applied setCells after-tiles and applied spawn moves change it; food collection never does.
// It is what Save, Save as and Export store after a Start, and what `view.workingMap.map` shows during a game.
import { TILE_TO_CHAR } from '../engine/contract/constants.js';

/**
 * A deep, frozen copy of a MapData.
 * @param {import('../engine/contract/types.js').MapData} map
 * @returns {import('../engine/contract/types.js').MapData}
 */
export function freezeMapCopy(map) {
  const point = (p) => (p === null || p === undefined ? null : Object.freeze({ x: p.x, y: p.y }));
  return Object.freeze({
    name: typeof map.name === 'string' ? map.name : null,
    width: map.width,
    height: map.height,
    rows: Object.freeze(map.rows.slice()),
    spawns: Object.freeze({ runner: point(map.spawns.runner), virus: point(map.spawns.virus) }),
  });
}

/**
 * A deep, mutable copy of a MapData (what getAuthoredMap returns to callers).
 * @param {import('../engine/contract/types.js').MapData} map
 * @returns {import('../engine/contract/types.js').MapData}
 */
export function copyMap(map) {
  const point = (p) => (p === null || p === undefined ? null : { x: p.x, y: p.y });
  return {
    name: typeof map.name === 'string' ? map.name : null,
    width: map.width,
    height: map.height,
    rows: map.rows.slice(),
    spawns: { runner: point(map.spawns.runner), virus: point(map.spawns.virus) },
  };
}

/**
 * @param {import('../engine/contract/types.js').MapData} snapshot the Start snapshot (not mutated)
 */
export function createAuthoredMap(snapshot) {
  let current = freezeMapCopy(snapshot);
  let version = 0;

  function replace(rows, spawns) {
    current = freezeMapCopy({ name: current.name, width: current.width, height: current.height, rows, spawns });
    version += 1;
  }

  return {
    /**
     * Applies the after-tiles of an applied setCells outcome.
     * @param {Array<[number, number, string, string]>} appliedCells [x, y, beforeTile, afterTile]
     */
    applyCells(appliedCells) {
      if (appliedCells.length === 0) return;
      const rows = current.rows.slice();
      for (const [x, y, , after] of appliedCells) {
        const row = rows[y];
        rows[y] = row.slice(0, x) + TILE_TO_CHAR[after] + row.slice(x + 1);
      }
      replace(rows, current.spawns);
    },
    /**
     * Moves a spawn (an applied setSpawn).
     * @param {'runner' | 'virus'} role
     * @param {number} x
     * @param {number} y
     */
    applySpawn(role, x, y) {
      const spawns = { runner: current.spawns.runner, virus: current.spawns.virus };
      spawns[role] = { x, y };
      replace(current.rows, spawns);
    },
    /** @returns {import('../engine/contract/types.js').MapData} the current authored map (frozen; replaced on change) */
    get() {
      return current;
    },
    get version() {
      return version;
    },
  };
}
