// Replay (api-contract §G; AC-55). Re-simulates a match record with the engine only: no student code runs, and
// nothing in the record is mutated (tests deep-freeze it).
//
// For boundary b = 0, 1, …: apply b's interventions in seq order (engine primitives; `manualDirection` is checked
// for `not_manual` only; `stop` ends the replay); then, if ticks[b] exists, resolve tick b with the recorded
// actions. Outcomes, displacements and captures are re-derived, never read from the record.
import { applyIntervention, createGameState, resolveTick } from '../engine/index.js';

const applied = () => ({ status: 'applied', reason: null, appliedCells: [], rejectedCells: [] });
const rejected = (reason) => ({ status: 'rejected', reason, appliedCells: [], rejectedCells: [] });

function primitiveOf(entry) {
  switch (entry.type) {
    case 'setCells': return { type: 'setCells', cells: entry.cells };
    case 'setSpawn':
      return { type: entry.type, role: entry.role, x: entry.x, y: entry.y };
    case 'teleport':
      return { type: entry.type, role: entry.role, index: indexOf(entry), x: entry.x, y: entry.y };
    case 'freeze':
    case 'manual':
      return { type: entry.type, role: entry.role, index: indexOf(entry), on: entry.on };
    default:
      throw new TypeError(`replayRecord: unknown intervention type ${String(entry.type)}`);
  }
}

function indexOf(entry) {
  return entry.role === 'virus' && Number.isInteger(entry.index) ? entry.index : 0;
}

function actionAt(tick, offset) {
  return { action: tick[offset], source: tick[offset + 1], reason: tick[offset + 2] };
}

/** A tick entry's actions: the Runner's triple, then one per Virus. */
function actionsOf(tick, virusCount) {
  const viruses = [];
  for (let i = 0; i < virusCount; i += 1) viruses.push(actionAt(tick, 3 + 3 * i));
  return { runner: actionAt(tick, 0), viruses };
}

/**
 * @param {import('../engine/contract/types.js').MatchRecord} record
 * @returns {{ state: import('../engine/contract/types.js').GameState,
 *             events: import('../engine/contract/types.js').EngineEvent[],
 *             outcomes: import('../engine/contract/types.js').InterventionOutcome[],
 *             endReason: import('../engine/contract/types.js').EndReason | null }}
 */
export function replayRecord(record) {
  const { initialMap, config } = record;
  const map = {
    name: initialMap.name,
    width: initialMap.width,
    height: initialMap.height,
    rows: initialMap.rows.slice(),
    spawns: { runner: initialMap.spawns.runner, virus: initialMap.spawns.virus },
  };
  let state = createGameState(map, config);
  const events = [];
  const outcomes = [];
  let endReason = null;

  const byBoundary = new Map();
  for (const entry of record.interventions.slice().sort((a, b) => a.seq - b.seq)) {
    if (!byBoundary.has(entry.boundary)) byBoundary.set(entry.boundary, []);
    byBoundary.get(entry.boundary).push(entry);
  }

  for (let boundary = 0; endReason === null; boundary += 1) {
    for (const entry of byBoundary.get(boundary) ?? []) {
      if (entry.type === 'stop') {
        outcomes.push(applied());
        endReason = 'stopped_by_gm';
        break;
      }
      if (entry.type === 'manualDirection') {
        const agent = entry.role === 'runner' ? state.runner : state.viruses[indexOf(entry)];
        outcomes.push(agent.manual ? applied() : rejected('not_manual'));
        continue;
      }
      if (entry.type === 'setCells' && entry.origin === 'undo' && entry.cells.length === 0) {
        // An undo whose stroke or fill was dropped or fully rejected had nothing to revert (§E.3 "Undo").
        outcomes.push(rejected('nothing_to_undo'));
        continue;
      }
      const result = applyIntervention(state, primitiveOf(entry), config);
      state = result.state;
      events.push(...result.events);
      outcomes.push(result.outcome);
    }
    if (endReason !== null || boundary >= record.ticks.length) break;
    const tick = record.ticks[boundary];
    const result = resolveTick(state, actionsOf(tick, state.viruses.length), config);
    state = result.state;
    events.push(...result.events);
    endReason = result.endReason;
  }

  return { state, events, outcomes, endReason };
}
