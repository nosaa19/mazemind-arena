// FE-7: render snapshots — jump flags and the tween (AC-48).
import { describe, expect, it } from 'vitest';
import { BASE_TICKS_PER_SECOND, SPEEDS, TWEEN_MAX_MS } from '../../engine/contract/constants.js';
import {
  agentDrawPosition, createRenderSnapshot, isTweening, JUMP_EVENT_TYPES, jumpedRoles, tweenDurationMs,
} from '../../ui/model/render-snapshot.js';
import { createTestSession } from '../support/fake-time.js';
import { logEvent, makeView } from './fixtures.js';

// The default map's spawns are runner (10, 15) and virus (10, 9); tests place the agents explicitly.
function view([runner, virus], overrides = {}) {
  const game = overrides.game ?? {};
  return makeView('running', {
    ...overrides,
    game: {
      ...game,
      runner: { x: runner[0], y: runner[1], ...(game.runner ?? {}) },
      virus: { x: virus[0], y: virus[1], ...(game.virus ?? {}) },
    },
  });
}

describe('tween duration (AC-48)', () => {
  it('is the shorter of 100 ms and the tick interval', () => {
    expect(SPEEDS.map(tweenDurationMs)).toEqual([100, 100, 100, 62.5, 31.25]);
    for (const speed of SPEEDS) expect(tweenDurationMs(speed)).toBe(Math.min(TWEEN_MAX_MS, 1000 / (BASE_TICKS_PER_SECOND * speed)));
  });

  it('is carried by each snapshot for the current speed', () => {
    expect(createRenderSnapshot(view([[1, 1], [5, 5]], { speed: 4 })).tweenMs).toBe(31.25);
  });
});

describe('jump flags (AC-48)', () => {
  const first = createRenderSnapshot(view([[1, 1], [5, 5]]));

  it('the first snapshot of a game snaps', () => {
    expect(first.agents.runner).toMatchObject({ x: 1, y: 1, jump: true, fromX: 1, fromY: 1 });
  });

  it('a one-cell move tweens from the previous cell; a stationary agent does not move', () => {
    const next = createRenderSnapshot(view([[2, 1], [5, 5]], { game: { tick: 1 } }), first, []);
    expect(next.agents.runner).toMatchObject({ x: 2, y: 1, fromX: 1, fromY: 1, jump: false });
    expect(next.agents.virus).toMatchObject({ x: 5, y: 5, fromX: 5, fromY: 5, jump: false });
    expect(agentDrawPosition(next, 'runner', 0)).toEqual({ x: 1, y: 1 });
    expect(agentDrawPosition(next, 'runner', 50)).toEqual({ x: 1.5, y: 1 });
    expect(agentDrawPosition(next, 'runner', 100)).toEqual({ x: 2, y: 1 });
    expect(agentDrawPosition(next, 'runner', 1000)).toEqual({ x: 2, y: 1 }); // then held
    expect(isTweening(next, 50)).toBe(true);
    expect(isTweening(next, 100)).toBe(false);
  });

  it('a move of more than one cell between snapshots snaps (ticks resolved between frames)', () => {
    const next = createRenderSnapshot(view([[3, 1], [5, 6]], { game: { tick: 2 } }), first, []);
    expect(next.agents.runner.jump).toBe(true);
    expect(next.agents.virus.jump).toBe(false);
    expect(agentDrawPosition(next, 'runner', 10)).toEqual({ x: 3, y: 1 });
  });

  it('a capture snaps both agents (respawn)', () => {
    const events = [logEvent('game', 'capture', { swap: false, at: { x: 2, y: 1 }, runnerTo: { x: 10, y: 15 }, virusTo: { x: 10, y: 9 }, role: null })];
    const next = createRenderSnapshot(view([[2, 1], [5, 4]], { game: { tick: 1 } }), first, events);
    expect(next.agents.runner.jump).toBe(true);
    expect(next.agents.virus.jump).toBe(true);
  });

  it('a vulnerable Virus being captured snaps the Virus only', () => {
    const events = [logEvent('game', 'virus_captured', { at: { x: 5, y: 4 }, points: 200, virusTo: { x: 10, y: 9 }, role: 'virus' })];
    const next = createRenderSnapshot(view([[2, 1], [5, 4]], { game: { tick: 1 } }), first, events);
    expect(next.agents.runner.jump).toBe(false);
    expect(next.agents.virus.jump).toBe(true);
  });

  it('a teleport and a displacement snap their agent, even by one cell', () => {
    const teleported = createRenderSnapshot(view([[1, 2], [5, 5]]), first, [logEvent('game', 'teleported', { from: { x: 1, y: 1 }, to: { x: 1, y: 2 }, role: 'runner' })]);
    expect(teleported.agents.runner.jump).toBe(true);
    expect(teleported.agents.virus.jump).toBe(false);
    const displaced = createRenderSnapshot(view([[1, 1], [5, 6]]), first, [logEvent('game', 'displaced', { from: { x: 5, y: 5 }, to: { x: 5, y: 6 }, cause: 'edit', role: 'virus' })]);
    expect(displaced.agents.virus.jump).toBe(true);
    expect(displaced.agents.runner.jump).toBe(false);
    expect(JUMP_EVENT_TYPES).toEqual(['capture', 'virus_captured', 'displaced', 'teleported']);
  });

  it('a Restart snaps (new gameGen)', () => {
    const next = createRenderSnapshot(view([[2, 1], [5, 5]], { gameGen: 2 }), first, []);
    expect(next.agents.runner.jump).toBe(true);
    expect(next.agents.virus.jump).toBe(true);
    expect(next.motionSerial).toBe(first.motionSerial + 1);
  });

  it('ignores events that do not move an agent', () => {
    expect([...jumpedRoles([logEvent('game', 'food_collected', { role: 'runner' }), logEvent('gm', 'teleport', { role: 'runner' })])]).toEqual([]);
  });
});

