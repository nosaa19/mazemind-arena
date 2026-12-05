# Test plan — MazeMind Arena: Algorithm Battle Arena (GM Control Center slice)

> Phase 4 · Testing · owner `squad-qa-release`
> Status: draft · Feature slug: `algorithm-battle-arena` · Diff under test: `133b795..d5f3467`, plus the Phase 4
> review fixes listed in [Code review fixes](#code-review-fixes-in-flight)

## Summary

- **Coverage:** the plan accounts for all 91 ACs. **70** are `covered-automated`, **18** are `covered-manual` (16 in the
  owner's browser checklist plus 2 that are PR-review only), and **3** are `not-covered` because they are DEFERRED
  (AC-66, AC-67, AC-68). No Must or Should AC is left uncovered.
- **Automated level:** Vitest in Node plus ESLint, the build and the naming check, exactly the locked recipe. No
  framework or dependency was added. Phase 4 added 6 files under `test/qa/` (141 tests). They cover the gaps the
  planning map had left to review or manual work but that Node can check: the CSP policy text, the CI workflow,
  the naming check's red path, the full lint ban lists, the Restart reset list, and the mechanical parts of the
  repo documents.
- **Automated status, 2026-11-29, Node 26.13.1:** lint 0 problems. The final `npm test` run gave 69 files and 1457
  tests passing (1454 before the backend's in-flight flake fix added 3). Under CPU load, the known flake
  `console-flood` in `test/sandbox/fixtures.test.js` failed before that fix
  ([Known gaps and flakes](#known-gaps-and-flakes)). The naming check passes (257 files).
- **Manual level:** the OW-3 checklist below, M-01 to M-17, for Chrome, Firefox, Safari and Edge (latest 2 desktop
  versions each) at 1280×720 and 1280×600. **Every step is pending owner QA.** M-09, M-12 and M-13 are run again on
  `npm run build && npm run preview`.
- **M-17 (R-10)** re-runs the sandbox spike page in all four browsers. Its S8 row tells BE-26 (R-12) whether
  native `crypto` is still reachable through the prototype chain anywhere.
- **M-16 (OW-4)** proves the CI red paths on throwaway branches. CI has **never run on GitHub yet** (SH-9). Until
  the owner pushes, the `ci`-level ACs (AC-57, AC-62, AC-75) are proven only locally and by the static workflow test.
- **Knowingly left uncovered:** real Worker termination and CPU release, per-browser CSP enforcement, visual and
  accessibility quality, and minification effects. All of these are manual only, as Q12 accepts. Also uncovered:
  `sandbox_unavailable` in a real browser (it can't be provoked by hand) and long-session memory.

## Verification recipe

> From the recon map. **Do not introduce a new test framework here** — if the project has none,
> that is an open question for a human gate, not a decision for this document.

- **Source:** `test-runner` (Vitest, chosen by the owner at kickoff, K3; recorded in `state.json` `stack`).
- **Commands:**
  ```bash
  npm ci
  npm run lint            # eslint . --max-warnings=0
  npm test                # vitest run  (test/**/*.test.js, Node environment, no DOM shim)
  npm run build           # vite build
  npm run check:naming    # node scripts/check-naming.mjs
  ```
- **What these checks catch:** rule and determinism regressions in the engine; timing logic in the agent host
  (fake clock plus scripted executor); the sandbox core (the real `harness.js` and composer under Node `vm`); UI
  decisions in `ui/model`; the record and replay round trip; layer-boundary and purity violations, with every banned
  name probed; banned dialogs; changes to the CSP text or the CI workflow; the legacy role name in paths or contents;
  a broken production build.
- **What they do not catch:** whether a real browser enforces the CSP inside Workers; lockdown completeness per
  browser; real `terminate()` latency; real timer throttling; layout, contrast, focus and screen-reader output;
  frame-time budgets; anything that only breaks after minification. All of these are in the manual checklist.

### Status values used below

- `covered-automated`: every part of the AC that the PRD tags `unit`, `lint` or `ci` is automated and green. Any
  browser-only part also has a manual step, named in the "Manual part" column, which is pending owner QA.
- `covered-manual`: the AC is decided by a human. That is a manual checklist step, or an item on the PR review
  checklist (`.github/pull_request_template.md`, AC-91 c). Automated tests may support it. The planning
  strategy's `covered-review` status maps to this value.
- `not-covered`: neither. The reason is given in the row.

## Coverage by acceptance criterion

Paths are relative to the repository root and were checked on disk on 2026-11-29. `test/qa/*` files are new in Phase 4.

| AC | How verified | Level | Where (automated) | Manual part | Status |
|---|---|---|---|---|---|
| AC-1 | Engine ban list and import rules. Every AC-1 global, `Math.random`, every `toLocale*` method, async syntax and `import.meta` are probed one by one. The purity test makes the non-deterministic globals throw, then plays the AC-2 game. | lint + unit | `test/lint/boundaries.test.js`; `test/qa/lint-ban-lists.test.js`; `test/engine/purity.test.js` | — | covered-automated |
| AC-77 | Every AC-77 runtime global is probed. A full game runs through `createSession` on fake time, with both examples on the `vm` executor. | lint + unit | `test/lint/boundaries.test.js`; `test/qa/lint-ban-lists.test.js`; `test/runtime/full-game.test.js` | — | covered-automated |
| AC-2 | A headless default game reaches an AC-9 end. A plain `node` child process prints the same hash, also for seeds 0, 4294967295 and 31337. | unit | `test/engine/node-parity.test.js` | — | covered-automated |
| AC-3 | (a) Two runs with the same inputs and interventions give byte-identical state and events. (b) A different seed gives a different sequence. (c) The serializer round-trips. The Runner's event comes first within a tick. | unit | `test/engine/determinism.test.js`; `test/engine/movement.test.js` | — | covered-automated |
| AC-78 | Known answers for seeds 0 and 4294967295 on all 4 streams; the range, not-all-equal and distinct-stream properties; the same values in the child process | unit + review | `test/engine/rng.test.js`; `test/engine/node-parity.test.js` | PR checklist (PRNG documented) | covered-automated |
| AC-4 | Size bounds 5 to 31; coordinate deltas; width and height never change | unit | `test/engine/map.test.js`; `test/engine/validate.test.js` | — | covered-automated |
| AC-5 | Wall and edge blocks; `invalid_move` carries its source; only `algorithm` moves are counted; STAY is never invalid; no wrap | unit | `test/engine/movement.test.js` | — | covered-automated |
| AC-6 | The result is the same whichever key order or observation order is used | unit | `test/engine/movement.test.js` | — | covered-automated |
| AC-7 | Same cell, swap, onto a stationary agent, swap after a teleport, frozen agent captured. The property test runs 1,000 seeds × 500 ticks (constants checked), plus a variant with interventions. | unit | `test/engine/capture.test.js`; `test/engine/capture.property.test.js` | — | covered-automated |
| AC-8 | Food becomes Path and scores its points; the Virus never collects; the score starts at 0 | unit | `test/engine/food-power.test.js` | — | covered-automated |
| AC-9 | The order of the end checks; `stopped_by_gm`; erasing the last food does not end the game; the end reason in the status model | unit | `test/engine/end-conditions.test.js`; `test/runtime/lifecycle.test.js`; `test/ui/status.test.js` | M-01 step 6 | covered-automated |
| AC-10 | Reference C, cell by cell; a disallowed command gives `invalid_state` and does not throw. Restart uses the current settings, seed and agents on the Start snapshot. A lives change while Ended applies. Restart resets freeze, manual control, the manual direction and every metric. | unit | `test/runtime/lifecycle.test.js`; `test/runtime/pause-step.test.js`; `test/runtime/agent-host.timeouts.test.js` (#14); `test/qa/restart-resets.test.js` | — | covered-automated |
| AC-11 | Gaps of 1000/(8×speed) ±1 ms over 240 ticks at each speed; a change applies from the next tick; a mixed-speed game equals the headless one | unit | `test/runtime/scheduler.test.js` | — | covered-automated |
| AC-79 | The real tick rate over 30 s is within ±10% at 1× and 4× | manual | — | M-13 | covered-manual |
| AC-12 | `pausePending` is set at once; no new tick starts; Paused by T+25; queued interventions apply on Paused; Resume skips and repeats nothing | unit + manual | `test/runtime/pause-step.test.js`; `test/runtime/agent-host.timeouts.test.js` (#20); `test/ui/controls.test.js`; `test/ui/status.test.js` | M-05 | covered-automated |
| AC-13 | Slow decisions delay ticks and never skip them; no tick reuses the previous decision | unit | `test/runtime/no-dropped-ticks.test.js` | — | covered-automated |
| AC-14 | Power off acts as Food; start and reset of the timer; vulnerable capture (only the Virus respawns, displacement, `power_end`, re-vulnerable after a pellet in the same tick); snapshot flags for the badges | unit + manual | `test/engine/food-power.test.js`; `test/ui/render-snapshot.test.js` | M-10 | covered-automated |
| AC-15 | `validateSettings` ranges and codes; inline messages name the range; editable only in Ready and Ended; speed in every state | unit + manual | `test/engine/config.test.js`; `test/runtime/lifecycle.test.js`; `test/ui/settings-form.test.js`; `test/ui/controls.test.js` | M-08 | covered-automated |
| AC-16 | uint32 bounds, including 0 and 4294967295; the seed is kept across Restart. Random at page load is browser-only. | unit + manual | `test/engine/config.test.js`; `test/runtime/lifecycle.test.js`; `test/ui/settings-form.test.js` | M-08 | covered-automated |
| AC-17 | Random vs Random plays to an end on first load (backed by AC-2) | manual | `test/engine/node-parity.test.js` (support) | M-01 | covered-manual |
| AC-18 | The choice formula; open directions only; STAY only when walled in; uniform within tolerance; (a) and (b) independence | unit | `test/engine/fallback.test.js` | — | covered-automated |
| AC-19 | Each Reference E reason through the scripted executor; onset versus per-occurrence firing; messages cut to 500; every invalid-return fixture under `vm` | unit + manual | `test/runtime/agent-host.fallbacks.test.js`; `test/sandbox/fixtures.test.js`; `test/sandbox/harness-contract.test.js` | M-09 | covered-automated |
| AC-20 | Classic script; the declaration, `const`, `let` and `var` forms; the ES-module hint | unit | `test/sandbox/harness-contract.test.js`; `test/sandbox/compose.test.js`; `test/sandbox/protocol.test.js`; `test/runtime/load-check.test.js` | M-02 | covered-automated |
| AC-80 | `init` runs once per context, with `reason`; the budget is shared with top-level code; `init_error`. "Loaded again" is the next Start or Restart, because loading is possible only in Ready or Ended. | unit + manual | `test/sandbox/harness-contract.test.js`; `test/runtime/agent-host.timeouts.test.js` (#5, #17) | M-09 | covered-automated |
| AC-81 | `globals-check` under `vm`; `Arena` is undefined and configurable; `eval` and `Function` throw; the denylist is gone after lockdown | unit + manual | `test/sandbox/harness-contract.test.js`; `test/sandbox/fixtures.test.js` | M-09, M-17 (S6) | covered-automated |
| AC-82 | Both executors compose the identical bytes of `harness.js` and `mulberry32At`; `structuredClone` in both directions | unit + review | `test/sandbox/compose.test.js`; `test/sandbox/harness-contract.test.js`; `test/sandbox/worker-executor.test.js`; `test/runtime/fake-time.test.js` | PR checklist | covered-automated |
| AC-21 | Exact keys, order and types against §A.3; JSON round trip; the exhaustive key list rules out a legacy-name field | unit | `test/engine/observation.test.js` | — | covered-automated |
| AC-22 | The `mutate-observation` fixture under `vm` changes nothing, and the other agent's observations are unchanged | unit | `test/sandbox/observation-isolation.test.js`; `test/engine/observation.test.js` | — | covered-automated |
| AC-23 | Infinite-loop Runner at 1× in a real browser: the page stays responsive, "Pausing…" shows within 100 ms, Paused within 250 ms, Stop within 250 ms. The `sandbox_unavailable` path is unit only. | manual | `test/sandbox/worker-executor.test.js`; `test/runtime/agent-host.fallbacks.test.js`; `test/runtime/pause-step.test.js` (support) | M-09 step 5; M-11 | covered-manual |
| AC-24 | Timing scenarios #1 to #21, plus the crash guard regression block (code review finding #4); `loop-decide` under `vm` is terminated 3 times and then disabled. Re-enabling by loading again: see AC-80. | unit + manual | `test/runtime/agent-host.timeouts.test.js`; `test/sandbox/fixtures.test.js`; `test/sandbox/top-level-vars.test.js` | M-09 step 5 | covered-automated |
| AC-83 | Scenarios #9 to #11 (a `jump` without running timers) | unit | `test/runtime/agent-host.timeouts.test.js`; `test/runtime/fake-time.test.js` | M-13 step 9 (optional real background tab) | covered-automated |
| AC-25 | Lockdown deletion under `vm` (each stand-in present before and absent after); per-browser behaviour through the hostile fixtures | manual + review (+ unit) | `test/sandbox/fixtures.test.js`; `test/sandbox/harness-contract.test.js` (support) | M-12, M-17 | covered-manual |
| AC-85 | The policy text is pinned to ADR-004 and checked property by property: no `'unsafe-eval'`, no wildcard, `ws:` only on dev at the dev port, built `connect-src 'none'`, `worker-src 'self' blob:`. Enforcement in Workers is browser-only. | manual + review (+ unit) | `test/qa/csp-policy.test.js`; `test/ui/shell.test.js` (support) | M-12, M-17 (S1 to S5) | covered-manual |
| AC-26 | Forged, duplicate, wrong-`reqId`, wrong-generation and malformed messages; at most one `protocol_error` per tick; String object, Proxy and Promise give `invalid_return`; no unhandled rejection | unit | `test/sandbox/protocol.test.js`; `test/runtime/agent-host.fallbacks.test.js`; `test/sandbox/harness-contract.test.js`; `test/sandbox/fixtures.test.js` | — | covered-automated |
| AC-27 | Every fixture plays a full session on `vm` to its end, with no uncaught error | unit + manual | `test/sandbox/fixtures.test.js` | M-09 | covered-automated |
| AC-28 | `call-counter` persists across ticks, including a timed-out tick, and resets on recovery and on Restart | unit + manual | `test/sandbox/top-level-vars.test.js` | M-09 | covered-automated |
| AC-29 | The key is derived from (seed, role, context index); the same moves after Restart; a recovered context uses index 1, then 2 | unit + manual | `test/sandbox/seeded-random.test.js`; `test/sandbox/harness-contract.test.js` | M-09 | covered-automated |
| AC-30 | The size cap at exactly 256 KB by `File.size`; the check runs top-level code only; `missing_function` and `load_error`; Loading gates Start; the role-name warning; the picker is reset after every read | unit + manual | `test/runtime/load-check.test.js`; `test/ui/players.test.js`; `test/ui/read-file.test.js`; `test/ui/controls.test.js`; `test/sandbox/protocol.test.js` | M-02 | covered-automated |
| AC-31 | Metric aggregation (`algorithm` only, manual moves separate, reset on Restart); 1 dp formatting; the 4 Hz throttle | unit + manual | `test/runtime/metrics.test.js`; `test/ui/players.test.js` | M-03 | covered-automated |
| AC-32 | `API_VERSION` equals the docs; the required sections and terms are present | unit + review | `test/engine/api-docs.test.js` | PR checklist | covered-automated |
| AC-33 | Each example against the fallback: zero fallbacks and zero invalid moves; the examples lint as student scripts | unit + lint | `test/examples/examples.test.js`; `test/runtime/full-game.test.js` | — | covered-automated |
| AC-34 | `createBlankMap` bounds; Wall border and Path interior; fails validation; `newMap` returns to Ready | unit + manual | `test/engine/map.test.js`; `test/runtime/lifecycle.test.js` | M-06 | covered-automated |
| AC-35 | Bresenham interpolation with no gaps; tools and modes; a stroke or fill is one intervention; fill computed at apply time; rejection messages | unit + manual | `test/ui/stroke.test.js`; `test/runtime/queue.test.js`; `test/ui/pointer-mode.test.js`; `test/ui/validation-messages.test.js` | M-06 | covered-automated |
| AC-86 | The mode machine (Inspect, Edit, Teleport target); Esc; Teleport only while Running or Paused | unit + manual | `test/ui/pointer-mode.test.js`; `test/ui/keyboard.test.js` | M-06, M-11 | covered-automated |
| AC-87 | One-step undo, recorded as an inverse; Wall back onto a spawn is rejected; no agent is moved back; cleared by Start, Restart, Load, Import and New; Ctrl/Cmd+Z | unit + manual | `test/runtime/queue.test.js`; `test/ui/controls.test.js`; `test/ui/keyboard.test.js` | M-06 | covered-automated |
| AC-36 | Wall onto a spawn is rejected for that cell only; a spawn onto a Wall or the other spawn is rejected | unit | `test/engine/interventions.test.js` | — | covered-automated |
| AC-37 | Queued while Running and validated at apply; immediate while Paused; the next observation reflects it | unit | `test/runtime/queue.test.js` | — | covered-automated |
| AC-38 | Nearest-free tie-break; Runner first; avoids the other agent; `no_free_cell`; the same rule on respawn | unit | `test/engine/interventions.test.js`; `test/engine/capture.test.js`; `test/engine/food-power.test.js` | — | covered-automated |
| AC-39 | A spawn move does not move the agent and is used at the next respawn | unit | `test/engine/interventions.test.js` | — | covered-automated |
| AC-40 | Each error and warning rule; the Start reason with the count; Save is allowed | unit + manual | `test/engine/validate.test.js`; `test/ui/controls.test.js`; `test/ui/validation-messages.test.js` | M-06 | covered-automated |
| AC-41 | Names of 1 to 40 characters; overwrite needs confirmation; duplicate naming; bundled maps read-only; a failed save keeps the old value; the authored map after Start; the badge | unit + manual | `test/ui/library.test.js`; `test/ui/local-storage-port.test.js`; `test/runtime/authored-map.test.js`; `test/ui/controls.test.js` | M-07 | covered-automated |
| AC-42 | Each §C rejection code; the 1 MB byte cap before reading; `__proto__` leaves `Object.prototype` unchanged; a gameplay-invalid import loads with its errors; export is the authored map | unit + manual | `test/engine/map-file.test.js`; `test/ui/read-file.test.js`; `test/runtime/authored-map.test.js`; `test/runtime/lifecycle.test.js` | M-07 | covered-automated |
| AC-43 | `formatVersion` 1 in serializer output; bundled maps validate; the docs example round-trips | unit + review | `test/engine/map-file.test.js`; `test/engine/validate.test.js`; `test/ui/library.test.js` | PR checklist | covered-automated |
| AC-44 | `maps/default.json` is 21×21 with about 4 pellets and is valid with no warnings. Originality is a review item. | unit + review | `test/engine/validate.test.js` | PR checklist; M-10 | covered-automated |
| AC-45 | No page scroll at 1280×720 and 1280×600; panel placement; header links; theme | manual | `test/ui/layout.test.js`; `test/ui/shell.test.js` (support) | M-04 | covered-manual |
| AC-46 | Game Status content, updated within 250 ms | manual | `test/ui/status.test.js`; `test/ui/frame-loop.test.js` (support) | M-03 | covered-manual |
| AC-47 | The library list, thumbnail and actions; the "unavailable" message | manual | `test/ui/library.test.js`; `test/ui/controls.test.js` (support) | M-07 | covered-manual |
| AC-48 | Jump flags, tween duration, whole-pixel cells for 31×31 at both viewports and DPR 1, 1.25 and 2; per-frame error containment | unit + manual | `test/ui/render-snapshot.test.js`; `test/ui/layout.test.js`; `test/ui/frame-loop.test.js` | M-10 | covered-automated |
| AC-74 | No main-thread task over 50 ms in a 60 s Chrome recording at 4× | manual | — | M-13 | covered-manual |
| AC-49 | The enabled state and visible reason of every control in every Reference C state, including "Pausing…"; confirmations | unit + manual | `test/ui/controls.test.js`; `test/runtime/lifecycle.test.js` | M-05 | covered-automated |
| AC-89 | `no-alert` in every source directory (engine, runtime, browser, ui/model, ui/dom, examples, scripts, spike, root config); the game keeps ticking under a `<dialog>` | lint + manual | `test/lint/boundaries.test.js`; `test/qa/lint-ban-lists.test.js`; `test/ui/shell.test.js` | M-05 step 6 | covered-automated |
| AC-50 | Validated at apply (off-grid, Wall, occupied); collects no food; from and to logged | unit + manual | `test/engine/interventions.test.js`; `test/runtime/interventions-events.test.js`; `test/ui/pointer-mode.test.js` | M-11 | covered-automated |
| AC-51 | A frozen agent STAYs with source `frozen`, its algorithm is not called, its metrics and streak don't move, it can still be captured; "Freezing…"; cleared by Restart | unit + manual | `test/runtime/interventions-events.test.js`; `test/ui/pending.test.js`; `test/runtime/agent-host.timeouts.test.js` (#8); `test/qa/restart-resets.test.js` | M-11 | covered-automated |
| AC-52 | One manual agent at a time; the direction starts at STAY and repeats; the last key wins; freeze has priority; `keyToCommand` on `event.code` (AZERTY), repeat ignored, maze focus only; cleared by Restart | unit + manual | `test/runtime/interventions-events.test.js`; `test/ui/keyboard.test.js`; `test/ui/maze-describe.test.js`; `test/qa/restart-resets.test.js` | M-11 | covered-automated |
| AC-53 | Each command and intervention type once gives exactly one gm event, and the whole gm catalogue is produced; one Stop drop gives exactly one `intervention_dropped`; cells carry before and after | unit | `test/runtime/interventions-events.test.js`; `test/runtime/queue.test.js` | — | covered-automated |
| AC-84 | Queue order; validated at apply; applied on Pause; dropped on Stop, Restart and game end; stale `gameGen` dropped; pending views | unit + manual | `test/runtime/queue.test.js`; `test/runtime/pause-step.test.js`; `test/ui/pending.test.js` | M-11 | covered-automated |
| AC-54 | The 100,000 bound and the dropped notice; exact group counts; filters with food hidden; the Restart separator; the announcer at most once a second | unit + manual | `test/ui/event-store.test.js`; `test/ui/announcer.test.js` | M-14 | covered-automated |
| AC-55 | Record with fallbacks, a displacing stroke, a teleport, a rejected teleport, freeze, manual moves, undo and Stop; replay is byte-identical, with identical events and outcomes, from a deep-frozen record | unit | `test/runtime/record-replay.test.js`; `test/runtime/full-game.test.js` | — | covered-automated |
| AC-88 | `ui/model` lint (every named global and DOM types); each listed concern has its own `test/ui/*.test.js` | lint + unit | `test/lint/boundaries.test.js`; `test/qa/lint-ban-lists.test.js`; `test/ui/*.test.js` | — | covered-automated |
| AC-90 | A static boot notice in `index.html`; the built page opened from disk shows it; the app removes it at boot | manual | `test/ui/shell.test.js` (support) | M-15 | covered-manual |
| AC-56 | Original art, `CREDITS.md`, PR checklist item | review | — | PR checklist; M-10 step 2 | covered-manual |
| AC-57 | The naming check, run by CI. Phase 4 runs the real script in a throwaway git repo: 6 spellings, path-only hits, untracked files, binaries, the exact allowlist and its near misses. | ci (+ unit) | `scripts/check-naming.mjs`; `test/qa/naming-check.test.js`; `test/qa/ci-workflow.test.js` | M-16 (live red path) | covered-automated |
| AC-58 | Only same-origin requests in the network panel; no analytics | manual | `test/qa/csp-policy.test.js`; `test/ui/shell.test.js` (support) | M-12 | covered-manual |
| AC-59 | MIT text verbatim with the Q27 copyright line; `license: "MIT"`; README links the licence; CONTRIBUTING says MIT with no CLA | review (+ unit) | `test/qa/repo-docs.test.js`; `test/lint/boundaries.test.js` (hygiene) | PR checklist | covered-automated |
| AC-60 | Quickstart of at most 3 commands after `git clone`; required content and links resolve. A clean run on Linux or Windows is manual. | manual + review | `test/qa/repo-docs.test.js` (support) | M-15 | covered-manual |
| AC-61 | CONTRIBUTING content. MIT, no CLA and the links are automated; the rest is review. | review | `test/qa/repo-docs.test.js` (support) | PR checklist | covered-manual |
| AC-62 | The workflow runs the 5 commands on pull requests and on pushes to `main`, with a read-only token, no secrets, no `pull_request_target`, pinned SHAs and `persist-credentials: false`. The live run is pending a push (SH-9). | ci | `.github/workflows/ci.yml`; `test/qa/ci-workflow.test.js` | M-16 | covered-automated |
| AC-63 | No POSIX-only scripts; `engines` and `.nvmrc` | review (+ unit) | `test/lint/boundaries.test.js` (hygiene); `test/qa/ci-workflow.test.js` | — | covered-automated |
| AC-64 | Vitest is the only framework; no Playwright, jsdom, happy-dom or browser mode; the `test`, `lint` and `build` scripts are exactly what CI calls; recorded in `state.json` | review (+ unit) | `test/lint/boundaries.test.js` (hygiene); `test/qa/ci-workflow.test.js` | — | covered-automated |
| AC-91 | Definition of done: this plan, CI green on the final commit, the PR checklist ticked | review | — | PR checklist; M-16 step 4 | covered-manual |
| AC-65 | Step advances exactly one tick and stays Paused; gated while resolving; interventions issued during a step apply when it completes | unit + manual | `test/runtime/pause-step.test.js`; `test/runtime/lifecycle.test.js`; `test/ui/controls.test.js` | M-05 | covered-automated |
| AC-66 | **DEFERRED** (NQ6): score and lives editing | — | — | — | not-covered (deferred; not built this run) |
| AC-67 | **DEFERRED** (NQ6): map resize | — | — | — | not-covered (deferred; not built this run) |
| AC-68 | **DEFERRED** (NQ6): match-record and event-log export | — | — | — | not-covered (deferred; not built this run) |
| AC-69 | Console lines streamed as produced; 5 lines × 200 characters per tick; the dropped notice; shown under the agent's category | manual (+ unit) | `test/sandbox/harness-contract.test.js`; `test/runtime/agent-host.fallbacks.test.js`; `test/sandbox/fixtures.test.js` (support) | M-14 step 8 | covered-manual |
| AC-70 | The unsaved-changes `<dialog>` before Load, New or Import | manual (+ unit) | `test/ui/controls.test.js` (support) | M-07 step 9 | covered-manual |
| AC-71 | `keyToCommand` (the P rules, modifiers, form fields, dialogs, IME, the shortcuts switch); grid cursor; "Describe positions". Contrast, focus and screen readers are manual. | unit + manual | `test/ui/keyboard.test.js`; `test/ui/maze-describe.test.js`; `test/ui/players.test.js` | M-14 | covered-automated |
| AC-72 | The actual rate is shown when it is more than 10% below the target | manual (+ unit) | `test/ui/tick-rate.test.js`; `test/runtime/metrics.test.js`; `test/ui/status.test.js` (support) | M-13 | covered-manual |
| AC-73 | 10,000 ticks across back-to-back games in under 5 s | unit | `test/engine/throughput.test.js` | — | covered-automated |
| AC-75 | windows-latest and macos-latest legs. The live run is pending a push (SH-9). | ci | `.github/workflows/ci.yml`; `test/qa/ci-workflow.test.js` | M-16 | covered-automated |
| AC-76 | SECURITY.md uses private vulnerability reporting, says the sandbox is not a security boundary, and publishes no email address | review (+ unit) | `test/qa/repo-docs.test.js` | PR checklist | covered-automated |

**Counts:** 70 `covered-automated`, 18 `covered-manual`, 3 `not-covered`, which is 91 in all.
`covered-manual`: AC-17, 23, 25, 45, 46, 47, 56, 58, 60, 61, 69, 70, 72, 74, 79, 85, 90, 91.
`not-covered`: AC-66, 67, 68 (DEFERRED; excluded from done by AC-91).

### Tests added in Phase 4 (`test/qa/`)

| File | Tests | What it proves |
|---|---|---|
| `test/qa/csp-policy.test.js` | 14 | Both CSP headers exist and equal ADR-004 verbatim. No `'unsafe-eval'`, no wildcard, no bare network scheme. `default-src`, `script-src`, `object-src` and `base-uri` are locked down. `worker-src 'self' blob:`. Dev `connect-src` allows only `'self'` plus `ws://localhost:5173` and `ws://127.0.0.1:5173`. The build has `connect-src 'none'`, no `ws:` and no `'unsafe-inline'`. The ports are fixed with `strictPort`. |
| `test/qa/ci-workflow.test.js` | 11 | CI runs exactly `npm ci`, lint, test, build and check:naming, in order, and those scripts equal the package scripts. It triggers on pull requests and pushes to `main`. It never uses `pull_request_target`, uses `contents: read`, no secrets, `persist-credentials: false`, and SHA-pinned actions. The 3-OS + floor-Node matrix with `fail-fast: false`. |
| `test/qa/naming-check.test.js` | 17 | The real `scripts/check-naming.mjs` in a temp git repo. It passes a clean tree and the exact allowlist. It fails, naming `file:line`, on 6 spellings; on a path-only hit; on untracked files; and on paths that sit next to the allowlist. It checks only the path of a binary file. |
| `test/qa/lint-ban-lists.test.js` | 92 | Every AC-1, AC-77 and AC-88 name triggers `no-restricted-globals` itself, not just `no-undef`. A scratch mutation check confirmed this: with `Intl` dropped from the list, the probe goes silent. All `toLocale*` methods, async and `import.meta` are probed. `no-alert` fires in all 11 source probe paths. |
| `test/qa/restart-resets.test.js` | 1 | Restart clears manual control and its direction, freeze and every metric, keeps the configured lives, and the next ticks are `algorithm`-sourced again (AC-10). |
| `test/qa/repo-docs.test.js` | 6 | LICENSE is the MIT text verbatim; the README quickstart has at most 3 commands after `git clone`; required content is present and every relative link resolves; CONTRIBUTING says MIT with no CLA; SECURITY uses private reporting and publishes no email. |

No product bug was found by these tests. All 141 pass.

## Boundary cases

| Case | Expected | Verified by |
|---|---|---|
| Empty / null | First visit: default map, both agents Random, Ready. An empty student file gives `missing_function`. Food reaching 0 through GM edits does not end the game. An empty or garbage settings field is rejected with the range. `null` maxTicks means unlimited. | `test/runtime/lifecycle.test.js`; `test/runtime/agent-host.fallbacks.test.js`; `test/engine/end-conditions.test.js`; `test/ui/settings-form.test.js`; M-01 |
| Permission denied | Storage unavailable or denied: "Map library unavailable — use Export", while Export and Import still work. File picker cancelled: no change. No isolated context: `sandbox_unavailable`, and code never runs on the UI thread. | `test/ui/local-storage-port.test.js`; `test/ui/library.test.js`; `test/ui/read-file.test.js`; `test/sandbox/worker-executor.test.js`; M-07 step 11; M-02 step 8 |
| Concurrent access | Input during a tick is queued and validated at the boundary. A teleport target taken by apply time is rejected. A reply or intervention from an earlier `gameGen` is dropped. Two tabs: the last save wins and there is no sync (out of scope, not tested). | `test/runtime/queue.test.js`; `test/runtime/interventions-events.test.js`; `test/runtime/agent-host.timeouts.test.js` (#14) |
| Partial failure | One agent crashes and the other is unaffected; recovery, then the crash guard. A stroke with some rejected cells: the valid cells apply and the rest are outlined with one message. A partly invalid import is rejected whole. A failed library save keeps the old value. A throwing listener or render frame is contained. | `test/runtime/agent-host.timeouts.test.js` (#15, #16, crash guard regressions); `test/engine/interventions.test.js`; `test/engine/map-file.test.js`; `test/ui/library.test.js`; `test/runtime/lifecycle.test.js`; `test/ui/frame-loop.test.js` |
| Pre-existing data after migration | None to migrate: this is a new project, maps are `formatVersion` 1, and records are experimental and not persisted. Saved library entries that are unreadable are listed as "Unreadable map" and never deleted. | `test/ui/library.test.js`; `test/engine/map-file.test.js` |
| Timing extremes | T = 1,000 ms: pause resolves at T+25 and the hard limit is 10 s, even while Paused. A host stall is not charged to the student. Stop or Restart during "Pausing…" resolves at once. | `test/runtime/agent-host.timeouts.test.js` (#12, #20, #21, #9 to #11); `test/runtime/pause-step.test.js`. QA probe from the scratchpad, not committed: T=1000 paused at 1025 ms, and Stop or Restart while pausing ended or restarted at once. |
| Hostile input | `__proto__` in an import; a student Proxy or Promise; forged messages; escape text such as `}, expr, function () {` | `test/engine/map-file.test.js`; `test/sandbox/protocol.test.js`; `test/sandbox/compose.test.js`; M-12 |

## Code review fixes (in flight)

From `docs/features/algorithm-battle-arena/04-testing/code-review-findings.md`:

| Finding | Fix | How it is verified |
|---|---|---|
| #1 `ui/dom/main.js:159`: `pagehide` always disposes the session, so a page restored from the back/forward cache is dead | squad-frontend disposes only when `event.persisted` is false | Browser-only: **M-01 step 8** |
| #2 Restart does not refuse `agent_loading` | No change (R-4) | — |
| #3 `ui/dom/panels/maze.js:110`: the toast expiry uses a stale `frameNow` | squad-frontend bases it on the current time | Browser-only: **M-06 step 13** |
| #4 `runtime/agent-host.js:624`: a discarded late reply resets `crashStreak` | squad-backend moves the reset; regression block "crash guard regressions (R-3, AC-24)" in `test/runtime/agent-host.timeouts.test.js` | Automated (landed; green in the 2026-11-29 runs) |

## Manual QA checklist (OW-3)

> **The maintained list now lives in [`docs/qa/`](../../../qa/README.md).** The cases below were carried over to
> [`docs/qa/test-cases.md`](../../../qa/test-cases.md) with area-based IDs (a table maps each M-xx to its new ID), and
> runs are recorded in `docs/qa/runs/`. This section stays as the record of the first release QA (PR #1).

Written so a reviewer can follow it without asking the author anything. **Every step is pending owner QA** in every
browser and at both viewports (AC-91 b).

### How to run the checklist

1. **Setup, once:** run `nvm use` (Node 26), then `npm ci`. Use the commit that will be merged.
2. **Dev server:** `npm start` serves <http://localhost:5173>. Stop it with Ctrl+C when you are done.
3. **Built app:** `npm run build && npm run preview` serves <http://localhost:4173>. **M-09, M-12 and M-13 are run
   again here** (rows M-09P, M-12P and M-13P in the grids). The minified build is the only place a build-induced
   sandbox difference would show. The spike page (M-17) exists only on `npm start`.
4. **Viewport:** set the *inner* viewport to exactly 1280×720 and then 1280×600 with the browser's responsive mode:
   - Chrome and Edge: DevTools, then the device toolbar (Ctrl/Cmd+Shift+M), "Responsive";
   - Firefox: Ctrl/Cmd+Shift+M;
   - Safari: Develop, then Enter Responsive Design Mode.

   Confirm it in the console: `innerWidth + "x" + innerHeight` must print `1280x720` or `1280x600`.
5. **Fixtures:** agent fixtures are the `.js` files in `test/fixtures/agents/`. Their expected reasons are in
   `test/fixtures/agents/README.md`. Load one with the Players panel's **Load .js…** button for the Runner (or the
   Virus). Files you create for negative tests (M-02, M-07) go in a temporary folder **outside** the repository.
6. **Recording results:** write `pass`, `fail (step N: what you saw)` or `n/a` in the [grids](#passfail-grids). For
   a failure, note the browser version, the viewport and the Event Log rows. A failure in a step tagged *gap-only*
   is documented (AC-25), not fixed.

### M-01 — First load and a game with no student code (AC-17, AC-44, AC-9, review finding #1)

1. Open <http://localhost:5173> in a fresh profile or a private window. **Expected:** the static boot notice
   disappears. The maze shows the default 21×21 map, "Pinwheel", with 4 power pellets. Both Players columns show
   "Random (default)". Game Status shows Ready, and a seed between 0 and 4294967295.
2. Map Editing Tools, Validation. **Expected:** no errors and no warnings. Start is enabled.
3. Press **Start** at 1×. **Expected:** the state is Running, the tick counter climbs about 8 per second, and both
   agents move.
4. Watch for 20 s. **Expected:** both Players columns stay "Random (default)". The header reads "Random moves" (not
   "Fallbacks"). No uncaught error appears in the DevTools console.
5. Open Settings (it is read-only while Running), note Maximum ticks (3,000 by default), and close it.
6. Set the speed to 4× and wait for the game to end. **Expected:** Game Status shows Ended with a reason
   (`runner_out_of_lives`, `all_food_collected` or `time_limit`). The Event Log has a `game_end` row with the same
   reason. No winner is declared.
7. Reload the page. **Expected:** a new random seed (it differs from step 1), Ready, and both agents Random.
8. **Back/forward cache (review finding #1):**
   - Start a game. Then, in the same tab, open another site (for example type `about:blank` or any URL) and press
     the browser's Back button.
   - Chrome and Edge also offer DevTools, then Application, then Back/forward cache, then "Test back/forward cache".

   **Expected:** either the page is restored and still works (Pause, Resume and Stop are accepted, and the tick
   counter moves), or it reloads fresh in Ready. **Fail** if the page is restored but every control does nothing
   (the session was disposed).

### M-02 — Loading algorithms (AC-30, AC-20)

1. In Ready, choose **Nearest-food seeker (example)** for the Runner and **Shortest-path chaser (example)** for the
   Virus. **Expected:** each shows "Loading", then "OK", with the example's name. Start is disabled with "Agent
   loading" while a check runs.
2. Switch the Runner to file mode and press **Load .js…**. Pick `examples/runner.js`. **Expected:** "Loading", then
   "OK", showing the file name `runner.js`, its size and the load time in ms. The Event Log shows a Runner `loaded`
   row.
3. Pick the same file again. **Expected:** it is read again: a second `loaded` row appears, and the load time may
   change.
4. Load `examples/virus.js` into the **Runner** slot. **Expected:** a warning that the file name looks like the other
   role. Start stays enabled.
5. Load `test/fixtures/agents/syntax-error.js`. **Expected:** status Error and "Syntax error on line 4 …". In
   Firefox the expected text is "Syntax error (line unknown)" (F-S10, documented).
6. Load `test/fixtures/agents/import-statement.js`, then `export-statement.js`. **Expected:** Error, with the text
   "ES modules are not supported…" (on line 1 for the import).
7. Create a file larger than 256 KB in a temporary folder, for example:
   `node -e "require('fs').writeFileSync(require('os').tmpdir()+'/big.js','function decideMove(){return \"STAY\"}\n//'+'x'.repeat(262200))"`
   Load it. **Expected:** it is rejected at once, with a size message and no "Loading" phase.
8. Press **Load .js…** and cancel the picker. **Expected:** nothing changes.
9. Set both agents back to Random. **Expected:** "Random (default)".

### M-03 — Players table and Game Status (AC-31, AC-46)

1. Load both examples. Start at 1×.
2. **Expected Players rows** (one Runner column and one Virus column):
   - algorithm name and source;
   - status;
   - decisions;
   - average and maximum decision time in ms, to 1 decimal place;
   - total fallbacks, with an expandable per-reason breakdown;
   - invalid moves, timeouts and terminations;
   - GM manual moves;
   - captures, for the Virus only.
3. **Expected Game Status:**
   - the state;
   - the tick out of the maximum;
   - the score;
   - lives;
   - food remaining out of the total;
   - the speed;
   - the seed;
   - power pellets on or off (with the vulnerable ticks remaining while active; see M-10).
4. Watch the tick counter against the Players decision count. **Expected:** both follow the game within about a
   quarter of a second, and the metric text refreshes about 4 times a second with no flicker.
5. Press Tab until **Pause** has focus, then wait 10 s. **Expected:** the focus ring stays on Pause while the metrics
   update. Controls are never rebuilt.
6. Press Restart and confirm. **Expected:** the metrics reset to 0 and the tick restarts.

### M-04 — Layout at the target sizes (AC-45)

1. At **1280×720**, load the default map in Ready. In the console, run
   `document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight`.
   **Expected:** `true`, so there is no page scroll.
2. **Expected panels:**
   - the header: "MazeMind Arena" on the left, and the nav links "Control Center", "Algorithm API docs" and
     "Repository";
   - the left column, top to bottom: Game Status, Players, Map Preview;
   - the maze in the centre;
   - the right column: GM Controls above Map Editing Tools;
   - a full-width Event Log at the bottom, about 150 px high.
3. Click **Algorithm API docs**. **Expected:** a documentation dialog with tabs "Algorithm API" and "Map format".
   Close it with Esc.
4. Hover **Repository**. **Expected:** it points to the `repository` URL in `package.json`, on GitHub.
5. Collapse the Event Log. **Expected:** it shrinks to about 32 px and the maze gets more room. Expand it again.
6. Scroll inside a column with a lot of content (Players, after expanding the fallback breakdown). **Expected:** the
   column scrolls inside itself, its panel headers stay sticky, and the page does not scroll.
7. Repeat steps 1 to 6 at **1280×600**.
8. Resize below the targets (for example 1024×600). **Expected:** the page may scroll, but no panels overlap.
9. Look at the theme: dark with a yellow accent, the system font (DevTools, Computed, `font-family`), and inline SVG
   icons. In the Network panel (filter "Font"), **expected:** no font files.

### M-05 — Lifecycle controls and dialogs (AC-12, AC-49, AC-65, AC-89, AC-23)

1. Start at 1× with the Random agents. Click **Pause**. **Expected:** the toggle shows "Pausing…" at once, and
   within a quarter of a second it shows **Resume** and the state is Paused.
2. While Paused, wait 5 s. **Expected:** the tick does not move.
3. Click **Step** three times. **Expected:** the tick goes up by exactly 1 each time and the state stays Paused.
4. Settings can only be changed in Ready or Ended. If a game is running or paused, **Stop** it first (confirm the
   dialog). Then set Settings to a decision timeout of 1,000 ms, load `test/fixtures/agents/loop-decide.js` as the
   Runner, and start a game: **Start** from Ready, or **Restart** from Ended, where Start is unavailable. Then Pause,
   then Step. **Expected:** while the step resolves (about a second), Step is
   unavailable with the reason "A step is still resolving".
5. Resume. Click **Stop**. **Expected:** a confirmation `<dialog>` opens.
6. With the dialog open, watch Game Status for 5 s. **Expected:** the tick keeps advancing under the dialog (AC-89).
7. Cancel. **Expected:** the game is still Running. Click Stop again and confirm. **Expected:** Ended
   (`stopped_by_gm`) at once, keeping the last completed tick.
8. **Restart** from Ended. **Expected:** no dialog, and a new game starts. Restart while Running: **expected** a
   dialog.
9. Focus or hover each unavailable control. **Expected:** a visible reason, for example:
   - in Ended, Start shows "The game has ended — use Restart";
   - while Running, Step shows "Pause the game first";
   - in Ready, Stop shows "Start a game first";

   and the control has `aria-disabled="true"` (DevTools, Elements). No native `alert`, `confirm` or `prompt`
   appears anywhere in the checklist.
10. Restore the decision timeout to 50 ms.

### M-06 — Map editing (AC-34, AC-35, AC-86, AC-87, AC-40, review finding #3)

1. In Ready, press **New**, enter 7 × 7 and confirm (or discard unsaved changes when asked). **Expected:** a Wall
   border, a Path interior, no spawns and no food. The Validation list shows errors, and Start reads "Fix N map
   errors", where N equals the number of errors listed.
2. Enter 4 × 4 and then 32 × 32 in the New map dialog. **Expected:** both are rejected with the 5–31 range.
3. Choose **Food**. **Expected:** the pointer label reads Edit with Food and Draw, and the selected tool and mode are
   visibly marked. Hover the maze: the cell under the pointer is highlighted.
4. Drag fast diagonally across the interior. **Expected:** a preview while you drag, with no gaps along the line.
   On release, **one** `edit` row appears in the Event Log.
5. Choose **Runner spawn** and click an interior cell, then **Virus spawn** and click another. **Expected:** a single
   click places each, and the Draw, Erase and Fill modes are unavailable ("Placement tools place with a single
   click").
6. Choose **Virus spawn** and click a Wall cell. **Expected:** rejected, with the cell outlined and one message in
   the status area.
7. Choose **Wall** and Draw, and drag across a spawn cell and two other cells. **Expected:** the spawn cell is
   rejected and outlined, the others become Wall, and one message appears.
8. Choose **Path** and **Fill**, then click a Path region. **Expected:** the 4-connected region changes in one edit.
   Use **Erase** on a Food cell: it becomes Path.
9. Press **Undo**. **Expected:** the last stroke or fill is reverted. Undo then reads "Nothing to undo". Make a
   stroke, then press Ctrl+Z (Cmd+Z on macOS) with focus outside a text field. **Expected:** reverted.
10. Press Esc. **Expected:** the pointer label returns to Inspect, and clicks on the maze change nothing.
11. Load the default map again. Start at 0.25×, choose Wall, and draw on an empty cell while Running. **Expected:**
    an outlined *pending* stroke until the next tick, then applied.
12. Pause. Draw Wall on the cell the Runner stands on. **Expected:** it applies at once. The Runner moves to the
    nearest free cell, and a Game `displaced` row is logged. Undo: the cell reverts, and the Runner is **not** moved
    back.
13. **Rejected edit after idle:** start a game and Pause it. Leave the tab in front and untouched for 60 s. Then,
    with the **Wall** tool in **Draw** mode, click the Runner's or the Virus's spawn cell. **Expected:**
    - Map Editing Tools shows the rejection message right under its action buttons, and it stays visible (QA-F1).
    - The maze shows a steady red outline with a cross on that cell for about 3 s, then clears. Nothing blinks.
    - **Fail** if the outline and cross never appear or vanish at once.

    *(Review finding #3, the maze message timer, cannot easily be reached by hand: a rejected edit is reported in
    Map Editing Tools, not in the maze message area. The fix is covered by `test/ui/shell.test.js`.)*
14. Stop the game. **Expected:** editing tools are unavailable in Ended, with a reason.

### M-07 — Library, import and export (AC-41, AC-42, AC-47, AC-70)

1. Map Preview lists the bundled maps first, then saved maps. Select the default map. **Expected:** a thumbnail with
   its name, dimensions and food count, and Load, Duplicate and Delete actions. Delete is unavailable for a bundled
   map.
2. Edit the working map, then press **Save as** with the name "QA one". **Expected:** it appears in the library, and
   the working map's badge reads "Loaded", or "Modified" after another edit.
3. Save as "QA one" again. **Expected:** a "Replace saved map?" dialog. Confirm, and the entry is replaced.
4. Duplicate "QA one". **Expected:** "QA one copy". Duplicate again: "QA one copy 2".
5. Delete "QA one copy 2". **Expected:** a "Delete this map?" dialog, then it is removed.
6. Reload the page. **Expected:** "QA one" and "QA one copy" are still listed.
7. Start a game on "QA one", let the Runner eat some food, draw one live Wall, then **Save as** "QA authored".
   **Expected:** the saved map has the live Wall and the eaten food **restored**.
8. **Export** the working map. **Expected:** a `.json` file downloads. Stop, then **Import** it. **Expected:** it
   loads as an imported map, the state is Ready, and the map is identical.
9. Edit the working map without saving, then press Load (or New, or Import). **Expected:** an unsaved-changes
   `<dialog>` first (AC-70).
10. Create these in a temporary folder outside the repo and import each one:
    - malformed: `node -e "require('fs').writeFileSync(require('os').tmpdir()+'/bad.json','{\"formatVersion\": 1,')"`;
    - oversized: `node -e "require('fs').writeFileSync(require('os').tmpdir()+'/big.json',' '.repeat(1048577))"`;
    - prototype pollution: `node -e "const fs=require('fs');fs.writeFileSync(require('os').tmpdir()+'/proto.json',fs.readFileSync('maps/default.json','utf8').replace('{','{\"__proto__\":{\"polluted\":true},'))"`
      (run from the repo root).

    **Expected:** `bad.json` and `big.json` are rejected whole, with a message, and the working map is unchanged.
    `proto.json` imports. Afterwards, `({}).polluted` in the console is `undefined`.
11. Block site data for `localhost`, then reload:
    - Chrome and Edge: Settings, Privacy, Site settings, "Don't allow sites to save data" (add an exception for
      localhost);
    - Firefox: Settings, Privacy, Cookies and Site Data, Manage Exceptions, Block `http://localhost:5173`;
    - Safari: Settings, Privacy, "Block all cookies".

    **Expected:** Map Preview says "Map library unavailable — use Export". Save says the library is unavailable.
    Export and Import still work, and the game plays. Undo the browser setting afterwards.

### M-08 — Settings and seed (AC-15, AC-16)

1. In Ready, open **Settings**. Enter Initial lives 0. **Expected:** an inline message naming 1 to 9, and nothing
   applies. Repeat with 10, with 2.5 and with an empty field.
2. Enter Seed 0 and apply. **Expected:** accepted, and Game Status shows 0. Then 4294967295: accepted. Then
   4294967296: rejected with the range 0–4,294,967,295.
3. Set Maximum ticks to Unlimited and apply. **Expected:** Game Status shows the tick with no maximum.
4. Start. Open Settings. **Expected:** read-only, with "Settings can be changed in Ready or Ended". Change the speed
   with the Simulation speed control: **expected** it applies from the next tick.
5. Stop. Change Initial lives to 7 and press Restart. **Expected:** the new game has 7 lives and the **same seed**.
6. Note the first 5 Runner moves after Restart (Event Log, or watch the maze), then Restart again. **Expected:** the
   same moves (the same seed, Random agents).

### M-09 — Fixture pass (AC-19, AC-23, AC-24, AC-27, AC-28, AC-29, AC-80, AC-81)

Run on `npm start`, and again on `npm run preview` (row M-09P). For each fixture below, load it as the **Runner**
(the Virus stays Random) and press Start at 1×. **Expected for every fixture:** the game keeps ticking until you Stop
it or it ends, the Virus is unaffected, the DevTools console shows no uncaught error from the app, and the Players
status and the Event Log reason match `test/fixtures/agents/README.md`.

1. **Fallback reasons:** `decide-throws`, `invalid-lowercase`, `invalid-padded`, `invalid-undefined`,
   `invalid-object`, `invalid-string-object`, `invalid-proxy`, `invalid-promise-resolved`, `invalid-promise-rejected`
   and `invalid-async`. **Expected:** the stated reason on every tick, status "Fallback", and consecutive rows grouped
   with a count (for example "fallback: invalid_return ×12"). For `invalid-promise-rejected`: no "Uncaught (in
   promise)" in the console.
2. **Load errors:**
   - `empty` and `no-decide`: `missing_function`, Error;
   - `top-level-throw`: "Top-level code threw: … (line 4)";
   - `loop-top-level`: "Loading" for about 2 s, then "Top-level code ran past the 2,000 ms load budget.", Error.
     The page stays responsive while it loads.
3. **init:**
   - `init-throws`: `init_error`, Error;
   - `loop-init`: tick 0 waits at most about 2 s, then `init_error` for the rest of the game;
   - `init-reason`: the log shows `start` at Start and again at Restart.
4. **Top-level variables:** `call-counter`. **Expected:** the console rows count up; call 3 is a `timeout` and the
   count carries on; call 6 hangs, so after about 1 s there is a `terminated` row, then a `recovered` row, and the
   count starts from 1 again. It is never disabled.
5. **Infinite loop (AC-23, AC-24):** `loop-decide`.
   - **Expected:** a `timeout` on every tick. About every second there is a `terminated` row (streak 1, 2, 3), and
     `recovered` twice. Then "Disabled — timeouts" with `fallback: disabled` once.
   - Throughout, click Pause: "Pausing…" appears immediately (under 100 ms; record a Chrome Performance trace if in
     doubt) and Paused within a quarter of a second. Resume. Stop and confirm: Ended within a quarter of a second.
   - The page never freezes. After Stop, the OS activity monitor shows no browser process stuck near 100% of a core.
6. **Seeded randomness:** `seeded-random`. Note the first 5 logged draws. Stop, then Restart. **Expected:** the same
   numbers and the same moves.
7. **Globals:** `globals-check`. **Expected:** "globals-check: ok" in the Runner log, status OK.
8. **Observation:** `mutate-observation`. **Expected:** status OK, no `exception`.
9. **Slow:** `slow-sometimes`. **Expected:** a `timeout` on every 10th decision, the context kept, status OK between
   them.
10. Load `loop-decide` as the **Virus** as well, with the Runner on `call-counter`. **Expected:** both behave as
    above, independently.

### M-10 — Rendering (AC-14, AC-48, AC-56, cosmetic check)

1. In Ready on the default map. **Expected:** every cell type is distinguishable (Wall, Path, Food, Power Pellet),
   and both spawns are visible and distinguishable with no agent on them.
2. **Originality (AC-56):**
   - **Expected Runner:** a teal rhombus with a heading chevron.
   - **Expected Virus:** a spiked core.
   - **Expected tiles:** walls are bevelled slate blocks, food is amber diamonds, and pellets are faceted hexagons.
   - Confirm nothing resembles an existing commercial maze game's characters, maze or branding.
3. Start, then pause and **Freeze** the Virus. **Expected:** an ice frame and a snowflake badge (a shape change, not
   only colour). Take control of the Runner. **Expected:** steering arrows and a d-pad badge.
4. Stop. Enable Power pellets in Settings, Restart, and steer the Runner (manual control) onto a pellet.
   **Expected:**
   - the Virus breaks up: it turns pale, a zig-zag crack splits its core, and its spikes are snapped off or missing (with loose broken tips on larger cells), plus a crack badge (redesigned for QA-3; before, it was a hollow core with retracted spikes);
   - a countdown ring shrinks steadily;
   - Game Status shows the vulnerable ticks remaining.
5. **Cosmetic check (implementation log F3, owner judgement):** at 1× and at 4×, look at the vulnerable Virus at
   normal zoom.
   - Does it read as "the Virus, now vulnerable", or does it look like a "pink cog"? Record the verdict per browser
     as `reads well` or `pink cog`.
   - A `pink cog` verdict is not a failure. It is a design note for the owner. The change is isolated to
     `drawVirus` in `ui/dom/render/sprites.js`.
6. Over 10 s, watch for flashing. **Expected:** nothing flashes or blinks more than 3 times in any second.
7. At 1×, agent movement is tweened smoothly. Capture, teleport, displacement and Restart **snap**, with no slide.
8. Zoom with Ctrl/Cmd and + or − (125%, 200%). **Expected:** the maze re-lays out, the cells stay crisp (whole
   device pixels), and there is no blur or seam.
9. At **1280×600**, create a New 31×31 map. **Expected:** every cell is visible in the centre panel without
   scrolling.

### M-11 — Teleport, freeze and manual control (AC-50, AC-51, AC-52, AC-84, AC-86)

1. In Ready, **expected:** Teleport is unavailable, with a reason.
2. Start at 0.5×. Click **Teleport** for the Runner. **Expected:** the pointer label reads Teleport target for the
   Runner. Click a Path cell: the Runner jumps at the next tick, and a gm `teleport` row shows from and to.
3. Teleport onto a Wall, then onto the Virus's cell. **Expected:** each is rejected with a message (`wall`,
   `occupied`).
4. Pause, then teleport onto a Food cell. **Expected:** it applies at once. The food is **not** eaten until the
   Runner ends a tick there (Step once to see it eaten).
5. Resume. Click **Freeze** for the Virus. **Expected:** "Freezing…" until the next tick, then the Virus stays put
   and the button reads "Unfreeze". The Virus's decision count stops.
6. Click **Take control** for the Runner. **Expected:** keyboard focus moves to the maze and a steering banner
   appears. The arrow keys, W, A, S, D and Space steer. A held key does not auto-repeat the input.
7. Click **Take control** for the Virus. **Expected:** the Runner is released, and only the Virus is manual.
8. **AZERTY:** switch the OS keyboard layout to French (AZERTY). **Expected:** the keys in the physical W, A, S and
   D positions (labelled Z, Q, S, D) steer, and P still pauses (it matches the printed letter, F-3).
9. Tab away from the maze. **Expected:** the steering keys do nothing.
10. At 0.25×, draw a stroke while Running. **Expected:** a pending outline until the boundary (AC-84).
11. Stop with a queued teleport pending (issue it right before confirming Stop). **Expected:** a System
    `intervention_dropped` row.

### M-12 — Hostile fixtures, network and CSP (AC-25, AC-58, AC-85) — *gap-only*

Run on `npm start`, and again on `npm run preview` (row M-12P).

1. Open DevTools, Network, with "Disable cache" and "Preserve log" ticked. Reload.
2. Select the document request. **Expected** `Content-Security-Policy` response header:
   - on 5173 (dev), exactly
     `default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5173; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
   - on 4173 (preview), exactly
     `default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'none'; style-src 'self'; img-src 'self' data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; manifest-src 'none'`.
3. Load the page, then play one game with both examples. **Expected:** every request goes to the page's own origin
   (localhost), plus `blob:` workers. There are no analytics and no third-party request (AC-58).
4. In Application (Storage), note the `localStorage` keys under `mazemind-arena/v1/map/`.
5. Load each hostile fixture as the Runner, Start at 1×, run about 10 s, then Stop:
   - `hostile-document`, `hostile-indexeddb`, `hostile-localstorage`, `hostile-caches`, `hostile-opfs`;
   - `hostile-network`, `hostile-importscripts`, `hostile-dynamic-import`, `hostile-nested-worker`;
   - `hostile-broadcastchannel`, `hostile-function-this`, `hostile-onmessage`, `hostile-close`,
     `hostile-setinterval`.
6. **Expected for each fixture:**
   - (a) The reason in the README table, with "blocked: …" messages. `hostile-onmessage` stays OK, and
     `hostile-dynamic-import` is `invalid_return`.
   - (b) The Virus is unaffected and the game continues.
   - (c) The `localStorage` keys from step 4 are unchanged.
   - (d) No request to another origin *completed*. Blocked or cancelled entries are fine, and so are CSP messages in
     the console.
   - (e) No "GAP:" message in the Event Log.
7. **Record per browser:** any "GAP:" text or completed foreign request, verbatim. It goes to BE-26 for the "Known
   per-browser gaps" table in `docs/algorithm-api.md`. A gap is **documented, not fixed** (AC-25).

### M-13 — Tick rate and long tasks (AC-79, AC-72, AC-74, AC-83)

Run on `npm start`, and again on `npm run preview` (row M-13P). Keep the tab in the foreground.

1. Settings: Initial lives 9, Maximum ticks Unlimited. Both agents Random. Start at 1×.
2. With a stopwatch, note the tick at t = 0 and at t = 30 s. **Expected:** 216 to 264 ticks (8/s ±10%).
3. Switch to 4×, wait 2 s, and repeat. **Expected:** 864 to 1,056 ticks in 30 s (32/s ±10%). If the game ends before
   30 s, Restart with a new seed and measure again.
4. In both measurements, **expected:** Game Status shows no actual-rate warning (it appears only below 90%).
5. Load `slow-sometimes` as both Runner and Virus and run at 4×. **Expected:** Game Status shows the actual ticks per
   second, below the target (AC-72).
6. **Chrome only (AC-74):** load both examples and start at 4×. Open DevTools, Performance, and record for 60 s.
   **Expected:** no main-thread task longer than 50 ms (no red-cornered "Long task" in the Main track). Optionally
   run this in the console first:
   `new PerformanceObserver((l) => l.getEntries().forEach((e) => console.log('longtask', e.duration))).observe({ type: 'longtask', buffered: true })`
   and expect no output.
7. Edge: repeat step 6 (Chromium has the same tools). Firefox and Safari: record with their profilers if
   available; otherwise mark `n/a`.
8. Record the measured numbers in the grid notes.
9. **Optional, background tab (AC-83 in a real browser):** while Running at 1×, switch to another tab for 30 s, then
   come back. **Expected:** the game slowed down but skipped no tick (the tick advanced, not jumped), the Players
   panel charged no timeouts to Random agents, and any `host_stall` rows are grouped.

### M-14 — Event Log, keyboard and accessibility (AC-54, AC-69, AC-71)

1. Play a game with `decide-throws` as the Runner. **Expected:** the rows are oldest first, each with a tick (or "—"
   for Ready actions) and the local time. Consecutive identical rows are grouped as "×N".
2. Toggle the category filters GM, Game, Runner, Virus and System (each is a pressed or unpressed toggle).
   **Expected:** rows hide and show. Food and pellet collection are hidden by default.
3. Scroll the log up. **Expected:** it stops following and **Jump to latest** appears. Click it: the log returns to
   the newest row and follows again.
4. Restart. **Expected:** a separator line, and the earlier rows are kept.
5. Keyboard only: Tab through the page. **Expected:** every control is reachable and usable, with a visible focus
   ring. The maze is focusable. The arrow keys move a grid cursor while manual control is off, and Enter applies the
   active tool or confirms a Teleport target.
6. **P shortcut:** with focus on a button, press P. **Expected:** Pause, and P again Resumes. P with Ctrl or Cmd held:
   ignored. P inside a Settings field or with a dialog open: ignored. Turn off "Keyboard shortcuts (P)": P is
   ignored.
7. **Screen reader:** use VoiceOver with Safari, and NVDA or Narrator with Chrome, Firefox and Edge on Windows.
   **Expected:**
   - moving the grid cursor announces the cell;
   - **Describe positions** announces both agents;
   - lifecycle changes, captures, game end and agent status changes are announced at most once per second;
   - the log list itself is not read live.
8. **Console caps (AC-69):** load `console-flood`. **Expected:** at most 5 Runner console rows per tick, the first
   cut to 200 characters and marked as cut, then a "dropped 5" notice.
9. **Contrast:** check body text, panel titles, disabled reasons and the status labels. **Expected:** at least 4.5:1.
   Icons, focus rings, cell borders and badges: at least 3:1. Use Chrome or Edge DevTools (colour picker contrast
   ratio) or the Firefox Accessibility Inspector, "Check for issues: Contrast".
10. **Expected:** Frozen, Manual, Vulnerable and Fallback are shown by text, a badge or a shape, never by colour
    alone.

### M-15 — Clean checkout and opening from disk (AC-60, AC-90)

1. On a clean **Linux or Windows** machine with Node 22.13 or later and Git, follow the README quickstart exactly as
   written: `git clone …`, `cd mazemind-arena`, `npm ci`, `npm start`. **Expected:** the app runs at
   <http://localhost:5173>.
2. Run `npm test`, `npm run lint` and `npm run build`. **Expected:** all exit 0.
3. Open `dist/index.html` straight from disk (double-click it, `file://`). **Expected:** the static message telling
   you to use the start command, not a broken app.
4. On `npm start`, **expected:** the same notice is removed once the app boots.

### M-16 — CI red paths on throwaway branches (AC-57, AC-62, AC-75, AC-91 a) — OW-4

The owner does this on GitHub. **Never merge these branches.** Delete them afterwards.

1. **Green head (SH-9):** push `feature/algorithm-battle-arena` and open the PR. **Expected:** the workflow runs 4
   legs (ubuntu, windows and macos on Node 26, plus ubuntu on Node 22.13), all green. The PR template checklist is
   shown.
2. **Red test:** from the feature branch, create `qa/ci-red-test` and add `test/qa/zz-red.test.js` containing
   `import { it, expect } from 'vitest'; it('red on purpose', () => expect(1).toBe(2));`. Push it and open a draft
   PR. **Expected:** the `npm test` step fails on all 4 legs and the check is red. Close the PR and delete the
   branch.
3. **Red naming:** from the feature branch, create `qa/ci-red-naming` and add `docs/naming-probe.md` containing
   the source PRD's original name for the Runner role (see `docs/features/algorithm-battle-arena/00-recon/source-prd.md`;
   do not copy it anywhere else). Push and open a draft PR. **Expected:** the `npm run check:naming` step fails with
   "Naming check failed … docs/naming-probe.md:1" and the check is red. Close the PR and delete the branch.
4. **Done gate (AC-91 a and c):** on the final commit, **expected:** all 4 legs green and every PR-checklist item
   ticked. If OW-2's branch rule is on, a red PR cannot be merged.

### M-17 — R-10: re-run the sandbox spike (feeds BE-26 / R-12)

Dev server only (`npm start`). The spike page is not part of the build. Follow `spike/sandbox/README.md`.

1. Open <http://localhost:5173/spike/sandbox/> in a normal window, in each browser in turn. Keep the tab in front
   until the status line says **Finished**.
2. **Expected header:** spike version **2**, and `harnessSha256` starting **`d3404a8084a5`** (the SB-1 and SB-2
   harness).
3. **Record S1 to S12** for this browser in the M-17 table below. **Expected:**
   - every row PASS, except Firefox S10 = FAIL (F-S10, accepted);
   - Firefox S1 and Safari S1 to S3 may show CHECK: confirm in the DevTools console that the request was refused,
     then record `CHECK→PASS`.
4. **S8, the key row:** **expected** PASS, with the detail "Native crypto through the prototype chain: **not
   reachable**". If S8 fails, or shows `function`, record the browser and the exact text. That browser goes into the
   SB-2 row of "Known per-browser gaps" (BE-26).
5. S6: record any name in `lockdownGaps` (expected: none).
6. Click **Download JSON** and hand the file to the orchestrator for `spike/sandbox/RESULTS.md`.
7. Stop the dev server when you are done.

| Check | Chrome N | Chrome N−1 | Firefox N | Firefox N−1 | Safari N | Safari N−1 | Edge N | Edge N−1 |
|---|---|---|---|---|---|---|---|---|
| Browser version tested | 157.0.0.0 |  | 160.0 |  | 26.5 |  | 158.0.0.0 |  |
| `harnessSha256` (first 12) | d3404a8084a5 |  | d3404a8084a5 |  | d3404a8084a5 |  | d3404a8084a5 |  |
| S1 CSP connect | pass | pending owner QA | CHECK→PASS (carried) | pending owner QA | CHECK→PASS (carried) | pending owner QA | pass | pending owner QA |
| S2 cross-origin `import()` | pass | pending owner QA | pass | pending owner QA | CHECK→PASS (carried) | pending owner QA | pass | pending owner QA |
| S3 cross-origin `importScripts` | pass | pending owner QA | pass | pending owner QA | CHECK→PASS (carried) | pending owner QA | pass | pending owner QA |
| S4 blob worker boots | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |
| S5 no `'unsafe-eval'` | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |
| S6 lockdown completeness | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |
| S7 captured references | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |
| **S8 seeded RNG; native `crypto` not reachable** | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |
| S9 `terminate()` | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |
| S10 syntax error line | pass | pending owner QA | fail (F-S10, accepted) | pending owner QA | pass | pending owner QA | pass | pending owner QA |
| S11 no unhandled rejection | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |
| S12 round trip p95 | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |

**Results, 2026-12-04 (latest versions; owner run, spike v2):** S8 PASS in all four browsers, with native `crypto` through the prototype chain **not reachable**, so SB-2 is confirmed. S6: no lockdown gaps. Firefox S10 FAIL is the accepted F-S10. The CHECK rows (Firefox S1, Safari S1–S3) are the same browser versions and the same pattern as OW-1, where the console confirmed the CSP refusal, so they are carried over as CHECK→PASS. Previous-version (N−1) columns are still pending. JSON: `spike/sandbox/v2/` (added in BE-26).

### Pass/fail grids

Write in each cell `pass`, `fail (step N: …)` or `n/a (reason)`. N is the latest desktop version and N−1 the one
before. Record the exact versions in the first row. Every cell starts as **pending owner QA**. The `P` rows are the
re-runs on `npm run build && npm run preview`.

`(auto)`: run by the headless browser suite (`scripts/qa/`, see `docs/qa/`), and every step passed. `(auto*)`:
every step that can be automated passed, and the steps that need a human eye are still open. They are listed in
the run report [`docs/qa/runs/2026-12-04-pr1-ow3.md`](../../../qa/runs/2026-12-04-pr1-ow3.md).

**Release waiver (owner, 2026-12-05):** PR #1 was merged with the cells below that still read *pending owner QA* not
run. They are carried over: Firefox, Safari and N−1 to issue #4; the human-judgement steps and M-15 on Linux and
Windows to issue #5. The owner signed off M-04 step 9 and M-06 steps 6 and 11 (as QA-LAYOUT-01 step 9 and
QA-MAP-01 steps 6 and 11).

#### Inner viewport 1280×720

| Check | Chrome N | Chrome N−1 | Firefox N | Firefox N−1 | Safari N | Safari N−1 | Edge N | Edge N−1 |
|---|---|---|---|---|---|---|---|---|
| Version tested | 158.0.8127.108 (owner, incognito: M-01 to M-06; automated, headless: M-07 onward) |  |  |  |  |  | 158.0.4370.61 (automated, headless) |  |
| M-01 first load, bfcache | pass (owner) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto) | pending owner QA |
| M-02 loading algorithms | pass (owner) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto; step 1a too quick to observe) | pending owner QA |
| M-03 Players and Game Status | pass (owner) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto) | pending owner QA |
| M-04 layout | pass (owner) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-05 lifecycle and dialogs | pass (owner) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto) | pending owner QA |
| M-06 map editing, toast | pass (owner) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-07 library, import, export | pass (auto; step 11 not driven) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto; step 11 not driven) | pending owner QA |
| M-08 settings and seed | pass (auto) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto) | pending owner QA |
| M-09 fixture pass (dev) | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-09P fixture pass (preview) | pass (auto) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto) | pending owner QA |
| M-10 rendering | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-10 step 5 vulnerable Virus (`reads well` / `pink cog`) | reads well (owner, after the QA-3 redesign) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA (re-check after the QA-3 redesign) | pending owner QA |
| M-11 teleport, freeze, manual | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-12 hostile, network, CSP (dev) | pass (auto) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto) | pending owner QA |
| M-12P hostile, network, CSP (preview) | pass (auto) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto) | pending owner QA |
| M-13 tick rate, long tasks (dev) | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-13P tick rate, long tasks (preview) | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-14 Event Log, keyboard, a11y | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-17 spike re-run (R-10) | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA | pass | pending owner QA |

#### Inner viewport 1280×600

The layout-sensitive checks are M-03, M-04, M-06, M-10 and M-14. The others do not depend on the viewport, so a
short re-confirmation at this size is enough (record `pass` or `fail`).

| Check | Chrome N | Chrome N−1 | Firefox N | Firefox N−1 | Safari N | Safari N−1 | Edge N | Edge N−1 |
|---|---|---|---|---|---|---|---|---|
| Version tested | 158.0.8127.108 (automated, headless) | | | | | | 158.0.4370.61 (automated, headless) | |
| M-01 first load, bfcache | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-02 loading algorithms | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-03 Players and Game Status | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-04 layout | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-05 lifecycle and dialogs | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-06 map editing, toast | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-07 library, import, export | pass (auto; step 11 not driven) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto; step 11 not driven) | pending owner QA |
| M-08 settings and seed | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-09 fixture pass (dev) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-09P fixture pass (preview) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-10 rendering (incl. 31×31 fit) | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-11 teleport, freeze, manual | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |
| M-12 hostile, network, CSP (dev) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-12P hostile, network, CSP (preview) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-13 tick rate, long tasks (dev) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-13P tick rate, long tasks (preview) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA |
| M-14 Event Log, keyboard, a11y | pass (auto*) | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pending owner QA | pass (auto*) | pending owner QA |

#### Not per browser

| Check | Where | Status |
|---|---|---|
| M-15 clean checkout (Linux) | Linux, Node 22.13 or later | pending owner QA |
| M-15 clean checkout (Windows) | Windows, Node 22.13 or later | pending owner QA |
| M-15 clean checkout (macOS, automated) | macOS, Node 26, fresh clone at `ca51c4b` | pass (auto*): `npm ci`, `npm run build`, `npm test` (69 files, 1459 tests), lint 0, and the `file://` notice. `npm start` from the clone was not run (5173 was in use). |
| M-16 step 1 green PR head, 4 legs | GitHub Actions | pass: PR #1, all 4 legs green on `5c4de66`, `7eea1b8` and `4178fef`. On `ca51c4b` the macOS leg was never picked up by a GitHub runner (capacity), so it shows cancelled: re-run it or push again. |
| M-16 step 2 red test branch | GitHub Actions | pass: PR #2 (run 47335668190), 4 legs red at `npm test`, merge blocked, closed |
| M-16 step 3 red naming branch | GitHub Actions | pass: PR #3 (run 47337325669), 4 legs red at `check:naming` only, merge blocked, closed |
| M-16 step 4 done gate (AC-91 a, c) | GitHub PR | pending owner (PR #1 checklists, at merge) |

## Known gaps and flakes

| Not covered | Why | Risk if it breaks |
|---|---|---|
| **Flake: `test/sandbox/fixtures.test.js` › `console-flood`** fails under CPU load with `AssertionError: expected [ 'timeout' ] to deeply equal []` at `test/sandbox/fixtures.test.js:103`. Reproduced in 2 of 2 runs with 8 busy Node processes. It passed in 3 of 3 idle runs. | **Environment, not the feature.** The `vm` executor measures real time, and 10 console lines per decision under heavy load go past the 50 ms timeout. **Fixed (QA-1 a):** the `vm` executor now gives the sandbox a virtual clock (`test/support/vm-executor.js`), so the fixture no longer depends on load. 5 of 5 runs were green under CPU load. | None now. |
| One unidentified test failure in the first full run on 2026-11-29 (2 failed; the second test's name was not captured). It did not reproduce in 7 later runs. | It ran while the backend was editing test files in parallel. | Low. If it recurs, capture the test name with `npx vitest run 2>&1 \| grep FAIL`. |
| ~~CI has never run on GitHub~~ | **Resolved.** CI has run on PR #1 since 2026-12-04. The first run caught a Windows-only path bug (fixed in `5c4de66`). | — |
| Real Worker termination latency and CPU release | No browser automation in CI (Q12). The optional suite in `scripts/qa/` measures it only partly. | An infinite-loop agent keeps burning CPU in one browser. M-09 step 5 and M-17 S9 catch it. |
| Per-browser CSP enforcement in Workers and lockdown completeness | Same | A fixture reaches the network in one browser. Documented as a gap (AC-25). M-12 and M-17. |
| `sandbox_unavailable` in a real browser | It can't be provoked in a supported browser by hand. Covered by `test/sandbox/worker-executor.test.js` and `test/runtime/agent-host.fallbacks.test.js` only. | An adapter regression would show only on an unusual browser. Low. |
| Visual quality, contrast and screen-reader wording | No browser automation | Accessibility regressions. M-10 and M-14 only. |
| Minification effects on the embedded `mulberry32At` and the harness | Tests never execute `dist/` | Student randomness differs in the built app. The `rngCheck` diagnostic shows a `sandbox_diagnostic` row. M-09P and M-12P. |
| The random seed at page load (AC-16) | It is in `ui/dom/main.js`, which is not unit-tested (DOM entry) | The same seed on every load. M-01 step 7. |
| AC-24 "loading the algorithm again re-enables" as its own path | Loading is possible only in Ready or Ended, so it always precedes Start or Restart, and those re-enable (#19). A QA probe confirmed it: reloading the file in Ended, then Restart, gives `algorithm`-sourced ticks again. | None beyond #19. |
| Long-session memory (100k events, the record in unlimited games) | Not cheap in CI | A slow UI after hours. Events are bounded by design. |
| Two tabs sharing the library | Out of scope (no sync; last save wins) | Surprising overwrites. Documented in the PRD edge cases. |

## Open questions

| # | Question | Options | Answer |
|---|---|---|---|
| QA-1 | The `console-flood` flake can turn a CI leg red on a busy runner. What is an acceptable fix? | (a) The backend's in-flight fix makes the fixture's timing independent of load (recommended). (b) Raise the decision timeout for that one test case. (c) Vitest's `retry` for that file, which adds no dependency but can hide real regressions. | (a) Done: the virtual sandbox clock (see Known gaps). |
| QA-2 | After a game in which an agent was "Disabled — timeouts", the Players panel shows "OK" again once the game is Ended. This matches api-contract §E.5 (Ended shows only loading, error, sandbox_unavailable, ok or random), and the Event Log keeps the `fallback: disabled` row. Is that the intended student experience? | (a) Keep it as contracted. (b) Keep the last in-game status visible in Ended (a §E.5 contract change). | |
| QA-3 | The vulnerable Virus may read as a "pink cog" (M-10 step 5). | (a) Keep the sprite. (b) Adjust `drawVirus` in `ui/dom/render/sprites.js` before release (isolated change). (c) Carry it over as a cosmetic follow-up. | (b) Owner 2026-12-05: pink cog, adjust before merge. Redesigned the same day; the owner judged the new look `reads well` (Chrome). Tracked as QA-3 in `docs/qa/test-cases.md`. |
| QA-4 | The README "Status" line names the feature branch, so it goes stale after merge. | (a) Update it at release. (b) Leave it until the next run. | (a) Done: the status line no longer names the branch. |
| QA-5 | For the CI floor leg, `actions/setup-node` gets both `node-version` and `node-version-file`. It uses `node-version` and logs a warning annotation on that leg. Is that acceptable? | (a) Accept the annotation. (b) Set `node-version-file` only on the `.nvmrc` legs (a workflow change by the orchestrator). | (b) Done: one `setup-node` step per input in `.github/workflows/ci.yml`. |
