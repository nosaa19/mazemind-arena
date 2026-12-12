// Smooth movement (AC-48): agents glide at a steady pace between ticks, meet before a capture sends them home, and
// snap on teleports.
import { describe, expect, it } from 'vitest';
import { MOTION_SETTLE_MS } from '../../engine/contract/constants.js';
import { speedAllows } from '../../engine/index.js';
import { createMotion } from '../../ui/model/motion.js';
import { createRenderSnapshot } from '../../ui/model/render-snapshot.js';
import { createTestSession } from '../support/fake-time.js';
import { logEvent, makeView } from './fixtures.js';

const FRAME = 1000 / 60;
const between = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** A motion fed with hand-made positions: show([runner, ...viruses], now, options). */
function player({ speed = 1, percent = 75, map } = {}) {
  const motion = createMotion();
  let snapshot = null;
  let tick = 0;
  return {
    motion,
    show([runner, ...viruses], now, { events = [], lifecycle = 'running', gameGen = 1, game = {}, vulnerable = [] } = {}) {
      tick += 1;
      const view = makeView(lifecycle, {
        speed, gameGen, ...(map === undefined ? {} : { map }),
        game: { tick, virusSpeedPercent: percent, runner: { x: runner[0], y: runner[1] }, viruses: viruses.map(([x, y], i) => ({ x, y, vulnerable: vulnerable[i] === true })), ...game },
      });
      snapshot = createRenderSnapshot(view, snapshot, events);
      motion.update(snapshot, now);
    },
  };
}

describe('a steady pace', () => {
  it.each([[25, 1], [40, 1], [67, 1], [75, 0.25], [75, 0.5], [75, 1], [75, 4], [90, 2], [100, 1]].map(([percent, speed]) => ({ percent, speed })))(
    'a Virus at $percent% and $speed× glides without stopping, though it skips ticks', ({ percent, speed }) => {
      const p = player({ speed, percent });
      const tickMs = 125 / speed;
      // Ticks come a little late, by a different amount each time; frames come 60 times a second.
      const late = (n) => ((n * 7919) % 13) / 13 * Math.min(4, tickMs / 8);
      const steps = [];
      let x = 0;
      let tick = -1;
      let drawn = null;
      p.show([[1, 1], [0, 1]], 0);
      const cellsPerMs = percent / 100 / tickMs;
      for (let now = 0; now < tickMs * 120; now += FRAME) {
        while ((tick + 1) * tickMs + late(tick + 1) <= now) {
          tick += 1;
          if (speedAllows(tick, percent)) x += 1;
          p.show([[1, 1], [x, 1]], now);
        }
        const at = p.motion.position('virus', now).x;
        // After a short start: how far each frame moves it, compared with what its speed says.
        if (tick > 12 && drawn !== null) steps.push((at - drawn) / (cellsPerMs * FRAME));
        drawn = at;
        expect(x - at).toBeLessThan(1 + percent / 100 + 0.3); // and it is never far behind the game
      }
      // It never stops and never darts, and all but a few frames are on pace (a late tick can cost one part of a frame).
      expect(Math.min(...steps)).toBeGreaterThan(0.45);
      expect(Math.max(...steps)).toBeLessThan(1.1);
      expect(steps.filter((v) => Math.abs(v - 1) > 0.1).length / steps.length).toBeLessThan(0.02);
    });

  it('the Runner reaches each cell just as the next tick starts', () => {
    const p = player();
    p.show([[1, 1], [5, 5]], 0);
    p.show([[2, 1], [5, 5]], 125);
    expect(p.motion.position('runner', 125)).toEqual({ x: 1, y: 1 });
    expect(p.motion.position('runner', 187.5)).toEqual({ x: 1.5, y: 1 });
    expect(p.motion.moving(249)).toBe(true);
    expect(p.motion.position('runner', 250)).toEqual({ x: 2, y: 1 });
    expect(p.motion.moving(250)).toBe(false);
  });

  it('an agent that stays put stands still, and starts again at once', () => {
    const p = player({ percent: 100 });
    p.show([[1, 1], [5, 5]], 0);
    p.show([[1, 1], [5, 5]], 125);
    expect(p.motion.moving(130)).toBe(false);
    p.show([[1, 1], [6, 5]], 250);
    expect(p.motion.position('virus', 312.5)).toEqual({ x: 5.5, y: 5 });
  });

  it('two ticks between frames: it takes the only way through, or snaps when there are two', () => {
    const p = player();
    // The default map: (3, 1) lies between (2, 1) and (4, 1); (1, 1) to (2, 2) has a Wall at (2, 2).
    p.show([[2, 1], [5, 5]], 0);
    p.show([[4, 1], [5, 5]], 250);
    expect(p.motion.position('runner', 312.5)).toEqual({ x: 2.5, y: 1 });
    p.show([[9, 9], [5, 5]], 1000);
    expect(p.motion.position('runner', 1000)).toEqual({ x: 9, y: 9 });
  });
});

