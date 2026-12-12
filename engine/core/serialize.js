// Canonical GameState serialization (AC-3; data-model §2). The basis of every determinism and replay test.
//
// serializeState builds a fresh object in exactly the data-model key order and returns JSON.stringify of it,
// with no whitespace. Only integers, booleans, strings, arrays and plain objects are allowed; anything else
// (a fraction, NaN, undefined, a missing field) is a programming error and throws TypeError.

const AGENT_KEYS = Object.freeze(['x', 'y', 'spawnX', 'spawnY', 'frozen', 'manual']);
const VIRUS_KEYS = Object.freeze([...AGENT_KEYS, 'vulnerable', 'releaseTick']);
const BOOLEAN_KEYS = Object.freeze(['frozen', 'manual', 'vulnerable']);
const COUNTER_KEYS = Object.freeze(['runnerInvalidMoves', 'virusInvalidMoves', 'runnerCaught', 'virusCaught',
  'foodCollected', 'pelletsCollected']);

/**
 * @param {import('../contract/types.js').GameState} state
 * @returns {string}
 */
export function serializeState(state) {
  return JSON.stringify(canonicalState(state));
}

/**
 * Inverse of serializeState: `serializeState(parseState(s)) === s` (AC-3c). Throws on malformed input.
 * @param {string} text
 * @returns {import('../contract/types.js').GameState}
 */
export function parseState(text) {
  if (typeof text !== 'string') throw new TypeError('parseState expects the string produced by serializeState');
  return canonicalState(JSON.parse(text));
}

function canonicalState(state) {
  const s = object(state, 'state');
  const map = object(s.map, 'map');
  const width = int(map.width, 'map.width');
  const height = int(map.height, 'map.height');
  if (!Array.isArray(map.rows)) throw new TypeError('map.rows must be an array of strings');
  const rows = map.rows.map((row, y) => {
    if (typeof row !== 'string') throw new TypeError(`map.rows[${y}] must be a string`);
    return row;
  });
  const counters = object(s.counters, 'counters');
  const canonicalCounters = {};
  for (const key of COUNTER_KEYS) canonicalCounters[key] = int(counters[key], `counters.${key}`);
  return {
    tick: int(s.tick, 'tick'),
    map: { width, height, rows },
    runner: agent(s.runner, 'runner', AGENT_KEYS),
    viruses: viruses(s.viruses),
    score: int(s.score, 'score'),
    lives: int(s.lives, 'lives'),
    powerTicks: int(s.powerTicks, 'powerTicks'),
    counters: canonicalCounters,
  };
}

function viruses(value) {
  if (!Array.isArray(value) || value.length === 0) throw new TypeError('viruses must be a non-empty array');
  // Array.from visits holes too, so a sparse array is a missing agent, not a silently dropped one.
  return Array.from(value, (v, i) => agent(v, `viruses[${i}]`, VIRUS_KEYS));
}

function agent(value, label, keys) {
  const a = object(value, label);
  const out = {};
  for (const key of keys) {
    out[key] = BOOLEAN_KEYS.includes(key) ? bool(a[key], `${label}.${key}`) : int(a[key], `${label}.${key}`);
  }
  return out;
}

function object(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  return value;
}

function int(value, label) {
  if (!Number.isInteger(value)) throw new TypeError(`${label} must be an integer, got ${String(value)}`);
  return value;
}

function bool(value, label) {
  if (typeof value !== 'boolean') throw new TypeError(`${label} must be a boolean, got ${String(value)}`);
  return value;
}
