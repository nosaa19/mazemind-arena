// Intervention queue (data-model §4; api-contract §E.3; AC-35, AC-37, AC-84, AC-87).
//
// GM commands issued during a game become queue entries with a per-game `seq`. At a boundary (Running) or at once
// (Paused) each entry is turned into an engine primitive *at apply time* — a fill's region and an undo's inverse
// are computed against the map at that moment — applied in `seq` order, recorded, and reported as one gm event.
// Entries dropped by Stop, Restart or the end of the game are never applied and never recorded.
import { applyIntervention, floodFillRegion } from '../engine/index.js';

/** @typedef {import('../engine/contract/types.js').GameState} GameState */

/**
 * @typedef {object} QueueEntry
 * @property {number} seq
 * @property {number} gameGen
 * @property {'stroke' | 'fill' | 'undo' | 'spawn' | 'teleport' | 'freeze' | 'manual' | 'manualDirection'} kind
 * @property {'runner' | 'virus' | null} [role]
 * @property {number} [index] which Virus (teleport, freeze, manual, manualDirection); 0 for the Runner
 * @property {string} [tile]
 * @property {Array<[number, number]>} [cells]
 * @property {number} [x]
 * @property {number} [y]
 * @property {boolean} [on]
 * @property {string} [action]
 * @property {number | null} [undoOf] the seq of the stroke or fill this undo reverts
 */

/**
 * The view form of an entry (PendingIntervention, api-contract §E.5).
 * @param {QueueEntry} entry
 */
export function pendingOf(entry) {
  let cells = null;
  if (entry.kind === 'stroke') cells = entry.cells.map(([x, y]) => Object.freeze([x, y]));
  else if (entry.kind === 'fill' || entry.kind === 'spawn' || entry.kind === 'teleport') cells = [Object.freeze([entry.x, entry.y])];
  return Object.freeze({
    seq: entry.seq,
    kind: entry.kind,
    role: entry.role === undefined ? null : entry.role,
    index: entry.index === undefined ? null : entry.index,
    cells: cells === null ? null : Object.freeze(cells),
    on: typeof entry.on === 'boolean' ? entry.on : null,
  });
}

export function createInterventionQueue() {
  /** @type {QueueEntry[]} */
  let entries = [];
  let version = 0;
  let pendingView = Object.freeze([]);

  function changed() {
    version += 1;
    pendingView = Object.freeze(entries.map(pendingOf));
  }

  return {
    /** @param {QueueEntry} entry */
    push(entry) {
      entries.push(Object.freeze({ ...entry }));
      entries.sort((a, b) => a.seq - b.seq);
      changed();
    },
    /**
     * Removes every entry. Entries from another game generation are returned separately: they are dropped (AC-84).
     * @param {number} gameGen
     * @returns {{ ready: QueueEntry[], stale: QueueEntry[] }}
     */
    takeAll(gameGen) {
      if (entries.length === 0) return { ready: [], stale: [] };
      const taken = entries;
      entries = [];
      changed();
      return { ready: taken.filter((e) => e.gameGen === gameGen), stale: taken.filter((e) => e.gameGen !== gameGen) };
    },
    /** Removes and returns every entry (Stop, Restart, game end). */
    dropAll() {
      const taken = entries;
      entries = [];
      if (taken.length > 0) changed();
      return taken;
    },
    /** @returns {ReadonlyArray<object>} PendingIntervention[] in seq order; the same array until the queue changes */
    pending() {
      return pendingView;
    },
    get size() {
      return entries.length;
    },
    get version() {
      return version;
    },
  };
}

/**
 * The inverse of an applied stroke or fill: each applied cell set back to its before-tile, latest first, so the
 * earliest before-tile wins if a cell appears twice.
 * @param {Array<[number, number, string, string]>} appliedCells
 * @returns {Array<[number, number, string]>}
 */