describe('identity and the tween clock', () => {
  it('returns the previous snapshot when nothing drawn changed', () => {
    const v = view([[1, 1], [5, 5]]);
    const a = createRenderSnapshot(v);
    expect(createRenderSnapshot(v, a, [])).toBe(a);
  });

  it('a change that moves nobody keeps the tween running (same motionSerial, same from)', () => {
    const first = createRenderSnapshot(view([[1, 1], [5, 5]]));
    const moved = createRenderSnapshot(view([[2, 1], [5, 5]], { game: { tick: 1 } }), first, []);
    const frozen = createRenderSnapshot(view([[2, 1], [5, 5]], { game: { tick: 1, virus: { frozen: true } } }), moved, []);
    expect(frozen).not.toBe(moved);
    expect(frozen.motionSerial).toBe(moved.motionSerial);
    expect(frozen.agents.runner).toMatchObject({ fromX: 1, jump: false });
    expect(frozen.agents.virus.frozen).toBe(true);
    // The next tick in which the Runner stays put does not replay its last move.
    const stayed = createRenderSnapshot(view([[2, 1], [5, 6]], { game: { tick: 2 } }), frozen, []);
    expect(stayed.motionSerial).toBe(frozen.motionSerial + 1);
    expect(stayed.agents.runner).toMatchObject({ fromX: 2, fromY: 1, jump: false });
    expect(agentDrawPosition(stayed, 'runner', 10)).toEqual({ x: 2, y: 1 });
  });

  it('is immutable', () => {
    const s = createRenderSnapshot(view([[1, 1], [5, 5]]));
    expect(Object.isFrozen(s) && Object.isFrozen(s.agents) && Object.isFrozen(s.agents.runner)).toBe(true);
  });
});

describe('Ready and badges', () => {
  it('in Ready there are no agents: the working map and its spawns are drawn', () => {
    const s = createRenderSnapshot(makeView('ready'));
    expect(s).toMatchObject({ agents: null, tick: null, width: 21, height: 21, power: null });
    expect(s.spawns.runner).not.toBeNull();
    expect(agentDrawPosition(s, 'runner', 0)).toBeNull();
    expect(isTweening(s, 0)).toBe(false);
  });

  it('carries frozen, manual and vulnerable for the badges and the countdown ring', () => {
    const s = createRenderSnapshot(view([[1, 1], [5, 5]], {
      game: { runner: { manual: true, manualDirection: 'LEFT' }, virus: { frozen: true, vulnerable: true }, power: { enabled: true, vulnerableTicksRemaining: 12, duration: 40 } },
    }));
    expect(s.agents.runner).toMatchObject({ manual: true, manualDirection: 'LEFT', frozen: false, vulnerable: false });
    expect(s.agents.virus).toMatchObject({ frozen: true, vulnerable: true });
    expect(s.power).toEqual({ enabled: true, vulnerableTicksRemaining: 12, duration: 40 });
  });
});

describe('with a real session', () => {
  it('walking ticks tween, a teleport snaps, and the tile rows keep their identity until a tile changes', () => {
    const t = createTestSession();
    const pending = [];
    t.session.subscribe({ onEvents: (events) => pending.push(...events) });
    t.session.start();
    t.runToTick(3);
    let snap = createRenderSnapshot(t.view(), null, pending.splice(0));
    for (let i = 0; i < 5; i += 1) {
      t.runToTick(t.view().game.tick + 1);
      const next = createRenderSnapshot(t.view(), snap, pending.splice(0));
      for (const role of ['runner', 'virus']) {
        const a = next.agents[role];
        const moved = Math.abs(a.x - snap.agents[role].x) + Math.abs(a.y - snap.agents[role].y);
        if (moved === 1 && !a.jump) expect([a.fromX, a.fromY]).toEqual([snap.agents[role].x, snap.agents[role].y]);
      }
      snap = next;
    }
    t.session.pause();
    t.runUntilLifecycle('paused');
    const before = createRenderSnapshot(t.view(), snap, pending.splice(0));
    const target = before.spawns.runner;
    const runner = before.agents.runner;
    if (runner.x !== target.x || runner.y !== target.y) {
      t.session.teleport('runner', target.x, target.y);
      const after = createRenderSnapshot(t.view(), before, pending.splice(0));
      if (t.view().game.runner.x === target.x) expect(after.agents.runner.jump).toBe(true);
    }
    const wall = createRenderSnapshot(t.view(), before, []);
    expect(wall.rows).toBe(t.view().game.rows);
  });
});
