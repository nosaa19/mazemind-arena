// FE-5: the Game Status panel (AC-12, AC-16, AC-46, AC-72).
import { describe, expect, it } from 'vitest';
import { END_REASONS } from '../../engine/contract/constants.js';
import { countFood } from '../../engine/index.js';
import { END_REASON_LABELS, gameStatus, lifecycleDetail, lifecycleLabel } from '../../ui/model/status.js';
import { DEFAULT_MAP } from '../support/configs.js';
import { createTestSession } from '../support/fake-time.js';
import { makeView } from './fixtures.js';

describe('state (AC-46, AC-12)', () => {
  it('Ready, Running, "Pausing…", Paused, and Ended with its reason', () => {
    expect(lifecycleLabel(makeView('ready'))).toBe('Ready');
    expect(lifecycleLabel(makeView('running'))).toBe('Running');
    expect(lifecycleLabel(makeView('running', { pausePending: true }))).toBe('Pausing…');
    expect(lifecycleLabel(makeView('paused'))).toBe('Paused');
    for (const reason of END_REASONS) {
      expect(lifecycleLabel(makeView('ended', { endReason: reason }))).toBe(`Ended — ${END_REASON_LABELS[reason]}`);
    }
    expect(Object.keys(END_REASON_LABELS).sort()).toEqual([...END_REASONS].sort());
  });

  it('a detail line while the algorithms start and while a step resolves', () => {
    expect(lifecycleDetail(makeView('running', { starting: true }))).toBe('Starting the algorithms…');
    expect(lifecycleDetail(makeView('paused', { stepInProgress: true }))).toBe('Stepping…');
    expect(lifecycleDetail(makeView('running'))).toBeNull();
  });

  it('"Pausing…" also flags the status row', () => {
    expect(gameStatus(makeView('running', { pausePending: true }))).toMatchObject({ state: 'Pausing…', pausing: true });
  });
});

describe('fields (AC-46)', () => {
  it('in Ready, preview the next game from the settings and the working map', () => {
    const food = countFood(DEFAULT_MAP);
    const status = gameStatus(makeView('ready', { settings: { initialLives: 5, maxTicks: null, seed: 0 } }));
    expect(status).toMatchObject({
      state: 'Ready', tick: '0 / no limit', score: '0', lives: '5', food: `${food} / ${food}`, speed: '1×', seed: '0', power: 'Off',
    });
  });

  it('during a game: tick of the maximum, score, lives, food of total, speed and seed', () => {
    const view = makeView('running', {
      speed: 0.25,
      settings: { seed: 4294967295 },
      game: { tick: 1234, maxTicks: 3000, score: 12340, lives: 2, foodRemaining: 40, foodTotal: 120 },
    });
    expect(gameStatus(view)).toMatchObject({
      tick: '1,234 / 3,000', score: '12,340', lives: '2', food: '40 / 120', speed: '0.25×', seed: '4294967295',
    });
  });

  it('power pellets: off, on, and on with the vulnerable ticks remaining', () => {
    expect(gameStatus(makeView('running')).power).toBe('Off');
    expect(gameStatus(makeView('running', { game: { power: { enabled: true, vulnerableTicksRemaining: 0, duration: 40 } } })).power).toBe('On');
    expect(gameStatus(makeView('running', { game: { power: { enabled: true, vulnerableTicksRemaining: 17, duration: 40 } } })).power)
      .toBe('On — Viruses vulnerable, 17 ticks left');
    expect(gameStatus(makeView('ready', { settings: { powerPelletsEnabled: true } })).power).toBe('On');
  });

  it('the Viruses: how many, and their speed; during a game, how many have left the spawn', () => {
    expect(gameStatus(makeView('ready')).viruses).toBe('4 · 75% speed');
    expect(gameStatus(makeView('ready', { settings: { virusCount: 2, virusSpeedPercent: 60 } })).viruses).toBe('2 · 60% speed');
    const running = makeView('running', { game: { viruses: [{}, {}, { releaseInTicks: 3 }, { releaseInTicks: 11 }] } });
    expect(gameStatus(running).viruses).toBe('2 of 4 out · 75% speed');
  });

  it('Ended keeps the final numbers', () => {
    const status = gameStatus(makeView('ended', { endReason: 'runner_out_of_lives', game: { tick: 1128, lives: 0, score: 990 } }));
    expect(status).toMatchObject({ state: 'Ended — Runner out of lives', tick: '1,128 / 3,000', lives: '0', score: '990' });
  });
});

describe('actual tick rate (AC-72)', () => {
  it('appears only while Running and more than 10% below the target', () => {
    expect(gameStatus(makeView('running', { tickRate: { targetPerSecond: 8, actualPerSecond: 7.5 } })).actualRate).toBeNull();
    expect(gameStatus(makeView('running', { tickRate: { targetPerSecond: 8, actualPerSecond: 6.1 } }))).toMatchObject({ actualRate: '6.1 ticks/s', targetRate: '8 ticks/s' });
    expect(gameStatus(makeView('paused', { tickRate: { targetPerSecond: 8, actualPerSecond: 6.1 } })).actualRate).toBeNull();
    expect(gameStatus(makeView('running', { speed: 4, tickRate: { targetPerSecond: 32, actualPerSecond: null } })).targetRate).toBe('32 ticks/s');
  });
});

describe('with a real session', () => {
  it('tracks the game', () => {
    const t = createTestSession({ config: { maxTicks: 500 } });
    expect(gameStatus(t.view()).tick).toBe('0 / 500');
    t.session.start();
    t.runToTick(7);
    const status = gameStatus(t.view());
    expect(status.state).toBe('Running');
    expect(status.tick).toBe(`${t.view().game.tick} / 500`);
    expect(status.seed).toBe(String(t.view().settings.seed));
    t.session.stop();
    expect(gameStatus(t.view()).state).toBe('Ended — Stopped by the GM');
  });
});
