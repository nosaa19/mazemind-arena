// FE-4: the Event Log store — bound, dropped notice, separator, filters, grouping and row text (AC-53, AC-54, AC-69).
import { describe, expect, it } from 'vitest';
import { EVENT_STORE_LIMIT, LOG_EVENT_TYPES } from '../../engine/contract/constants.js';
import {
  createEventStore, defaultFilters, eventText, filterOptions, groupKey, isVisible, localTimeText, toggleFilter,
} from '../../ui/model/event-store.js';
import { createTestSession } from '../support/fake-time.js';
import { logEvent } from './fixtures.js';

const ev = (category, type, payload = {}, extras = {}) => logEvent(category, type, payload, extras);
const timeout = (role = 'runner', message = 'decideMove did not answer within 50 ms.') => ev(role, 'fallback', { reason: 'timeout', message });
const labels = (store) => store.rows().map((r) => r.label);

/** A sample payload and the exact row text for every LOG_EVENT_TYPES entry. */
const SAMPLES = {
  gm: {
    start: [{ seed: 42, config: {} }, 'Start — seed 42'],
    pause: [{}, 'Pause'],
    resume: [{}, 'Resume'],
    step: [{}, 'Step'],
    stop: [{}, 'Stop'],
    restart: [{ seed: 7, config: {} }, 'Restart — seed 7'],
    speed: [{ from: 1, to: 0.25 }, 'Speed 1× → 0.25×'],
    settings: [{ changes: { initialLives: [3, 5], maxTicks: [3000, null] } }, 'Settings: Initial lives 3 → 5; Maximum ticks 3,000 → unlimited'],
    algorithm_selected: [{ role: 'runner', kind: 'file', name: 'runner.js', size: 2150, sha256: 'a'.repeat(64) }, 'Runner algorithm: runner.js (File, 2.1 KB)'],
    map_new: [{ width: 15, height: 11 }, 'New map 15×11'],
    map_load: [{ name: 'Pinwheel', origin: 'bundled' }, 'Loaded map “Pinwheel” (bundled)'],
    map_import: [{ name: 'Mine', fileName: 'mine.json', outcome: 'applied', reason: null }, 'Imported map “Mine” from “mine.json”'],
    map_saved: [{ name: 'Mine' }, 'Saved map “Mine”'],
    map_exported: [{ name: 'Mine', fileName: 'Mine.json' }, 'Exported map “Mine” as Mine.json'],
    map_duplicated: [{ name: 'Mine copy', from: 'Mine' }, 'Duplicated map “Mine” as “Mine copy”'],
    map_deleted: [{ name: 'Mine' }, 'Deleted map “Mine”'],
    edit: [{ seq: 1, kind: 'stroke', tile: 'WALL', cells: [[1, 1, 'PATH', 'WALL'], [2, 1, 'PATH', 'WALL']], rejectedCells: [[3, 1, 'spawn_cell']], outcome: 'applied', reason: null },
      "Wall stroke: 2 cells changed; 1 cell rejected (a Wall can't go on a spawn cell)"],
    undo: [{ seq: 2, cells: [[1, 1, 'WALL', 'PATH']], rejectedCells: [], outcome: 'applied', reason: null }, 'Undo: 1 cell restored'],
    spawn_move: [{ seq: 3, role: 'virus', from: { x: 1, y: 1 }, to: { x: 4, y: 2 }, outcome: 'applied', reason: null }, 'Virus spawn moved (1, 1) → (4, 2)'],
    teleport: [{ seq: 4, role: 'runner', from: { x: 1, y: 1 }, to: { x: 4, y: 2 }, outcome: 'rejected', reason: 'wall' }, 'Teleport Runner to (4, 2) rejected: the target is a Wall'],
    freeze: [{ seq: 5, role: 'virus', on: true, outcome: 'applied' }, 'Freeze Virus'],
    manual: [{ seq: 6, role: 'runner', on: true, outcome: 'applied', otherTurnedOff: true }, 'Manual control on: Runner (the other agent released)'],
    manual_direction: [{ seq: 7, role: 'runner', action: 'LEFT', outcome: 'applied', reason: null }, 'Steer Runner LEFT'],
  },
  game: {
    capture: [{ swap: true, at: { x: 3, y: 4 }, runnerTo: { x: 1, y: 1 }, virusTo: { x: 9, y: 9 }, role: null }, 'Runner caught at (3, 4) (swap)'],
    life_lost: [{ livesLeft: 1, role: 'runner' }, 'Runner lost a life — 1 life left'],
    virus_captured: [{ at: { x: 3, y: 4 }, points: 200, virusTo: { x: 9, y: 9 }, role: 'virus' }, 'Virus captured at (3, 4) — +200'],
    displaced: [{ from: { x: 1, y: 1 }, to: { x: 1, y: 2 }, cause: 'respawn', role: 'virus' }, 'Virus displaced (1, 1) → (1, 2) (respawn)'],
    teleported: [{ from: { x: 1, y: 1 }, to: { x: 5, y: 5 }, role: 'runner' }, 'Runner teleported (1, 1) → (5, 5)'],
    food_collected: [{ at: { x: 2, y: 1 }, points: 10, role: 'runner' }, 'Food at (2, 1) — +10'],
    pellet_collected: [{ at: { x: 2, y: 1 }, points: 50, role: 'runner' }, 'Power pellet at (2, 1) — +50'],
    power_start: [{ ticks: 40, role: 'virus' }, 'Viruses vulnerable for 40 ticks'],
    power_end: [{ cause: 'expired', role: 'virus' }, 'Viruses no longer vulnerable (expired)'],
    game_end: [{ reason: 'runner_out_of_lives', score: 1230, lives: 0, role: null }, 'Game over: Runner out of lives'],
  },
  agent: {
    loaded: [{ name: 'runner.js', loadMs: 12.34, hasInit: true }, 'Loaded runner.js in 12.3 ms (with init)'],
    fallback: [{ reason: 'exception', message: 'x is not defined' }, 'fallback: exception'],
    invalid_move: [{ action: 'LEFT', source: 'algorithm', at: { x: 1, y: 1 } }, 'Invalid move LEFT at (1, 1) (algorithm)'],
    terminated: [{ streak: 2 }, 'Terminated at the hard limit (2 of 3 in a row)'],
    recovered: [{ contextIndex: 1 }, 'Recovered in a fresh context (#1)'],
    protocol_error: [{ detail: 'unknown message type' }, 'Protocol error: message ignored'],
    console: [{ level: 'warn', text: 'hello', truncated: true }, 'console.warn'],
    console_dropped: [{ count: 3 }, '3 console lines dropped (limit per tick reached)'],
  },
  system: {
    host_stall: [{ role: 'virus', lateMs: 41.25 }, 'Host stall (Virus)'],
    intervention_dropped: [{ seq: 9, kind: 'stroke', cause: 'stop' }, 'Dropped queued stroke #9 (Stop)'],
    render_error: [{ message: 'boom' }, 'Render error'],
    listener_error: [{ message: 'boom' }, 'Listener error'],
    sandbox_diagnostic: [{ role: 'runner', gaps: ['caches'], rngMismatch: true }, 'Runner sandbox diagnostic'],
  },
};

