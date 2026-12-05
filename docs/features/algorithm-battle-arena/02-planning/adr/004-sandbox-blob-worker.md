# ADR-004 — Practice sandbox: one Blob classic Worker per context, shared harness, CSP by header

> Phase 2 · Planning · owner `squad-architect`
> Status: **accepted with fallback F-S10 (Firefox)** · 2026-11-22. The owner ran the spike in Chrome 157, Edge 158,
> Firefox 160 and Safari 26.5. S1–S12 pass everywhere, and the CHECK rows (Firefox S1, Safari S1–S3) were confirmed as CSP blocks
> from the browser consoles. Firefox S10 fails (a syntax error is reported with an empty message and no line), so the
> ADR fallback applies: "Syntax error (line unknown)", documented. Evidence: `../../03-development/spike-owner-confirmations.md`
> and `spike/sandbox/*.json`. (Originally proposed 2026-11-21.)

## Context

Student code is untrusted and runs only for practice. The PRD fixes these requirements:

- **AC-23:** each agent runs in its own isolated context, off the UI thread, and never on it, even as a last resort. If no context can be created, the agent gets `sandbox_unavailable`.
- **AC-24 and AC-83:** decision time is measured *inside* the sandbox. Timeouts keep the context. Termination happens only at the hard limit, followed by recovery. A host stall is never charged to the student.
- **AC-25:** the harness captures its own `postMessage`, then deletes capabilities from the real global **and its prototypes**. There are 14 hostile fixtures. A gap found in one browser is **documented**, not fixed with a heavier sandbox.
- **AC-26:** one validated response per request; the worker reduces return values to primitives.
- **AC-80, AC-81, AC-28, AC-29:** `init`, guaranteed globals, persistent top-level variables, seeded `Math.random` and `crypto`.
- **AC-82:** a single shared harness core is used by the browser and by a Node `vm.createContext` executor, so the contract can be unit-tested. Its PRD signature is `loadAgentSource(text, globals)`.
- **AC-85:** a CSP from the dev server and the locally served build that also covers the sandbox contexts, blocks other origins for scripts and connections, and contains no `'unsafe-eval'` and no wildcard. Student code is loaded "as a blob that joins the harness and the student script".
- **The PRD's student contract (G1):** one classic script, a top-level `decideMove` (declaration or binding), no modules.

Several unknowns depend on browser behaviour, and the grooming phase asked for a spike before this ADR is accepted (`review-findings.md` §8; `open-questions.md`, "Still unresolved"). Does the page CSP apply to blob-URL workers? Is cross-origin `import()` blocked inside them? Can deleted capabilities be recovered through prototypes? Does `terminate()` stop `while (true) {}`?

## Options considered

### Option A — A Blob classic Worker per context; harness, PRNG and student joined into one script (proposed)
- **How it works:** `composeAgentScript(harnessText, mulberry32At.toString(), studentText)` produces one classic script (`api-contract.md` §H.1). `browser/sandbox/worker-executor.js` turns it into a `Blob` (`text/javascript`), creates a blob URL once per loaded program, and starts `new Worker(url)` (classic) for each context. Inside, the harness runs first. It captures `postMessage`, `addEventListener` and `performance.now`, then deletes the denylisted names (`api-contract.md` §A.5) from `self` and every prototype on its chain, installs seeded `Math.random` and `crypto`, and calls the student factory only when the `boot` message arrives. Termination is `worker.terminate()`. The CSP arrives as an HTTP header set in `vite.config.js` (below), and blob workers inherit it.
- **Pros:** exactly the PRD's mechanism. Classic-script semantics for students. No `'unsafe-eval'`. The same composed text runs in Node `vm`, so AC-20/22/27/28/29/80/81 are unit tests. The harness is read as raw text (`?raw`), so no bundler or minifier transforms it.
- **Cons:** CSP inheritance and deletion completeness vary by browser (the spike exists for this). A syntax error anywhere kills the whole script; the host then sees only the Worker `error` event.

