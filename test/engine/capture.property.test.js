// Property test for the Reference B invariant (AC-7): after step 1 and after step 5 the two agents are never on
// the same cell. Step 1 is observed after the boundary's applyIntervention calls; step 5 positions are the final
// positions of resolveTick (steps 6–9 never move an agent).
import { describe, expect, it } from 'vitest';
import { mulberry32At } from '../../engine/index.js';
import { STANDARD_TEST_CONFIG } from '../support/configs.js';
import { playEngineGame } from '../support/engine-game.js';

const SEEDS = 1000;
const TICKS = 500;
const sameCell = (state) => state.runner.x === state.viruses[0].x && state.runner.y === state.viruses[0].y;

describe('AC-7 invariant: the agents never share a cell after step 1 or step 5', () => {
  it(`holds for ${SEEDS} seeds × ${TICKS} ticks (or until the end), standard config, both agents on the fallback`, () => {
    const { map, config } = STANDARD_TEST_CONFIG;
    let violations = 0;
    let ticks = 0;
    let captures = 0;
    for (let seed = 0; seed < SEEDS; seed += 1) {
      const run = playEngineGame({
        map, config, seed, maxTicks: TICKS,
        onBoundary: (state) => { if (sameCell(state)) violations += 1; },
        onTick: (state) => { ticks += 1; if (sameCell(state)) violations += 1; },
      });
      captures += run.state.counters.runnerCaught;
    }
    expect(violations).toBe(0);
    expect(ticks).toBe(SEEDS * TICKS);
    // Not vacuous: the fallback agents really do collide (578 Runner captures with these seeds).
    expect(captures).toBeGreaterThan(SEEDS / 4);
  }, 120000);

  it('also holds with GM interventions at the boundaries: walls on both agents, teleports and spawn moves', () => {
    const { map, config } = STANDARD_TEST_CONFIG;
    let violations = 0;
    let displaced = 0;
    for (let seed = 0; seed < 200; seed += 1) {
      // A test-only stream (not one of the four game streams) picks the interventions.
      const pick = (n, i) => Math.floor((mulberry32At((seed ^ 0x5bd1e995) >>> 0, i) * n) / 4294967296);
      const interventions = (boundary, state) => {
        if (boundary === 0 || boundary % 20 !== 0) return undefined;
        const x = 1 + pick(map.width - 2, boundary);
        const y = 1 + pick(map.height - 2, boundary + 1);
        return [
          { type: 'setCells', cells: [[state.runner.x, state.runner.y, 'WALL'], [state.viruses[0].x, state.viruses[0].y, 'WALL']] },
          { type: 'teleport', role: pick(2, boundary + 2) === 0 ? 'runner' : 'virus', x, y },
          { type: 'teleport', role: 'virus', x: state.runner.x, y: state.runner.y },
          { type: 'setSpawn', role: 'virus', x, y },
          { type: 'setCells', cells: [[x, y, 'PATH']] },
        ];
      };
      const run = playEngineGame({
        map, config, seed, maxTicks: TICKS, interventions,
        onBoundary: (state) => { if (sameCell(state)) violations += 1; },
        onTick: (state) => { if (sameCell(state)) violations += 1; },
      });
      displaced += run.events.filter((e) => e.type === 'displaced').length;
    }
    expect(violations).toBe(0);
    expect(displaced).toBeGreaterThan(1000);
  }, 120000);
});