describe('row text (AC-54)', () => {
  it('every LOG_EVENT_TYPES entry has its own row text', () => {
    for (const [group, types] of Object.entries(LOG_EVENT_TYPES)) {
      expect(Object.keys(SAMPLES[group]).sort(), group).toEqual([...types].sort());
      for (const type of types) {
        const [payload, text] = SAMPLES[group][type];
        const category = group === 'agent' ? 'virus' : group;
        expect(eventText(ev(category, type, payload)).text, `${group}/${type}`).toBe(text);
      }
    }
  });

  it('names the Virus an event is about (several Viruses, rules 2.0.0)', () => {
    expect(eventText(ev('game', 'capture', { swap: false, by: [0, 2], at: { x: 3, y: 4 }, role: null })).text).toBe('Runner caught by Virus 1 and Virus 3 at (3, 4)');
    expect(eventText(ev('game', 'virus_captured', { index: 1, at: { x: 3, y: 4 }, points: 200, role: 'virus' })).text).toBe('Virus 2 captured at (3, 4) — +200');
    expect(eventText(ev('game', 'displaced', { index: 3, from: { x: 1, y: 1 }, to: { x: 1, y: 2 }, cause: 'edit', role: 'virus' })).text).toBe('Virus 4 displaced (1, 1) → (1, 2) (edit)');
    expect(eventText(ev('game', 'power_end', { cause: 'runner_captured', role: 'virus' })).text).toBe('Viruses no longer vulnerable (Runner caught)');
    expect(eventText(ev('game', 'power_end', { cause: 'virus_captured', role: 'virus' })).text).toBe('Viruses no longer vulnerable (all captured)');
    expect(eventText(ev('gm', 'freeze', { seq: 5, role: 'virus', index: 2, on: true, outcome: 'applied' })).text).toBe('Freeze Virus 3');
    expect(eventText(ev('gm', 'teleport', { seq: 4, role: 'virus', index: 1, from: { x: 1, y: 1 }, to: { x: 4, y: 2 }, outcome: 'applied', reason: null })).text)
      .toBe('Teleport Virus 2 (1, 1) → (4, 2)');
    // Agent events: a game-time Virus event carries its index; the load check is about the role.
    expect(eventText(ev('virus', 'fallback', { index: 2, reason: 'timeout', message: 'late' })).text).toBe('Virus 3: fallback: timeout');
    expect(eventText(ev('virus', 'loaded', { name: 'virus.js', loadMs: 5, hasInit: false })).text).toBe('Loaded virus.js in 5.0 ms');
    expect(eventText(ev('system', 'host_stall', { index: 1, role: 'virus', lateMs: 30 })).text).toBe('Host stall (Virus 2)');
  });

  it('details carry messages, console text and the game-end score', () => {
    expect(eventText(ev('runner', 'fallback', { reason: 'exception', message: 'x is not defined' })).detail).toBe('x is not defined');
    expect(eventText(ev('runner', 'console', { level: 'log', text: 'hi', truncated: true })).detail).toBe('hi … (truncated)');
    expect(eventText(ev('game', 'game_end', { reason: 'time_limit', score: 1230, lives: 2 })).detail).toBe('Score 1,230, 2 lives left');
    expect(eventText(ev('system', 'host_stall', { role: 'runner', lateMs: 41.25 })).detail).toBe('Timer 41.3 ms late — not charged to the algorithm');
    expect(eventText(ev('gm', 'map_import', { name: null, fileName: 'x.json', outcome: 'rejected', reason: 'invalid_json' })))
      .toEqual({ text: 'Import of “x.json” rejected', detail: 'The file is not valid JSON.' });
  });

  it('rejected interventions name the reason', () => {
    expect(eventText(ev('gm', 'edit', { kind: 'fill', tile: 'WALL', cells: [], rejectedCells: [[1, 1, 'spawn_cell']], outcome: 'rejected', reason: 'all_cells_rejected' })).text)
      .toBe("Wall fill rejected: a Wall can't go on a spawn cell");
    expect(eventText(ev('gm', 'undo', { cells: [], rejectedCells: [], outcome: 'rejected', reason: 'nothing_to_undo' })).text).toBe('Undo rejected: nothing to undo');
    expect(eventText(ev('gm', 'manual_direction', { role: 'virus', action: 'UP', outcome: 'rejected', reason: 'not_manual' })).text)
      .toBe('Steer Virus UP rejected: that agent is not under manual control');
  });

  it('a null tick shows as "—" (session actions in Ready or Ended)', () => {
    const store = createEventStore();
    store.append([ev('gm', 'map_new', { width: 7, height: 7 }, { tick: null, gameGen: null }), ev('gm', 'pause', {}, { tick: 12 })]);
    expect(store.rows().map((r) => r.tickText)).toEqual(['—', '12']);
  });

  it('rows carry the category label and local time of day', () => {
    const store = createEventStore();
    const at = '2026-11-22T10:04:05.000Z';
    store.append([ev('system', 'render_error', { message: 'x' }, { at })]);
    const [row] = store.rows();
    expect(row.categoryLabel).toBe('System');
    const d = new Date(at);
    const two = (n) => String(n).padStart(2, '0');
    expect(localTimeText(row.at)).toBe(`${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`);
    expect(localTimeText('not a date')).toBe('—');
  });
});

