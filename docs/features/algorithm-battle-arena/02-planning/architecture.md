# Architecture — MazeMind Arena: Algorithm Battle Arena (GM Control Center slice)

> Phase 2 · Planning · owner `squad-architect`
> Status: draft · Feature slug: `algorithm-battle-arena`
>
> Binding inputs: `01-grooming/prd.md` (revision 2, approved; AC-1 to AC-91), `01-grooming/open-questions.md`,
> `01-grooming/review-findings.md`, `00-recon/codebase-map.md`. Companion documents in this folder:
> `api-contract.md` (binding interfaces and formats), `data-model.md`, `test-strategy.md`, `adr/001`–`adr/008`.

## Summary

- **Greenfield, so this feature sets the conventions.** There is no code to stay compatible with (`00-recon/codebase-map.md:7-13`). Every layout, tooling and style choice below becomes the convention later runs inherit, which is why each consequential one has an ADR.
- **One language, no build step for logic:** plain ESM JavaScript with JSDoc types in every layer (ADR-001). The engine runs in a plain `node` process as committed (AC-2), and so do the runtime and the UI model under Vitest.
- **Four lint-enforced layers, five directories:** `engine/` (pure, synchronous), `runtime/` (tick loop, agent host, record, metrics; injected `clock`, `scheduler`, `executorFactory`), `browser/` (platform adapters: Worker executor, clock, scheduler, storage, files), `ui/model/` (UI decisions, no DOM), and `ui/dom/` (views and the canvas renderer). `ui/dom/` is the DOM half of the PRD's browser layer, split out so ownership is clean (ADR-005).
- **The runtime is callback-driven, with no Promises in the tick path** (ADR-008). Every timing rule (AC-11, AC-12, AC-24, AC-83) is then testable synchronously with a fake clock. The AC-1 purity test can also stub `Date` and `performance` safely, because nothing else runs while the game plays.
- **Sandbox:** one classic Worker per agent context, created from a Blob that joins a shared harness, the shared PRNG function and the student script (AC-85). The harness captures `postMessage` and `performance.now`, deletes capabilities from the global and its prototypes, seeds `Math.random` and `crypto`, and runs the student code. The same composed text runs in Node through `vm.createContext`, so AC-20/28/29/80/81 are unit tests (AC-82). ADR-004 is **PROPOSED** until a 1-day cross-browser spike passes. The spike is development task 1.
- **The UI is vanilla JS on Vite, with a Canvas 2D maze** (ADR-002). The PRD's UI rules (update text and attributes only, never rebuild controls, coalesce to one paint per frame) are what direct DOM binding does naturally. No runtime dependency ships.
- **Determinism by construction:** a counter-indexed mulberry32 PRNG with fmix32 key derivation, using integer operations only (ADR-006). Fallback values depend only on (seed, stream, tick). Engine state has one canonical serializer. The match record stores inputs only and re-simulates in Node (AC-55).
- **Tooling:** npm with a committed lockfile; Node ≥ 22.13, developed on Node 26 LTS (`.nvmrc` = `26`); Vite 8, Vitest 5, and ESLint 10 with core rules plus one local import-boundary rule. No other dependencies (ADR-003, ADR-005).
- **Verify commands:** `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npm run check:naming`. CI runs exactly these on ubuntu, windows and macos (AC-62, AC-75). See `test-strategy.md`.
- **Sequential delivery:** the orchestrator writes 24 shared files, then backend (starting with the spike), then frontend. `parallel_safe: false`.

## Decisions