describe('a capture', () => {
  const capture = (payload) => logEvent('game', 'capture', { swap: false, by: [0], at: { x: 3, y: 1 }, role: null, ...payload });

  it('shows the two meet, then puts everyone on their spawns, and the next moves start from there', () => {
    const p = player();
    p.show([[2, 1], [4, 1], [7, 7]], 0);
    p.show([[10, 15], [10, 9], [10, 9]], 125, { events: [capture()] });
    const apart = between(p.motion.position('runner', 249), p.motion.position('virus', 249));
    expect(apart).toBeLessThan(0.05);
    expect(p.motion.position('virus', 249, 1)).toEqual({ x: 7, y: 7 }); // the other Virus waits for it
    expect(p.motion.position('runner', 250)).toEqual({ x: 10, y: 15 });
    expect([0, 1].map((i) => p.motion.position('virus', 250, i))).toEqual([{ x: 10, y: 9 }, { x: 10, y: 9 }]);
    p.show([[11, 15], [10, 9], [10, 9]], 251);
    expect(p.motion.position('runner', 313.5).x).toBeCloseTo(10.5, 1);
  });

  it('when they swap cells, the Runner runs into the Virus', () => {
    const p = player();
    p.show([[2, 1], [3, 1]], 0);
    p.show([[10, 15], [10, 9]], 125, { events: [capture({ swap: true })] });
    expect(p.motion.position('virus', 240)).toEqual({ x: 3, y: 1 });
    expect(p.motion.position('runner', 249).x).toBeGreaterThan(2.9);
  });

  it('a caught Virus keeps its vulnerable look until it is seen caught, and only it goes home', () => {
    const p = player();
    p.show([[2, 1], [4, 1], [7, 7]], 0, { vulnerable: [true, true] });
    p.show([[3, 1], [10, 9], [7, 7]], 125, { vulnerable: [false, true], events: [logEvent('game', 'virus_captured', { index: 0, at: { x: 3, y: 1 }, points: 200, virusTo: { x: 10, y: 9 }, role: 'virus' })] });
    expect(p.motion.beingCaught(0, 200)).toBe(true);
    expect(between(p.motion.position('runner', 249), p.motion.position('virus', 249))).toBeLessThan(0.05);
    expect(p.motion.beingCaught(0, 250)).toBe(false);
    expect(p.motion.position('virus', 250)).toEqual({ x: 10, y: 9 });
    expect(p.motion.position('virus', 250, 1)).toEqual({ x: 7, y: 7 });
  });
});

