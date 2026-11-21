# Test strategy — MazeMind Arena: Algorithm Battle Arena (GM Control Center slice)

> Phase 2 · Planning · owner `squad-architect`
> Status: draft · Feature slug: `algorithm-battle-arena`
>
> Input to Phase 4's `test-plan.md`. This document fixes the levels, files, harness and commands. QA writes the full
> manual checklist from §6.

## Summary

- **Recipe (locked):** Vitest in Node + ESLint + Vite build, plus the CI naming check. There is no Playwright, no Vitest browser mode, and no jsdom or happy-dom (AC-64, Q12). The owner explicitly chose Vitest at kickoff (K3, `00-recon/codebase-map.md:26-31`), so it is not being introduced silently. **Nothing else is added.**
- **Exact commands** (to be recorded in `state.json` `stack`): `npm ci` → `npm run lint` → `npm test` → `npm run build` → `npm run check:naming`.
- **Almost every rule is a unit test in Node.** Determinism, rules, the agent host's timing (fake clock), the sandbox core (through Node `vm` running the same composed script), UI decisions (`ui/model`) and the record → replay round trip are all unit tests.
- **Lint is tested too.** `test/lint/boundaries.test.js` runs ESLint's Node API against synthetic snippets at layer paths. Each boundary rule must fail on a violation and pass on clean code, so no rule can be vacuous.
- **What only a real browser can show** goes to the manual QA checklist (§6), run by the owner in Chrome, Firefox, Safari and Edge (AC-91): CSP, real Workers, layout, rendering, focus, screen reader, tick rate, long tasks.
- **The sandbox spike** (ADR-004, checks S1–S12) is a manual pre-development gate on a diagnostic page. It is not part of the recipe.
- **Known gaps:** real-Worker termination timing, per-browser CSP behaviour and visual or accessibility quality are manual only. That is accepted by Q12.

## 1. Verification recipe

