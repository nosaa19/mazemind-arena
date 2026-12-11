// Event Log store (AC-54, data-model §8): a bounded ring of LogEvents plus the derived, filtered and grouped rows.
//
// - Bound: the latest EVENT_STORE_LIMIT (100,000) events are kept. Older ones are dropped and a notice row at the
//   top says how many.
// - Separator: a row is inserted before every gm `restart` event. It is shown whatever the filters are, because it
//   marks where one game ends and the next begins. The log is never cleared.
// - Filters: by category (gm, game, runner, virus, system). Food and pellet collection are hidden by default.
// - Grouping: consecutive *visible* agent events (category runner or virus) with the same
//   (category, type, payload.reason ?? null, payload.message ?? payload.text ?? null) collapse into one row with an
//   exact count, "fallback: timeout ×12". Two exceptions, both orchestrator decisions:
//   - F-2: `fallback` events with reason `timeout` leave the message out of the key, so a run of timeouts is one
//     row whatever each message says (the runtime puts the measured time in it); the row shows the latest message.
//   - F-1: consecutive host stalls of one role are grouped too (PRD edge cases).
//
// Rows are maintained incrementally: appending an event costs O(1), and dropping the oldest event only touches the
// first row. Only a filter change rebuilds the rows, in O(kept events). The view windows rows with rowAt().
import { EVENT_STORE_LIMIT, LOG_CATEGORIES, MAX_CONSECUTIVE_TERMINATIONS } from '../../engine/contract/constants.js';
import {
  agentLabel, capitalize, formatBytes, formatCell, formatDecimal, formatInteger, formatMs, formatTick, plural, quoted,
  roleLabel, speedLabel, tileLabel,
} from './format.js';
import { settingValueText, SETTINGS_FIELD_LABELS } from './settings-form.js';
import { END_REASON_LABELS } from './status.js';
import { parseErrorText, rejectReasonText } from './validation-messages.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export const CATEGORY_LABELS = Object.freeze({ gm: 'GM', game: 'Game', runner: 'Runner', virus: 'Virus', system: 'System' });

/** Event types hidden unless the Food filter is on (AC-54). */
export const FOOD_EVENT_TYPES = Object.freeze(['food_collected', 'pellet_collected']);

/** @typedef {{ gm: boolean, game: boolean, runner: boolean, virus: boolean, system: boolean, food: boolean }} EventFilters */

/** Every category shown; food collection hidden (AC-54). */
export function defaultFilters() {
  return Object.freeze({ gm: true, game: true, runner: true, virus: true, system: true, food: false });
}

/** Flips one filter key, returning new filters. */
export function toggleFilter(filters, key) {
  if (!hasOwn(filters, key)) return filters;
  return Object.freeze({ ...filters, [key]: !filters[key] });
}

/**
 * @param {import('../../engine/contract/types.js').LogEvent} event
 * @param {EventFilters} filters
 */
export function isVisible(event, filters) {
  if (!hasOwn(filters, event.category) || filters[event.category] !== true) return false;
  if (event.category === 'game' && FOOD_EVENT_TYPES.includes(event.type)) return filters.food === true;
  return true;
}

