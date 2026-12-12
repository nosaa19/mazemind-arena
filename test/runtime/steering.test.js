// Steering under manual control (AC-52): an early turn is remembered and taken at the next opening.
import { describe, expect, it } from 'vitest';
import { replayRecord } from '../../runtime/index.js';
import { steer } from '../../runtime/steering.js';
import { ONE_VIRUS } from '../support/configs.js';
import { mapFrom } from '../support/engine-game.js';
import { createTestSession } from '../support/fake-time.js';

describe('steer', () => {
  it('takes the wanted direction when it is open, and otherwise keeps going', () => {
    expect(steer(['UP', 'LEFT', 'RIGHT'], 'UP', 'RIGHT')).toBe('UP');
    expect(steer(['LEFT', 'RIGHT'], 'UP', 'RIGHT')).toBe('RIGHT');
    expect(steer(['LEFT'], 'RIGHT', 'RIGHT')).toBe('STAY'); // the end of a corridor
    expect(steer(['LEFT', 'RIGHT'], 'UP', 'STAY')).toBe('STAY'); // nothing to keep going with
    expect(steer(['LEFT', 'RIGHT'], 'LEFT', 'RIGHT')).toBe('LEFT'); // turning back is always possible
  });

  it('STAY stops at once, wherever the agent is heading', () => {
    expect(steer(['LEFT', 'RIGHT'], 'STAY', 'RIGHT')).toBe('STAY');
  });
});

// A corridor with one opening upwards, at x = 8. The Virus is walled in, out of the way.
const ROWS = ['#################', '########.########', '########.########', '#_______________#', '#################', '#.#############_#', '#################'];
const MAP = Object.freeze({ ...mapFrom(ROWS, [1, 3], [15, 5]), name: 'Corridor' });

/** The Runner starts moving RIGHT from x = 1 at tick 0, so it stands on the junction (x = 8) at boundary 7. */
function corridor() {
  const t = createTestSession({ map: MAP, mapMeta: { name: 'Corridor', origin: 'bundled', bundledId: 'corridor' }, config: { ...ONE_VIRUS, maxTicks: null } });
  t.session.start();
  t.session.pause();
  t.runUntilLifecycle('paused');
  t.session.teleport('runner', 1, 3);
  t.session.setManual('runner', true);
  t.session.setManualDirection('runner', 'RIGHT');
  t.session.resume();
  return t;
}

/** Presses UP when the Runner is `cells` cells before (or, if negative, past) the junction; where is it later? */
function pressUpAt(cells) {
  const t = corridor();
  t.time.runUntil(() => t.view().game.runner.x === 8 - cells);
  t.session.setManualDirection('runner', 'UP');
  t.runToTick(t.view().game.tick + 12);
  const { x, y } = t.view().game.runner;
  return { x, y };
}

describe('turning at a junction', () => {
  it.each([6, 4, 2, 1, 0])('UP pressed %i cells before the junction turns there', (cells) => {
    expect(pressUpAt(cells)).toEqual({ x: 8, y: 1 });
  });

  it('a press after the junction does not turn back: the Runner goes on to the end of the corridor', () => {
    expect(pressUpAt(-1)).toEqual({ x: 15, y: 3 });
  });

  it('keeps moving while a turn waits: never a stop, and never a walk into a wall', () => {
    const t = corridor();
    t.time.runUntil(() => t.view().game.runner.x === 3);
    t.session.setManualDirection('runner', 'UP');
    const from = t.view().game.tick;
    t.runToTick(from + 7);
    expect(t.session.getRecord().ticks.slice(from, from + 7).map((e) => e.slice(0, 2).join(' '))).toEqual([
      ...Array.from({ length: 5 }, () => 'RIGHT manual'), 'UP manual', 'UP manual']);
    expect(t.eventsOf('runner', 'invalid_move')).toEqual([]);
    expect(t.view().game.runner.manualDirection).toBe('UP'); // the view shows what the GM asked for
  });

  it('Space stops the Runner and forgets its heading; taking control again starts at STAY', () => {
    const t = corridor();
    t.time.runUntil(() => t.view().game.runner.x === 4);
    t.session.setManualDirection('runner', 'STAY');
    t.runToTick(t.view().game.tick + 3);
    const { x } = t.view().game.runner;
    t.session.setManualDirection('runner', 'UP'); // blocked here, and there is no heading to keep
    t.runToTick(t.view().game.tick + 3);
    expect(t.view().game.runner.x).toBe(x);
    t.session.setManualDirection('runner', 'RIGHT');
    t.runToTick(t.view().game.tick + 2);
    t.session.setManual('runner', false);
    t.session.setManual('runner', true);
    const from = t.view().game.tick;
    t.runToTick(from + 2);
    expect(t.session.getRecord().ticks.slice(from, from + 2).map((e) => e[0])).toEqual(['STAY', 'STAY']);
  });

  it('records the moves that were made, so a steered game replays without the steering rule', () => {
    const t = corridor();
    t.time.runUntil(() => t.view().game.runner.x === 5);
    t.session.setManualDirection('runner', 'UP');
    t.runToTick(t.view().game.tick + 10);
    t.session.stop();
    const replayed = replayRecord(t.session.getRecord()).state.runner;
    expect({ x: replayed.x, y: replayed.y }).toEqual({ x: 8, y: 1 });
  });
});
