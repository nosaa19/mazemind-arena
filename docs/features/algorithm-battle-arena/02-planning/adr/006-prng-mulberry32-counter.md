# ADR-006 — PRNG: counter-indexed mulberry32 with fmix32 key derivation (`mulberry32-ctr/fmix32@1`)

> Phase 2 · Planning · owner `squad-architect`
> Status: accepted (subject to the Planning gate) · Date: 2026-11-21

## Context

- **AC-78:** one PRNG for the fallback and the sandbox. It is named in the API docs as part of the rules version. It uses only 32-bit integer operations (`Math.imul`, `>>>`, `^`, `+`) and no transcendental functions, and it turns a uint32 into [0, 1) by dividing by 2^32. Fallback values are **counter-based**, depending only on (seed, stream, tick), so no RNG state is serialized. Student streams are sequential per context, seeded from (seed, role, contexts created so far). There are four named streams. Every uint32 seed is valid, including 0. Known-answer tests for seeds 0 and 4294967295 must match in Vitest and in a plain-node child process.
- **AC-18:** the two agents' fallback streams are independent, which matters for fairness under future role reversal (FR-12).
- **The sandbox embeds the PRNG** by `Function.prototype.toString()` (ADR-004), so the per-value function must be self-contained.
- **The result must be identical in Node and in all 4 browsers**, which rules out floating-point mixing.

## Options considered

### Option A — mulberry32 output function over a Weyl counter, keyed by murmur3 `fmix32`
- **How it works:** `mulberry32At(key, i)` computes canonical mulberry32's output for state `key + (i+1)·0x6D2B79F5` directly. Keys come from `fmix32` applied to the seed (offset by `0x9E3779B9`, so seed 0 is not a fixed point), the stream id and the context index. The exact text and test vectors are in `api-contract.md` §B.
- **Pros:** about 15 lines in total. O(1) random access by index, which makes it counter-based for free. Well known. Bit-identical across engines (`Math.imul` and shifts only). A leaf function, so `toString()` embedding is safe.
- **Cons:** a 2^32 period per key, and not all outputs are reachable. It is not cryptographic, and its statistical quality is below xoshiro/PCG.

### Option B — Philox / Threefry (true counter-based CBRNGs)
- **Pros:** excellent statistical quality; designed for (key, counter) use.
- **Cons:** 64-bit multiplies need emulation with 32-bit halves, about 60+ lines, which is harder to audit and to embed.

### Option C — sfc32 / xoshiro128** (stateful)
- **Pros:** better quality than mulberry32.
- **Cons:** sequential state, so a counter-based fallback would need a reseed per tick (effectively Option A with more state). xoshiro also needs care to avoid all-zero seeds.

### Option D — xorshift128+ / PCG64
- **Cons:** native 64-bit arithmetic (BigInt), slow and outside the "32-bit operations" rule. Rejected.

## Decision

Option A, identifier `mulberry32-ctr/fmix32@1`, and part of `RULES_VERSION` 1.0.0.

**Why:** the uses are a uniform choice among at most 4 directions per tick, and seeded `Math.random` for practice code. For those, mulberry32's quality is more than enough, and its direct indexing makes the "depends only on (seed, stream, tick)" requirement trivial and auditable. The tradeoff accepted: lower statistical quality than CBRNG families, in exchange for a tiny, portable, embeddable function. The vectors in `api-contract.md` §B were checked against canonical mulberry32 (`mulberry32At(12345, 0..2)` equals the canonical first three outputs), and the AC-78 range, distinctness and not-all-equal properties were verified over 1,000 values for both required seeds.

## Consequences

**Now easier:** no RNG state anywhere in engine state or records. Fallback values can be recomputed for any tick in isolation (the AC-18 independence test reads the raw values directly). The future server reproduces browser games bit for bit.

**Now harder:** nothing material. Students who need high-quality randomness must accept these documented limits.

**Locked in:** **high.** Changing the algorithm, the constants, the stream ids or the key derivation changes every game outcome for a given seed, so it is a **major bump of `RULES_VERSION`** and of the API docs. It also invalidates the committed known answers and any recorded match.

**Revisit when:** official tournaments (server run) need stronger statistical guarantees, or an independent audit of fairness asks for a CBRNG. In that case: a new `PRNG_ID`, rules version 2.0.0, and both PRNGs kept for replaying old records.