export function inverseCells(appliedCells) {
  const out = [];
  for (let i = appliedCells.length - 1; i >= 0; i -= 1) {
    const [x, y, before] = appliedCells[i];
    out.push([x, y, before]);
  }
  return out;
}

const rejectedOutcome = (reason) => ({ status: 'rejected', reason, appliedCells: [], rejectedCells: [] });
const appliedOutcome = () => ({ status: 'applied', reason: null, appliedCells: [], rejectedCells: [] });
const point = (x, y) => ({ x, y });

/**
 * Applies one queue entry at boundary `env.boundary` (Reference B step 1).
 *
 * @param {GameState} state
 * @param {QueueEntry} entry
 * @param {{ config: import('../engine/contract/types.js').GameConfig, boundary: number,
 *           appliedStrokes: Map<number, Array<[number, number, string, string]>> }} env `appliedStrokes` maps the
 *   seq of each applied stroke or fill in this game to its appliedCells (the undo source)
 * @returns {{ state: GameState, outcome: import('../engine/contract/types.js').InterventionOutcome,
 *             engineEvents: import('../engine/contract/types.js').EngineEvent[],
 *             recorded: import('../engine/contract/types.js').RecordedIntervention,
 *             gm: { type: string, payload: object },
 *             mapCells: Array<[number, number, string, string]> | null,
 *             spawnMove: { role: string, x: number, y: number } | null,
 *             strokeCells: Array<[number, number, string, string]> | null,
 *             manualDirection: { role: string, index: number, action: string } | null }}
 */