| Decision | Chosen | Rejected | Why | Reversible? |
|---|---|---|---|---|
| Language (ADR-001) | Plain ESM JS + JSDoc in all layers; no type-check gate this run | TypeScript for non-engine layers; `tsc --checkJs` in CI | AC-2 forces a build-free engine. One language for everything means no dual toolchain, and the 3-command quickstart stays trivial for contributors. | Yes: a `checkJs` step can be added later without touching code |
| UI stack (ADR-002) | Vanilla JS on Vite; Canvas 2D maze; inline SVG icons; a tiny DOM helper | Preact + signals; DOM-grid or SVG maze | The UI rules are "patch text and attributes, keep focus, one paint per frame". Direct binding does exactly that. The maze needs tweening and a 31×31 redraw. | Medium: views would need rewriting, but `ui/model` survives intact |
| Package manager / Node (ADR-003) | npm + `package-lock.json`; `engines.node >=22.13.0`; `.nvmrc` `26`; `.npmrc` `engine-strict=true` | pnpm; Node 20.19 floor with Vitest 4.1 | npm ships with Node, so newcomers need nothing more. Owner chose latest LTS for development with a 22.13 floor (OQ-P1, 2026-11-22). | Yes |
| Sandbox (ADR-004, PROPOSED) | Blob classic Worker per context; harness + PRNG + student joined into one script; denylist deletion on global and prototypes; CSP via dev/preview headers | `new Function` in a worker (needs `'unsafe-eval'`); iframe + worker; module workers | AC-85 requires no `'unsafe-eval'`. A module worker breaks classic-script semantics. A heavier sandbox is out of scope. | Medium: hidden behind `executorFactory`, so a fallback mechanism swaps one adapter |
| Shared harness core (AC-82) | `composeAgentScript(harnessSource, rngSource, studentText)` (pure) + `harness.js` (one self-contained function), run identically by the Worker and the `vm` executor | Literal `loadAgentSource(text, globals)` using `new Function` | The literal form needs `'unsafe-eval'`, which AC-85 forbids. The Node helper keeps the `loadAgentSource(text, globals)` name for tests. **(confirmed by the owner at the Planning gate, 2026-11-22) Gate to confirm this reading of AC-82.** | Yes |
| Lint and purity (ADR-005) | ESLint 10 flat config: core rules plus a local `import-boundary` rule; ES-only globals per layer; a Vitest self-test of the config | `eslint-plugin-import-x` / `eslint-plugin-boundaries`; hand-written regex rules | Core rules cannot resolve paths. Plugins add dependencies and ESLint 10 compatibility risk. Using ES-only globals turns `no-undef` into the DOM ban. | Yes |
| PRNG (ADR-006) | Counter-indexed mulberry32, keys derived with murmur3 `fmix32`; identifier `mulberry32-ctr/fmix32@1` | xorshift128+, sfc32, a seeded stateful stream | Integer ops only; the value at index n is computable directly, so no RNG state needs serializing; seed 0 is valid; about 10 lines. | **Not reversible** without a rules-version major bump |
| Map file format (ADR-007) | JSON, `formatVersion: 1`, `rows` as strings of tile characters `#` `_` `.` `o`, and a separate `spawns` object | An array of tile names; spawns embedded as tile characters | Diff-friendly, small, and editable by hand. Spawns stay orthogonal to terrain. | **Not reversible** for v1 files: saved maps must keep loading (AC-43) |
| Runtime execution model (ADR-008) | Callbacks and an injected scheduler; no `async`/`await`/Promise in `runtime/` (lint-enforced) | async/await | Fake-clock tests run synchronously and deterministically. The AC-1 purity test is safe. | Yes, but expensive after the runtime exists |
| Timeout judging under host stalls | A reply processed **before** the deadline callback is judged by its sandbox-measured `elapsedMs` alone. If the deadline callback fires more than 20 ms late, log `host_stall`, wait one scheduler turn, and accept a waiting reply that has `elapsedMs ≤ timeout`. | Comparing worker and host absolute clocks | No cross-context clock assumptions. Implements AC-24 and AC-83 exactly in fake-clock tests. | Yes |
| Recovery timing | After a hard-limit termination or a crash, the replacement context is created and booted at the **next boundary**, with that boundary's observation and `reason: "recovered"`. Ticks while it boots use `timeout` (the busy rule). | Boot at once with a stale observation | Matches "the observation for the upcoming tick" (AC-80) and stays deterministic. | Yes |
| Crash thrash guard | 3 consecutive crash-recoveries with no answered request count as "recreation failed", giving `crashed` for the rest of the game and the status Error | Unbounded recreation | Prevents creating a Worker on every tick. **(confirmed by the owner at the Planning gate, 2026-11-22)**: the PRD's "recreation fails" is read to include this. | Yes |
| In-app docs | The "Algorithm API docs" header item opens a `<dialog>` that shows `docs/algorithm-api.md` (and `docs/map-format.md`) as preformatted text, imported with `?raw`, plus a link to the rendered file in the repository | Linking only to GitHub; bundling a Markdown renderer | Works offline and on the branch before merge, adds no dependency, and keeps AC-58 (no other origins). | Yes |
| What is persisted | Only the map library, as one `localStorage` key per map | Also UI preferences | The PRD persists only maps (Q8, AC-30). Per-map keys make every save atomic and stop tabs clobbering each other's different maps. | Yes |
| CSP delivery | HTTP header from `vite` (dev policy) and `vite preview` (prod policy), set in `vite.config.js` | A `<meta>` CSP | AC-85 covers the dev server and the locally served build. A meta tag would also constrain dev (HMR `ws:`). A meta CSP for third-party hosting is deferred with hosting. | Yes |

## Approach

The design follows one constraint all the way down: **everything that decides an outcome must run in plain Node with no browser.** The engine (`engine/`) is a set of pure synchronous functions over a small serializable state, exactly the AC-3 fields. The runtime (`runtime/`) owns *time* and *agents*: lifecycle, the tick scheduler, the per-agent host that enforces timeouts, the intervention queue, the match record, metrics and log events. It reaches the outside world only through three injected ports: `clock`, `scheduler` and `executorFactory` (`api-contract.md` §E). The browser layer supplies real implementations of those ports (`browser/platform/`, `browser/sandbox/`). Tests supply a fake clock and scheduler, an in-process scripted executor, and a `vm` executor that runs real student source. Because the runtime is callback-driven (ADR-008), a full game with timeouts, stalls, pauses and recoveries plays synchronously inside one Vitest test. So AC-11, AC-12, AC-13, AC-24, AC-77 and AC-83 become ordinary unit tests rather than manual checks.

The **sandbox** is the most browser-dependent part and the riskiest. The PRD fixes its shape: blob-URL workers, no `'unsafe-eval'`, practice-grade isolation, and a shared harness core tested in Node. The harness is one self-contained function in `runtime/sandbox/harness.js`. It is a classic-script file that is *read as text*: by Vite `?raw` in the browser, and by `fs` in tests. Being read as text means no bundler or minifier ever transforms it. `composeAgentScript` joins the harness text, the engine's `mulberry32At` source and the student text into one classic script. The student text sits inside a factory function, textually outside the harness function's scope. Both executors evaluate that identical script: a Worker from a Blob, or Node's `vm.Script`. The only per-platform code is how text is evaluated and how messages move. The cross-browser unknowns are CSP inheritance by blob workers, `import()` blocking, prototype recovery, and `terminate()` on a busy loop. They are isolated behind `executorFactory`, and the spike (ADR-004) settles them before any sandbox code is written.

The **UI** splits into a pure decision layer and a thin DOM layer. `ui/model/` holds everything with a rule in it: which control is enabled and why (Reference C), `keyToCommand`, pointer modes, stroke interpolation and preview, pending-intervention display, the 100,000-event ring buffer with grouping and filters, announcer throttling, settings validation messages, layout arithmetic (whole device pixels per cell), and the per-tick render snapshot with jump flags. `ui/dom/` subscribes to the session and marks itself dirty. Once per animation frame it pulls `session.getView()`, asks `ui/model` what to show, and patches text and attributes only. The maze is a Canvas 2D renderer with a cached static tile layer. It tweens between immutable snapshots and snaps on jumps. Vanilla JS fits because the panel set is fixed and the update rules are about *not* re-rendering (ADR-002).

**Contracts are written down before code.** The frontend codes against `api-contract.md` §E (the `Session` API, `SessionView` and the `LogEvent` catalogue). Students code against §A (algorithm API v1). Maps and records follow §C and §G. All shared constants and JSDoc types live in two orchestrator-written files, `engine/contract/constants.js` and `engine/contract/types.js`. They sit inside `engine/` because AC-1 forbids engine imports from leaving `engine/`, and every other layer may import them.

