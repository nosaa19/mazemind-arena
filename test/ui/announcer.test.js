// FE-4: the hidden announcer — lifecycle, captures, game end and status changes, at most once per second (AC-54, AC-71).
import { describe, expect, it } from 'vitest';
import { ANNOUNCE_MIN_INTERVAL_MS } from '../../engine/contract/constants.js';
import { announcementsFromEvents, announcementsFromView, createAnnouncer, lifecycleAnnouncement } from '../../ui/model/announcer.js';
import { createTestSession } from '../support/fake-time.js';
import { logEvent, makeView } from './fixtures.js';

describe('createAnnouncer', () => {
  it('speaks at most once per second', () => {
    const a = createAnnouncer();
    expect(ANNOUNCE_MIN_INTERVAL_MS).toBe(1000);
    a.offer('lifecycle', 'Running.');
    expect(a.take(0)).toBe('Running.');
    a.offer('capture:1', 'Runner caught at (3, 4).');
    expect(a.take(500)).toBeNull();
    expect(a.pending).toBe(true);
    expect(a.take(999)).toBeNull();
    expect(a.take(1000)).toBe('Runner caught at (3, 4).');
    expect(a.pending).toBe(false);
    expect(a.take(5000)).toBeNull(); // nothing waiting
  });

  it('never makes more than one announcement in any 1-second window, however much is offered', () => {
    const a = createAnnouncer();
    const spokenAt = [];
    for (let now = 0; now < 10000; now += 16) {
      a.offer(`capture:${now}`, `Event at ${now}.`);
      if (a.take(now) !== null) spokenAt.push(now);
    }
    for (let i = 1; i < spokenAt.length; i += 1) expect(spokenAt[i] - spokenAt[i - 1]).toBeGreaterThanOrEqual(1000);
    expect(spokenAt.length).toBeGreaterThanOrEqual(9);
  });

  it('joins what waited into one announcement; a newer text for a key replaces the older one', () => {
    const a = createAnnouncer();
    a.offer('capture:1', 'Runner caught at (1, 1).');
    expect(a.take(0)).toBe('Runner caught at (1, 1).');
    a.offer('lifecycle', 'Pausing.', { state: true });
    a.offer('status:virus', 'Virus: Fallback.', { state: true });
    a.offer('lifecycle', 'Paused.', { state: true }); // replaces "Pausing." and is now the newest
    a.offer('empty', ''); // ignored
    expect(a.take(400)).toBeNull();
    expect(a.take(1000)).toBe('Virus: Fallback. Paused.');
  });

  it('drops a state message equal to what was last spoken for its key', () => {
    const a = createAnnouncer();
    a.offer('status:runner', 'Runner: OK.', { state: true });
    expect(a.take(0)).toBe('Runner: OK.');
    a.offer('status:runner', 'Runner: Fallback.', { state: true });
    a.offer('status:runner', 'Runner: OK.', { state: true }); // flipped back within the second
    expect(a.take(1000)).toBeNull();
    // Non-state messages repeat freely.
    a.offer('capture:1', 'Runner caught at (1, 1).');
    expect(a.take(1000)).toBe('Runner caught at (1, 1).');
    a.offer('capture:2', 'Runner caught at (1, 1).');
    expect(a.take(2000)).toBe('Runner caught at (1, 1).');
  });

  it('respects a custom interval', () => {
    const a = createAnnouncer({ minIntervalMs: 50 });
    a.offer('k', 'One.');
    a.take(0);
    a.offer('k', 'Two.');
    expect(a.take(50)).toBe('Two.');
  });
});

describe('what is announced', () => {
  it('lifecycle changes, including Pausing and the end reason', () => {
    expect(lifecycleAnnouncement(makeView('ready'))).toBe('Ready.');
    expect(lifecycleAnnouncement(makeView('running', { pausePending: true }))).toBe('Pausing.');
    expect(lifecycleAnnouncement(makeView('ended', { endReason: 'all_food_collected' }))).toBe('Game over: All food collected.');
    const running = makeView('running');
    expect(announcementsFromView(makeView('ready'), running)).toEqual([{ key: 'lifecycle', text: 'Running.', state: true }]);
    expect(announcementsFromView(running, makeView('running', { pausePending: true }))).toEqual([{ key: 'lifecycle', text: 'Pausing.', state: true }]);
    expect(announcementsFromView(running, makeView('paused'))[0].text).toBe('Paused.');
    expect(announcementsFromView(running, makeView('ended', { endReason: 'time_limit' }))[0].text).toBe('Game over: Time limit reached.');
  });

  it('a Restart', () => {
    const ended = makeView('ended');
    const restarted = makeView('running', { gameGen: 2 });
    expect(announcementsFromView(ended, restarted)).toEqual([{ key: 'lifecycle', text: 'Game restarted.', state: false }]);
  });

  it('agent status changes', () => {
    const before = makeView('running', { agents: { runner: { status: 'ok' } } });
    const after = makeView('running', { agents: { runner: { status: 'disabled' } } });
    expect(announcementsFromView(before, after)).toEqual([{ key: 'status:runner', text: 'Runner: Disabled — timeouts.', state: true }]);
  });

  it('nothing for the first view or an unchanged one', () => {
    const view = makeView('running');
    expect(announcementsFromView(null, view)).toEqual([]);
    expect(announcementsFromView(view, view)).toEqual([]);
  });

  it('captures from game events, and nothing for other events', () => {
    const items = announcementsFromEvents([
      logEvent('game', 'capture', { swap: false, at: { x: 3, y: 4 }, role: null }, { seq: 10 }),
      logEvent('game', 'virus_captured', { at: { x: 5, y: 5 }, points: 200, role: 'virus' }, { seq: 11 }),
      logEvent('game', 'food_collected', { at: { x: 1, y: 1 }, points: 10 }, { seq: 12 }),
      logEvent('gm', 'pause', {}, { seq: 13 }),
    ]);
    expect(items.map((i) => i.text)).toEqual(['Runner caught at (3, 4).', 'Virus captured at (5, 5).']);
  });
});

describe('driven by a real session', () => {
  it('announces the game as it happens, never twice in a second', () => {
    const t = createTestSession();
    const a = createAnnouncer();
    let prev = t.view();
    const spoken = [];
    const frame = () => {
      const next = t.view();
      a.offerAll(announcementsFromView(prev, next));
      prev = next;
      const text = a.take(t.time.now);
      if (text !== null) spoken.push([t.time.now, text]);
    };
    t.session.subscribe({ onEvents: (events) => a.offerAll(announcementsFromEvents(events)) });
    t.session.start();
    frame();
    for (let i = 0; i < 400; i += 1) {
      t.time.advance(16);
      frame();
    }
    t.session.pause();
    frame();
    t.time.advance(2000);
    frame();
    expect(spoken[0][1]).toBe('Running.');
    expect(spoken[spoken.length - 1][1]).toContain('Paused.');
    for (let i = 1; i < spoken.length; i += 1) expect(spoken[i][0] - spoken[i - 1][0]).toBeGreaterThanOrEqual(1000);
  });
});
