// PRNG `mulberry32-ctr/fmix32@1` (api-contract §B, ADR-006). Part of RULES_VERSION 1.0.0.
//
// Integer operations only (Math.imul, shifts, xor, add), every intermediate coerced to 32 bits, so the
// values are bit-identical in Node and in every browser. Fallback values are counter-based: they depend
// only on (seed, stream, tick), so no RNG state is ever stored in engine state or match records.
//
// Changing any constant, stream id or the key derivation changes every game for a given seed. That is a
// major RULES_VERSION bump (ADR-006 "Locked in").
import { STREAMS } from '../contract/constants.js';

const UINT32_MAX = 4294967295;
const TWO_POW_32 = 4294967296;

/**
 * murmur3 32-bit finalizer (§B.1).
 * @param {number} h
 * @returns {number} uint32
 */
export function fmix32(h) {
  h >>>= 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * The output of canonical mulberry32(key) at counter `index` (index 0 is its first output) (§B.2).
 *
 * MUST stay self-contained: it references only its parameters and Math.imul, because the sandbox embeds it
 * with `mulberry32At.toString()` (api-contract §H.1). Do not add validation, helpers or constants here.
 *
 * @param {number} key uint32
 * @param {number} index integer >= 0
 * @returns {number} uint32
 */
export function mulberry32At(key, index) {
  let z = (key + Math.imul(index + 1, 0x6D2B79F5)) | 0;
  z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return (z ^ (z >>> 14)) >>> 0;
}

/**
 * Key for one named stream (§B.3). Fallback streams use contextIndex 0; student streams use the number of
 * contexts already created for that role in this game (§A.7).
 *
 * Throws RangeError for a programming error (unknown stream, non-uint32 seed, bad context index); these are
 * never expected failures, so they are not returned as results.
 *
 * @param {number} seed uint32
 * @param {string} streamName one of the STREAMS keys
 * @param {number} [contextIndex=0] integer >= 0
 * @returns {number} uint32
 */
export function deriveStreamKey(seed, streamName, contextIndex = 0) {
  assertSeed(seed);
  if (typeof streamName !== 'string' || !Object.prototype.hasOwnProperty.call(STREAMS, streamName)) {
    throw new RangeError(`Unknown PRNG stream: ${String(streamName)}`);
  }
  if (!Number.isInteger(contextIndex) || contextIndex < 0 || contextIndex > UINT32_MAX) {
    throw new RangeError(`Context index must be an integer >= 0, got ${String(contextIndex)}`);
  }
  let h = fmix32((seed ^ 0x9E3779B9) >>> 0);
  h = fmix32((h ^ Math.imul(STREAMS[streamName], 0x85EBCA77)) >>> 0);
  h = fmix32((h + Math.imul(contextIndex, 0xC2B2AE3D)) >>> 0);
  return h;
}

/**
 * Value `index` of a stream as a unit in [0, 1) (§B.4).
 * @param {number} seed uint32
 * @param {string} streamName
 * @param {number} index integer >= 0
 * @param {number} [contextIndex=0]
 * @returns {number}
 */
export function streamUnit(seed, streamName, index, contextIndex = 0) {
  return mulberry32At(deriveStreamKey(seed, streamName, contextIndex), index) / TWO_POW_32;
}

/**
 * The fallback unit for `role` at `tick` (§B.4): `streamUnit(seed, role + ".fallback", tick, 0)`.
 * @param {number} seed uint32
 * @param {'runner' | 'virus'} role
 * @param {number} tick integer >= 0
 * @returns {number}
 */
export function fallbackUnit(seed, role, tick) {
  return streamUnit(seed, `${role}.fallback`, tick, 0);
}

function assertSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > UINT32_MAX) {
    throw new RangeError(`Seed must be an integer in [0, ${UINT32_MAX}], got ${String(seed)}`);
  }
}