**Smallest design that holds.** There are no runtime dependencies. The dev dependencies are five packages (Vite, Vitest, ESLint, `@eslint/js`, `globals`). There is no state library, router, CSS framework, Markdown renderer, type-check step or browser automation. There are three new in-house abstractions, each justified: the local ESLint `import-boundary` rule (ADR-005), the DOM patch helper `ui/dom/dom.js` (ADR-002), and the executor port (ADR-004/008, required by AC-77).

## Directory layout

Real paths. **B** = backend bucket, **F** = frontend bucket, **S** = shared (written by the orchestrator).

```
/                                   repo root (Vite root)
├── index.html                      F   static shell, boot notice (AC-90), panel containers, <script type=module src="/ui/dom/main.js">
├── package.json  package-lock.json S
├── .nvmrc .npmrc .gitignore .gitattributes .editorconfig      S
├── eslint.config.js vite.config.js vitest.config.js           S
├── LICENSE README.md CONTRIBUTING.md SECURITY.md CREDITS.md   S
├── .github/workflows/ci.yml        S
├── .github/pull_request_template.md S  review checklist (AC-91c)
├── scripts/check-naming.mjs        S   AC-57
├── scripts/eslint/import-boundary.js S local lint rule (ADR-005)
├── engine/                         layer 1: pure, synchronous, plain-node importable
│   ├── index.js                    B   public entry (the only engine file other layers import, besides contract/)
│   ├── contract/constants.js       S   versions, enums, Reference D defaults and bounds, tile codes
│   ├── contract/types.js           S   JSDoc @typedef only
│   └── core/                       B   rng.js map.js map-file.js validate.js config.js state.js serialize.js
│                                       observation.js fallback.js displacement.js interventions.js step.js
├── runtime/                        layer 2: time + agents; injected clock/scheduler/executorFactory
│   ├── index.js                    B   createSession, replayRecord
│   ├── session.js lifecycle.js tick-loop.js agent-host.js queue.js record.js replay.js
│   │   metrics.js log-events.js agent-source.js authored-map.js        B
│   └── sandbox/                    B   harness.js (classic-script text), compose.js, protocol.js
├── browser/                        layer 3a: platform adapters
│   ├── platform/clock.js scheduler.js        B
│   ├── sandbox/worker-executor.js            B
│   ├── storage/local-storage.js              F
│   └── files/read-file.js download.js        F
├── ui/
│   ├── model/                      layer 4: UI decisions, no DOM                         F
│   │   controls.js keyboard.js pointer-mode.js stroke.js pending.js event-store.js announcer.js
│   │   players.js status.js settings-form.js library.js layout.js render-snapshot.js tick-rate.js
│   └── dom/                        layer 3b: views (part of the PRD's browser layer)       F
│       main.js dom.js frame-loop.js icons.js
│       panels/ (header, game-status, players, map-preview, maze, gm-controls, map-tools, event-log)
│       dialogs/ (confirm, settings, docs)   render/ (maze-renderer.js, sprites.js, tiles.js)   styles/ (app.css)
├── examples/
│   ├── runner.js virus.js          B   reference agents (AC-33), linted as student scripts
│   └── catalog.json                S   ids, roles, names, file names
├── maps/default.json               B   bundled default map, format v1 (AC-44)
├── docs/
│   ├── algorithm-api.md            B   student API v1 (AC-32), rendered from api-contract §A
│   ├── map-format.md               B   map format v1 (AC-43)
│   └── features/…                  squad documents (not owned by engineers)
├── spike/sandbox/                  B   index.html, spike.js, RESULTS.md (dev-served only, never built)
└── test/
    ├── lint/boundaries.test.js     S   self-test of eslint.config.js
    ├── support/                    B   fake-time.js fake-executor.js vm-executor.js configs.js headless-game.mjs
    ├── fixtures/agents/ fixtures/maps/  B   hostile and failure fixtures (AC-25, AC-27), test-only maps
    ├── engine/ runtime/ sandbox/ examples/  B
    └── ui/                         F   ui/model tests (Node only)
```

## Components