describe('jumps and pauses', () => {
  it('a teleport and a Restart snap at once, and drop what was still playing', () => {
    const p = player();
    p.show([[1, 1], [5, 5]], 0);
    p.show([[2, 1], [5, 5]], 125);
    p.show([[7, 7], [5, 5]], 150, { events: [logEvent('game', 'teleported', { role: 'runner' })] });
    expect(p.motion.position('runner', 150)).toEqual({ x: 7, y: 7 });
    expect(p.motion.moving(150)).toBe(false);
    p.show([[10, 15], [10, 9]], 200, { gameGen: 2 });
    expect(p.motion.position('runner', 200)).toEqual({ x: 10, y: 15 });
  });

  it('pausing finishes the move quickly, even at 0.25x, without a visible jump', () => {
    const p = player({ speed: 0.25 });
    p.show([[1, 1], [5, 5]], 0);
    p.show([[2, 1], [6, 5]], 500);
    const before = p.motion.position('virus', 600);
    p.show([[2, 1], [6, 5]], 600, { lifecycle: 'paused' });
    expect(p.motion.position('virus', 600).x).toBeCloseTo(before.x, 6);
    expect(p.motion.position('virus', 600 + MOTION_SETTLE_MS)).toEqual({ x: 6, y: 5 });
    expect(p.motion.moving(600 + MOTION_SETTLE_MS)).toBe(false);
  });

  it('speeding up leaves no backlog behind', () => {
    const slow = player({ speed: 0.25, percent: 100 });
    slow.show([[1, 1], [5, 5]], 0);
    slow.show([[2, 1], [5, 5]], 500);
    // The speed is now 4x: the next ticks come every 31 ms.
    const view = (x) => makeView('running', { speed: 4, game: { tick: x + 10, virusSpeedPercent: 100, runner: { x, y: 1 }, viruses: [{ x: 5, y: 5 }] } });
    let snapshot = null;
    for (const [x, now] of [[3, 530], [4, 561], [5, 592], [6, 623], [7, 654]]) {
      snapshot = createRenderSnapshot(view(x), snapshot, []);
      slow.motion.update(snapshot, now);
      expect(x - slow.motion.position('runner', now).x).toBeLessThan(2.4);
    }
    expect(slow.motion.position('runner', 654 + 80)).toEqual({ x: 7, y: 1 });
  });
});

describe('what goes with the movement', () => {
  it('food stays on screen until the Runner reaches it', () => {
    const p = player();
    const rows = makeView('running').game.rows;
    const eaten = rows.map((r, y) => (y === 1 ? `${r.slice(0, 2)}_${r.slice(3)}` : r));
    expect(rows[1][2]).toBe('.');
    p.show([[1, 1], [5, 5]], 0, { game: { rows } });
    p.show([[2, 1], [5, 5]], 125, { game: { rows: eaten } });
    expect(p.motion.uneaten(130)).toMatchObject({ x: 2, y: 1, tile: '.' });
    expect(p.motion.uneaten(240)).toBeNull();
  });

  it('the Runner faces the way it is drawn moving', () => {
    const p = player();
    p.show([[1, 1], [5, 5]], 0);
    expect(p.motion.facing('runner', 0)).toBeNull();
    p.show([[1, 2], [5, 5]], 125);
    expect(p.motion.facing('runner', 130)).toBe('DOWN');
    expect(p.motion.facing('runner', 400)).toBe('DOWN'); // and keeps facing that way
  });
});

describe('with a real session', () => {
  it('a whole random game: every agent is where the game says once it has settled, and never strays off its way', () => {
    const t = createTestSession({ config: { maxTicks: 300, initialLives: 9 } });
    const pending = [];
    t.session.subscribe({ onEvents: (events) => pending.push(...events) });
    t.session.start();
    const motion = createMotion();
    let snapshot = null;
    let captures = 0;
    let now = 0;
    while (t.view().lifecycle !== 'ended') {
      const events = pending.splice(0);
      captures += events.filter((e) => e.type === 'capture').length;
      snapshot = createRenderSnapshot(t.view(), snapshot, events);
      motion.update(snapshot, now);
      t.time.advance(FRAME);
      now += FRAME;
      for (const [role, i] of [['runner', 0], ['virus', 0], ['virus', 1], ['virus', 2], ['virus', 3]]) {
        const { x, y } = motion.position(role, now, i);
        // On a cell, or on the line between two open neighbours: never through a Wall.
        expect(Number.isInteger(x) || Number.isInteger(y)).toBe(true);
        for (const [cx, cy] of [[Math.floor(x), Math.floor(y)], [Math.ceil(x), Math.ceil(y)]]) expect(snapshot.rows[cy][cx]).not.toBe('#');
      }
    }
    snapshot = createRenderSnapshot(t.view(), snapshot, pending.splice(0));
    motion.update(snapshot, now);
    const end = now + MOTION_SETTLE_MS;
    expect(motion.position('runner', end)).toEqual({ x: snapshot.agents.runner.x, y: snapshot.agents.runner.y });
    snapshot.agents.viruses.forEach((v, i) => expect(motion.position('virus', end, i)).toEqual({ x: v.x, y: v.y }));
    expect(motion.moving(end)).toBe(false);
    expect(captures).toBeGreaterThan(0);
  });
});