describe('bound and dropped notice (AC-54)', () => {
  it(`after ${EVENT_STORE_LIMIT + 1} events the store keeps ${EVENT_STORE_LIMIT} and shows a notice row with the dropped count`, () => {
    const store = createEventStore();
    const batch = [];
    for (let i = 1; i <= EVENT_STORE_LIMIT + 1; i += 1) batch.push({ seq: i, tick: i, at: '2026-11-22T10:00:00.000Z', category: 'gm', type: 'step', actor: 'gm', gameGen: 1, payload: {} });
    store.append(batch);
    expect(store.size).toBe(EVENT_STORE_LIMIT);
    expect(store.dropped).toBe(1);
    expect(store.total).toBe(EVENT_STORE_LIMIT + 1);
    expect(store.rowCount()).toBe(EVENT_STORE_LIMIT + 1);
    expect(store.rowAt(0)).toMatchObject({ kind: 'notice', label: '1 older events dropped' });
    expect(store.rowAt(1).event.seq).toBe(2); // the oldest kept event
    expect(store.rowAt(EVENT_STORE_LIMIT).event.seq).toBe(EVENT_STORE_LIMIT + 1);
    expect(store.events()[0].seq).toBe(2);
  });

  it('drops oldest first and keeps counting, in small batches too', () => {
    const store = createEventStore({ limit: 3 });
    for (let i = 0; i < 5; i += 1) store.append([ev('gm', 'step', {}, { tick: i })]);
    expect(store.size).toBe(3);
    expect(store.rows().map((r) => r.label)).toEqual(['2 older events dropped', 'Step', 'Step', 'Step']);
    expect(store.rows().slice(1).map((r) => r.tickText)).toEqual(['2', '3', '4']);
  });

  it('shrinks a group as its oldest members are dropped', () => {
    const store = createEventStore({ limit: 4 });
    store.append([timeout(), timeout(), timeout()]);
    expect(labels(store)).toEqual(['fallback: timeout ×3']);
    store.append([ev('gm', 'pause'), ev('gm', 'resume')]);
    expect(labels(store)).toEqual(['1 older events dropped', 'fallback: timeout ×2', 'Pause', 'Resume']);
    store.append([ev('gm', 'step'), ev('gm', 'step')]);
    expect(labels(store)).toEqual(['3 older events dropped', 'Pause', 'Resume', 'Step', 'Step']);
  });

  it('rejects a bad limit', () => {
    expect(() => createEventStore({ limit: 0 })).toThrow(RangeError);
  });
});