| Component | Responsibility | New or existing | Location |
|---|---|---|---|
| Contract constants | Versions (API 1.0.0, rules 1.0.0, map format 1, record 0.1.0, PRNG id); actions, tiles, roles, sources, reasons, end reasons, log event types; Reference D defaults and bounds | New (shared) | `engine/contract/constants.js` |
| Contract types | JSDoc typedefs for every shape in `api-contract.md` | New (shared) | `engine/contract/types.js` |
| PRNG | `fmix32`, `mulberry32At`, `deriveStreamKey`, `streamUnit`, `fallbackUnit` (ADR-006) | New | `engine/core/rng.js` |
| Map model | Blank map, tile access, flood-fill region, edits on `MapData`, food count | New | `engine/core/map.js` |
| Map file I/O | `parseMapFile` (untrusted, built field by field, AC-42) and `serializeMapFile` (stable) | New | `engine/core/map-file.js` |
| Map validation | AC-40 errors and warnings, with BFS reachability | New | `engine/core/validate.js` |
| Config | `defaultConfig`, `validateSettings` (Reference D ranges; used by the runtime and the UI) | New | `engine/core/config.js` |
| Game state | `createGameState`, the AC-3 state shape | New | `engine/core/state.js` |
| Serializer | `serializeState`, `parseState` (fixed key order) | New | `engine/core/serialize.js` |
| Observation | `buildObservation` (Reference A v1), `availableMoves` | New | `engine/core/observation.js` |
| Fallback | `fallbackAction` (AC-18) | New | `engine/core/fallback.js` |
| Displacement | Nearest free cell (AC-38) for edits and respawns | New | `engine/core/displacement.js` |
| Interventions | `applyIntervention` for `setCells`, `setSpawn`, `teleport`, `freeze`, `manual` (Reference B step 1) | New | `engine/core/interventions.js` |
| Tick resolution | `resolveTick` (Reference B steps 4–9), with events ordered `(tick, phase, index)` | New | `engine/core/step.js` |
| Session | The UI-facing façade: commands, `getView`, `subscribe`, settings, working map, authored map, agent selection | New | `runtime/session.js` |
| Lifecycle | The Reference C state machine (pure); disallowed transitions return error results | New | `runtime/lifecycle.js` |
| Tick loop | Scheduling at the current speed, boundaries, gathering actions, pause/step/stop/restart semantics, game generation | New | `runtime/tick-loop.js` |
| Agent host | Per-role context management: load check, boot/init, request ids, deadlines, hard limit, termination streak, disable, recovery, stall handling, protocol validation | New | `runtime/agent-host.js` |
| Intervention queue | Turns GM commands into primitives at apply time (fill, undo), applies them in `seq` order, handles drop on stop/restart/end, tracks pending state | New | `runtime/queue.js` |
| Authored map | The Start snapshot plus applied GM edits, with eaten food restored (FQ4) | New | `runtime/authored-map.js` |
| Match record | Record 0.1.0 builder (inputs only) | New | `runtime/record.js` |
| Replay | Re-simulates from a record with the engine only (AC-55) | New | `runtime/replay.js` |
| Metrics | Per-agent aggregation (AC-31) and the actual tick rate (AC-72) | New | `runtime/metrics.js` |
| Log events | Builds `LogEvent`s: session `seq`, ISO time from the clock, category | New | `runtime/log-events.js` |
| Agent source checks | Size check (authoritative re-check of `selection.size`), ES-module hint detection (`/^\s*(import|export)\s+[\w{*"']/m` after a syntax error) | New | `runtime/agent-source.js` |
| Harness | In-context lockdown, seeded RNG and `crypto`, console streaming, message handling, decision timing and coercion | New | `runtime/sandbox/harness.js` |
| Composer | Pure `composeAgentScript` → `{source, studentLineOffset}` | New | `runtime/sandbox/compose.js` |
| Protocol | Validators for sandbox → host messages (AC-26) | New | `runtime/sandbox/protocol.js` |
| Platform adapters | `createBrowserClock()`, `createBrowserScheduler()` | New | `browser/platform/` |
| Worker executor | `createWorkerExecutorFactory(deps?)` (optional `{Worker, Blob, URL}` for tests, TB-2): imports `runtime/sandbox/harness.js?raw`, composes the script, then Blob, Worker, `terminate`, mapping of `error` events | New | `browser/sandbox/worker-executor.js` |
| Storage adapter | A `StoragePort` over `localStorage`, with availability detection | New | `browser/storage/local-storage.js` |
| File adapters | Reading student and map files (size check before reading, SHA-256 via `crypto.subtle`, resetting the input value); download via Blob | New | `browser/files/` |
| UI model | All UI decision logic (AC-88) | New | `ui/model/` |
| UI views | Panels, dialogs, frame loop, renderer, styles, bootstrap | New | `ui/dom/`, `index.html` |
| Examples | Nearest-food Runner, shortest-path Virus (AC-33) | New | `examples/` |
| Spike | Cross-browser sandbox diagnostic page (ADR-004) | New | `spike/sandbox/` |
| Naming check | Tracked-file path and content scan (AC-57) | New (shared) | `scripts/check-naming.mjs` |
| CI | Lint, test, build and naming check on 3 OSes | New (shared) | `.github/workflows/ci.yml` |

## Control flow

### 1. Boot (browser)

```
index.html (static boot notice visible; module script tag)
  └─ ui/dom/main.js
       ├─ remove #boot-notice (AC-90; under file:// the module never runs, so the notice stays)
       ├─ seed = crypto.getRandomValues(Uint32Array(1))[0]        (main thread, native; AC-16)
       ├─ examples = import.meta.glob("/examples/*.js", {query:"?raw", import:"default", eager:true}) + examples/catalog.json
       ├─ bundled maps = import.meta.glob("/maps/*.json", {eager:true}) → engine.parseMapFile
       ├─ session = runtime.createSession({ clock: createBrowserClock(), scheduler: createBrowserScheduler(),
       │                                     executorFactory: createWorkerExecutorFactory() /* imports harness.js?raw itself */,
       │                                     initialMap: maps/default, initialMapMeta, seed })
       ├─ library = ui/model/library(createLocalStoragePort())    → "Map library unavailable — use Export" if the port is unavailable
       ├─ mount panels (build controls once); session.subscribe({ onChange: markDirty, onEvents: eventStore.append })
       └─ frame-loop: on rAF if dirty → view = session.getView() → ui/model derives → patch DOM; renderer.draw(snapshot)
```

### 2. Load an algorithm (Ready or Ended), AC-30

```
Players panel <input type=file> change
  → browser/files/read-file: File.size > 262144 ? reject before reading : read text; sha256 (crypto.subtle); input.value = ""
  → session.selectAgent("runner", {kind:"file", name, size, text, sha256})
      runtime/agent-host: status=loading (Start gated: agent_loading)
        executorFactory.create({role, program:{text}, onMessage, onError}) ── null/throws ─→ status sandbox_unavailable
        post boot{mode:"check"}; scheduler.setTimeout(budget 2000 ms)
        ← evaluated / booted{ok} → status ok (loadMs)        ← booted{ok:false, missing_function|load_error} → status error
        ← onError (syntax error) → load_error (+ "ES modules are not supported" hint if static import/export detected)
        budget expires → terminate → load_error ("top-level code ran past the 2,000 ms load budget")
        terminate throwaway context in every case
  → LogEvents: gm algorithm_selected; runner loaded | fallback{reason}; view.agents.runner updated
```

### 3. Start and the tick loop (main path), AC-10/11/13, Reference B

