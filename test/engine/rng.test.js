// PRNG `mulberry32-ctr/fmix32@1` known answers and properties (api-contract §B; AC-78, ADR-006).
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STREAMS } from '../../engine/contract/constants.js';
import { deriveStreamKey, fallbackUnit, fmix32, mulberry32At, streamUnit } from '../../engine/core/rng.js';

const RNG_MODULE_URL = pathToFileURL(fileURLToPath(new URL('../../engine/core/rng.js', import.meta.url))).href;
// The v1 streams keep their ids (Virus 1 uses them); Viruses 2 to 4 have their own (rules 2.0.0).
const STREAM_NAMES = ['runner.fallback', 'virus.fallback', 'runner.student', 'virus.student', 'virus2.fallback',
  'virus2.student', 'virus3.fallback', 'virus3.student', 'virus4.fallback', 'virus4.student'];

// Committed verbatim from api-contract §B "Known-answer vectors".
const KNOWN_ANSWERS = [
  { seed: 0, stream: 'runner.fallback', key: 0x7e1e6665, values: [172204367, 1796771874, 3836215737], unit0: 0.04009445360861719 },
  { seed: 0, stream: 'virus.fallback', key: 0x1396dbfb, values: [1726243417, 3780738679, 1358161132], unit0: 0.4019223658833653 },
  { seed: 0, stream: 'runner.student', key: 0x5af8808e, values: [2258026330, 4209176785, 654755520], unit0: 0.525737723801285 },
  { seed: 0, stream: 'virus.student', key: 0x4d3f374e, values: [3806993740, 998867601, 204581935], unit0: 0.8863848028704524 },
  { seed: 0, stream: 'virus2.fallback', key: 0xde5b4a56, values: [377769307, 201062739, 311178911], unit0: 0.08795627090148628 },
  { seed: 0, stream: 'virus2.student', key: 0x0761925e, values: [3281492740, 1662286746, 2282823745], unit0: 0.7640320667997003 },
  { seed: 0, stream: 'virus3.fallback', key: 0x9cee9c52, values: [2834617035, 3503097185, 4190983977], unit0: 0.6599857087712735 },
  { seed: 0, stream: 'virus3.student', key: 0x01587000, values: [5498316, 3807086006, 1021089219], unit0: 0.0012801764532923698 },
  { seed: 0, stream: 'virus4.fallback', key: 0xbbb9e2a7, values: [1074600295, 3784735656, 2609120142], unit0: 0.2501998783554882 },
  { seed: 0, stream: 'virus4.student', key: 0xb881944d, values: [4158739712, 1752074451, 2247860474], unit0: 0.9682820439338684 },
  { seed: 4294967295, stream: 'runner.fallback', key: 0xb4e7e035, values: [3133852228, 836368875, 1569137622], unit0: 0.7296568313613534 },
  { seed: 4294967295, stream: 'virus.fallback', key: 0x5f91b167, values: [3298801773, 2247136963, 2030058608], unit0: 0.7680621400941163 },
  { seed: 4294967295, stream: 'runner.student', key: 0x04631a28, values: [1381501691, 3478111446, 3740283840], unit0: 0.3216559279244393 },
  { seed: 4294967295, stream: 'virus.student', key: 0x12c73c81, values: [3035270636, 2817282996, 3415199888], unit0: 0.7067040158435702 },
  { seed: 4294967295, stream: 'virus2.fallback', key: 0x1a6ba5a5, values: [2941407690, 2453299131, 1814608707], unit0: 0.6848498457111418 },
  { seed: 4294967295, stream: 'virus2.student', key: 0xdc104f0f, values: [3741451218, 3612599295, 2719327988], unit0: 0.8711244952864945 },
  { seed: 4294967295, stream: 'virus3.fallback', key: 0xcd1f772d, values: [2086073389, 1519132333, 3910103326], unit0: 0.48570180987007916 },
  { seed: 4294967295, stream: 'virus3.student', key: 0xb698240a, values: [2379307994, 1521031483, 3154381749], unit0: 0.5539758116938174 },
  { seed: 4294967295, stream: 'virus4.fallback', key: 0x4e72f6d1, values: [2797719741, 753704596, 1156854500], unit0: 0.6513948880601674 },
  { seed: 4294967295, stream: 'virus4.student', key: 0xdea4e361, values: [3845031947, 3960445038, 426849008], unit0: 0.8952412630897015 },
];

/** Canonical, stateful mulberry32, written independently of the engine, to prove counter equivalence. */
function canonicalMulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

describe('mulberry32At (§B.2)', () => {
  it('matches canonical mulberry32 for key 12345', () => {
    expect([0, 1, 2].map((i) => mulberry32At(12345, i))).toEqual([4207900869, 1317490944, 2079646450]);
  });

  it.each([0, 1, 12345, 0x7fffffff, 0x80000000, 4294967295])('equals the canonical stream at every index (key %i)', (key) => {
    const next = canonicalMulberry32(key);
    for (let i = 0; i < 200; i += 1) expect(mulberry32At(key, i)).toBe(next());
  });

  it('returns uint32 integers', () => {
    for (let i = 0; i < 1000; i += 1) {
      const value = mulberry32At(0x5af8808e, i);
      expect(Number.isInteger(value) && value >= 0 && value <= 4294967295).toBe(true);
    }
  });
});

