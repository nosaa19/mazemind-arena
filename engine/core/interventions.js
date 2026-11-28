// GM intervention primitives (Reference B step 1; api-contract §D "Primitive semantics"; AC-36 to AC-39,
// AC-50 to AC-52). The runtime turns GM commands into these primitives at apply time (fill and undo become
// setCells); the engine validates each one against the state at that moment.
//
// Expected rejections are outcomes, never exceptions. A malformed primitive (unknown type, role or tile, or a
// non-integer coordinate) is a programming error and throws TypeError: the runtime validates input first.
// A rejected primitive returns the input state object unchanged.
import { ROLES, TILES, TILE_TO_CHAR } from '../contract/constants.js';
import { nearestFreeCell } from './displacement.js';
import { charAt, charToTile, copyPoint, inBounds, isOpen, WALL_CHAR, withChar } from './map.js';
import { agentOf } from './observation.js';
import { cloneState, otherRole } from './state.js';

/**
 * Applies one primitive at boundary `state.tick`. Engine events carry `phase: "boundary"` and an
 * `indexInTick` that starts at 0 in each call.
 *
 * @param {import('../contract/types.js').GameState} state
 * @param {import('../contract/types.js').EnginePrimitive} prim
 * @param {import('../contract/types.js').GameConfig} [_config] unused by the v1 primitives; kept for the §D signature
 * @returns {{ state: import('../contract/types.js').GameState,
 *             outcome: import('../contract/types.js').InterventionOutcome,
 *             events: import('../contract/types.js').EngineEvent[] }}
 */
export function applyIntervention(state, prim, _config) {
  assertPrimitiveObject(prim);
  switch (prim.type) {
    case 'setCells': return applySetCells(state, prim);
    case 'setSpawn': return applySetSpawn(state, prim);
    case 'teleport': return applyTeleport(state, prim);
    case 'freeze': return applyFlag(state, prim, 'frozen');
    case 'manual': return applyFlag(state, prim, 'manual');
    default: throw new TypeError(`Unknown intervention primitive type: ${String(prim.type)}`);
  }
}

/**
 * Session edits on a MapData in Ready (no agents, so no displacement), under the same rules as in a game:
 * off-grid cells are `out_of_bounds`, Wall onto a spawn cell is `spawn_cell`, and a spawn move is rejected
 * onto a Wall (`wall`), off the grid or onto the other spawn (`other_spawn`).
 *
 * @param {import('../contract/types.js').MapData} map
 * @param {import('../contract/types.js').SetCellsPrimitive | import('../contract/types.js').SetSpawnPrimitive} prim
 * @returns {{ map: import('../contract/types.js').MapData, outcome: import('../contract/types.js').InterventionOutcome }}
 */
export function editMap(map, prim) {
  assertPrimitiveObject(prim);
  if (prim.type === 'setCells') {
    const spawnCells = [map.spawns.runner, map.spawns.virus].filter((p) => p !== null && p !== undefined);
    const painted = paintCells(map, prim.cells, spawnCells);
    if (painted.appliedCells.length === 0) return { map, outcome: rejected('all_cells_rejected', painted.rejectedCells) };
    return { map: mapWith(map, painted.rows, map.spawns), outcome: applied(painted.appliedCells, painted.rejectedCells) };
  }
  if (prim.type === 'setSpawn') {
    const { role, x, y } = prim;
    assertRole(role);
    assertCoordinates(x, y);
    const other = map.spawns[otherRole(role)];
    const reason = spawnRejection(map, x, y, other === null || other === undefined ? null : other);
    if (reason !== null) return { map, outcome: rejected(reason, []) };
    const spawns = { runner: map.spawns.runner, virus: map.spawns.virus };
    spawns[role] = { x, y };
    return { map: mapWith(map, map.rows, spawns), outcome: applied([], []) };
  }
  throw new TypeError(`editMap accepts setCells and setSpawn only, got ${String(prim.type)}`);
}

// ---------------------------------------------------------------------------
// Primitives on GameState
// ---------------------------------------------------------------------------

function applySetCells(state, prim) {
  const spawnCells = [
    { x: state.runner.spawnX, y: state.runner.spawnY },
    { x: state.virus.spawnX, y: state.virus.spawnY },
  ];
  const painted = paintCells(state.map, prim.cells, spawnCells);
  let appliedCells = painted.appliedCells;
  const rejectedCells = painted.rejectedCells;
  if (appliedCells.length === 0) return unchanged(state, rejected('all_cells_rejected', rejectedCells));

  const next = cloneState(state);
  next.map.rows = painted.rows;
  const events = boundaryEvents(state.tick);

  // One displacement pass: the Runner first, then the Virus, each avoiding the other's cell after its move.
  for (const role of ROLES) {
    const self = next[role];
    if (charAt(next.map, self.x, self.y) !== WALL_CHAR) continue;
    const other = next[otherRole(role)];
    const to = nearestFreeCell(next.map, self, other);
    if (to === null) {
      // No free cell anywhere: revert only this agent's own cell to its tile before the primitive.
      next.map.rows = withChar(next.map.rows, self.x, self.y, state.map.rows[self.y][self.x]);
      appliedCells = appliedCells.filter(([x, y]) => x !== self.x || y !== self.y);
      rejectedCells.push([self.x, self.y, 'no_free_cell']);
      continue;
    }
    events.push('displaced', role, { from: { x: self.x, y: self.y }, to: { x: to.x, y: to.y }, cause: 'edit' });
    self.x = to.x;
    self.y = to.y;
  }

  if (appliedCells.length === 0) return unchanged(state, rejected('all_cells_rejected', rejectedCells));
  return { state: next, outcome: applied(appliedCells, rejectedCells), events: events.list };
}