```
GM clicks Start → ui/model.controls says enabled → session.start()
  runtime: lifecycle Ready→Running (fails with validation_errors / agent_loading)
    gameGen++ ; startSnapshot = deepCopy(workingMap) ; authored = copy ; record = newRecord(...)
    state = engine.createGameState(startSnapshot, config)
    for each role with an algorithm: contextsCreated=0 → create context, boot{mode:"game", init: obs(tick 0)+reason:"start",
                                          studentKey = engine.deriveStreamKey(seed, "<role>.student", 0)}
    "starting": tick 0 waits for both booted (or the 2,000 ms budget → load_error / init_error)

  BOUNDARY N (tick-loop):
    1 queue.applyAll(N): for each queued GM command by seq → primitive (fill/undo computed now)
        → engine.applyIntervention(state, prim, config) → outcome + engine events → record.intervention(...)
        → authored-map update → LogEvent gm <type> (applied|rejected)
    2 obs[role] = engine.buildObservation(state, role, config, {lastAction[role]})
    3 per role: frozen → STAY/frozen | manual → direction|STAY /manual
               | agent-host.request(obs) → algorithm action | fallback reason → engine.fallbackAction(state, role, seed)
    4–9 when both actions are known: {state, events, endReason} = engine.resolveTick(state, actions, config)
        record.tick(N, actions) ; metrics.update ; lastAction = actions ; LogEvents(game/agent) ; notify onChange
        endReason → Ended (drop queue → intervention_dropped; terminate contexts; LogEvent game_end)
        pausePending → Paused (apply queued interventions at once, at boundary N+1)
        else scheduler.setTimeout(nextTick, max(0, lastStart + 1000/(8×speed) − clock.now()))
```

### 4. Decision request inside one tick (agent-host), AC-24/26/83

```
request(obs):
  persistent reason (none/missing_function/load_error/init_error/disabled/crashed-final/sandbox_unavailable)
      → resolve fallback(reason) now (event once at onset)
  context booting or busy → resolve fallback timeout now (busy rule; no message sent)
  else reqId++ ; sentAt = clock.now() ; post decide{gameGen, ctxGen, reqId, obs}
       deadline = scheduler.setTimeout(T + 25) ; hard = scheduler.setTimeout(max(1000, 10T))   (the hard timer keeps running while Paused)

on message → protocol.validate (type, v, gens, reqId, field types) — invalid → protocol_error (≤ 1 per agent per tick), ignored
  decision for the pending reqId, deadline not yet judged:
      elapsedMs ≤ T → ok: action (algorithm) | invalid_return | exception (fallback) ; streak = 0 ; context idle
      elapsedMs > T → timeout (context idle)
  decision after the deadline was judged → discarded ; context idle (a late reply does not reset the streak)

deadline fires at time t:
  t − due ≤ 20 ms → resolve fallback timeout ; context stays busy
  t − due > 20 ms → LogEvent system host_stall{lateMs} ; scheduler.defer(judge) — a reply handled in that turn with
                    elapsedMs ≤ T is accepted (AC-83) ; otherwise timeout

hard fires → executor.terminate() ; LogEvent terminated ; streak++
  streak ≥ 3 → disabled (fallback disabled for the rest of the game; status "Disabled — timeouts")
  else needsRecovery → at the next boundary: contextsCreated++ ; create + boot{init: obs(that boundary), reason:"recovered"}
       (that tick and the following ticks: timeout via the busy rule until booted) ; LogEvent recovered
  create fails → crashed for the rest of the game (status Error)

executor onError after "evaluated" (crash) → pending request resolves crashed ; terminate ; needsRecovery (crash guard: 3 in a row → final)
```

### 5. A live intervention while Running, AC-37/84

```
pointerdown on the maze (Edit mode) → ui/model/stroke collects cells (Bresenham between samples, pointer capture), preview drawn
pointerup → session.edit({kind:"stroke", tile:"WALL", cells:[[x,y],…]}) → {ok, seq, mode:"queued"}
  view.pending gains {seq, kind:"stroke", cells} → maze outlines the pending cells
boundary N: queue applies it (Reference B step 1) → engine setCells + displacement pass → LogEvent gm edit{seq, applied cells,
  rejected cells} and game displaced{…} → pending entry removed → the next observation reflects the edit
While Paused the same call returns mode:"immediate" and applies before it returns. In Ready: mode:"session" (working map, tick null).
```

### 6. Pause, Step, Stop, Restart, AC-12/65/10

```
pause()   Running → pausePending=true at once (UI shows "Pausing…" next frame, ≤100 ms); no new tick starts;
          the tick in progress resolves (≤ T+25) → Paused → queued interventions apply at once
step()    Paused → stepInProgress → one boundary+tick → Paused; Step gated while in progress
stop()    Running|Paused → gameGen++ (stale replies and timers ignored); terminate contexts; drop queue (intervention_dropped);
          record stop at boundary N; endReason stopped_by_gm; Ended — all synchronous (≤250 ms, AC-23)
restart() Running|Paused|Ended → as stop without game_end, then Start on startSnapshot with the current settings, seed and agents;
          new record; metrics reset; event log separator inserted by ui/model on the restart LogEvent
```

### 7. Save and Export after Start, AC-41/42

```
Map Editing Tools "Save" → map = session.getAuthoredMap() (Start snapshot + applied GM edits, eaten food restored)
  → ui/model/library.save(name, engine.serializeMapFile(map)) → StoragePort.set(key, value) (one setItem = atomic)
  → session.markSaved(name) → badge "Loaded"
Export → browser/files/download(name + ".json", serializeMapFile(map))
```

## Integration points

| Existing code | How it changes | Risk | `file:line` |
|---|---|---|---|
| `README.md` | Replaced completely by the orchestrator (AC-60). It currently contains the legacy role name, so `check:naming` fails until it is replaced. | Low | `README.md:1-2` |
| Feature `state.json` `stack` | The orchestrator records `test_cmd`, `lint_cmd`, `build_cmd`, `run_cmd`, `verify_commands`, `package_managers`, `frameworks` (values in `test-strategy.md` §Verification recipe) | Low | `docs/features/algorithm-battle-arena/state.json:16-30` |
| Committed recon docs and `state.json` | Unchanged. Allowlisted by the naming check (Q24, AC-57). | Low | `00-recon/codebase-map.md:11`, `00-recon/source-prd.md` |
| Git remote | `package.json` `repository.url` = the `origin` URL in `git+https://…/.git` form. `vite.config.js` turns it into a browsable `https://` URL for the header link (AC-45). | Low | `git remote get-url origin` |

