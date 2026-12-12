// GM intervention primitives (Reference B step 1; api-contract §D "Primitive semantics"; AC-36 to AC-39,
// AC-50 to AC-52). The runtime turns GM commands into these primitives at apply time (fill and undo become
// setCells); the engine validates each one against the state at that moment.
//
// Expected rejections are outcomes, never exceptions. A malformed primitive (unknown type, role or tile, a
// non-integer coordinate, or a Virus index the game does not have) is a programming error and throws TypeError:
// the runtime validates input first. A rejected primitive returns the input state object unchanged.
//
// Several Viruses (rules 2.0.0): teleport, freeze and manual act on one agent, `{role, index}`, where `index` picks
// the Virus (0 when omitted; always 0 for the Runner). The Viruses share one spawn, so a Virus spawn move moves it
// for all of them. Viruses may share a cell with each other, never with the Runner.
import { TILES, TILE_TO_CHAR } from '../contract/constants.js';
import { nearestFreeCell } from './displacement.js';
import { charAt, charToTile, copyPoint, inBounds, isOpen, WALL_CHAR, withChar } from './map.js';
import { cloneState } from './state.js';

const otherRole = (role) => (role === 'runner' ? 'virus' : 'runner');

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
    { x: state.viruses[0].spawnX, y: state.viruses[0].spawnY },
  ];
  const painted = paintCells(state.map, prim.cells, spawnCells);
  let appliedCells = painted.appliedCells;
  const rejectedCells = painted.rejectedCells;
  if (appliedCells.length === 0) return unchanged(state, rejected('all_cells_rejected', rejectedCells));

  const next = cloneState(state);
  next.map.rows = painted.rows;
  const events = boundaryEvents(state.tick);

  // One displacement pass: the Runner first (avoiding every Virus), then the Viruses in index order (avoiding the
  // Runner), each against the positions after the moves before it.
  const agents = [{ role: 'runner', index: null, self: next.runner }]
    .concat(next.viruses.map((v, index) => ({ role: 'virus', index, self: v })));
  for (const { role, index, self } of agents) {
    if (charAt(next.map, self.x, self.y) !== WALL_CHAR) continue;
    const avoid = role === 'runner' ? next.viruses : [next.runner];
    const to = nearestFreeCell(next.map, self, avoid);
    if (to === null) {
      // No free cell anywhere: revert only this agent's own cell to its tile before the primitive.
      next.map.rows = withChar(next.map.rows, self.x, self.y, state.map.rows[self.y][self.x]);
      appliedCells = appliedCells.filter(([x, y]) => x !== self.x || y !== self.y);
      if (!rejectedCells.some(([x, y]) => x === self.x && y === self.y)) rejectedCells.push([self.x, self.y, 'no_free_cell']);
      continue;
    }
    const data = { from: { x: self.x, y: self.y }, to: { x: to.x, y: to.y }, cause: 'edit' };
    events.push('displaced', role, index === null ? data : { index, ...data });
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
  const other = otherRole(role) === 'runner' ? state.runner : state.viruses[0];
  const reason = spawnRejection(state.map, x, y, { x: other.spawnX, y: other.spawnY });
  if (reason !== null) return unchanged(state, rejected(reason, []));
  // Moves the spawn only; the agents stay where they are until their next return to spawn (AC-39). The Viruses
  // share one spawn, so it moves for all of them.
  const next = cloneState(state);
  for (const agent of role === 'runner' ? [next.runner] : next.viruses) {
    agent.spawnX = x;
    agent.spawnY = y;
  }
  return { state: next, outcome: applied([], []), events: [] };
}

function applyTeleport(state, prim) {
  const { role, x, y } = prim;
  const index = agentIndex(state, prim);
  assertCoordinates(x, y);
  const self = role === 'runner' ? state.runner : state.viruses[index];
  // The Runner may not land on any Virus, and a Virus not on the Runner; Viruses may share a cell.
  const others = role === 'runner' ? state.viruses : [state.runner];
  let reason = null;
  if (!inBounds(state.map, x, y)) reason = 'out_of_bounds';
  else if (!isOpen(state.map, x, y)) reason = 'wall';
  else if (others.some((o) => o.x === x && o.y === y)) reason = 'occupied';
  if (reason !== null) return unchanged(state, rejected(reason, []));
  // A teleport never collects food (AC-50); the Runner collects only by ending a tick on the cell.
  const next = cloneState(state);
  const moved = role === 'runner' ? next.runner : next.viruses[index];
  moved.x = x;
  moved.y = y;
  const events = boundaryEvents(state.tick);
  const data = { from: { x: self.x, y: self.y }, to: { x, y } };
  events.push('teleported', role, role === 'runner' ? data : { index, ...data });
  return { state: next, outcome: applied([], []), events: events.list };
}

function applyFlag(state, prim, flag) {
  const { role, on } = prim;
  const index = agentIndex(state, prim);
  if (typeof on !== 'boolean') throw new TypeError(`${prim.type}.on must be a boolean`);
  const next = cloneState(state);
  const target = role === 'runner' ? next.runner : next.viruses[index];
  target[flag] = on;
  if (flag === 'frozen') return { state: next, outcome: applied([], []), events: [] };
  // Only one agent is under manual control at a time: turning it on for one turns it off for every other agent.
  let otherTurnedOff = false;
  if (on) {
    for (const agent of [next.runner, ...next.viruses]) {
      if (agent === target || !agent.manual) continue;
      agent.manual = false;
      otherTurnedOff = true;
    }
  }
  const events = boundaryEvents(state.tick);
  events.push('manual', role, role === 'runner' ? { on, otherTurnedOff } : { index, on, otherTurnedOff });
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

/** The agent's index: 0 for the Runner; for a Virus, `prim.index` (0 when omitted), which must exist. */
function agentIndex(state, prim) {
  assertRole(prim.role);
  const index = prim.index === undefined ? 0 : prim.index;
  if (prim.role === 'runner') {
    if (index !== 0) throw new TypeError(`The Runner has no index ${String(prim.index)}`);
    return 0;
  }
  if (!Number.isInteger(index) || index < 0 || index >= state.viruses.length) {
    throw new TypeError(`No Virus at index ${String(prim.index)} (this game has ${state.viruses.length})`);
  }
  return index;
}

function assertCoordinates(x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new TypeError(`Coordinates must be integers, got (${String(x)}, ${String(y)})`);
  }
}
