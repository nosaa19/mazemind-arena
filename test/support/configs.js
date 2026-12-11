// Shared test configurations (test-strategy §2 "Configs"; PRD "Standard test config").
//
// Every setup has the shape { map, config, seed } and is deep-frozen, so a test that mutates one fails loudly
// instead of leaking into another test.
import { readFileSync } from 'node:fs';
import { defaultConfig, parseMapFile } from '../../engine/index.js';

/**
 * The one-Virus rules of rules 1.0.0: a single Virus, as fast as the Runner, released at once. Engine tests of the
 * per-agent rules (movement, capture, power, interventions) spread it over their config; the Virus-team rules
 * have their own tests (test/engine/virus-team.test.js).
 */
export const ONE_VIRUS = Object.freeze({ virusCount: 1, virusSpeedPercent: 100, virusReleaseTicks: 0 });

/** The fixed seed committed for tests (test-strategy §2). */
export const TEST_SEED = 20261121;

const REPO_ROOT = new URL('../../', import.meta.url);

/**
 * Recursively freezes plain data so any mutation throws in strict-mode code.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

/**
 * Reads and parses a map file relative to the repo root (for example `maps/default.json`).
 * @param {string} repoPath
 * @returns {import('../../engine/contract/types.js').MapData}
 */
export function readMap(repoPath) {
  const result = parseMapFile(readFileSync(new URL(repoPath, REPO_ROOT), 'utf8'));
  if (!result.ok) throw new Error(`${repoPath}: ${result.error.code} — ${result.error.message}`);
  return result.map;
}

/**
 * A test-only map from `test/fixtures/maps/<name>.json`.
 * @param {string} name
 */
export function readFixtureMap(name) {
  return readMap(`test/fixtures/maps/${name}.json`);
}

/** The bundled default map (AC-44), deep-frozen. */
export const DEFAULT_MAP = deepFreeze(readMap('maps/default.json'));

/**
 * Standard test config: the default map; 9 lives; no tick limit; power pellets off; every other setting at its
 * Reference D default; the committed seed.
 */
export const STANDARD_TEST_CONFIG = deepFreeze({
  map: DEFAULT_MAP,
  config: { ...defaultConfig(), initialLives: 9, maxTicks: null, powerPelletsEnabled: false },
  seed: TEST_SEED,
});

/** The default game: the default map, the Reference D defaults (3,000-tick limit), the committed seed. */
export const DEFAULT_GAME = deepFreeze({
  map: DEFAULT_MAP,
  config: defaultConfig(),
  seed: TEST_SEED,
});