There is no other existing code (`00-recon/codebase-map.md:7-13`).

## Conventions being followed

There is no local code, so these come from the recon map, the kickoff decisions and the approved PRD, and this feature establishes them:

- **Role naming:** Runner and Virus everywhere: `state.runner`, `runner.js`, `virus.js` (`00-recon/codebase-map.md:39`; AC-57).
- **Pure, deterministic simulation:** no DOM or wall clock in the step (`00-recon/codebase-map.md:50`; AC-1).
- **A Worker per agent with timeout and termination**, practice-grade (`00-recon/codebase-map.md:51`; AC-23 to AC-25).
- **Every GM intervention is tick-stamped and recorded** (`00-recon/codebase-map.md:52`; AC-53, AC-55).
- **Verification recipe locked to Vitest + lint + build** (`00-recon/codebase-map.md:26-31`; AC-64). No other framework is introduced.
- **Public-repo hygiene:** licence, CONTRIBUTING, CI (`00-recon/codebase-map.md:53`).
- **The dashboard layout and the dark + yellow palette, with original art** (`00-recon/codebase-map.md:40`; AC-45, AC-56).

Code conventions set here, and recorded in CONTRIBUTING by the orchestrator:

- Named exports only. Relative imports always end in `.js`. No default exports except config files.
- Functions return `{ ok: true, … } | { ok: false, error: { code, message } }` for expected failures and never throw for them (AC-10).
- Engine data is plain JSON: integers, booleans, strings, arrays, plain objects. Engine functions never mutate their inputs.
- Wire and enum strings are `snake_case`, fields are `camelCase`, and files are `kebab-case.js`.
- Tests live under `test/`, mirroring the source layer, as `*.test.js`.

## Deliberate departures

There is no local convention to depart from. These depart from the **literal PRD wording**, and each is recorded for the gate:

1. **AC-82 `loadAgentSource(text, globals)`** is realised as the shared pair `composeAgentScript` (pure) + `harness.js` (in-context), because a literal `(text, globals)` evaluator needs `new Function`/`eval`, which the AC-85 CSP forbids. The name `loadAgentSource(text, globals)` exists as the Node test helper in `test/support/vm-executor.js`, and it runs the same composed script in `vm.createContext(globals)`. (ADR-004)
2. **Five directories for four layers:** `ui/dom/` holds the DOM views of the PRD's browser layer. Lint treats `browser/` and `ui/dom/` as one layer with the same permissions, plus import rules that keep the views off backend internals. CONTRIBUTING describes the four layers as the PRD names them and notes the split. (ADR-005)
3. **The runtime bans more than AC-77 lists.** It also bans `Date`, `performance`, `Math.random`, `crypto`, `globalThis`, `fetch`, and `async`/`await`/`Promise`. This is stricter than the PRD, never looser, and it is what makes the AC-1 purity test pass by construction. (ADR-005, ADR-008)

## Failure modes

| Failure | Detection | Handling | Blast radius |
|---|---|---|---|
| Student syntax error | Worker `error` event before `evaluated` (`vm.Script` throws in Node) | `load_error`, message with the line minus `studentLineOffset`, ES-module hint when a static `import`/`export` is detected | That agent; it uses the fallback |
| Student infinite loop (decide) | Deadline then hard-limit timers | `timeout` ticks, then terminate, then recover at the next boundary, then disable after 3 | That agent; the page stays responsive (off the main thread) |
| Infinite loop at top level or in `init` | Load-budget timer (2,000 ms); `evaluated` marker tells the two apart | `load_error` or `init_error` for the rest of the game | That agent |
| Context crash (OOM, browser kill) | Worker `error` event after `evaluated`; otherwise it looks like a timeout and hits the hard limit | `crashed` for that tick, recover at the next boundary; thrash guard | That agent |
| Worker creation impossible (CSP, `file://`, browser policy) | `executorFactory.create` throws or returns `null` | `sandbox_unavailable` once at onset; code is never evaluated on the main thread | That agent |
| Forged, duplicate or late messages | `protocol.validate`, generation and `reqId` checks | Discarded; ≤ 1 `protocol_error` per agent per tick | None |
| Main-thread stall or background tab | Deadline timer more than 20 ms late | `host_stall` System event; replies waiting in the next turn judged by sandbox time | None charged to students |
| Stale callbacks after Stop or Restart | `gameGen` / `ctxGen` mismatch | Ignored | None |
| Malformed or hostile map import | 1 MB check in `browser/files` and `parseMapFile`; field-by-field build | Rejected as a whole; `__proto__`/`constructor`/`prototype` ignored | None |
| `localStorage` unavailable or over quota | `StoragePort` probe; `setItem` throws | "Map library unavailable — use Export"; save returns an error and the old value stays intact | Library only |
| Render frame throws | try/catch per frame in `maze-renderer` | One System `render_error` event; the next frame draws | One frame |
| A subscriber callback throws | try/catch in `session` notify | Logged once as System `listener_error`; the runtime continues | UI only |
| Production build changes harness semantics | Harness is `?raw` text (never transformed); only `mulberry32At` is `toString()`-embedded; boot `rngCheck` compares the first value | A mismatch is logged as System `sandbox_diagnostic`; manual QA runs on `npm run preview` | All file agents in the built app |
| A browser fails a spike check | Spike page result table | The documented fallback in ADR-004 for that check | Per browser; documented in the API docs (AC-25) |

## File ownership

> Load-bearing. The developing phase splits work using exactly this table.
> `shared` must enumerate **individual files**, never globs. The orchestrator writes every
> shared file itself before dispatching engineers, so a missed entry becomes a lost update.
> No shared file is matched by any backend or frontend glob, and the backend and frontend globs are disjoint.