export function applyQueuedIntervention(state, entry, env) {
  const { seq } = entry;
  const boundary = env.boundary;
  const base = { state, engineEvents: [], mapCells: null, spawnMove: null, strokeCells: null, manualDirection: null };

  if (entry.kind === 'stroke' || entry.kind === 'fill' || entry.kind === 'undo') {
    let cells;
    let origin;
    if (entry.kind === 'stroke') {
      origin = 'stroke';
      cells = entry.cells.map(([x, y]) => [x, y, entry.tile]);
    } else if (entry.kind === 'fill') {
      // The fill region is computed now, against the live map at this boundary (AC-35).
      origin = 'fill';
      cells = floodFillRegion(state.map, entry.x, entry.y).map(([x, y]) => [x, y, entry.tile]);
    } else {
      origin = 'undo';
      const source = entry.undoOf === null || entry.undoOf === undefined ? undefined : env.appliedStrokes.get(entry.undoOf);
      if (source === undefined) {
        // The stroke or fill to revert was dropped or fully rejected (api-contract §E.3 "Undo").
        const outcome = rejectedOutcome('nothing_to_undo');
        return {
          ...base,
          outcome,
          recorded: { seq, boundary, type: 'setCells', origin, cells: [], outcome: 'rejected', reason: 'nothing_to_undo', rejectedCells: [] },
          gm: { type: 'undo', payload: { seq, cells: [], rejectedCells: [], outcome: 'rejected', reason: 'nothing_to_undo' } },
        };
      }
      cells = inverseCells(source);
    }
    const result = applyIntervention(state, { type: 'setCells', cells }, env.config);
    const { outcome } = result;
    const applied = outcome.status === 'applied';
    const gm = entry.kind === 'undo'
      ? { type: 'undo', payload: { seq, cells: outcome.appliedCells, rejectedCells: outcome.rejectedCells, outcome: outcome.status, reason: outcome.reason } }
      : {
        type: 'edit',
        payload: {
          seq, kind: entry.kind, tile: entry.tile, cells: outcome.appliedCells, rejectedCells: outcome.rejectedCells,
          outcome: outcome.status, reason: outcome.reason,
        },
      };
    return {
      ...base,
      state: result.state,
      outcome,
      engineEvents: result.events,
      recorded: { seq, boundary, type: 'setCells', origin, cells, outcome: outcome.status, reason: outcome.reason, rejectedCells: outcome.rejectedCells },
      gm,
      mapCells: applied ? outcome.appliedCells : null,
      strokeCells: applied && entry.kind !== 'undo' ? outcome.appliedCells : null,
    };
  }

  if (entry.kind === 'spawn') {
    const { role, x, y } = entry;
    const agent = agentIn(state, role, 0);
    const result = applyIntervention(state, { type: 'setSpawn', role, x, y }, env.config);
    const { outcome } = result;
    return {
      ...base,
      state: result.state,
      outcome,
      engineEvents: result.events,
      recorded: { seq, boundary, type: 'setSpawn', role, x, y, outcome: outcome.status, reason: outcome.reason },
      gm: {
        type: 'spawn_move',
        payload: { seq, role, from: point(agent.spawnX, agent.spawnY), to: point(x, y), outcome: outcome.status, reason: outcome.reason },
      },
      spawnMove: outcome.status === 'applied' ? { role, x, y } : null,
    };
  }

  if (entry.kind === 'teleport') {
    const { role, x, y } = entry;
    const index = indexOf(entry);
    const agent = agentIn(state, role, index);
    const result = applyIntervention(state, { type: 'teleport', role, index, x, y }, env.config);
    const { outcome } = result;
    return {
      ...base,
      state: result.state,
      outcome,
      engineEvents: result.events,
      recorded: { seq, boundary, type: 'teleport', role, index, x, y, outcome: outcome.status, reason: outcome.reason },
      gm: {
        type: 'teleport',
        payload: withIndex(role, index, { seq, role, from: point(agent.x, agent.y), to: point(x, y), outcome: outcome.status, reason: outcome.reason }),
      },
    };
  }

  if (entry.kind === 'freeze' || entry.kind === 'manual') {
    const { role, on } = entry;
    const index = indexOf(entry);
    const result = applyIntervention(state, { type: entry.kind, role, index, on }, env.config);
    const { outcome } = result;
    const payload = withIndex(role, index, { seq, role, on, outcome: outcome.status });
    if (entry.kind === 'manual') {
      // Decision E-1: the engine's internal `manual` event only feeds `otherTurnedOff`; it is never a game event.
      const internal = result.events.find((e) => e.type === 'manual');
      payload.otherTurnedOff = internal !== undefined && internal.data.otherTurnedOff === true;
    }
    return {
      ...base,
      state: result.state,
      outcome,
      engineEvents: result.events,
      recorded: { seq, boundary, type: entry.kind, role, index, on, outcome: outcome.status, reason: outcome.reason },
      gm: { type: entry.kind, payload },
      // Turning manual control on starts the direction at STAY (api-contract §E.3 "Manual control").
      manualDirection: entry.kind === 'manual' && on ? { role, index, action: 'STAY' } : null,
    };
  }

  // manualDirection: runtime-only; rejected `not_manual` unless that agent is under manual control right now.
  const { role, action } = entry;
  const index = indexOf(entry);
  const ok = agentIn(state, role, index).manual === true;
  const outcome = ok ? appliedOutcome() : rejectedOutcome('not_manual');
  return {
    ...base,
    outcome,
    recorded: { seq, boundary, type: 'manualDirection', role, index, action, outcome: outcome.status, reason: outcome.reason },
    gm: { type: 'manual_direction', payload: withIndex(role, index, { seq, role, action, outcome: outcome.status, reason: outcome.reason }) },
    manualDirection: ok ? { role, index, action } : null,
  };
}

/** The entry's Virus index (0 when absent, and always 0 for the Runner). */
function indexOf(entry) {
  return entry.role === 'virus' && Number.isInteger(entry.index) ? entry.index : 0;
}

function agentIn(state, role, index) {
  return role === 'runner' ? state.runner : state.viruses[index];
}

/** A Virus payload names its Virus: `index` right after `role`. Runner payloads are unchanged. */
function withIndex(role, index, payload) {
  if (role !== 'virus') return payload;
  const { seq, role: r, ...rest } = payload;
  return { seq, role: r, index, ...rest };
}