describe('restart separator (AC-54)', () => {
  it('adds a separator before each gm restart and never clears the log', () => {
    const store = createEventStore();
    store.append([ev('gm', 'start', { seed: 1 }), timeout(), ev('gm', 'restart', { seed: 1 }, { gameGen: 2 }), timeout()]);
    expect(store.rows().map((r) => r.kind)).toEqual(['event', 'event', 'separator', 'event', 'event']);
    expect(store.rowAt(2).label).toBe('Restart — game 2');
    expect(store.size).toBe(4);
  });

  it('the separator stays visible when GM events are filtered out, and breaks a group', () => {
    const store = createEventStore({ filters: toggleFilter(defaultFilters(), 'gm') });
    store.append([timeout(), ev('gm', 'restart', { seed: 1 }, { gameGen: 2 }), timeout()]);
    expect(labels(store)).toEqual(['fallback: timeout', 'Restart — game 2', 'fallback: timeout']);
  });

  it('is dropped with its restart event', () => {
    const store = createEventStore({ limit: 2 });
    store.append([ev('gm', 'restart', { seed: 1 }, { gameGen: 2 }), ev('gm', 'step'), ev('gm', 'step')]);
    expect(store.rows().map((r) => r.kind)).toEqual(['notice', 'event', 'event']);
  });
});

describe('filters (AC-54)', () => {
  it('show every category but hide food and pellet collection by default', () => {
    const filters = defaultFilters();
    expect(filters).toEqual({ gm: true, game: true, runner: true, virus: true, system: true, food: false });
    expect(isVisible(ev('game', 'food_collected'), filters)).toBe(false);
    expect(isVisible(ev('game', 'pellet_collected'), filters)).toBe(false);
    expect(isVisible(ev('game', 'capture'), filters)).toBe(true);
    expect(isVisible(ev('game', 'food_collected'), toggleFilter(filters, 'food'))).toBe(true);
    expect(isVisible(ev('game', 'food_collected'), toggleFilter(toggleFilter(filters, 'food'), 'game'))).toBe(false);
  });

  it('filter by category, and a change rebuilds the rows from every kept event', () => {
    const store = createEventStore();
    store.append([ev('gm', 'pause'), ev('runner', 'loaded', { name: 'a.js', loadMs: 1, hasInit: false }), ev('game', 'food_collected', { at: { x: 1, y: 1 }, points: 10 }), ev('system', 'render_error', { message: 'x' })]);
    expect(store.rows().map((r) => r.category)).toEqual(['gm', 'runner', 'system']);
    const before = store.version;
    store.setFilters(toggleFilter(toggleFilter(store.filters, 'runner'), 'food'));
    expect(store.version).toBeGreaterThan(before);
    expect(store.rows().map((r) => r.category)).toEqual(['gm', 'game', 'system']);
    store.setFilters(store.filters); // same object: nothing to do
    expect(filterOptions(store.filters).map((o) => `${o.label}:${o.on}`)).toEqual(['GM:true', 'Game:true', 'Runner:false', 'Virus:true', 'System:true', 'Food:true']);
    expect(toggleFilter(store.filters, 'nope')).toBe(store.filters);
  });
});