```yaml
backend:
  - engine/index.js
  - engine/core/**
  - runtime/**
  - browser/platform/**
  - browser/sandbox/**
  - examples/*.js
  - maps/**
  - docs/algorithm-api.md
  - docs/map-format.md
  - spike/**
  - test/support/**
  - test/fixtures/**
  - test/engine/**
  - test/runtime/**
  - test/sandbox/**
  - test/examples/**
frontend:
  - index.html
  - ui/model/**
  - ui/dom/**
  - browser/storage/**
  - browser/files/**
  - test/ui/**
shared:            # enumerated files, written by the orchestrator
  - package.json
  - package-lock.json
  - .nvmrc
  - .npmrc
  - .gitignore
  - .gitattributes
  - .editorconfig
  - eslint.config.js
  - vite.config.js
  - vitest.config.js
  - scripts/eslint/import-boundary.js
  - scripts/check-naming.mjs
  - test/lint/boundaries.test.js
  - .github/workflows/ci.yml
  - .github/pull_request_template.md
  - LICENSE
  - README.md
  - CONTRIBUTING.md
  - SECURITY.md
  - CREDITS.md
  - engine/contract/constants.js
  - engine/contract/types.js
  - examples/catalog.json
  - docs/features/algorithm-battle-arena/state.json
parallel_safe: false
parallel_reason: >
  The shared bucket is not empty (24 files), and two of them (eslint.config.js and the contract constants) are likely
  to need changes once code exists. The frontend's bootstrap (ui/dom/main.js) cannot run without the backend's session,
  Worker executor and platform adapters, and the Session/LogEvent contract is large enough that backend discovery is
  expected. Order: orchestrator shared pass, then backend (spike first), then frontend.
```

Candidates checked for `shared`: generated types (none; JSDoc types are the hand-written `engine/contract/types.js`) · API client (none; the frontend calls `runtime/index.js` directly) · migrations (none; no database) · `.env.example` (none; no env vars) · dependency manifests (`package.json`, `package-lock.json`) · route registries (none; one page) · feature flags (none; power pellets are a game setting) · i18n catalogues (none; English only) · global styles (frontend-only: `ui/dom/styles/`) · DI/container wiring (frontend-only: `ui/dom/main.js`) · toolchain configs (`eslint.config.js`, `vite.config.js`, `vitest.config.js`, `scripts/eslint/import-boundary.js`) · example catalogue (`examples/catalog.json`).

### Shared file specifications (orchestrator pass)