- **Source:** `none-found` at recon. The owner added Vitest at kickoff (K3). This feature creates the runner.
- **Commands** (all cross-platform; none uses POSIX-only syntax, AC-63):

  ```bash
  npm ci                    # clean install from package-lock.json
  npm run lint              # eslint . --max-warnings=0
  npm test                  # vitest run
  npm run build             # vite build   (outputs dist/; Vite empties it itself, no rm -rf)
  npm run check:naming      # node scripts/check-naming.mjs
  ```

  Also defined (not part of verification): `npm start` (`vite`, dev server on http://localhost:5173 with the dev CSP), `npm run dev` (same), `npm run preview` (`vite preview`, built app on http://localhost:4173 with the prod CSP), `npm run test:watch` (`vitest`), and `npm run verify` (`npm run lint && npm test && npm run build && npm run check:naming`).

- **`package.json` `scripts`, exactly:**

  ```json
  {
    "start": "vite",
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "eslint . --max-warnings=0",
    "check:naming": "node scripts/check-naming.mjs",
    "verify": "npm run lint && npm test && npm run build && npm run check:naming"
  }
  ```

- **For `state.json` → `stack`:** `languages: ["JavaScript"]`, `frameworks: ["Vite", "Vitest", "ESLint"]`, `package_managers: ["npm"]`, `test_cmd: "npm test"`, `lint_cmd: "npm run lint"`, `build_cmd: "npm run build"`, `run_cmd: "npm start"`, `verify_commands: ["npm ci", "npm run lint", "npm test", "npm run build", "npm run check:naming"]`. `verify_recipe_source` is `test-runner` (Vitest, chosen by the owner at kickoff, K3; recon found `none-found`), as recorded at recon.
- **CI** (`.github/workflows/ci.yml`) runs exactly those five commands on `pull_request` and on `push` to `main`. The matrix is `ubuntu-latest`, `windows-latest` and `macos-latest` on the `.nvmrc` Node (26), plus one `ubuntu-latest` job on Node 22.13 (the `engines` floor), with `fail-fast: false`. Permissions are `contents: read`; there are no secrets; `actions/checkout` uses `persist-credentials: false`; actions are pinned to full commit SHAs with a version comment. Forks run on `pull_request` (never `pull_request_target`).
- **What these checks catch:** rule and determinism regressions, timing-logic regressions (fake clock), sandbox-core regressions (composed script under `vm`), layer-boundary and purity violations, banned dialogs, a broken production build, and any reintroduction of the legacy role name.
- **What they do not catch:** browser-specific Worker, CSP and lockdown behaviour; real timer throttling; layout, contrast, focus and screen-reader output; frame-time budgets; anything that only breaks after minification. All of these are in §6.

### 1.1 `vitest.config.js` (shared; orchestrator)

`test.include: ["test/**/*.test.js"]` · `environment: "node"` · `pool: "forks"` · `testTimeout: 20000` · `hookTimeout: 20000` · `restoreMocks: true` · `unstubGlobals: true` · `globals: false` (tests import from `vitest`). No coverage provider (that would be another dependency). The slow property test sets its own timeout (120 s).

## 2. Test harness (backend owns `test/support/**`)

| Helper | File | Purpose |
|---|---|---|
| Fake time | `test/support/fake-time.js` | `createFakeTime()` → `{clock, scheduler, advance(ms), advanceTo(t), runDue(), jump(ms), runAll(limit)}`. `jump` moves time **without** running timers, which simulates a stalled main thread (AC-83). `defer` queues after the timers that are due. Deterministic order: by due time, then by insertion. |
| Scripted executor | `test/support/fake-executor.js` | `createFakeExecutorFactory(scripts)`. `program.text` names a script such as `fake:reply`, `fake:reply-after:60`, `fake:never`, `fake:crash-after-evaluated`, `fake:forge-duplicate`, `fake:wrong-reqid`, `fake:init-loop`. Every message is passed through `structuredClone` **in both directions** (AC-82). Replies are delivered through the fake scheduler, never re-entrantly. |
| `vm` executor | `test/support/vm-executor.js` | `createVmExecutorFactory({clock, scheduler, cpuTimeoutMs})` and `loadAgentSource(text, globals)` (`api-contract.md` §H.4). It runs the **real** `runtime/sandbox/harness.js` text and `composeAgentScript` output in `vm.createContext`. A CPU timeout cut-off models an infinite loop as "busy until terminated". |
| Configs | `test/support/configs.js` | `STANDARD_TEST_CONFIG`: default map; lives 9; `maxTicks: null`; power off; other values Reference D defaults; `seed: 20261121`. Also `DEFAULT_GAME` (default config, 3,000-tick limit, seed 20261121). |
| Headless game | `test/support/headless-game.mjs` | Plain-node-runnable script (no Vitest imports). It imports `../../engine/index.js`, reads `maps/default.json` with `fs`, plays both agents on the fallback under the default config, and prints `{"hash": "<sha256 of serializeState(final)>", "kat": {...rng known answers...}}`. It also exports `playHeadless(seed)` for the Vitest side. |
| Session driver | inside `test/support/fake-time.js` | `createTestSession({executors, config, map})` wires the real `createSession` to fake time and a chosen executor factory. |

Agent fixtures live in `test/fixtures/agents/*.js` and are listed in `test/fixtures/agents/README.md` (also used for manual QA through the file picker). Lint ignores them. Test-only maps live in `test/fixtures/maps/*.json`, for example `separate-regions.json` for AC-18(b) and `walled-in.json`.

**Fixture set** (one file each): `syntax-error`, `import-statement`, `export-statement`, `empty`, `no-decide`, `top-level-throw`, `decide-throws`, `init-throws`, `loop-top-level`, `loop-init`, `loop-decide`, `slow-sometimes` (overruns on every 10th call), `invalid-lowercase`, `invalid-padded`, `invalid-undefined`, `invalid-object`, `invalid-string-object`, `invalid-proxy`, `invalid-promise-resolved`, `invalid-promise-rejected`, `invalid-async`, `call-counter` (AC-28), `seeded-random` (AC-29), `globals-check` (AC-81), `init-reason` (AC-80), `console-flood` (AC-69), `mutate-observation` (AC-22), and the hostile set for AC-25: `hostile-document`, `hostile-indexeddb`, `hostile-localstorage`, `hostile-caches`, `hostile-opfs`, `hostile-network` (fetch, XHR, WebSocket, EventSource, WebTransport), `hostile-importscripts`, `hostile-dynamic-import`, `hostile-nested-worker`, `hostile-broadcastchannel`, `hostile-function-this`, `hostile-onmessage`, `hostile-close`, `hostile-setinterval`.

## 3. Lint verification (`test/lint/boundaries.test.js`, shared)

It uses `new ESLint({cwd: repoRoot})` and `lintText(code, {filePath})` with **probe paths** inside each layer (the files do not need to exist). Each row asserts the named `ruleId`, plus one clean snippet per layer that must give zero messages.

| Layer path | Violation snippet | Expected rule |
|---|---|---|
| `engine/core/__probe__.js` | `Math.random()` | `no-restricted-properties` (AC-1) |
| same | `Date.now()`; `performance.now()`; `crypto.getRandomValues(a)`; `globalThis.x`; `new Promise(r => r())` | `no-restricted-globals` |
| same | `async function f() {}`; `import.meta.url`; `import("./x.js")` | `no-restricted-syntax` |
| same | `(1).toLocaleString()`; `"a".localeCompare("b")` | `no-restricted-properties` |
| same | `import x from "../../runtime/index.js"`; `"./x"` (no `.js`); `"./x.js?raw"`; `"node:fs"` | `local/import-boundary` |
| same | `document.title` | `no-undef` or `no-restricted-globals` |
| `runtime/__probe__.js` | `setTimeout(f, 1)`; `localStorage.x`; `postMessage(1)`; `Date.now()` | `no-restricted-globals` (AC-77) |
| same | `import x from "../browser/platform/clock.js"`; `import x from "../engine/core/step.js"` | `local/import-boundary` |
| `runtime/sandbox/harness.js` (lintText with that path) | a second top-level statement; a free `self` | `no-restricted-syntax`; `no-undef` |
| `ui/model/__probe__.js` | `document.body`; `window.x`; `requestAnimationFrame(f)`; `new KeyboardEvent("k")` | `no-undef` or `no-restricted-globals` (AC-88) |
| same | `import x from "../../browser/storage/local-storage.js"`; `import x from "../dom/dom.js"` | `local/import-boundary` |
| `ui/dom/__probe__.js` | `alert(1)`; `confirm("x")`; `window.prompt("x")` | `no-alert` (AC-89) |
| same | `import x from "../../runtime/agent-host.js"` | `local/import-boundary` (views use `runtime/index.js` only) |
| `examples/__probe__.js` | `fetch("x")`; `setTimeout(f)` | `no-undef` (student-script globals) |

The same file also has a `describe("repository hygiene")` block that reads repo files: `package.json` `scripts.test/lint/build` equal the exact strings in §1 (AC-64); no script contains `rm -rf`, `rimraf`, or a leading `VAR=value` assignment (AC-63); `engines.node` exists and `.nvmrc` exists (AC-63); `devDependencies` contains `vitest` and contains none of `playwright`, `@playwright/test`, `jsdom`, `happy-dom` or any `@vitest/browser*` (AC-64); `license === "MIT"` and `LICENSE` contains `Copyright (c) 2026 MazeMind Arena contributors` (AC-59).

## 4. Coverage by acceptance criterion

Levels: **unit** = Vitest in Node · **lint** = ESLint (+ its self-test) · **ci** = a CI workflow step · **manual** = §6 checklist, 4 browsers · **review** = PR checklist (`.github/pull_request_template.md`). File paths are under `test/` unless they say otherwise. Status: `covered-automated`, `covered-manual`, `covered-review`, `deferred`.

| AC | How verified | Level | Where | Status |
|---|---|---|---|---|
| AC-1 | Engine ban list and import rules; purity test stubs `Math.random`, `Date`, `performance.now`, `crypto.getRandomValues` to throw, then plays the AC-2 game through engine + runtime **synchronously** and restores in `finally` | lint + unit | `lint/boundaries.test.js`; `engine/purity.test.js` | covered-automated |
| AC-77 | Runtime ban list; full game through `createSession` with fake time and the `vm` executor running both examples until it ends under the default config | lint + unit | `lint/boundaries.test.js`; `runtime/full-game.test.js` | covered-automated |
| AC-2 | In-Vitest headless game (default map, default config, fallback agents) reaches an AC-9 end; `execFileSync(process.execPath, ["test/support/headless-game.mjs"])` prints the same hash | unit | `engine/node-parity.test.js` | covered-automated |
| AC-3 | (a) two runs, the same inputs including interventions at the same boundaries, 1,000 ticks or until end, standard config → identical `serializeState` and events; (b) a different seed gives a different fallback sequence; (c) round trip | unit | `engine/determinism.test.js` | covered-automated |
| AC-78 | Known-answer table (`api-contract.md` §B) for seeds 0 and 4294967295 on all 4 streams; range, not-all-equal and pairwise distinctness over 1,000 values; same values from the child process | unit + review | `engine/rng.test.js`; `engine/node-parity.test.js` | covered-automated |
| AC-4 | Bounds 5–31; coordinate deltas; width and height fixed (no API changes them) | unit | `engine/map.test.js` | covered-automated |
| AC-5 | Wall and edge blocks; `invalid_move` with source; counter only for `algorithm`; `STAY` never invalid; no wrap | unit | `engine/movement.test.js` | covered-automated |
| AC-6 | Evaluating in either order (runner/virus object key order, call order) gives an identical result | unit | `engine/movement.test.js` | covered-automated |
| AC-7 | Same-cell, swap, onto a stationary agent, swap after a teleport, frozen captured; property test: 1,000 seeds × 500 ticks (or until end), standard config, fallback agents, asserting no shared cell after step 1 and step 5 (needs a step-1 hook: `applyIntervention` and `resolveTick` are separate calls) | unit | `engine/capture.test.js`; `engine/capture.property.test.js` | covered-automated |
| AC-8 | Food → Path and points; the Virus never collects; score starts at 0 | unit | `engine/food-power.test.js` | covered-automated |
| AC-9 | Order of end checks; `stopped_by_gm`; erasing the last food does not end the game | unit | `engine/end-conditions.test.js`; `runtime/lifecycle.test.js` | covered-automated |
| AC-10 | Reference C transitions; disallowed → `invalid_state` result (no throw); Restart semantics, including a lives change while Ended applied at Restart | unit | `runtime/lifecycle.test.js` | covered-automated |
| AC-11 | Fake clock, instant agents: gaps = 1000/(8×speed) ±1 ms over 240 ticks at each speed; a mid-game change applies from the next tick; mixed-speed vs headless gives identical state and events | unit | `runtime/scheduler.test.js` | covered-automated |
| AC-79 | Measured ±10% over 30 s at 1× and 4× | manual | M-13 | covered-manual |
| AC-12 | `pausePending` set synchronously; no new tick starts; Paused within `T + 25`; queued interventions apply on Paused; resume with no skipped or repeated tick | unit + manual | `runtime/pause-step.test.js`; M-05 | covered-automated + manual |
| AC-13 | Slow decisions delay ticks and never skip them; never reuse the previous decision | unit | `runtime/no-dropped-ticks.test.js` | covered-automated |
| AC-14 | Power off = Food; pellet start and reset; vulnerable capture (only the Virus respawns, displaced onto the occupied spawn, `power_end`, re-vulnerable when a pellet is collected the same tick) | unit + manual | `engine/food-power.test.js`; M-10 | covered-automated + manual |
| AC-15 | `validateSettings` ranges and messages; editable only in Ready and Ended; speed always | unit + manual | `engine/config.test.js`; `runtime/lifecycle.test.js`; `ui/settings-form.test.js`; M-08 | covered-automated + manual |
| AC-16 | uint32 bounds, including 0 and 4294967295; seed kept across Restart | unit + manual | `engine/config.test.js`; `runtime/lifecycle.test.js`; M-08 | covered-automated + manual |
| AC-17 | Random vs Random until an end | manual (+ AC-2) | M-01 | covered-manual |
| AC-18 | (a) `virus.fallback` raw values for ticks 0–999 identical whether the Runner throws on every tick or never; (b) on `separate-regions.json` with a 1,000-tick limit, identical Virus actions | unit | `engine/fallback.test.js` | covered-automated |
| AC-19 | Each Reference E reason via the fake executor; every invalid-return kind; onset vs per-occurrence firing; message cut to 500 | unit + manual | `runtime/agent-host.fallbacks.test.js`; `sandbox/fixtures.test.js`; M-09 | covered-automated + manual |
| AC-20 | Classic script; `decideMove` forms (declaration, const, let, var); ES-module hint | unit | `sandbox/harness-contract.test.js` | covered-automated |
| AC-80 | `init` once per context; `reason` start or recovered; budget shared with top level; `init_error` | unit + manual | `sandbox/harness-contract.test.js`; `runtime/agent-host.timeouts.test.js`; M-09 | covered-automated + manual |
| AC-81 | `globals-check` fixture under `vm` (removed timers absent, seeded APIs present, `Arena` undefined and configurable) | unit + manual | `sandbox/harness-contract.test.js`; M-09 | covered-automated + manual |
| AC-82 | Both executors use `composeAgentScript` + `harness.js` text; `structuredClone` both ways; `mulberry32At.toString()` evaluated in a fresh `vm` context equals the engine's values | unit + review | `sandbox/compose.test.js` | covered-automated + review |
| AC-21 | Built observation keys, order and types vs the schema; JSON round-trip deep-equal; no legacy-name field | unit | `engine/observation.test.js` | covered-automated |
| AC-22 | `mutate-observation` fixture under `vm` has no effect on engine state or on the other agent, this tick or the next | unit | `sandbox/observation-isolation.test.js` | covered-automated |
| AC-23 | Infinite-loop Runner at 1×: page responsive; "Pausing…" ≤ 100 ms; Paused ≤ 250 ms; Stop ≤ 250 ms; `sandbox_unavailable` path | manual | M-09, M-11 | covered-manual |
| AC-24 | Scenario table §5 with fake clock + fake executor | unit + manual | `runtime/agent-host.timeouts.test.js`; M-09 | covered-automated + manual |
| AC-83 | Scenarios 9–11 in §5 (`jump` without running timers) | unit | `runtime/agent-host.timeouts.test.js` | covered-automated |
| AC-25 | Lockdown deletion verified under `vm` (stub capabilities present before, absent after); per-browser behaviour by hostile fixtures | manual + review (+ unit) | `sandbox/fixtures.test.js`; M-12 | covered-manual |
| AC-85 | Headers present on `npm start` and `npm run preview`; network fixtures send nothing; no `'unsafe-eval'`, no wildcard | manual + review | M-12; review of `vite.config.js` | covered-manual |
| AC-26 | Forged, duplicate, wrong-`reqId`, wrong-gen, malformed messages; ≤ 1 `protocol_error` per tick; String object, Proxy, Promise → `invalid_return`, with no unhandled rejection | unit | `sandbox/protocol.test.js`; `runtime/agent-host.fallbacks.test.js` | covered-automated |
| AC-27 | Every fixture in §2 under the `vm` executor, through a full session: the game reaches its end, with no uncaught error | unit + manual | `sandbox/fixtures.test.js`; M-09 | covered-automated + manual |
| AC-28 | `call-counter` persists across ticks, including a timed-out tick; resets on Restart and on recovery | unit + manual | `sandbox/top-level-vars.test.js`; M-09 | covered-automated + manual |
| AC-29 | Key derivation (game seed, role, context index); `seeded-random` gives the same moves after Restart | unit + manual | `sandbox/seeded-random.test.js`; M-09 | covered-automated + manual |
| AC-30 | Size rejection; load check runs top-level only; `missing_function`, `load_error` (syntax, throw, budget); Loading gates Start; role-name warning | unit + manual | `runtime/load-check.test.js`; `ui/players.test.js`; `ui/controls.test.js`; M-02 | covered-automated + manual |
| AC-31 | Metric aggregation (`algorithm` only; manual counted separately; reset on Restart); avg and max formatting to 1 dp | unit + manual | `runtime/metrics.test.js`; `ui/players.test.js`; M-03 | covered-automated + manual |
| AC-32 | `API_VERSION` equals `**API version:** x.y.z` in `docs/algorithm-api.md`; the doc has the required sections | unit + review | `engine/api-docs.test.js` | covered-automated + review |
| AC-33 | Each example through the `vm` executor vs fallback, standard config, 500 ticks or until end: zero fallbacks, zero invalid moves; examples lint as student scripts | unit + lint | `examples/examples.test.js` | covered-automated |
| AC-34 | `newMap` bounds; wall border, path interior, no spawns, fails validation | unit + manual | `engine/map.test.js`; `runtime/lifecycle.test.js`; M-06 | covered-automated + manual |
| AC-35 | Stroke interpolation (Bresenham, no gaps); tools and modes; a stroke or fill is one intervention; fill computed at apply time; rejection outline data | unit + manual | `ui/stroke.test.js`; `runtime/queue.test.js`; M-06 | covered-automated + manual |
| AC-86 | Mode machine (Inspect, Edit, Teleport target; Esc; teleport only while Running or Paused) | unit + manual | `ui/pointer-mode.test.js`; M-06 | covered-automated + manual |
| AC-87 | One-step undo; inverse recorded; queued vs immediate; Wall-onto-spawn rejected on restore; agent not moved back; cleared by Start, Restart, Load, New | unit + manual | `runtime/queue.test.js`; `ui/controls.test.js`; M-06 | covered-automated + manual |
| AC-36 | Wall onto a spawn rejected per cell, others apply; spawn onto a Wall or the other spawn rejected | unit | `engine/interventions.test.js` | covered-automated |
| AC-37 | Queued while Running and validated at apply; immediate while Paused; the next observation reflects it | unit | `runtime/queue.test.js` | covered-automated |
| AC-38 | Nearest-free tie-break; Runner first; avoids the other agent; `no_free_cell`; same rule on respawn | unit | `engine/interventions.test.js`; `engine/capture.test.js` | covered-automated |
| AC-39 | A spawn move does not move the agent; it is used at the next respawn | unit | `engine/interventions.test.js` | covered-automated |
| AC-40 | Each error and warning rule; Start gated with a count; Save allowed | unit + manual | `engine/validate.test.js`; `ui/controls.test.js`; `ui/validation-messages.test.js`; M-06 | covered-automated + manual |
| AC-41 | Library rules (name length, overwrite confirm-needed, duplicate naming, bundled read-only, atomic failure keeps the old value); authored map after Start; badge | unit + manual | `ui/library.test.js`; `runtime/authored-map.test.js`; M-07 | covered-automated + manual |
| AC-42 | Each §C rejection code; `__proto__` pollution test (`Object.prototype` unchanged); gameplay-invalid import loads with errors; export is the authored map | unit + manual | `engine/map-file.test.js`; `runtime/authored-map.test.js`; M-07 | covered-automated + manual |
| AC-43 | `formatVersion` 1 in serializer output; bundled maps pass validation | unit + review | `engine/map-file.test.js`; `engine/validate.test.js` | covered-automated + review |
| AC-44 | `maps/default.json` about 21×21, about 4 pellets, valid with no warnings; originality | unit + review | `engine/validate.test.js` | covered-automated + review |
| AC-45 | Layout at 1280×720 and 1280×600; panels; header links | manual | M-04 | covered-manual |
| AC-46 | Status content and ≤ 250 ms update | manual (+ unit for text) | `ui/status.test.js`; M-03 | covered-manual |
| AC-47 | Library list, thumbnail, actions; "unavailable" message | manual | M-07 | covered-manual |
| AC-48 | Snapshot jump flags (capture, respawn, teleport, displacement, restart, distance > 1 between frames); tween duration = min(100, tick interval); whole-pixel cell size for 31×31 at both viewports and DPR 1, 1.25, 2 | unit + manual | `ui/render-snapshot.test.js`; `ui/layout.test.js`; M-10 | covered-automated + manual |
| AC-74 | No main-thread task > 50 ms over 60 s at 4× with both examples (Chrome performance recording) | manual | M-13 | covered-manual |
| AC-49 | Enabled-state and reason per control per state (Reference C), including "Pausing…" | unit + manual | `ui/controls.test.js`; M-05 | covered-automated + manual |
| AC-89 | `no-alert` over all source directories; the game keeps ticking under a `<dialog>` | lint + manual | `lint/boundaries.test.js`; M-05 | covered-automated + manual |
| AC-50 | Teleport validated at apply (off-grid, Wall, occupied); no food collected; from/to logged | unit + manual | `engine/interventions.test.js`; `runtime/interventions-events.test.js`; M-11 | covered-automated + manual |
| AC-51 | Frozen: STAY with source `frozen`, algorithm not called, can capture and be captured, streak unchanged, pending label | unit + manual | `runtime/interventions-events.test.js`; `ui/pending.test.js`; M-11 | covered-automated + manual |
| AC-52 | One manual agent at a time; direction repeats, starts STAY; last key wins; freeze has priority; `keyToCommand` (`event.code`, repeat ignored, focus-only) | unit + manual | `runtime/interventions-events.test.js`; `ui/keyboard.test.js`; M-11 | covered-automated + manual |
| AC-53 | Each intervention type once gives exactly one matching gm event; one queued item dropped by Stop gives exactly one `intervention_dropped` | unit | `runtime/interventions-events.test.js` | covered-automated |
| AC-84 | Queue order, validate at apply, apply on Pause, drop on Stop, Restart and end, `gameGen` stale drop, pending state | unit + manual | `runtime/queue.test.js`; `ui/pending.test.js`; M-11 | covered-automated + manual |
| AC-54 | Ring buffer bound and dropped notice; grouping with exact counts; filters with food hidden by default; separator on Restart; announcer ≤ 1/s | unit + manual | `ui/event-store.test.js`; `ui/announcer.test.js`; M-14 | covered-automated + manual |
| AC-55 | Record a game with fallbacks, a displacing wall stroke, a teleport, a rejected teleport, freeze, manual moves, undo and Stop; `replayRecord` gives byte-identical state, identical events and identical outcomes; `initialMap` deep-frozen | unit | `runtime/record-replay.test.js` | covered-automated |
| AC-88 | `ui/model` lint rules; each listed concern has tests | lint + unit | `lint/boundaries.test.js`; `ui/*.test.js` | covered-automated |
| AC-90 | Built `index.html` opened from disk shows the start-command message | manual | M-15 | covered-manual |
| AC-56 | Original art; `CREDITS.md`; PR checklist item | review | PR template | covered-review |
| AC-57 | `npm run check:naming` in CI (paths + contents, allowlist) | ci | `.github/workflows/ci.yml`; M-16 (a throwaway branch turns red) | covered-automated |
| AC-58 | Network panel: only same-origin requests | manual | M-12 | covered-manual |
| AC-59 | MIT text and copyright line; `license` field; README and CONTRIBUTING statements | review (+ unit) | `lint/boundaries.test.js` (hygiene); PR template | covered-review |
| AC-60 | README content; the ≤ 3-command quickstart on Linux or Windows | manual + review | M-15 | covered-manual |
| AC-61 | CONTRIBUTING content | review | PR template | covered-review |
| AC-62 | The workflow runs the 5 commands on PRs and `main`; read-only token; a failing-test branch shows red | ci | `.github/workflows/ci.yml`; M-16 | covered-automated |
| AC-63 | No POSIX-only scripts; `engines` + `.nvmrc` | review (+ unit) | `lint/boundaries.test.js` (hygiene); AC-75 job | covered-review |
| AC-64 | Vitest only; `test`, `lint`, `build` scripts equal what CI runs; recorded in `state.json` | review (+ unit) | `lint/boundaries.test.js` (hygiene) | covered-review |
| AC-91 | Definition of done | review | Phase 4 checklist | covered-review |
| AC-65 | Step advances exactly one tick, stays Paused, gated while resolving | unit + manual | `runtime/pause-step.test.js`; M-05 | covered-automated + manual |
| AC-66, AC-67, AC-68 | DEFERRED | — | — | deferred |
| AC-69 | Streaming and caps (5 lines/tick, 200 chars, dropped count) under `vm`; visible in the log | manual (+ unit) | `sandbox/harness-contract.test.js`; M-14 | covered-manual |
| AC-70 | "Needs confirmation" decision from `dirty` | manual (+ unit) | `ui/controls.test.js`; M-07 | covered-manual |
| AC-71 | `keyToCommand` (P toggle; modifiers, form fields, dialogs, IME ignored; shortcuts switch); keyboard reach, contrast, focus, live regions | unit + manual | `ui/keyboard.test.js`; M-14 | covered-automated + manual |
| AC-72 | Actual rate computation and the "> 10% below target" threshold | manual (+ unit) | `ui/tick-rate.test.js`; M-13 | covered-manual |
| AC-73 | 10,000 ticks across back-to-back games, standard config, fallback agents, < 5 s | unit | `engine/throughput.test.js` | covered-automated |
| AC-75 | The windows and macos matrix legs | ci | `.github/workflows/ci.yml` | covered-automated |
| AC-76 | SECURITY.md content (private vulnerability reporting; practice-only sandbox) | review | PR template; OQ-P3 | covered-review |

Every Must and Should AC appears above. The 3 DEFERRED ACs are excluded (AC-91).

## 5. Agent-host timing scenarios (AC-24, AC-83, AC-12, AC-80): `runtime/agent-host.timeouts.test.js`

`T` = 50 ms unless stated. Times are relative to the request being sent. "Arrives" means the fake executor delivers the reply through the scheduler at that time.

| # | Setup | Expected |
|---|---|---|
| 1 | Reply `elapsedMs` 10, arrives at 11 | `algorithm`; streak 0 |
| 2 | `elapsedMs` 51, arrives at 52 | `timeout`; context kept; next tick sends a new request |
| 3 | `elapsedMs` 49, arrives at 80; deadline timer on time (75) | `timeout`; the reply at 80 is discarded silently |
| 4 | No reply | Tick resolves at 75 as `timeout`; the next tick is `timeout` at once with no message sent (busy) |
| 5 | Still no reply at 1,000 | `terminated` (streak 1); the next boundary boots a new context with `reason: "recovered"`, `contextIndex: 1`; ticks are `timeout` while it boots; `recovered` event once booted |
| 6 | Three consecutive terminations | `disabled` from then on; `fallback{disabled}` once; status `disabled` |
| 7 | Termination, valid answer, termination, termination | Not disabled (streak reset by the answer) |
| 8 | Termination, 5 frozen ticks, termination, 3 manual ticks, termination | Disabled (frozen and manual ticks leave the streak unchanged) |
| 9 | Clock `jump(40)` past the deadline before the deadline timer runs; reply waiting with `elapsedMs` 30 | `host_stall {lateMs ≈ 40}`; reply accepted as `algorithm` |
| 10 | As 9, but `elapsedMs` 60 | `host_stall`; `timeout` |
| 11 | Reply (`elapsedMs` 30) processed after the clock passes the deadline but before the deadline callback runs | Accepted |
| 12 | Hard limit reached while Paused | Terminated while Paused; recovery boots at the next boundary (Resume or Step) |
| 13 | A late reply arrives after a judged `timeout` | Discarded; the streak is **not** reset |
| 14 | Restart while a request is pending | `gameGen++`; contexts terminated; no callbacks from the old executor; the new game boots fresh with `contextIndex: 0` |
| 15 | `create()` returns null during recovery | `crashed` for the rest of the game; status `error`; event once more |
| 16 | `onError` after `evaluated`, 3 times in a row with no answered request | `crashed` each tick, then final (guard) |
| 17 | `init` runs past 2,000 ms at Start | `init_error` for the game; tick 0 waits at most 2,000 ms |
| 18 | Top-level loop in the game context (the check had passed) | `load_error` for the game |
| 19 | Disabled agent, then Restart | Re-enabled; streak 0 |
| 20 | `pause()` while both requests are outstanding at 10 ms | `pausePending` at once; Paused at 75 ms (judged `timeout`); queued interventions applied at once |
| 21 | `T` = 1,000 | Hard limit = max(1,000, 10,000) = 10,000 ms |

## 6. Manual QA checklist (skeleton for Phase 4)

Run in the latest 2 desktop versions of Chrome, Firefox, Safari and Edge, at an inner viewport of 1280×720 (and 1280×600 where noted). Unless a step says otherwise, use `npm start`. **M-12, M-13 and the fixture pass in M-09 are run on `npm run build && npm run preview` as well,** because the minified build is the only place a build-induced sandbox difference would show. Each step is marked *pending owner QA* per browser (AC-91).

| ID | ACs | Check |
|---|---|---|
| M-01 | 17, 44 | First load: default map, both "Random (default)", Ready, seed shown; Start plays to an end |
| M-02 | 30, 20 | Load `examples/runner.js` and a fixture; Loading → OK with name, size and time; syntax-error and `import` fixtures show messages and the hint; `virus.js` in the Runner slot warns; picking the same file again re-reads it |
| M-03 | 31, 46 | Players table rows and Game Status content; values update within 250 ms; focus stays on a button while metrics update |
| M-04 | 45 | No page scroll at 1280×720 and 1280×600; panel placement; header links (docs dialog, repository); dark + yellow theme, system font |
| M-05 | 12, 49, 65, 89 | "Pausing…" within 100 ms; Paused within 250 ms; Step; Stop and Restart confirmations in `<dialog>` while the game keeps ticking; aria-disabled reasons |
| M-06 | 34, 35, 86, 87, 40 | New map; tools and modes; drag preview with no gaps on a fast drag; fill; rejection outline + status message; mode label and Esc; Undo (button and Ctrl/Cmd+Z); validation list and the Start reason |
| M-07 | 41, 42, 47, 70 | Save, Save as with overwrite confirmation, Duplicate, Delete; bundled read-only; reload keeps the library; Export, then Import round trip; malformed, oversized and `__proto__` files rejected; unsaved-changes dialog; private-mode "library unavailable" |
| M-08 | 15, 16 | Settings dialog: out-of-range messages; editable only in Ready and Ended; seed 0 and 4294967295 accepted; seed kept across Restart |
| M-09 | 19, 23, 24, 27, 28, 29, 80, 81 | Fixture pass (README in `test/fixtures/agents/`): each fixture keeps the game running, with the expected reason and status; infinite loop → timeouts → terminated → recovered → "Disabled — timeouts" after 3, page responsive; call-counter and seeded-random behave as documented; globals-check passes |
| M-10 | 14, 48 | Sprites original and distinct; spawns visible; frozen, manual and vulnerable badges + shape change + countdown ring; nothing flashes; tween and snap; DPR change (zoom) keeps whole-pixel cells |
| M-11 | 50, 51, 52, 84, 23 | Teleport mode; freeze with "Freezing…" pending; manual control moves focus, shows the banner, WASD/arrows/Space on AZERTY; pending stroke outline while Running |
| M-12 | 25, 58, 85 | Hostile fixtures in every browser; network panel shows only same-origin requests (blocked ones are fine); `Content-Security-Policy` header present on dev and preview responses; record per-browser gaps in `docs/algorithm-api.md` |
| M-13 | 79, 72, 74 | Tick rate over 30 s at 1× and 4× within ±10%; actual-rate display when slowed; Chrome performance recording at 4× has no task > 50 ms |
| M-14 | 54, 69, 71 | Event Log rows, grouping, filters, "Jump to latest", separator on Restart, collapse; console output with caps; keyboard-only operation; focus rings; P shortcut rules; "Describe positions"; screen reader announces at most 1 per second; contrast 4.5:1 and 3:1 |
| M-15 | 60, 90 | On a clean Linux or Windows checkout: README quickstart (≤ 3 commands) runs; opening `dist/index.html` from disk shows the start-command message |
| M-16 | 57, 62 | A throwaway branch with a failing test turns CI red; a throwaway branch adding the legacy role name to a file turns the naming check red |

## 7. Sandbox spike checks (pre-development; ADR-004)

The spike page `spike/sandbox/index.html` runs S1–S12 automatically and shows a PASS/FAIL table plus a JSON blob to paste into `spike/sandbox/RESULTS.md`. The definitions and the fallback for each check are in ADR-004. It is run once per browser before `browser/sandbox/**` work starts (OQ-P2). It is not part of `npm test`.

## 8. Gaps

| Not covered | Why | Risk if it breaks |
|---|---|---|
| Real Worker termination latency and CPU release | No browser automation (Q12) | An infinite-loop agent keeps burning CPU after `terminate()` in one browser (spike S4 and M-09 catch it) |
| Per-browser CSP inheritance and lockdown completeness | Same | A student fixture reaches the network in one browser; documented as a gap (AC-25) |
| Visual quality, contrast, screen-reader wording | Same | Accessibility regressions; manual M-14 only |
| Minification side effects on the embedded `mulberry32At` | Build output is not executed by tests | Student randomness differs from the engine stream in the built app; the `rngCheck` diagnostic plus M-09 on preview |
| Long-session memory (event store at 100k, record in unlimited games) | Not cheap to test in CI | Slow UI after hours; bounded by design for events, accepted for the record (R8) |

## 9. Open questions

| # | Question | Options | Answer |
|---|---|---|---|
| — | None specific to testing. OQ-P1 (Node floor) changes the CI matrix only; OQ-P2 (spike runner) changes when §7 runs. | — | — |
