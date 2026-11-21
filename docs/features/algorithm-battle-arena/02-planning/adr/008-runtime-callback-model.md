# ADR-008 — Runtime execution model: synchronous callbacks over injected ports, no Promises in `runtime/`

> Phase 2 · Planning · owner `squad-architect`
> Status: accepted (subject to the Planning gate) · Date: 2026-11-21

## Context

The runtime is where time and concurrency live: the tick scheduler, decision deadlines, hard limits, Pause/Step/Stop/Restart, recovery, and host stalls. The PRD requires:

- **AC-77:** the runtime receives a `clock`, a `scheduler` and an `executorFactory` by injection, uses no browser globals, and plays a full game in Node with a fake clock.
- **AC-11, AC-12, AC-13, AC-24, AC-83, AC-65:** timing behaviour, unit-tested with a fake clock. That includes stall scenarios in which time passes **without** timers firing, and replies that arrive before or after a late timer.
- **AC-1:** a purity test **replaces `Math.random`, `Date`, `performance.now` and `crypto.getRandomValues` with throwing functions**, then plays the AC-2 game through the engine *and the runtime*.
- **AC-10, AC-23, AC-84:** Stop and Restart discard the tick in progress at once (≤ 250 ms). A game-generation token drops stale replies and queued interventions.

If the runtime awaited Promises, every test would interleave microtasks with fake timers, needing `await flush()` calls between steps. The AC-1 purity test would also have to keep its global stubs in place across `await` points, while Vitest's own code (which uses `Date` and `performance`) runs in between.

## Options considered

### Option A — A synchronous callback-driven state machine; injected `Scheduler`; no `async`, `await` or `Promise` in `runtime/`
- **How it works:** every asynchronous edge is a callback registered with an injected port: `scheduler.setTimeout`/`defer`, or `executor.onMessage`/`onError`. The port contract says callbacks are never invoked re-entrantly from inside `post()`. The fake scheduler runs due callbacks in a deterministic order (due time, then insertion order), and `fake.jump(ms)` advances time without running them. Lint bans async constructs in `runtime/` (ADR-005).
- **Pros:** a whole game, including stalls, timeouts, recovery and pauses, runs inside one synchronous `runAll()`. It is bit-reproducible, and the AC-1 purity test can stub globals for exactly the duration of the game. No hidden microtask ordering. Stop and Restart are plain synchronous state changes, which trivially meets the ≤ 250 ms budget.
- **Cons:** more explicit state-machine code. Developers must think in callbacks and state flags, and must guard against stale callbacks with `gameGen`/`ctxGen` (which the PRD requires anyway).

### Option B — `async`/`await` with an injected `clock.sleep()` and Vitest fake timers
- **Pros:** linear-looking code.
- **Cons:** test determinism depends on microtask flushing and on fake-timer integration details. Global stubs during awaited code leak into the test runner. Cancellation (Stop mid-await) needs abort plumbing on every await.

### Option C — An actor-style message queue drained by a loop
- **Pros:** explicit ordering.
- **Cons:** a home-grown concurrency framework; Option A gives the same ordering guarantees with less machinery.

## Decision

Option A.

**Why:** the timing rules are the highest-risk logic in the product (R3). Option A makes every one of them a synchronous, deterministic, fully reproducible unit test, including the cases a real browser cannot reproduce on demand (a 40 ms main-thread stall with a reply waiting). The tradeoff accepted: callback-style code, kept manageable by splitting the runtime into small state machines (`lifecycle`, `tick-loop`, `agent-host`, `queue`).

## Consequences

**Now easier:** AC-1, AC-11, AC-12, AC-13, AC-24, AC-65, AC-77 and AC-83 are ordinary unit tests. The agent-host scenario table (`test-strategy.md` §5) can be exhaustive. Bugs reproduce exactly from a seed and a scripted executor.

**Now harder:** contributors must not introduce `async` in `runtime/`; lint says so. Browser APIs that return Promises (for example `crypto.subtle.digest` for SHA-256) are called in `browser/`, and their *results* are passed into the runtime as plain data.

**Locked in:** medium-high once written. Converting the runtime to async later would mean rewriting `tick-loop` and `agent-host`, about a week including tests.

**Revisit when:** the server run needs real asynchronous I/O inside the runtime (network sandboxes, persistence). Then add an async adapter *around* the synchronous core rather than converting the core.