describe('fmix32 (§B.1)', () => {
  it('is the murmur3 finalizer: 0 maps to 0 and the output is uint32', () => {
    expect(fmix32(0)).toBe(0);
    for (const h of [1, 0x9E3779B9, 4294967295, -1, 2 ** 40 + 7]) {
      const value = fmix32(h);
      expect(Number.isInteger(value) && value >= 0 && value <= 4294967295).toBe(true);
    }
    expect(fmix32(-1)).toBe(fmix32(4294967295));
  });
});

describe('deriveStreamKey and derived values (§B.3, §B.4)', () => {
  it('uses the contract stream ids', () => {
    expect(Object.keys(STREAMS)).toEqual(STREAM_NAMES);
  });

  it.each(KNOWN_ANSWERS)('known answer: seed $seed, $stream', ({ seed, stream, key, values, unit0 }) => {
    expect(deriveStreamKey(seed, stream, 0)).toBe(key);
    expect([0, 1, 2].map((i) => mulberry32At(key, i))).toEqual(values);
    expect(streamUnit(seed, stream, 0)).toBe(unit0);
    expect(streamUnit(seed, stream, 0, 0)).toBe(values[0] / 4294967296);
  });

  it('derives a different key per context index', () => {
    const key = deriveStreamKey(0, 'runner.student', 1);
    expect(key).toBe(0x99f05f70);
    expect(mulberry32At(key, 0)).toBe(2299843243);
    expect(streamUnit(0, 'runner.student', 0, 1)).toBe(2299843243 / 4294967296);
  });

  it('defaults contextIndex to 0', () => {
    expect(deriveStreamKey(0, 'virus.student')).toBe(deriveStreamKey(0, 'virus.student', 0));
  });

  it('computes fallbackUnit as the role fallback stream at the tick', () => {
    for (const seed of [0, 4294967295, 31415926]) {
      for (const role of ['runner', 'virus']) {
        for (const tick of [0, 1, 2, 999, 100000]) {
          expect(fallbackUnit(seed, role, tick)).toBe(streamUnit(seed, `${role}.fallback`, tick, 0));
        }
      }
    }
    expect(fallbackUnit(0, 'runner', 0)).toBe(0.04009445360861719);
    expect(fallbackUnit(0, 'virus', 0)).toBe(0.4019223658833653);
  });

  it.each([0, 4294967295])('seed %i: 1,000 units per stream are in [0, 1), not all equal, and streams differ', (seed) => {
    const streams = STREAM_NAMES.map((name) => Array.from({ length: 1000 }, (_, i) => streamUnit(seed, name, i)));
    for (const units of streams) {
      for (const u of units) expect(u >= 0 && u < 1).toBe(true);
      expect(new Set(units).size).toBeGreaterThan(1);
    }
    for (let a = 0; a < streams.length; a += 1) {
      for (let b = a + 1; b < streams.length; b += 1) expect(streams[a]).not.toEqual(streams[b]);
    }
  });

  it('is pure: the same inputs always give the same value', () => {
    const first = Array.from({ length: 50 }, (_, i) => streamUnit(123456789, 'virus.fallback', i));
    const second = Array.from({ length: 50 }, (_, i) => streamUnit(123456789, 'virus.fallback', i));
    expect(second).toEqual(first);
  });

  it.each([
    ['an unknown stream', () => deriveStreamKey(0, 'runner.other', 0)],
    ['an inherited property name', () => deriveStreamKey(0, 'toString', 0)],
    ['a negative seed', () => deriveStreamKey(-1, 'runner.fallback', 0)],
    ['a seed above uint32', () => deriveStreamKey(4294967296, 'runner.fallback', 0)],
    ['a fractional seed', () => deriveStreamKey(1.5, 'runner.fallback', 0)],
    ['a NaN seed', () => deriveStreamKey(Number.NaN, 'runner.fallback', 0)],
    ['a negative context index', () => deriveStreamKey(0, 'runner.student', -1)],
    ['a fractional context index', () => deriveStreamKey(0, 'runner.student', 0.5)],
    ['an unknown role', () => fallbackUnit(0, 'ghost', 0)],
  ])('throws RangeError for %s (a programming error, not an expected failure)', (_label, call) => {
    expect(call).toThrow(RangeError);
  });
});

describe('plain-node parity (AC-78, AC-2)', () => {
  it('a plain node child process, with no build step, computes the same known answers', () => {
    const script = [
      `import { deriveStreamKey, mulberry32At, streamUnit } from ${JSON.stringify(RNG_MODULE_URL)};`,
      `const cases = ${JSON.stringify(KNOWN_ANSWERS.map(({ seed, stream }) => [seed, stream]))};`,
      'const out = cases.map(([seed, stream]) => { const key = deriveStreamKey(seed, stream, 0);',
      '  return { key, values: [0, 1, 2].map((i) => mulberry32At(key, i)), unit0: streamUnit(seed, stream, 0) }; });',
      'process.stdout.write(JSON.stringify(out));',
    ].join('\n');
    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    expect(JSON.parse(stdout)).toEqual(KNOWN_ANSWERS.map(({ key, values, unit0 }) => ({ key, values, unit0 })));
  });
});
