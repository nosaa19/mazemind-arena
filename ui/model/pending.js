// Pending interventions (AC-37, AC-51, AC-84): what the GM issued that has not yet applied, been rejected or been
// dropped. The source of truth is `view.pending` (api-contract §E.5); an entry leaves it when its confirming gm
// event (or `intervention_dropped`) is emitted, so these helpers need no bookkeeping of their own.
//
// While Running, interventions queue for the next boundary, so a toggle shows "Freezing…" and a stroke is outlined
// until it applies. While Paused they apply at once and in Ready edits are session edits (seq null, decision R-2),
// so nothing is ever pending there.
import { ROLES } from '../../engine/contract/constants.js';

/**
 * The latest pending entry of a kind for an agent (entries are in seq order, so the last one wins). A Virus entry
 * names its Virus in `index`; `index` null matches any Virus (the role as a whole).
 */
function latest(pending, kind, role, index = null) {
  let found = null;
  for (const entry of pending) {
    if (entry.kind !== kind || entry.role !== role) continue;
    if (role === 'virus' && index !== null && (entry.index ?? 0) !== index) continue;
    found = entry;
  }
  return found;
}

/**
 * Per-role pending state and the cells to outline.
 * @param {import('../../engine/contract/types.js').SessionView} view
 */
export function pendingSummary(view) {
  const pending = Array.isArray(view.pending) ? view.pending : [];
  const roles = {};
  for (const role of ROLES) {
    const freeze = latest(pending, 'freeze', role);
    const manual = latest(pending, 'manual', role);
    const teleport = latest(pending, 'teleport', role);
    const spawn = latest(pending, 'spawn', role);
    roles[role] = Object.freeze({
      freeze: freeze === null ? null : freeze.on,
      manual: manual === null ? null : manual.on,
      teleport: teleport === null || teleport.cells === null ? null : teleport.cells[0],
      spawn: spawn === null || spawn.cells === null ? null : spawn.cells[0],
      manualDirections: pending.filter((e) => e.kind === 'manualDirection' && e.role === role).length,
    });
  }
  return Object.freeze({
    count: pending.length,
    roles: Object.freeze(roles),
    editCells: pendingEditCells(view),
    undo: pending.some((e) => e.kind === 'undo'),
  });
}

/**
 * The cells of queued strokes and fills, de-duplicated in seq order, for the pending outline on the maze (AC-84).
 * A fill is outlined at its clicked cell: its region is only known when it applies (AC-35).
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @returns {ReadonlyArray<[number, number]>}
 */
export function pendingEditCells(view) {
  const out = [];
  const seen = new Set();
  for (const entry of Array.isArray(view.pending) ? view.pending : []) {
    if ((entry.kind !== 'stroke' && entry.kind !== 'fill') || entry.cells === null) continue;
    for (const [x, y] of entry.cells) {
      const key = `${x},${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(Object.freeze([x, y]));
    }
  }
  return Object.freeze(out);
}

function agentFlag(view, role, flag, index) {
  const agent = view.game === null ? null : (role === 'runner' ? view.game.runner : view.game.viruses[index]);
  return agent !== null && agent !== undefined && agent[flag] === true;
}

/**
 * The Freeze toggle for one agent (AC-51): pressed while frozen; "Freezing…" / "Unfreezing…" while a toggle is
 * queued. `nextOn` is the value the next click requests (the opposite of what the agent will be once the queue
 * has applied).
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {'runner' | 'virus'} role
 * @param {number} [index] which Virus
 */
export function freezeToggle(view, role, index = 0) {
  const pressed = agentFlag(view, role, 'frozen', index);
  const queued = latest(Array.isArray(view.pending) ? view.pending : [], 'freeze', role, index);
  const target = queued === null ? pressed : queued.on;
  let label = pressed ? 'Unfreeze' : 'Freeze';
  if (queued !== null) label = queued.on ? 'Freezing…' : 'Unfreezing…';
  return Object.freeze({ pressed, pending: queued !== null, label, nextOn: !target });
}

/**
 * The Manual control toggle for one agent (AC-52): pressed while under manual control; a pending label while a
 * toggle is queued.
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {'runner' | 'virus'} role
 * @param {number} [index] which Virus
 */
export function manualToggle(view, role, index = 0) {
  const pressed = agentFlag(view, role, 'manual', index);
  const queued = latest(Array.isArray(view.pending) ? view.pending : [], 'manual', role, index);
  const target = queued === null ? pressed : queued.on;
  let label = pressed ? 'Release control' : 'Take control';
  if (queued !== null) label = queued.on ? 'Taking control…' : 'Releasing control…';
  return Object.freeze({ pressed, pending: queued !== null, label, nextOn: !target });
}

/**
 * The Teleport button label for one agent: "Teleporting…" while a teleport is queued.
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {'runner' | 'virus'} role
 * @param {number} [index] which Virus
 */
export function teleportLabel(view, role, index = 0) {
  const queued = latest(Array.isArray(view.pending) ? view.pending : [], 'teleport', role, index);
  return Object.freeze({ pending: queued !== null, label: queued === null ? 'Teleport' : 'Teleporting…' });
}