### Option B — A same-origin harness Worker URL plus `importScripts(blob:student)` (fallback F1)
- **How it works:** Vite emits the harness as a real worker file, which receives the CSP from its own response header. The harness locks down, then loads the student script with a captured `importScripts(blobURL)`. Classic scripts share the global lexical scope, so `decideMove` stays visible.
- **Pros:** does not depend on blob-worker CSP inheritance.
- **Cons:** needs `blob:` in the worker's `script-src`. Departs from AC-85's wording ("a blob that joins the harness and the student script"), so it needs the gate. The harness must be bundled as a worker (Vite worker build), so Node no longer runs the identical text, only identical source.

### Option C — `new Function` / `eval` inside a worker
- **Cons:** needs `'unsafe-eval'`, which AC-85 forbids. Rejected.

### Option D — Module worker with `import(blob:student)`
- **Cons:** student code becomes a module: strict mode, `import` allowed, and top-level bindings are invisible to the harness. Contradicts G1. Rejected.

### Option E — A sandboxed iframe plus worker, or ShadowRealm
- **Cons:** a heavier sandbox is explicitly out of scope (PRD Decisions, "Sandbox hardening"), and ShadowRealm is not shipped in every target browser. Rejected for this run.

## Decision

**Proposed:** Option A, with Option B as the documented fallback if spike S1–S3 fail.

**CSP** (set by `vite.config.js` as the `Content-Security-Policy` response header):

| Server | Policy |
|---|---|
| `vite` (dev, `npm start`) | `default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5173; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` |
| `vite preview` (built app, `npm run preview`) | `default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'none'; style-src 'self'; img-src 'self' data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; manifest-src 'none'` |

`server.port` is 5173 and `preview.port` is 4173, both with `strictPort: true`. That keeps the dev `ws:` sources explicit, with no wildcard. The `'unsafe-inline'` for styles is dev-only (Vite injects CSS through `<style>` during development). Neither policy has `'unsafe-eval'` or a wildcard origin.

**AC-82 reading (gate to confirm):** a literal `loadAgentSource(text, globals)` that evaluates text needs `eval`/`new Function`, which this CSP forbids in the browser. The shared core is therefore `composeAgentScript` (pure) + `harness.js` (one self-contained function). Both executors run the identical composed text. `test/support/vm-executor.js` exposes `loadAgentSource(text, globals)` with the PRD's name and signature, for Node tests.

**Why:** Option A is the only design that meets AC-82 (identical code in Node and the browser) and AC-85 (no `'unsafe-eval'`, a joined blob) together, and it keeps classic-script semantics for students. The browser-specific risk sits behind `ExecutorFactory`, so a fallback replaces one adapter file without touching the runtime.

## The spike (development task 2; about 1 day to build; about 30 minutes per browser to run)

`spike/sandbox/index.html` + `spike/sandbox/spike.js`, served by `npm start` (dev CSP header) at `/spike/sandbox/`. It never enters the production build, because the build input is `index.html` only. It runs every check automatically in a fresh Worker, using the real `compose` and `harness.js`, and renders a PASS/FAIL/INFO table plus a JSON blob. The runner pastes that blob into `spike/sandbox/RESULTS.md` for each browser: the latest stable desktop Chrome, Firefox, Safari and Edge (OQ-P2).

