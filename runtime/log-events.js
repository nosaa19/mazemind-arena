// Log events (api-contract §F; AC-53, AC-54). Builds LogEvents with a session-wide `seq` from 1, an ISO time from
// the injected clock (taken outside the engine) and `actor: "gm"` for every gm event. Events are buffered and
// handed to subscribers once per runtime turn by the session.
import { LOG_EVENT_TYPES } from '../engine/contract/constants.js';

const TYPES_BY_CATEGORY = Object.freeze({
  gm: LOG_EVENT_TYPES.gm,
  game: LOG_EVENT_TYPES.game,
  runner: LOG_EVENT_TYPES.agent,
  virus: LOG_EVENT_TYPES.agent,
  system: LOG_EVENT_TYPES.system,
});

const GAME_TYPES = new Set(LOG_EVENT_TYPES.game);

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

/** Plain JSON data only, so an event never shares a mutable object with the engine or a caller. */
function copyPayload(payload) {
  if (payload === undefined || payload === null) return {};
  return JSON.parse(JSON.stringify(payload));
}

/**
 * @param {{ clock: import('../engine/contract/types.js').Clock }} options
 */
export function createEventLog({ clock }) {
  let seq = 0;
  let buffer = [];

  /**
   * @param {'gm' | 'game' | 'runner' | 'virus' | 'system'} category
   * @param {string} type one of LOG_EVENT_TYPES for the category
   * @param {object} [payload]
   * @param {{ tick?: number | null, gameGen?: number | null }} [where]
   * @returns {import('../engine/contract/types.js').LogEvent}
   */
  function emit(category, type, payload, where) {
    const allowed = Object.prototype.hasOwnProperty.call(TYPES_BY_CATEGORY, category) ? TYPES_BY_CATEGORY[category] : null;
    if (allowed === null || !allowed.includes(type)) {
      // A programming error: the catalogue is closed (§F), so an unknown pair must never reach the Event Log.
      throw new TypeError(`Unknown log event ${String(category)}/${String(type)}`);
    }
    seq += 1;
    const event = deepFreeze({
      seq,
      tick: where !== undefined && where.tick !== undefined ? where.tick : null,
      at: clock.wallTimeIso(),
      category,
      type,
      actor: category === 'gm' ? 'gm' : null,
      gameGen: where !== undefined && where.gameGen !== undefined ? where.gameGen : null,
      payload: copyPayload(payload),
    });
    buffer.push(event);
    return event;
  }

  /** @returns {import('../engine/contract/types.js').LogEvent[]} the buffered events, in seq order; clears the buffer */
  function drain() {
    const out = buffer;
    buffer = [];
    return out;
  }

  return {
    emit,
    drain,
    get size() {
      return buffer.length;
    },
    get lastSeq() {
      return seq;
    },
  };
}

/**
 * Maps an engine event to the Event Log (§F). Game types become category `game` with payload `data + role`;
 * `invalid_move` becomes an agent event of its mover. The internal `manual` event (decision E-1) maps to null:
 * it only feeds the gm `manual` payload's `otherTurnedOff` and never reaches the log as a game event.
 * @param {import('../engine/contract/types.js').EngineEvent} event
 * @returns {{ category: string, type: string, payload: object } | null}
 */
export function engineEventToLog(event) {
  if (GAME_TYPES.has(event.type)) return { category: 'game', type: event.type, payload: { ...event.data, role: event.role } };
  if (event.type === 'invalid_move' && (event.role === 'runner' || event.role === 'virus')) {
    return { category: event.role, type: 'invalid_move', payload: { ...event.data } };
  }
  return null;
}
