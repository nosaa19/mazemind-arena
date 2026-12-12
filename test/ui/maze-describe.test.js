// FE-13: words for the maze — the cursor cell, "Describe positions" and the steering banner (AC-52, AC-71).
import { describe, expect, it } from 'vitest';
import { clampCursor, describeCell, describePositions, initialCursor, steeringBanner } from '../../ui/model/maze-describe.js';
import { createRenderSnapshot } from '../../ui/model/render-snapshot.js';
import { createTestSession } from '../support/fake-time.js';
import { makeView } from './fixtures.js';

const MAP = {
  name: 'Tiny', width: 7, height: 5,
  rows: ['#######', '#..o..#', '#_###_#', '#.._..#', '#######'],
  spawns: { runner: { x: 1, y: 1 }, virus: { x: 5, y: 3 } },
};

function running(game = {}) {
  return createRenderSnapshot(makeView('running', {
    map: MAP,
    game: { runner: { x: 2, y: 1, ...(game.runner ?? {}) }, virus: { x: 5, y: 3, ...(game.virus ?? {}) }, power: game.power ?? {} },
  }));
}

describe('describeCell', () => {
  it('names the tile, the spawns and the agents on it', () => {
    const ready = createRenderSnapshot(makeView('ready', { map: MAP }));
    expect(describeCell(ready, 0, 0)).toBe('Column 0, row 0: Wall.');
    expect(describeCell(ready, 3, 1)).toBe('Column 3, row 1: Power Pellet.');
    expect(describeCell(ready, 1, 1)).toBe('Column 1, row 1: Food. Runner spawn.');
    expect(describeCell(ready, 3, 3)).toBe('Column 3, row 3: Path.');
    expect(describeCell(ready, 9, 9)).toBe('Outside the maze.');
    const game = running({ virus: { frozen: true, vulnerable: true }, power: { enabled: true, vulnerableTicksRemaining: 7, duration: 40 } });
    expect(describeCell(game, 5, 3)).toBe('Column 5, row 3: Food. Virus spawn. Virus 1 is here (frozen, vulnerable, 7 ticks left).');
    expect(describeCell(game, 2, 1)).toBe('Column 2, row 1: Food. The Runner is here.');
  });
});

describe('describePositions', () => {
  it('gives both agents during a game, with their states and the cursor', () => {
    const game = running({ runner: { manual: true } });
    expect(describePositions(game, { x: 3, y: 3 })).toBe('Runner at column 2, row 1, under manual control. Virus 1 at column 5, row 3. Cursor at column 3, row 3.');
  });

  it('gives the spawns before a game', () => {
    const ready = createRenderSnapshot(makeView('ready', { map: { ...MAP, spawns: { runner: { x: 1, y: 1 }, virus: null } } }));
    expect(describePositions(ready)).toBe('No game is running. Runner spawn at column 1, row 1. There is no Virus spawn.');
  });
});

describe('steeringBanner (AC-52)', () => {
  it('appears only while an agent is under manual control, with its heading', () => {
    expect(steeringBanner(makeView('ready'), false)).toBeNull();
    expect(steeringBanner(makeView('running'), true)).toBeNull();
    const view = makeView('paused', { game: { virus: { manual: true, manualDirection: 'LEFT' } } });
    expect(steeringBanner(view, true)).toEqual({ role: 'virus', index: 0, text: 'Steering Virus 1 · LEFT. Arrows or W A S D steer, Space stays.' });
    expect(steeringBanner(view, false).text).toContain('Click the maze (or Tab to it) to steer.');
    const frozen = makeView('running', { game: { runner: { manual: true, manualDirection: 'STAY', frozen: true } } });
    expect(steeringBanner(frozen, true).text).toContain('Frozen');
    expect(steeringBanner(makeView('ended', { game: { runner: { manual: true } } }), true)).toBeNull();
  });

  it('follows a real session', () => {
    const t = createTestSession();
    t.session.start();
    t.runToTick(2);
    t.session.pause();
    t.runUntilLifecycle('paused');
    t.session.setManual('runner', true);
    t.session.setManualDirection('runner', 'UP');
    expect(steeringBanner(t.view(), true)).toMatchObject({ role: 'runner', text: expect.stringContaining('· UP.') });
  });
});

describe('the grid cursor', () => {
  it('starts on the Runner, its spawn or the centre, and stays on the grid', () => {
    expect(initialCursor(running())).toEqual({ x: 2, y: 1 });
    expect(initialCursor(createRenderSnapshot(makeView('ready', { map: MAP })))).toEqual({ x: 1, y: 1 });
    expect(initialCursor(createRenderSnapshot(makeView('ready', { map: { ...MAP, spawns: { runner: null, virus: null } } })))).toEqual({ x: 3, y: 2 });
    const snap = running();
    const inside = { x: 3, y: 2 };
    expect(clampCursor(inside, snap)).toBe(inside);
    expect(clampCursor({ x: 30, y: -2 }, snap)).toEqual({ x: 6, y: 0 });
    expect(clampCursor(null, snap)).toBeNull();
  });
});
