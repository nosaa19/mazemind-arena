// Headless game for AC-2 / AC-78 (test-strategy §2 "Headless game").
//
// Plain Node, no Vitest, no bundler, no flags: `node test/support/headless-game.mjs [seed]`. It imports the
// engine entry exactly as committed, reads maps/default.json with fs, plays both agents on the seeded fallback
// under the default config (3,000-tick limit) and prints one JSON line:
//   {"hash": "<sha256 of serializeState(final)>", "endReason": ..., "tick": ..., "kat": {...}}
// The Vitest side imports playHeadless() and the known-answer list from this same file.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createGameState, defaultConfig, deriveStreamKey, fallbackAction, mulberry32At, parseMapFile, resolveTick,
  serializeState, streamUnit, virusMoves,
} from '../../engine/index.js';

export const HEADLESS_SEED = 20261121;

/** The api-contract §B known-answer inputs: both required seeds on every stream (the v1 four, then Viruses 2–4). */
export const KAT_CASES = Object.freeze([0, 4294967295].flatMap((seed) =>
  ['runner.fallback', 'virus.fallback', 'runner.student', 'virus.student', 'virus2.fallback', 'virus2.student',
    'virus3.fallback', 'virus3.student', 'virus4.fallback', 'virus4.student'].map((stream) => Object.freeze([seed, stream]))));

const DEFAULT_MAP_URL = new URL('../../maps/default.json', import.meta.url);

/** Known answers computed by this process's engine (§B). */
export function knownAnswers() {
  return {
    canonical12345: [0, 1, 2].map((i) => mulberry32At(12345, i)),
    streams: KAT_CASES.map(([seed, stream]) => {
      const key = deriveStreamKey(seed, stream, 0);
      return { seed, stream, key, values: [0, 1, 2].map((i) => mulberry32At(key, i)), unit0: streamUnit(seed, stream, 0) };
    }),
    contextIndex1: { key: deriveStreamKey(0, 'runner.student', 1), value0: mulberry32At(deriveStreamKey(0, 'runner.student', 1), 0) },
  };
}

/**
 * Plays the AC-2 game: default map, default config (a team of Viruses), every agent on the fallback; a Virus that
 * may not move this tick rests.
 * @param {number} [seed]
 * @returns {{ hash: string, endReason: string, tick: number, serialized: string }}
 */
export function playHeadless(seed = HEADLESS_SEED) {
  const parsed = parseMapFile(readFileSync(DEFAULT_MAP_URL, 'utf8'));
  if (!parsed.ok) throw new Error(`maps/default.json: ${parsed.error.code}`);
  const config = defaultConfig();
  let state = createGameState(parsed.map, config);
  let endReason = null;
  while (endReason === null) {
    const current = state;
    const actions = {
      runner: { action: fallbackAction(current, 'runner', seed), source: 'fallback', reason: 'none' },
      viruses: current.viruses.map((_, i) => (virusMoves(current, i, config)
        ? { action: fallbackAction(current, 'virus', seed, i), source: 'fallback', reason: 'none' }
        : { action: 'STAY', source: 'resting', reason: null })),
    };
    ({ state, endReason } = resolveTick(state, actions, config));
  }
  const serialized = serializeState(state);
  return { hash: createHash('sha256').update(serialized, 'utf8').digest('hex'), endReason, tick: state.tick, serialized };
}

/** True when this file is the process entry point (`node test/support/headless-game.mjs`), on every OS. */
function isMainModule() {
  if (process.argv[1] === undefined) return false;
  const canonical = (p) => {
    const real = realpathSync(resolve(p));
    return process.platform === 'win32' ? real.toLowerCase() : real;
  };
  return canonical(fileURLToPath(import.meta.url)) === canonical(process.argv[1]);
}

if (isMainModule()) {
  const seed = process.argv[2] === undefined ? HEADLESS_SEED : Number(process.argv[2]);
  const { hash, endReason, tick } = playHeadless(seed);
  process.stdout.write(`${JSON.stringify({ hash, endReason, tick, kat: knownAnswers() })}\n`);
}
