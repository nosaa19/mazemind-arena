// FE-7: render snapshots and their jump flags (AC-48). How agents move between them: motion.test.js.
import { describe, expect, it } from 'vitest';
import { SPEEDS } from '../../engine/contract/constants.js';
import {
  agentKey, ALL_VIRUSES, createRenderSnapshot, JUMP_EVENT_TYPES, jumpedAgents, tickIntervalMs,
} from '../../ui/model/render-snapshot.js';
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

describe('tick interval', () => {
  it('follows the speed and is carried by each snapshot', () => {
    expect(SPEEDS.map(tickIntervalMs)).toEqual([500, 250, 125, 62.5, 31.25]);
    const s = createRenderSnapshot(view([[1, 1], [5, 5]], { speed: 4 }));
    expect(s.tickMs).toBe(31.25);
    expect(s.virusSpeedPercent).toBe(75);
  });
});

describe('jumps (AC-48)', () => {
  const first = createRenderSnapshot(view([[1, 1], [5, 5]]));
  const capture = (payload = {}) => logEvent('game', 'capture', { swap: false, by: [0], at: { x: 2, y: 1 }, runnerTo: { x: 10, y: 15 }, virusTo: { x: 10, y: 9 }, role: null, ...payload });

  it('a walk is not a jump', () => {
    const next = createRenderSnapshot(view([[2, 1], [5, 5]], { game: { tick: 1 } }), first, []);
    expect(next.agents.runner).toMatchObject({ x: 2, y: 1, jump: null });
    expect(next.agents.viruses[0].jump).toBeNull();
  });

  it('a capture is a jump that plays the meeting first, and only in its own snapshot', () => {
    const next = createRenderSnapshot(view([[10, 15], [10, 9]], { game: { tick: 1 } }), first, [capture()]);
    expect(next.agents.runner.jump).toEqual({ meet: { x: 2, y: 1 } });
    expect(next.agents.viruses[0].jump).toEqual({ meet: { x: 2, y: 1 } });
    const after = createRenderSnapshot(view([[11, 15], [10, 9]], { game: { tick: 2 } }), next, []);
    expect([after.agents.runner.jump, after.agents.viruses[0].jump]).toEqual([null, null]);
  });

  it('with a team, the Viruses that did not make the catch jump too, but have nobody to meet', () => {
    const team = (positions, game = {}) => makeView('running', { game: { runner: { x: 1, y: 1 }, viruses: positions.map(([x, y]) => ({ x, y })), ...game } });
    const start = createRenderSnapshot(team([[5, 5], [6, 5], [7, 5]]));
    expect(start.agents.viruses.map((v) => v.index)).toEqual([0, 1, 2]);
    const next = createRenderSnapshot(team([[5, 6], [6, 6], [7, 6]], { tick: 1 }), start, [capture({ by: [1] })]);
    expect(next.agents.viruses.map((v) => v.jump.meet)).toEqual([null, { x: 2, y: 1 }, null]);
    const caught = createRenderSnapshot(team([[5, 6], [6, 6], [7, 4]], { tick: 2 }), next,
      [logEvent('game', 'virus_captured', { index: 2, at: { x: 7, y: 6 }, points: 200, virusTo: { x: 7, y: 4 }, role: 'virus' })]);
    expect(caught.agents.viruses.map((v) => v.jump)).toEqual([null, null, { meet: { x: 7, y: 6 } }]);
    expect(caught.agents.runner.jump).toBeNull();
  });

  it('a teleport and an edit displacement snap at once: no meeting', () => {
    const keys = (events) => Object.fromEntries(jumpedAgents(events));
    expect(keys([logEvent('game', 'teleported', { role: 'runner' })])).toEqual({ runner: {} });
    expect(keys([logEvent('game', 'displaced', { index: 3, cause: 'edit', role: 'virus' })])).toEqual({ [agentKey('virus', 3)]: {} });
    expect(keys([capture(), logEvent('game', 'displaced', { index: 0, cause: 'respawn', role: 'virus' })])[agentKey('virus', 0)]).toEqual({ meet: { x: 2, y: 1 } });
    expect(Object.keys(keys([capture({ by: [] })]))).toEqual(['runner', ALL_VIRUSES]);
    expect(JUMP_EVENT_TYPES).toEqual(['capture', 'virus_captured', 'displaced', 'teleported']);
  });

  it('ignores events that do not move an agent', () => {
    expect(jumpedAgents([logEvent('game', 'food_collected', { role: 'runner' }), logEvent('gm', 'teleport', { role: 'runner' })]).size).toBe(0);
  });
});

describe('identity', () => {
  it('returns the previous snapshot when nothing drawn changed', () => {
    const v = view([[1, 1], [5, 5]]);
    const a = createRenderSnapshot(v);
    expect(createRenderSnapshot(v, a, [])).toBe(a);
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
  });

  it('carries frozen, manual and vulnerable for the badges and the countdown ring', () => {
    const s = createRenderSnapshot(view([[1, 1], [5, 5]], {
      game: { runner: { manual: true, manualDirection: 'LEFT' }, virus: { frozen: true, vulnerable: true }, power: { enabled: true, vulnerableTicksRemaining: 12, duration: 40 } },
    }));
    expect(s.agents.runner).toMatchObject({ manual: true, manualDirection: 'LEFT', frozen: false, vulnerable: false });
    expect(s.agents.viruses[0]).toMatchObject({ frozen: true, vulnerable: true });
    expect(s.power).toEqual({ enabled: true, vulnerableTicksRemaining: 12, duration: 40 });
  });
});