/** The grouping key of an event, or null when it never groups. A grouped row shows its latest member's text. */
export function groupKey(event) {
  const p = event.payload ?? {};
  if (event.category === 'runner' || event.category === 'virus') {
    // F-2: a timeout's message carries the measured time, so it is left out of the key.
    const message = event.type === 'fallback' && p.reason === 'timeout' ? null : (p.message ?? p.text ?? null);
    return JSON.stringify([event.category, event.type, p.reason ?? null, message]);
  }
  if (event.category === 'system' && event.type === 'host_stall') return JSON.stringify(['system', 'host_stall', p.role ?? null]);
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Row text: every LOG_EVENT_TYPES entry has one (AC-54).
// ---------------------------------------------------------------------------------------------------------------

const KIND_LABELS = Object.freeze({
  stroke: 'stroke', fill: 'fill', undo: 'undo', spawn: 'spawn move', teleport: 'teleport', freeze: 'freeze',
  manual: 'manual control', manualDirection: 'steering',
});
const DROP_CAUSES = Object.freeze({ stop: 'Stop', restart: 'Restart', game_end: 'game end' });
const SOURCE_LABELS = Object.freeze({ random: 'Random', example: 'Example', file: 'File' });

function editText(p) {
  const kind = p.kind === 'fill' ? 'fill' : 'stroke';
  const what = `${tileLabel(p.tile)} ${kind}`;
  const cells = Array.isArray(p.cells) ? p.cells.length : 0;
  const rejected = Array.isArray(p.rejectedCells) ? p.rejectedCells : [];
  if (p.outcome === 'rejected') {
    const why = rejected.length > 0 ? rejectReasonText(rejected[0][2]) : rejectReasonText(p.reason);
    return `${capitalize(what)} rejected: ${why}`;
  }
  const extra = rejected.length > 0 ? `; ${plural(rejected.length, 'cell')} rejected (${rejectReasonText(rejected[0][2])})` : '';
  return `${capitalize(what)}: ${plural(cells, 'cell')} changed${extra}`;
}

function undoText(p) {
  const rejected = Array.isArray(p.rejectedCells) ? p.rejectedCells : [];
  if (p.outcome === 'rejected') return `Undo rejected: ${rejected.length > 0 ? rejectReasonText(rejected[0][2]) : rejectReasonText(p.reason)}`;
  const cells = Array.isArray(p.cells) ? p.cells.length : 0;
  const extra = rejected.length > 0 ? `; ${plural(rejected.length, 'cell')} not restored (${rejectReasonText(rejected[0][2])})` : '';
  return `Undo: ${plural(cells, 'cell')} restored${extra}`;
}

function settingsText(p) {
  const changes = p.changes !== null && typeof p.changes === 'object' ? Object.keys(p.changes) : [];
  if (changes.length === 0) return 'Settings saved (no changes)';
  const parts = changes.map((field) => {
    const [before, after] = Array.isArray(p.changes[field]) ? p.changes[field] : [undefined, undefined];
    const label = hasOwn(SETTINGS_FIELD_LABELS, field) ? SETTINGS_FIELD_LABELS[field] : field;
    return `${label} ${settingValueText(field, before)} → ${settingValueText(field, after)}`;
  });
  return `Settings: ${parts.join('; ')}`;
}

function algorithmText(p) {
  const role = roleLabel(p.role);
  if (p.kind === 'random') return `${role} algorithm: Random (default)`;
  const source = hasOwn(SOURCE_LABELS, p.kind) ? SOURCE_LABELS[p.kind] : String(p.kind);
  const size = typeof p.size === 'number' ? `, ${formatBytes(p.size)}` : '';
  return `${role} algorithm: ${String(p.name)} (${source}${size})`;
}

function move(p) {
  return `${formatCell(p.from)} → ${formatCell(p.to)}`;
}

/** The agent a payload is about: "Runner", "Virus 2" (with `index`), or "Virus" (the role as a whole). */
function who(p) {
  return agentLabel(p.role, Number.isInteger(p.index) ? p.index : null);
}

const POWER_END_CAUSES = Object.freeze({ expired: 'expired', virus_captured: 'all captured', runner_captured: 'Runner caught' });

/** @returns {{ text: string, detail: string | null }} */
function gmText(type, p) {
  switch (type) {
    case 'start': return { text: `Start — seed ${String(p.seed)}`, detail: null };
    case 'restart': return { text: `Restart — seed ${String(p.seed)}`, detail: null };
    case 'pause': return { text: 'Pause', detail: null };
    case 'resume': return { text: 'Resume', detail: null };
    case 'step': return { text: 'Step', detail: null };
    case 'stop': return { text: 'Stop', detail: null };
    case 'speed': return { text: `Speed ${speedLabel(p.from)} → ${speedLabel(p.to)}`, detail: null };
    case 'settings': return { text: settingsText(p), detail: null };
    case 'algorithm_selected': return { text: algorithmText(p), detail: null };
    case 'map_new': return { text: `New map ${String(p.width)}×${String(p.height)}`, detail: null };
    case 'map_load': return { text: `Loaded map ${quoted(p.name)} (${p.origin === 'bundled' ? 'bundled' : 'library'})`, detail: null };
    case 'map_import':
      return p.outcome === 'rejected'
        ? { text: `Import of ${quoted(p.fileName)} rejected`, detail: parseErrorText(p.reason) }
        : { text: `Imported map ${quoted(p.name)} from ${quoted(p.fileName)}`, detail: null };
    case 'map_saved': return { text: `Saved map ${quoted(p.name)}`, detail: null };
    case 'map_exported': return { text: `Exported map ${quoted(p.name)}${typeof p.fileName === 'string' ? ` as ${p.fileName}` : ''}`, detail: null };
    case 'map_duplicated': return { text: `Duplicated map ${typeof p.from === 'string' ? `${quoted(p.from)} as ` : ''}${quoted(p.name)}`, detail: null };
    case 'map_deleted': return { text: `Deleted map ${quoted(p.name)}`, detail: null };
    case 'edit': return { text: editText(p), detail: null };
    case 'undo': return { text: undoText(p), detail: null };
    case 'spawn_move':
      return p.outcome === 'rejected'
        ? { text: `${roleLabel(p.role)} spawn move to ${formatCell(p.to)} rejected: ${rejectReasonText(p.reason)}`, detail: null }
        : { text: `${roleLabel(p.role)} spawn moved ${move(p)}`, detail: null };
    case 'teleport':
      return p.outcome === 'rejected'
        ? { text: `Teleport ${who(p)} to ${formatCell(p.to)} rejected: ${rejectReasonText(p.reason)}`, detail: null }
        : { text: `Teleport ${who(p)} ${move(p)}`, detail: null };
    case 'freeze': return { text: `${p.on ? 'Freeze' : 'Unfreeze'} ${who(p)}`, detail: null };
    case 'manual':
      return {
        text: `Manual control ${p.on ? 'on' : 'off'}: ${who(p)}${p.otherTurnedOff === true ? ' (the other agent released)' : ''}`,
        detail: null,
      };
    case 'manual_direction':
      return p.outcome === 'rejected'
        ? { text: `Steer ${who(p)} ${String(p.action)} rejected: ${rejectReasonText(p.reason)}`, detail: null }
        : { text: `Steer ${who(p)} ${String(p.action)}`, detail: null };
    default: return null;
  }
}

function gameText(type, p) {
  switch (type) {
    case 'capture': {
      const by = Array.isArray(p.by) && p.by.length > 0 ? ` by ${p.by.map((i) => agentLabel('virus', i)).join(' and ')}` : '';
      return { text: `Runner caught${by} at ${formatCell(p.at)}${p.swap === true ? ' (swap)' : ''}`, detail: null };
    }
    case 'life_lost': return { text: `Runner lost a life — ${plural(p.livesLeft, 'life', 'lives')} left`, detail: null };
    case 'virus_captured': return { text: `${who({ role: 'virus', index: p.index })} captured at ${formatCell(p.at)} — +${formatInteger(p.points)}`, detail: null };
    case 'displaced': return { text: `${who(p)} displaced ${move(p)} (${p.cause === 'respawn' ? 'respawn' : 'edit'})`, detail: null };
    case 'teleported': return { text: `${who(p)} teleported ${move(p)}`, detail: null };
    case 'food_collected': return { text: `Food at ${formatCell(p.at)} — +${formatInteger(p.points)}`, detail: null };
    case 'pellet_collected': return { text: `Power pellet at ${formatCell(p.at)} — +${formatInteger(p.points)}`, detail: null };
    case 'power_start': return { text: `Viruses vulnerable for ${plural(p.ticks, 'tick')}`, detail: null };
    case 'power_end': return { text: `Viruses no longer vulnerable (${hasOwn(POWER_END_CAUSES, p.cause) ? POWER_END_CAUSES[p.cause] : String(p.cause)})`, detail: null };
    case 'game_end': {
      const reason = hasOwn(END_REASON_LABELS, p.reason) ? END_REASON_LABELS[p.reason] : String(p.reason);
      return { text: `Game over: ${reason}`, detail: `Score ${formatInteger(p.score)}, ${plural(p.lives, 'life', 'lives')} left` };
    }
    default: return null;
  }
}

function agentText(type, p) {
  switch (type) {
    case 'loaded': return { text: `Loaded ${String(p.name)} in ${formatMs(p.loadMs)}${p.hasInit === true ? ' (with init)' : ''}`, detail: null };
    // R-5: a Random agent's `none` ticks never produce this event; they appear as "random moves" in Players.
    case 'fallback': return { text: `fallback: ${String(p.reason)}`, detail: typeof p.message === 'string' ? p.message : null };
    case 'invalid_move': return { text: `Invalid move ${String(p.action)} at ${formatCell(p.at)} (${String(p.source)})`, detail: null };
    case 'terminated': return { text: `Terminated at the hard limit (${formatInteger(p.streak)} of ${MAX_CONSECUTIVE_TERMINATIONS} in a row)`, detail: null };
    case 'recovered': return { text: `Recovered in a fresh context (#${formatInteger(p.contextIndex)})`, detail: null };
    case 'protocol_error': return { text: 'Protocol error: message ignored', detail: typeof p.detail === 'string' ? p.detail : null };
    case 'console': return { text: `console.${String(p.level)}`, detail: `${String(p.text)}${p.truncated === true ? ' … (truncated)' : ''}` };
    case 'console_dropped': return { text: `${plural(p.count, 'console line')} dropped (limit per tick reached)`, detail: null };
    default: return null;
  }
}

function systemText(type, p) {
  switch (type) {
    case 'host_stall': return { text: `Host stall (${who(p)})`, detail: `Timer ${formatDecimal(Number(p.lateMs), 1)} ms late — not charged to the algorithm` };
    case 'intervention_dropped': {
      const kind = hasOwn(KIND_LABELS, p.kind) ? KIND_LABELS[p.kind] : String(p.kind);
      const cause = hasOwn(DROP_CAUSES, p.cause) ? DROP_CAUSES[p.cause] : String(p.cause);
      return { text: `Dropped queued ${kind} #${String(p.seq)} (${cause})`, detail: null };
    }
    case 'render_error': return { text: 'Render error', detail: typeof p.message === 'string' ? p.message : null };
    case 'listener_error': return { text: 'Listener error', detail: typeof p.message === 'string' ? p.message : null };
    case 'sandbox_diagnostic': {
      const parts = [];
      if (Array.isArray(p.gaps) && p.gaps.length > 0) parts.push(`still reachable: ${p.gaps.join(', ')}`);
      if (p.rngMismatch === true) parts.push('random-number check mismatch');
      return { text: `${who(p)} sandbox diagnostic`, detail: parts.length > 0 ? parts.join('; ') : null };
    }
    default: return null;
  }
}

/**
 * The row text for one event: a short `text` and an optional `detail` (a message, console text). Every type in
 * LOG_EVENT_TYPES is covered; an unknown type still gets its name.
 * @param {import('../../engine/contract/types.js').LogEvent} event
 * @returns {{ text: string, detail: string | null }}
 */
export function eventText(event) {
  const p = event.payload !== null && typeof event.payload === 'object' ? event.payload : {};
  let out = null;
  if (event.category === 'gm') out = gmText(event.type, p);
  else if (event.category === 'game') out = gameText(event.type, p);
  else if (event.category === 'runner' || event.category === 'virus') {
    out = agentText(event.type, p);
    // A game-time Virus event names its Virus; the Virus category alone does not say which one.
    if (out !== null && event.category === 'virus' && Number.isInteger(p.index)) out = { ...out, text: `${agentLabel('virus', p.index)}: ${out.text}` };
  }
  else if (event.category === 'system') out = systemText(event.type, p);
  return out ?? { text: String(event.type).replace(/_/g, ' '), detail: null };
}

/** Local wall-clock time of an event, "HH:MM:SS" (AC-54). Date is only used to read the local time of day. */
export function localTimeText(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const two = (n) => String(n).padStart(2, '0');
  return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

// ---------------------------------------------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------------------------------------------

/**
 * @typedef {object} EventRow
 * @property {'event' | 'separator' | 'notice'} kind
 * @property {string} id          stable while the row exists (the first member's position in the stream)
 * @property {number} count       members in a grouped row (1 for a single event, 0 for synthetic rows)
 * @property {string} label       text, plus " ×N" for a group
 * @property {string} text
 * @property {string | null} detail
 * @property {string} tickText    "—" for a null tick
 * @property {string | null} at   ISO time of the latest member
 * @property {string | null} category
 * @property {string | null} categoryLabel
 * @property {string | null} type
 * @property {import('../../engine/contract/types.js').LogEvent | null} event   the latest member
 */

/**
 * @param {{ limit?: number, filters?: EventFilters }} [options]
 */
export function createEventStore({ limit = EVENT_STORE_LIMIT, filters = defaultFilters() } = {}) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('createEventStore: limit must be a positive integer');
  /** Ring of events; absolute index a lives at buffer[a % limit] while total − size ≤ a < total. */
  const buffer = [];
  let total = 0;
  let size = 0;
  let dropped = 0;
  let current = filters;
  let version = 0;

  /** Mutable internal rows: { kind: 'event' | 'separator', id, start, end, count, key }. A deque: rows[rowHead…]. */
  let rows = [];
  let rowHead = 0;

  const eventAt = (a) => buffer[a % limit];
  const lastRow = () => (rows.length > rowHead ? rows[rows.length - 1] : null);

  function compact() {
    if (rowHead > 1024 && rowHead * 2 > rows.length) {
      rows = rows.slice(rowHead);
      rowHead = 0;
    }
  }

  /** Adds the rows for the event at absolute index a (already stored). */
  function place(a) {
    const event = eventAt(a);
    if (event.category === 'gm' && event.type === 'restart') {
      rows.push({ kind: 'separator', id: a, start: a, end: a, count: 0, key: null });
    }
    if (!isVisible(event, current)) return;
    const key = groupKey(event);
    const last = lastRow();
    if (key !== null && last !== null && last.kind === 'event' && last.key === key) {
      last.count += 1;
      last.end = a;
      return;
    }
    rows.push({ kind: 'event', id: a, start: a, end: a, count: 1, key });
  }

  /** Drops the oldest event (absolute index a) from the rows: only the first rows can contain it. */
  function evict(a) {
    const event = eventAt(a);
    const visible = isVisible(event, current);
    while (rows.length > rowHead) {
      const first = rows[rowHead];
      if (first.end < a) { // defensive: a row older than the oldest event
        rowHead += 1;
        continue;
      }
      if (first.kind === 'separator' && first.start === a) {
        rowHead += 1;
        continue;
      }
      if (first.kind === 'event' && visible && first.start <= a) {
        first.count -= 1;
        first.start = a + 1;
        if (first.count <= 0) rowHead += 1;
      }
      break;
    }
    compact();
  }

  function rebuild() {
    rows = [];
    rowHead = 0;
    for (let a = total - size; a < total; a += 1) place(a);
  }

  function rowView(row) {
    const event = eventAt(row.end);
    if (row.kind === 'separator') {
      return Object.freeze({
        kind: 'separator', id: `s${row.id}`, count: 0, label: `Restart — game ${String(event.gameGen)}`,
        text: `Restart — game ${String(event.gameGen)}`, detail: null, tickText: formatTick(event.tick), at: event.at,
        category: null, categoryLabel: null, type: null, event: null,
      });
    }
    const { text, detail } = eventText(event);
    return Object.freeze({
      kind: 'event',
      id: `e${row.id}`,
      count: row.count,
      label: row.count > 1 ? `${text} ×${formatInteger(row.count)}` : text,
      text,
      detail,
      tickText: formatTick(event.tick),
      at: event.at,
      category: event.category,
      categoryLabel: hasOwn(CATEGORY_LABELS, event.category) ? CATEGORY_LABELS[event.category] : String(event.category),
      type: event.type,
      event,
    });
  }

  function noticeRow() {
    return Object.freeze({
      kind: 'notice', id: 'dropped', count: 0, label: `${formatInteger(dropped)} older events dropped`,
      text: `${formatInteger(dropped)} older events dropped`, detail: null, tickText: '—', at: null, category: null,
      categoryLabel: null, type: null, event: null,
    });
  }

  const store = {
    /**
     * Appends events in seq order (what Session `onEvents` delivers).
     * @param {ReadonlyArray<import('../../engine/contract/types.js').LogEvent>} events
     */
    append(events) {
      if (!Array.isArray(events) || events.length === 0) return;
      for (const event of events) {
        if (event === null || typeof event !== 'object') continue;
        if (size === limit) {
          evict(total - size);
          size -= 1;
          dropped += 1;
        }
        buffer[total % limit] = event;
        total += 1;
        size += 1;
        place(total - 1);
      }
      version += 1;
    },
    /** @param {EventFilters} next */
    setFilters(next) {
      if (next === current) return;
      current = next;
      rebuild();
      version += 1;
    },
    get filters() {
      return current;
    },
    /** Events kept. */
    get size() {
      return size;
    },
    /** Events dropped because the store was full. */
    get dropped() {
      return dropped;
    },
    /** Events ever appended. */
    get total() {
      return total;
    },
    /** Increments on every change, so the view can skip unchanged frames. */
    get version() {
      return version;
    },
    /** Kept events, oldest first (for tests and diagnostics). */
    events() {
      const out = [];
      for (let a = total - size; a < total; a += 1) out.push(eventAt(a));
      return out;
    },
    rowCount() {
      return (dropped > 0 ? 1 : 0) + (rows.length - rowHead);
    },
    /** @param {number} i  0 is the oldest row (the dropped notice when there is one) @returns {EventRow | null} */
    rowAt(i) {
      if (!Number.isInteger(i) || i < 0) return null;
      if (dropped > 0) {
        if (i === 0) return noticeRow();
        i -= 1;
      }
      const row = rows[rowHead + i];
      return row === undefined ? null : rowView(row);
    },
    /** Rows [start, end) for windowed rendering. */
    rows(start = 0, end = store.rowCount()) {
      const out = [];
      for (let i = Math.max(0, start); i < Math.min(end, store.rowCount()); i += 1) out.push(store.rowAt(i));
      return out;
    },
  };
  return store;
}

/** The category keys in display order, with labels, for the filter bar. */
export function filterOptions(filters) {
  const options = LOG_CATEGORIES.map((key) => Object.freeze({ key, label: CATEGORY_LABELS[key], on: filters[key] === true }));
  options.push(Object.freeze({ key: 'food', label: 'Food', on: filters.food === true }));
  return options;
}