| File | Must contain |
|---|---|
| `package.json` | `name: "mazemind-arena"`, `version: "0.1.0"`, `private: true`, `type: "module"`, `license: "MIT"`, `description` (uses "MazeMind Arena", "Runner", "Virus"), `repository: {type: "git", url: "git+https://<origin host>/<owner>/mazemind-arena.git"}` from `git remote get-url origin`, `engines: {node: ">=22.13.0"}`, `scripts` exactly as in `test-strategy.md` §1, `devDependencies` as in ADR-003. No `dependencies`. |
| `package-lock.json` | Produced by `npm install` with the above (lockfileVersion 3) |
| `.nvmrc` | `26` |
| `.npmrc` | `engine-strict=true` |
| `.gitignore` | `node_modules/`, `dist/`, `coverage/`, `.vite/`, `*.log`, `.DS_Store` |
| `.gitattributes` | `* text=auto eol=lf` (stable hashes and fixtures on Windows) |
| `.editorconfig` | `root = true`; `[*]` utf-8, lf, 2-space indent, final newline, trim trailing whitespace (except `*.md`) |
| `eslint.config.js` | The ADR-005 rule matrix, importing `scripts/eslint/import-boundary.js` as plugin `local` |
| `scripts/eslint/import-boundary.js` | The ADR-005 rule |
| `vite.config.js` | `server: {port: 5173, strictPort: true, headers: {"Content-Security-Policy": DEV}}`; `preview: {port: 4173, strictPort: true, headers: {"Content-Security-Policy": PROD}}` (policies verbatim from ADR-004); `build: {target: "es2022", outDir: "dist", emptyOutDir: true}`; `define: {__APP_REPOSITORY_URL__: JSON.stringify(<package.json repository.url with the "git+" prefix and ".git" suffix removed>)}`. No plugins. |
| `vitest.config.js` | `test-strategy.md` §1.1 |
| `test/lint/boundaries.test.js` | `test-strategy.md` §3 (lint cases + repository hygiene) |
| `scripts/check-naming.mjs` | ADR-005 "Naming check" |
| `.github/workflows/ci.yml` | `test-strategy.md` §1 "CI" |
| `.github/pull_request_template.md` | Checklist: CI green; layer rules respected; no `alert`/`confirm`/`prompt`; original art and credits (AC-56); naming (AC-57); API docs + changelog + version bump if the observation, rules or PRNG changed (AC-32); map `formatVersion` (AC-43); contributions under MIT (AC-59); the AC-91(c) review items: AC-25, 32, 43, 44, 56, 59, 60, 61, 63, 64, 76, 78, 82, 85 |
| `LICENSE` | MIT text verbatim, `Copyright (c) 2026 MazeMind Arena contributors` (Q27) |
| `README.md` | AC-60: description; Node ≥ 22.13 prerequisite (Node 26 LTS recommended; `nvm use` reads `.nvmrc`); quickstart `cd mazemind-arena` → `npm ci` → `npm start` (then open http://localhost:5173); `file://` warning; test/lint/build/preview commands; links to `docs/algorithm-api.md`, `docs/map-format.md`, CONTRIBUTING, SECURITY, LICENSE; MIT; "browser sandbox is for practice only" |
| `CONTRIBUTING.md` | AC-61: setup; scripts and the locked recipe; layout with the four layers (`ui/dom` noted as the DOM half of the browser layer) and their lint boundaries; the dialog ban; adding a map or an example; API versioning; originality and naming checklist; MIT, no CLA; a PR needs green CI |
| `SECURITY.md` | AC-76: report through GitHub private vulnerability reporting (no email); the sandbox is practice-only (OQ-P3) |
| `CREDITS.md` | AC-56: all sprites, maze styling and icons are original to this project under MIT; third-party assets: none |
| `engine/contract/constants.js`, `engine/contract/types.js`, `examples/catalog.json` | Verbatim from `api-contract.md` "Shared types" |
| feature `state.json` | `stack` values from `test-strategy.md` §1; `ownership` from the YAML above |

**Interim verification during the backend phase:** `npm run lint && npm test`. `npm run build` cannot pass until the frontend phase adds `index.html` and `ui/dom/main.js` (both frontend-owned). That is expected on the feature branch, and every command must be green before the PR.

**Rules for engineers:** a needed change to a shared file is raised to the orchestrator, never made directly. The frontend may *read* backend files (for example `import` of `runtime/index.js`, `?raw` of `docs/*.md`, `examples/*.js`, `maps/*.json`) but never edits them. `test/ui/**` may import `test/support/**` read-only.

### Suggested build order (for task breakdown)

1. **Shared pass** (orchestrator): all shared files; `npm install` to produce the lockfile; `npm run lint && npm test` green on the scaffold (the lint self-test is the first test).
2. **Spike** (backend, ADR-004): `spike/sandbox/`. The owner runs it in 4 browsers (OQ-P2), and the ADR becomes ACCEPTED or switches to a fallback.
3. **Engine** (backend): rng → map/map-file/validate/config → state/serialize → observation/fallback → displacement/interventions/step; AC-2 child process; known answers.
4. **Runtime** (backend): lifecycle → log-events/record/metrics → agent-host with the fake executor → queue/authored-map → tick-loop → session → replay.
5. **Sandbox** (backend): harness → compose → protocol → `vm` executor → fixtures → `browser/sandbox/worker-executor.js` and `browser/platform/*`.
6. **Examples, maps, docs** (backend).
7. **Frontend:** `ui/model` (with tests) → `index.html` + panels → renderer → dialogs → wiring.

## Risks

| Risk | Likelihood | Impact | Early warning sign | Mitigation |
|---|---|---|---|---|
| R1. A browser does not apply the page CSP to blob workers, or lets a deleted capability be recovered | Medium | High (AC-25, AC-85) | Spike S1 or S3 fails in Safari or Firefox | Spike first; documented fallback per check (ADR-004); gaps documented as AC-25 allows |
| R2. Spike and manual QA need the owner's time in 4 browsers | High | Medium (schedule) | Spike page ready but unrun after 1 working day | OQ-P2: engine and runtime work continues meanwhile; only `browser/sandbox` waits |
| R3. Agent-host timing logic (busy, late, stall, hard limit, recovery, pause) has edge-case bugs | Medium | High (fairness, AC-24) | Order-dependent fake-clock tests; "Pausing…" stuck in manual QA | Callback model (ADR-008); an exhaustive scenario table in `test-strategy.md`; the `vm` executor plus scripted fake executor |
| R4. Code accidentally uses a Node API newer than the 22.13 floor | Low | Medium | the 22.13 CI job fails | The floor job in CI; revisit the floor when Node 22 reaches EOL (April 2027) |
| R5. Node `vm` executor fidelity differs from real Workers (for example vm timeout vs real busy) | Medium | Medium | Unit tests green but manual fixtures misbehave | Shared harness text; the `vm` executor models "busy until terminated"; manual fixture pass on `npm run preview` |
| R6. Production build alters the embedded `mulberry32At` | Low | Medium | `sandbox_diagnostic` rngCheck event in preview QA | Harness via `?raw`; `build.target: "es2022"`; rngCheck |
| R7. 31×31 cell size too small at 1280×600 (about 12 px per cell) | Medium | Low | `ui/model/layout` yields fewer than 10 px per cell | Event Log collapsible; compact right/left columns; layout unit tests at both sizes |
| R8. Unbounded match record in unlimited games | Low | Low | Memory growth over hour-long sessions | Compact flat-array tick entries (`data-model.md`); not persisted |
| R9. AC-7 property test (1,000 seeds × 500 ticks) is slow on Windows/macOS runners | Medium | Low | The test exceeds 30 s | Engine-only (no observations); per-file timeout of 120 s; profile `resolveTick` |
| R10. Lint selectors are mis-specified, so a boundary is not enforced | Medium | Medium | `test/lint/boundaries.test.js` case fails or passes vacuously | The self-test asserts both "fails on violation" and "passes on clean code" for each rule |

## Deferred

- **A meta-tag CSP and hosting headers**: until hosting exists (Q25). Revisit with GitHub Pages.
- **A type-check gate** (`tsc --checkJs`): until contributors report type confusion or the server run starts (ADR-001).
- **A `node:worker_threads` test executor** (AC-82 says optional): `vm` with a timeout covers the termination semantics needed now.
- **Persisting UI preferences** (keyboard-shortcut switch, log filters): not required; there is nothing to migrate later.
- **Match-record export and a stable record format** (AC-68, NQ5): the replay run.
- **Multiple Viruses:** the engine state keeps `runner` and `virus` keys (not public); the observation already uses `viruses[]`.
- **Sandbox memory limits and a heavier sandbox**: the server run.

## Open questions

| # | Question | Options | Answer |
|---|---|---|---|
| OQ-P1 | Node floor and version. | **Resolved 2026-11-22 by the owner:** develop on Node 26 LTS (`.nvmrc` 26), support Node ≥ 22.13 (the highest minimum across the dev dependencies; ESLint 10 needs 22.13), Vitest 5. CI runs 3 OSes on 26 plus a floor job on 22.13. See ADR-003. | resolved |
| OQ-P2 | The ADR-004 spike needs someone to run a page in Chrome, Firefox, Safari and Edge (agents cannot). Who runs it, and does it block? | (a) The owner runs the spike page (about 30 min) as soon as task 2 lands; only `browser/sandbox/**` waits, while engine and runtime continue **(recommended)**; (b) Chrome now, the other three at final QA, accepting rework risk; (c) skip the spike and accept ADR-004 as proposed | — |
| OQ-P3 | SECURITY.md relies on GitHub private vulnerability reporting (AC-76), and "green CI" only gates merges if branch protection requires it. Both are repo settings that only the owner can change. | (a) The owner enables private vulnerability reporting and a branch rule requiring the `CI` checks on `main` before merge **(recommended)**; (b) private vulnerability reporting only; (c) neither (SECURITY.md would point to a disabled channel) | — |