function applySetSpawn(state, prim) {
  const { role, x, y } = prim;
  assertRole(role);
  assertCoordinates(x, y);
  const other = agentOf(state, otherRole(role));
  const reason = spawnRejection(state.map, x, y, { x: other.spawnX, y: other.spawnY });
  if (reason !== null) return unchanged(state, rejected(reason, []));
  // Moves the spawn only; the agent stays where it is until its next return to spawn (AC-39).
  const next = cloneState(state);
  next[role].spawnX = x;
  next[role].spawnY = y;
  return { state: next, outcome: applied([], []), events: [] };
}

function applyTeleport(state, prim) {
  const { role, x, y } = prim;
  assertRole(role);
  assertCoordinates(x, y);
  const self = agentOf(state, role);
  const other = agentOf(state, otherRole(role));
  let reason = null;
  if (!inBounds(state.map, x, y)) reason = 'out_of_bounds';
  else if (!isOpen(state.map, x, y)) reason = 'wall';
  else if (other.x === x && other.y === y) reason = 'occupied';
  if (reason !== null) return unchanged(state, rejected(reason, []));
  // A teleport never collects food (AC-50); the Runner collects only by ending a tick on the cell.
  const next = cloneState(state);
  next[role].x = x;
  next[role].y = y;
  const events = boundaryEvents(state.tick);
  events.push('teleported', role, { from: { x: self.x, y: self.y }, to: { x, y } });
  return { state: next, outcome: applied([], []), events: events.list };
}

function applyFlag(state, prim, flag) {
  const { role, on } = prim;
  assertRole(role);
  if (typeof on !== 'boolean') throw new TypeError(`${prim.type}.on must be a boolean`);
  const next = cloneState(state);
  next[role][flag] = on;
  if (flag === 'frozen') return { state: next, outcome: applied([], []), events: [] };
  // Only one agent is under manual control at a time: turning it on for one turns it off for the other.
  const other = next[otherRole(role)];
  const otherTurnedOff = on && other.manual;
  if (on) other.manual = false;
  const events = boundaryEvents(state.tick);
  events.push('manual', role, { on, otherTurnedOff });
  return { state: next, outcome: applied([], []), events: events.list };
}

// ---------------------------------------------------------------------------
// Shared rules
// ---------------------------------------------------------------------------

/** Paints cells in order; Wall onto a spawn cell is rejected per cell (AC-36). No displacement here. */
function paintCells(grid, cells, spawnCells) {
  if (!Array.isArray(cells)) throw new TypeError('setCells.cells must be an array of [x, y, TileName]');
  let rows = grid.rows;
  const appliedCells = [];
  const rejectedCells = [];
  for (const entry of cells) {
    if (!Array.isArray(entry)) throw new TypeError('Each setCells cell must be [x, y, TileName]');
    const [x, y, tile] = entry;
    assertCoordinates(x, y);
    if (!TILES.includes(tile)) throw new TypeError(`Unknown tile: ${String(tile)}`);
    if (!inBounds(grid, x, y)) {
      rejectedCells.push([x, y, 'out_of_bounds']);
    } else if (tile === 'WALL' && spawnCells.some((s) => s.x === x && s.y === y)) {
      rejectedCells.push([x, y, 'spawn_cell']);
    } else {
      const before = charToTile(rows[y][x]);
      rows = withChar(rows, x, y, TILE_TO_CHAR[tile]);
      appliedCells.push([x, y, before, tile]);
    }
  }
  return { rows, appliedCells, rejectedCells };
}

function spawnRejection(grid, x, y, otherSpawn) {
  if (!inBounds(grid, x, y)) return 'out_of_bounds';
  if (!isOpen(grid, x, y)) return 'wall';
  if (otherSpawn !== null && otherSpawn.x === x && otherSpawn.y === y) return 'other_spawn';
  return null;
}

function mapWith(map, rows, spawns) {
  return {
    name: map.name,
    width: map.width,
    height: map.height,
    rows: rows === map.rows ? map.rows.slice() : rows,
    spawns: { runner: copyPoint(spawns.runner), virus: copyPoint(spawns.virus) },
  };
}

function applied(appliedCells, rejectedCells) {
  return { status: 'applied', reason: null, appliedCells, rejectedCells };
}

function rejected(reason, rejectedCells) {
  return { status: 'rejected', reason, appliedCells: [], rejectedCells };
}

function unchanged(state, outcome) {
  return { state, outcome, events: [] };
}

function boundaryEvents(tick) {
  const list = [];
  return {
    list,
    push(type, role, data) {
      list.push({ tick, phase: 'boundary', indexInTick: list.length, type, role, data });
    },
  };
}

function assertPrimitiveObject(prim) {
  if (prim === null || typeof prim !== 'object') throw new TypeError('An intervention primitive must be an object');
}

function assertRole(role) {
  if (role !== 'runner' && role !== 'virus') throw new TypeError(`Unknown role: ${String(role)}`);
}

function assertCoordinates(x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new TypeError(`Coordinates must be integers, got (${String(x)}, ${String(y)})`);
  }
}