describe('grouping (AC-54, data-model §8)', () => {
  it('groups consecutive identical agent events with an exact count', () => {
    const store = createEventStore();
    store.append(Array.from({ length: 12 }, () => timeout()));
    expect(store.rowCount()).toBe(1);
    expect(store.rowAt(0)).toMatchObject({ label: 'fallback: timeout ×12', count: 12, text: 'fallback: timeout', detail: 'decideMove did not answer within 50 ms.' });
  });

  it('keeps grouping across hidden events, but not across a visible one', () => {
    const store = createEventStore();
    store.append([timeout(), ev('game', 'food_collected', { at: { x: 1, y: 1 }, points: 10 }), timeout(), ev('gm', 'pause'), timeout()]);
    expect(labels(store)).toEqual(['fallback: timeout ×2', 'Pause', 'fallback: timeout']);
  });

  it('does not group different roles, types, reasons, messages or console text', () => {
    const store = createEventStore();
    store.append([
      timeout('runner'), timeout('virus'),
      ev('virus', 'fallback', { reason: 'exception', message: 'decideMove did not answer within 50 ms.' }),
      ev('virus', 'fallback', { reason: 'exception', message: 'x is not defined' }),
      ev('virus', 'console', { level: 'log', text: 'a', truncated: false }), ev('virus', 'console', { level: 'log', text: 'a', truncated: false }),
      ev('virus', 'console', { level: 'log', text: 'b', truncated: false }),
    ]);
    expect(labels(store)).toEqual(['fallback: timeout', 'fallback: timeout', 'fallback: exception', 'fallback: exception', 'console.log ×2', 'console.log']);
  });

  it('F-2: groups timeouts whatever their messages say, and shows the latest message', () => {
    const store = createEventStore();
    store.append([
      timeout('runner', 'decideMove took 61.2 ms; the decision timeout is 50 ms.'),
      timeout('runner', 'decideMove did not answer within 50 ms.'),
      timeout('runner', 'decideMove took 75.9 ms; the decision timeout is 50 ms.'),
    ]);
    expect(store.rowCount()).toBe(1);
    expect(store.rowAt(0)).toMatchObject({ label: 'fallback: timeout ×3', count: 3, detail: 'decideMove took 75.9 ms; the decision timeout is 50 ms.' });
    // The other reasons still compare messages (data-model §8), and a timeout of the other role is its own row.
    store.append([timeout('virus', 'a'), ev('runner', 'fallback', { reason: 'invalid_return', message: 'returned undefined' }), ev('runner', 'fallback', { reason: 'invalid_return', message: 'returned number' })]);
    expect(labels(store)).toEqual(['fallback: timeout ×3', 'fallback: timeout', 'fallback: invalid_return', 'fallback: invalid_return']);
    expect(groupKey(timeout('runner', 'x'))).toBe(groupKey(timeout('runner', 'y')));
    expect(groupKey(timeout('runner', 'x'))).not.toBe(groupKey(timeout('virus', 'x')));
  });

  it('never groups GM or game events', () => {
    const store = createEventStore();
    store.append([ev('gm', 'step'), ev('gm', 'step'), ev('game', 'life_lost', { livesLeft: 2 }), ev('game', 'life_lost', { livesLeft: 2 })]);
    expect(store.rowCount()).toBe(4);
    expect(groupKey(ev('gm', 'step'))).toBeNull();
  });

  it('groups consecutive host stalls of one role (PRD edge cases: background tab)', () => {
    const store = createEventStore();
    store.append([ev('system', 'host_stall', { role: 'runner', lateMs: 30 }), ev('system', 'host_stall', { role: 'runner', lateMs: 900 }), ev('system', 'host_stall', { role: 'virus', lateMs: 30 })]);
    expect(labels(store)).toEqual(['Host stall (Runner) ×2', 'Host stall (Virus)']);
    expect(store.rowAt(0).detail).toContain('900.0 ms');
  });

  it('a growing group keeps its row id', () => {
    const store = createEventStore();
    store.append([timeout()]);
    const id = store.rowAt(0).id;
    store.append([timeout()]);
    expect(store.rowAt(0)).toMatchObject({ id, count: 2 });
  });
});

describe('fed by a real session', () => {
  it('stores every event once, in seq order', () => {
    const t = createTestSession();
    const store = createEventStore();
    t.session.subscribe({ onEvents: (events) => store.append(events) });
    t.session.start();
    t.runToTick(5);
    t.session.restart();
    t.runToTick(2);
    t.session.stop();
    const seqs = store.events().map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(store.size).toBe(t.events.length);
    expect(store.rows().filter((r) => r.kind === 'separator')).toHaveLength(1);
    expect(store.rows().every((r) => typeof r.label === 'string' && r.label.length > 0)).toBe(true);
  });
});
