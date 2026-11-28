// Engine throughput (AC-73): 10,000 ticks in total, as many back-to-back games as needed, headless under the
// standard test config with both agents on the fallback, in under 5 s. Each tick also builds both observations,
// as the runtime does at every boundary.
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { buildObservation } from '../../engine/index.js';
import { STANDARD_TEST_CONFIG } from '../support/configs.js';
import { playEngineGame } from '../support/engine-game.js';

const TOTAL_TICKS = 10000;

describe('AC-73: engine throughput', () => {
  it(`runs ${TOTAL_TICKS} ticks across back-to-back games in under 5 s`, () => {
    const { map, config, seed } = STANDARD_TEST_CONFIG;
    const started = performance.now();
    let ticks = 0;
    let games = 0;
    while (ticks < TOTAL_TICKS) {
      const run = playEngineGame({
        map, config, seed: (seed + games) >>> 0, maxTicks: TOTAL_TICKS - ticks,
        onBoundary: (state) => {
          buildObservation(state, 'runner', config, { lastAction: null });
          buildObservation(state, 'virus', config, { lastAction: null });
        },
      });
      ticks += run.state.tick;
      games += 1;
    }
    const elapsedMs = performance.now() - started;
    expect(ticks).toBe(TOTAL_TICKS);
    expect(elapsedMs).toBeLessThan(5000);
  });
});