| # | Check | PASS when | If it FAILS (documented fallback) |
|---|---|---|---|
| S1 | **CSP inheritance (connect)**: before any lockdown, a blob worker calls `fetch("https://example.com/")`, `new WebSocket("wss://example.com/")` and `new EventSource("https://example.com/")` | All three are blocked by CSP (rejection or error plus a `securitypolicyviolation` event naming `connect-src`), and the devtools network panel shows no completed request | Switch to **Option B (F1)**. If it still fails: rely on deletion (S6) and document the gap in `docs/algorithm-api.md` (AC-25) |
| S2 | **Cross-origin `import()`**: `import("https://example.com/x.js")` from the classic blob worker | Rejected with a `script-src` violation (also record whether `import(blob:…)` is allowed: INFO) | Same as S1 |
| S3 | **Cross-origin `importScripts`** before deletion | Throws with a CSP violation | Same as S1 |
| S4 | **`worker-src` support**: a blob worker can be created under the prod-equivalent directives | Worker constructed and replies to `boot` | Add `child-src blob:`. If it still fails, add `blob:` to `script-src` (practice-grade; documented) |
| S5 | **No `'unsafe-eval'` in the worker**: `Function("return 1")` and `eval("1")` | Both throw `EvalError` (so the `Function('return this')()` fixture gives `exception`) | Document. The reachable global is already locked down, so no new capability results. |
| S6 | **Lockdown completeness**: after the harness runs, every denylisted name is probed via `self[name]`, each prototype on the chain, `Object.getOwnPropertyDescriptor` walks, `self.constructor.prototype`, and `Reflect.get` | None is reachable; `lockdownGaps` is empty | Record the leftover names per browser in `docs/algorithm-api.md` (AC-25: documented, not fixed). The harness also defines leftovers as `undefined` where they are configurable. |
| S7 | **Captured references survive**: the bound `postMessage`, `addEventListener` and `performance.now` keep working after their deletion from the global and its prototypes | Host receives the reply; timing works | Do not delete `postMessage`; replace it on the global with a no-op where that is configurable. Host protocol validation (AC-26) discards forgeries, and the residual risk (a student forging *their own* move) is documented. |
| S8 | **Seeded replacements**: `Math.random` is assignable; `crypto` can be shadowed by an own property; `rngCheck` matches | Values from the worker equal `engine.mulberry32At` | If `crypto` cannot be shadowed, patch `Crypto.prototype.getRandomValues` and `randomUUID` instead |
| S9 | **`terminate()` on `while (true) {}`**: a page interval timer (16 ms) runs throughout; terminate after 1,000 ms | (a) No page-timer gap > 100 ms; (b) a replacement worker replies within 250 ms of `terminate()`; (c) no message from the terminated worker afterwards | Abandon the worker (terminate and drop the reference) and create a new one anyway; document the CPU caveat per browser |
| S10 | **Syntax error surfacing**: the composed blob with a student syntax error | A Worker `error` event with a non-empty `message` and `lineno` within ±1 of the expected line (after `studentLineOffset`) | Show "Syntax error (line unknown)"; document |
| S11 | **No host-visible unhandled rejection**: the student returns `Promise.reject(1)` | No `error` event on the host; the reply is `invalid_return` | Document (cosmetic console noise only) |
| S12 | **Timing**: `performance.now()` resolution in the worker (INFO, record the smallest non-zero delta), and the decide/reply round trip over 100 iterations | Round trip p95 < 5 ms | Resolution: document as AC-31 requires. Round trip ≥ 5 ms: raise to the gate (the 25 ms allowance is fixed by the PRD) |

**Exit:** every check PASSes in all four browsers → status *accepted*. Otherwise → *accepted with fallbacks F-Sn*, listed per browser, after the gate agrees. Only `browser/sandbox/**` waits on the spike. Engine, runtime, `runtime/sandbox/**` and the `vm` executor proceed in parallel with it.

## Consequences

**Now easier:** the whole student contract is unit-testable in Node through the identical composed script. The sandbox swaps behind one port. A diagnostics channel (`lockdownGaps`, `rngMismatch` → `sandbox_diagnostic`) produces the AC-25 per-browser gap list during QA instead of by guesswork.

**Now harder:** `harness.js` must stay a single self-contained function (lint-enforced) and must not use bundler features. Line numbers need offset mapping. A syntax error yields only the browser's own message.

**Locked in:** medium. The protocol and the composer are shared by the browser and Node executors. Swapping the mechanism (for example to Option B) changes `browser/sandbox/worker-executor.js` and possibly `compose.js`, which is about a day. The student contract is unaffected.

**Revisit when:** the spike fails a check; a browser release changes blob-worker CSP behaviour (re-run the spike page); or the server run replaces practice isolation with a real sandbox (then this ADR is superseded for official matches).
