// The engine runs unchanged in plain Node (AC-2), the PRNG known answers match there too (AC-78), and the
// engine entry exposes the §D API.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as engine from '../../engine/index.js';
import * as constants from '../../engine/contract/constants.js';
import { DEFAULT_GAME } from '../support/configs.js';
import { playEngineGame } from '../support/engine-game.js';
import { HEADLESS_SEED, knownAnswers, playHeadless } from '../support/headless-game.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const AC9_END_REASONS = ['runner_out_of_lives', 'all_food_collected', 'time_limit'];

// api-contract §B "Known-answer vectors", committed verbatim.
const KNOWN_ANSWERS = [
  { seed: 0, stream: 'runner.fallback', key: 0x7e1e6665, values: [172204367, 1796771874, 3836215737], unit0: 0.04009445360861719 },
  { seed: 0, stream: 'virus.fallback', key: 0x1396dbfb, values: [1726243417, 3780738679, 1358161132], unit0: 0.4019223658833653 },
  { seed: 0, stream: 'runner.student', key: 0x5af8808e, values: [2258026330, 4209176785, 654755520], unit0: 0.525737723801285 },
  { seed: 0, stream: 'virus.student', key: 0x4d3f374e, values: [3806993740, 998867601, 204581935], unit0: 0.8863848028704524 },
  { seed: 4294967295, stream: 'runner.fallback', key: 0xb4e7e035, values: [3133852228, 836368875, 1569137622], unit0: 0.7296568313613534 },
  { seed: 4294967295, stream: 'virus.fallback', key: 0x5f91b167, values: [3298801773, 2247136963, 2030058608], unit0: 0.7680621400941163 },
  { seed: 4294967295, stream: 'runner.student', key: 0x04631a28, values: [1381501691, 3478111446, 3740283840], unit0: 0.3216559279244393 },
  { seed: 4294967295, stream: 'virus.student', key: 0x12c73c81, values: [3035270636, 2817282996, 3415199888], unit0: 0.7067040158435702 },
];

const D_FUNCTIONS = ['createBlankMap', 'getTile', 'countFood', 'floodFillRegion', 'editMap', 'parseMapFile', 'serializeMapFile',
  'validateMap', 'defaultConfig', 'validateSettings', 'createGameState', 'applyIntervention', 'buildObservation',
  'availableMoves', 'fallbackAction', 'resolveTick', 'serializeState', 'parseState', 'fmix32', 'mulberry32At',
  'deriveStreamKey', 'streamUnit', 'fallbackUnit'];

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

function runChild(args = []) {
  const stdout = execFileSync(process.execPath, ['test/support/headless-game.mjs', ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
  return JSON.parse(stdout);
}

describe('AC-2: the headless default game', () => {
  it('reaches an AC-9 end under the default config (3,000-tick limit) with both agents on the fallback', () => {
    const result = playHeadless();
    expect(AC9_END_REASONS).toContain(result.endReason);
    expect(result.tick).toBeGreaterThan(0);
    expect(result.tick).toBeLessThanOrEqual(3000);
    expect(result.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same final state through the generic test driver', () => {
    const { map, config, seed } = DEFAULT_GAME;
    expect(seed).toBe(HEADLESS_SEED);
    const run = playEngineGame({ map, config, seed });
    const headless = playHeadless(seed);
    expect(engine.serializeState(run.state)).toBe(headless.serialized);
    expect(sha256(headless.serialized)).toBe(headless.hash);
    expect(run.endReason).toBe(headless.endReason);
  });

  it('a plain `node` child process with no flags prints the same hash, end and known answers', () => {
    const child = runChild();
    const inVitest = playHeadless();
    expect(child.hash).toBe(inVitest.hash);
    expect(child.endReason).toBe(inVitest.endReason);
    expect(child.tick).toBe(inVitest.tick);
    expect(child.kat).toEqual(knownAnswers());
  });

  it.each([0, 4294967295, 31337])('agrees with the child process for seed %i', (seed) => {
    expect(runChild([String(seed)]).hash).toBe(playHeadless(seed).hash);
  });
});

describe('AC-78: known answers in Vitest and in the child process', () => {
  it('match the committed §B table', () => {
    const fromChild = runChild().kat;
    for (const kat of [knownAnswers(), fromChild]) {
      expect(kat.canonical12345).toEqual([4207900869, 1317490944, 2079646450]);
      expect(kat.streams).toEqual(KNOWN_ANSWERS);
      expect(kat.contextIndex1).toEqual({ key: 0x99f05f70, value0: 2299843243 });
    }
  });
});

describe('engine entry (§D)', () => {
  it('exports every §D function', () => {
    for (const name of D_FUNCTIONS) expect(typeof engine[name], name).toBe('function');
  });

  it('exports exactly the §D functions plus the re-exported contract constants', () => {
    const functions = Object.keys(engine).filter((k) => typeof engine[k] === 'function').sort();
    expect(functions).toEqual([...D_FUNCTIONS].sort());
    for (const [name, value] of Object.entries(constants)) expect(engine[name], name).toBe(value);
    const others = Object.keys(engine).filter((k) => typeof engine[k] !== 'function');
    expect(others.sort()).toEqual(Object.keys(constants).sort());
  });

  it('keeps mulberry32At self-contained for toString() embedding', () => {
    const source = engine.mulberry32At.toString();
    // Evaluated on its own, with no access to the module scope, it gives the same values.
    const standalone = new Function(`return (${source});`)();
    for (let i = 0; i < 50; i += 1) expect(standalone(0x5af8808e, i)).toBe(engine.mulberry32At(0x5af8808e, i));
  });
});
