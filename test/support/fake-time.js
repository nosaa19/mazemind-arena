// Fake time for runtime tests (test-strategy §2 "Fake time"; ADR-008).
//
// createFakeTime() gives an injected Clock and Scheduler plus controls:
//   advance(ms) / advanceTo(t)  move time forward, running each due timer at its own due time
//   runDue()                    run every timer already due at the current time (after a jump)
//   jump(ms)                    move time WITHOUT running timers: a stalled main thread (AC-83)
//   runAll(limit)               run every timer in order until none remain (throws past `limit`)
//   runUntil(predicate, limit)  run timers in order until predicate() holds
//
// Order is deterministic: by due time, then by insertion. `defer(fn)` is a timer due now, so it runs after every
// timer that is already due, like the browser's setTimeout(fn, 0).
//
// Nothing here reads the real clock (no Date, no performance), so the AC-1 purity test can stub those globals
// while a game plays on fake time. createTestSession() wires the real createSession to fake time (BE-15).
import { createSession } from '../../runtime/index.js';
import { DEFAULT_MAP, TEST_SEED } from './configs.js';
import { createFakeExecutorFactory } from './fake-executor.js';

/** 2026-11-22T00:00:00.000Z: the wall-clock epoch that fake time 0 maps to. */
export const FAKE_EPOCH_MS = 1795305600000;

const MS_PER_DAY = 86400000;
const pad = (n, width) => String(n).padStart(width, '0');

/**
 * ISO 8601 UTC text for epoch milliseconds, computed with integer arithmetic only (days-from-civil inverse).
 * @param {number} epochMs
 * @returns {string}
 */
