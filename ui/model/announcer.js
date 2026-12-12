// The hidden screen-reader announcer (AC-54, AC-71): lifecycle changes, captures, game end and agent status
// changes, at most one announcement per ANNOUNCE_MIN_INTERVAL_MS (1 s).
//
// Messages are offered under a key. A newer message replaces an older one with the same key that has not been
// spoken yet, and when the interval allows, everything waiting is spoken as one announcement, in offer order.
// "State" keys (the lifecycle, each agent's status) also drop a message equal to what was last spoken for that key,
// so a status that flips Fallback → OK within one second announces nothing. The announcer keeps no timer: the view
// calls take(now) once per frame.
import { ANNOUNCE_MIN_INTERVAL_MS, ROLES } from '../../engine/contract/constants.js';
import { agentLabel, formatCell, roleLabel } from './format.js';
import { statusLabel } from './players.js';
import { END_REASON_LABELS } from './status.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/**
 * @param {{ minIntervalMs?: number }} [options]
 */
export function createAnnouncer({ minIntervalMs = ANNOUNCE_MIN_INTERVAL_MS } = {}) {
  /** key → { text, state } in offer order */
  let waiting = new Map();
  const spoken = new Map();
  let lastAt = null;

  return {
    /**
     * Queues a message.
     * @param {string} key
     * @param {string} text
     * @param {{ state?: boolean }} [options]   state: drop it if it equals what was last spoken for this key
     */
    offer(key, text, { state = false } = {}) {
      if (typeof text !== 'string' || text === '') return;
      waiting.delete(key);
      waiting.set(key, { text, state });
    },
    /** Offers a list from announcementsFromView / announcementsFromEvents. */
    offerAll(items) {
      for (const item of items) this.offer(item.key, item.text, { state: item.state === true });
    },
    /**
     * The text to speak now, or null: nothing is waiting, or the last announcement was less than the interval ago.
     * @param {number} now   a monotonic time in ms
     */
    take(now) {
      if (lastAt !== null && now - lastAt < minIntervalMs) return null;
      const parts = [];
      for (const [key, item] of waiting) {
        if (item.state && spoken.get(key) === item.text) continue;
        parts.push(item.text);
        spoken.set(key, item.text);
      }
      waiting = new Map();
      if (parts.length === 0) return null;
      lastAt = now;
      return parts.join(' ');
    },
    /** True while something is waiting (the view keeps its frame loop running until it is spoken). */
    get pending() {
      return waiting.size > 0;
    },
  };
}

/** The lifecycle as one sentence, for the announcer. */
export function lifecycleAnnouncement(view) {
  switch (view.lifecycle) {
    case 'ready': return 'Ready.';
    case 'running': return view.pausePending ? 'Pausing.' : 'Running.';
    case 'paused': return 'Paused.';
    case 'ended': {
      const reason = view.endReason !== null && hasOwn(END_REASON_LABELS, view.endReason) ? END_REASON_LABELS[view.endReason] : 'ended';
      return `Game over: ${reason}.`;
    }
    default: return '';
  }
}

/**
 * Announcements from a view change: the lifecycle (including "Pausing" and a Restart) and each agent's status.
 * @param {import('../../engine/contract/types.js').SessionView | null} prev
 * @param {import('../../engine/contract/types.js').SessionView} next
 * @returns {Array<{ key: string, text: string, state: boolean }>}
 */
export function announcementsFromView(prev, next) {
  if (prev === null || prev === undefined || prev === next) return [];
  const out = [];
  const restarted = next.gameGen !== prev.gameGen && prev.lifecycle !== 'ready';
  if (restarted) out.push({ key: 'lifecycle', text: 'Game restarted.', state: false });
  else if (next.lifecycle !== prev.lifecycle || next.pausePending !== prev.pausePending) {
    out.push({ key: 'lifecycle', text: lifecycleAnnouncement(next), state: true });
  }
  for (const role of ROLES) {
    const before = prev.agents[role].status;
    const after = next.agents[role].status;
    if (before !== after) out.push({ key: `status:${role}`, text: `${roleLabel(role)}: ${statusLabel(after)}.`, state: true });
  }
  return out;
}

/**
 * Announcements from log events: captures. (Game end is announced from the lifecycle, with its reason.)
 * @param {ReadonlyArray<import('../../engine/contract/types.js').LogEvent>} events
 * @returns {Array<{ key: string, text: string, state: boolean }>}
 */
export function announcementsFromEvents(events) {
  const out = [];
  for (const event of events) {
    if (event.category !== 'game') continue;
    if (event.type === 'capture') out.push({ key: `capture:${event.seq}`, text: `Runner caught at ${formatCell(event.payload.at)}.`, state: false });
    else if (event.type === 'virus_captured') {
      const name = agentLabel('virus', Number.isInteger(event.payload.index) ? event.payload.index : null);
      out.push({ key: `capture:${event.seq}`, text: `${name} captured at ${formatCell(event.payload.at)}.`, state: false });
    }
  }
  return out;
}