export function isoFromEpochMs(epochMs) {
  const ms = Math.floor(epochMs);
  const days = Math.floor(ms / MS_PER_DAY);
  let rem = ms - days * MS_PER_DAY;
  const hh = Math.floor(rem / 3600000);
  rem -= hh * 3600000;
  const mi = Math.floor(rem / 60000);
  rem -= mi * 60000;
  const ss = Math.floor(rem / 1000);
  const mss = rem - ss * 1000;
  // Howard Hinnant's civil_from_days.
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}T${pad(hh, 2)}:${pad(mi, 2)}:${pad(ss, 2)}.${pad(mss, 3)}Z`;
}

/**
 * @param {{ start?: number, epochMs?: number }} [options]
 */
export function createFakeTime({ start = 0, epochMs = FAKE_EPOCH_MS } = {}) {
  let now = start;
  let insertion = 0;
  /** @type {Map<number, { id: number, due: number, order: number, fn: () => void }>} */
  const timers = new Map();
  let ran = 0;

  function add(fn, ms) {
    if (typeof fn !== 'function') throw new TypeError('fake scheduler: callback must be a function');
    const delay = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0;
    insertion += 1;
    const timer = { id: insertion, due: now + delay, order: insertion, fn };
    timers.set(timer.id, timer);
    return Object.freeze({ id: timer.id });
  }

  function next() {
    let best = null;
    for (const t of timers.values()) {
      if (best === null || t.due < best.due || (t.due === best.due && t.order < best.order)) best = t;
    }
    return best;
  }

  function runTimer(t) {
    timers.delete(t.id);
    if (t.due > now) now = t.due;
    ran += 1;
    t.fn();
  }

  const clock = Object.freeze({
    now: () => now,
    wallTimeIso: () => isoFromEpochMs(epochMs + now),
  });

  const scheduler = Object.freeze({
    setTimeout: (fn, ms) => add(fn, ms),
    clearTimeout: (handle) => {
      if (handle !== null && typeof handle === 'object' && typeof handle.id === 'number') timers.delete(handle.id);
    },
    defer: (fn) => add(fn, 0),
  });

  const DEFAULT_LIMIT = 1000000;

  return {
    clock,
    scheduler,
    /** Current fake time in ms. */
    get now() {
      return now;
    },
    /** Live (scheduled, not yet run or cleared) timers. */
    get pendingCount() {
      return timers.size;
    },
    /** Callbacks run so far. */
    get ranCount() {
      return ran;
    },
    /** Due time of the next timer, or null. */
    nextDue() {
      const t = next();
      return t === null ? null : t.due;
    },
    /** Moves time to `t`, running each timer due on the way at its own due time. */
    advanceTo(t, limit = DEFAULT_LIMIT) {
      let count = 0;
      for (let timer = next(); timer !== null && timer.due <= t; timer = next()) {
        count += 1;
        if (count > limit) throw new Error(`fake time: more than ${limit} callbacks before ${t}`);
        runTimer(timer);
      }
      if (t > now) now = t;
      return count;
    },
    advance(ms, limit = DEFAULT_LIMIT) {
      return this.advanceTo(now + ms, limit);
    },
    /** Runs every timer due at the current time, in order, without moving time. */
    runDue(limit = DEFAULT_LIMIT) {
      return this.advanceTo(now, limit);
    },
    /** Moves time forward WITHOUT running any timer (a stalled host, AC-83). */
    jump(ms) {
      if (!(typeof ms === 'number' && Number.isFinite(ms) && ms >= 0)) throw new TypeError('jump(ms) needs ms >= 0');
      now += ms;
    },
    /** Runs timers in order until none remain. Throws if more than `limit` run (a game that never ends). */
    runAll(limit = DEFAULT_LIMIT) {
      let count = 0;
      for (let timer = next(); timer !== null; timer = next()) {
        count += 1;
        if (count > limit) throw new Error(`fake time: runAll exceeded ${limit} callbacks`);
        runTimer(timer);
      }
      return count;
    },
    /** Runs timers in order until `predicate()` is true (checked before each timer). Returns whether it held. */
    runUntil(predicate, limit = DEFAULT_LIMIT) {
      let count = 0;
      while (!predicate()) {
        const timer = next();
        if (timer === null) return false;
        count += 1;
        if (count > limit) throw new Error(`fake time: runUntil exceeded ${limit} callbacks`);
        runTimer(timer);
      }
      return true;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Session driver (test-strategy §2 "Session driver"): the real createSession on fake time.
// ---------------------------------------------------------------------------------------------------------------

/**
 * Wires the real createSession to fake time and an executor factory, and collects every LogEvent.
 *
 * @param {object} [options]
 * @param {import('../../engine/contract/types.js').ExecutorFactory
 *   | ((ports: { clock: object, scheduler: object }) => import('../../engine/contract/types.js').ExecutorFactory)} [options.executors]
 *   an executor factory, or a function building one from the fake ports; default: the scripted fake executor
 * @param {Record<string, object>} [options.scripts] extra scripts for the default fake executor
 * @param {Partial<import('../../engine/contract/types.js').GameConfig>} [options.config]
 * @param {import('../../engine/contract/types.js').MapData} [options.map] default: maps/default.json
 * @param {{ name: string, origin: 'bundled', bundledId: string }} [options.mapMeta]
 * @param {number} [options.seed] default: TEST_SEED
 */
export function createTestSession({ executors, scripts = {}, config, map, mapMeta, seed } = {}) {
  const time = createFakeTime();
  const ports = { clock: time.clock, scheduler: time.scheduler };
  let factory;
  if (executors === undefined) factory = createFakeExecutorFactory({ ...ports, scripts });
  else if (typeof executors === 'function') factory = executors(ports);
  else factory = executors;
  const session = createSession({
    clock: time.clock,
    scheduler: time.scheduler,
    executorFactory: factory,
    initialMap: map ?? DEFAULT_MAP,
    initialMapMeta: mapMeta ?? { name: (map ?? DEFAULT_MAP).name ?? 'Test map', origin: 'bundled', bundledId: 'default' },
    seed: seed ?? TEST_SEED,
    config,
  });
  const events = [];
  const batches = [];
  let changes = 0;
  session.subscribe({
    onEvents(batch) {
      batches.push(batch);
      events.push(...batch);
    },
    onChange() {
      changes += 1;
    },
  });
  return {
    session,
    time,
    factory,
    events,
    batches,
    get changes() {
      return changes;
    },
    /** Events of one category (and optionally one type). */
    eventsOf(category, type) {
      return events.filter((e) => e.category === category && (type === undefined || e.type === type));
    },
    /** Agent `fallback` events of a role with one reason. */
    fallbacks(role, reason) {
      return events.filter((e) => e.category === role && e.type === 'fallback' && (reason === undefined || e.payload.reason === reason));
    },
    view() {
      return session.getView();
    },
    /** Runs timers until the game reaches `tick` (or stops ticking). */
    runToTick(tick, limit = 1000000) {
      return time.runUntil(() => {
        const game = session.getView().game;
        return game !== null && game.tick >= tick;
      }, limit);
    },
    /** Runs timers until the lifecycle is `lifecycle`. */
    runUntilLifecycle(lifecycle, limit = 1000000) {
      return time.runUntil(() => session.getView().lifecycle === lifecycle, limit);
    },
  };
}
