# Grooming review findings: consolidated change list for prd.md

Sources: feasibility reviews by the architect (C1–C14, NQ1–NQ7), backend (R1–R15, OQ-1–OQ-5) and frontend (R1–R15, FQ1–FQ5) of the first PRD draft, 2026-11-21. The orchestrator merged them and removed duplicates. Owner decisions are in `open-questions.md`. Every item below is **accepted** and must be applied to `prd.md` unless it says "Planning".

## 1. Scope (owner: one trimmed run)
- Defer **AC-66** (GM score and lives editing), **AC-67** (map resize) and **AC-68** (match-record export) to "Out of scope / deferred". Maps are created at a chosen size in Ready only, and `width`/`height` stay fixed for a game (Reference A).
- Add a **Definition of done**: every unit, lint and ci AC is green. Every manual AC is implemented and listed in a QA checklist marked *pending owner QA* for Chrome, Firefox, Safari and Edge.
- Lower the maximum map size from 41×41 to **31×31** so cells stay legible at 1280×720.

## 2. Engine and runtime boundary (determinism, Node-runnable)
- **Three layers**, with lint enforcing each boundary:
  - `engine/`: pure and synchronous.
  - `runtime/`: tick loop, host, fallback selection, record and metrics. It gets an injected `clock`, `scheduler` and `executorFactory` and uses no browser globals.
  - `browser/`: adapters for Worker, DOM, storage and rendering.
  - A new Must AC covers runtime purity, plus a Vitest test that plays a full game through the runtime in Node with an in-process executor.
- **AC-1, extended ban list**:
  - `globalThis`, `crypto`, `process`, `require`, `Buffer`, `fetch`, `queueMicrotask`, `setImmediate`, `Intl`/`toLocale*` and `import.meta`;
  - no `?`-suffixed imports; engine imports are relative with an explicit `.js`;
  - a runtime purity test stubs `Math.random`, `Date`, `performance.now` and `crypto.getRandomValues` to throw, then runs the AC-2 game.
- **AC-2**: a Vitest test also spawns a **plain `node` child process** (no bundler or loader flags). It imports the engine entry, plays the same seeded game and prints a final-state hash equal to the in-Vitest hash. The engine stays plain ESM JavaScript (JSDoc types allowed); the language decision belongs to Planning.
- **AC-3**:
  - Engine state is exactly: tick, map, per-agent position/spawn/frozen/manual, score, lives, power timer, and action-derived counters.
  - It is serialized by the engine's own `serializeState`, with a fixed key order and only plain ints, strings and arrays (no Map/Set).
  - Host metrics, timings and global sequence numbers are **not** engine state.
  - Engine events carry `(tick, indexInTick)`, ordered Runner then Virus.
  - Round-trip test: `serializeState(parse(serializeState(s))) === serializeState(s)`.
- **Define "tick boundary"** once: after a tick resolves (or before tick 0) and before the next observations are built. Queued interventions apply there, in the order issued, and are **validated at apply time**.
- **AC-21**: the observation is plain JSON data; `JSON.parse(JSON.stringify(obs))` deep-equals it.
- **Name the PRNG** in the API docs as part of the rules version. It must use integer operations only (`Math.imul`, `>>>`) and no transcendental functions. Seed mixing must make seed 0 valid; test seeds 0 and 4294967295.
  - **Fallback randomness is counter-based** (OQ-2): the value depends only on (seed, stream, tick), so no RNG state needs serializing.
  - Named streams: `runner.fallback`, `virus.fallback`, `runner.student`, `virus.student`.
- **AC-18**: test independence by comparing the raw values drawn from the Virus stream, or by using a fixture map where the agents are in separate regions. The current wording cannot pass.
- **Tests that count ticks** say "N ticks or until the game ends" and name a test config (for example lives 9, no time limit) and an opponent. AC-73 counts ticks in total across back-to-back games.

## 3. Rules (owner: swaps count; exactly one Virus)
- Replace the contradictory R-A bullet in Reference B with:
  - Moves are simultaneous. Captures are checked **only after movement**. A swap is a capture.
  - **Runner captured**: both agents return to their spawns.
  - **Vulnerable Virus captured**: only the Virus returns. The Runner stays and collects this tick. The capture ends vulnerability and emits `power_end`. A pellet collected in the same tick makes the Virus vulnerable again, at its spawn.
  - **Returning agent's spawn occupied**: place it by the AC-38 nearest-free rule and emit `displaced`.
  - Swap detection compares post-intervention positions (after step 1) with positions after movement, not the previous tick's end positions.
- Pellets with the power option off act as Food and score **food** points. State this explicitly.
- Property test over many seeds: after step 1 and after step 5, the agents never share a cell.
- Exactly one Virus. The API keeps `viruses[]` as an array. Multiple Runners would be API v2; document that.

## 4. Student contract (owner: single file, keep state, no helpers)
- Each role is one classic script. No `import`, `export` or `require`. When the syntax error comes from `import` or `export`, show the hint "ES modules are not supported".
- The limit is **256 KB measured in bytes** (`File.size`).
- "**Top-level variables**" persist for the whole game; avoid the phrase "module state". A "game" runs from Start or Restart to End. It is not FR-10's two-round match.
- `init(state)` is optional:
  - it receives the v1 observation for the upcoming tick plus `reason: "start" | "recovered"`;
  - it is called once per context creation (Start, Restart, reload, recovery);
  - top-level evaluation and `init` share the 2,000 ms load budget (`limits.initTimeoutMs`);
  - a throw or overrun puts the agent on fallback `init_error` for the rest of the game.
- **Guaranteed globals (allowlist)**:
  - ECMAScript built-ins, `console`, seeded `Math.random`, and seeded `crypto.getRandomValues`/`randomUUID`.
  - `setTimeout`, `setInterval`, `queueMicrotask` and `MessageChannel` are removed before student code runs.
  - `Date` and `performance` stay native and are documented as non-deterministic, so time-budgeted search still works.
  - Nothing else is guaranteed, and other globals may be absent on the future server.
- **Reserved global names**: `decideMove`, `init` and `Arena`. Any future platform global must be *configurable*. There is **no helper library in v1**.
- The load check uses a throwaway context. **Every Start or Restart creates a fresh context** seeded from that game's seed. Recreated contexts are seeded from (game seed, role, count of contexts created so far in this game).
- Sandbox harness core: one pure `loadAgentSource(text, globals)` used by both the Worker harness and a Node executor (`vm.createContext`). AC-20, AC-28 and AC-29 seeding then become `unit`. An optional test-only executor on `node:worker_threads` adds no dependency and gives real termination.
  - The fake executor must `structuredClone` in both directions.

## 5. Timeouts and the host (owner: fallback, keep state)
- **Rewrite AC-24**:
  - Decision time is measured **inside the sandbox**, around `decideMove`. Take a reference to `performance.now` before student code loads.
  - A decision is on time if the measured time is at or under the timeout **and** the reply arrives within timeout + 25 ms.
  - Otherwise that tick uses fallback `timeout` and the late reply is discarded (check the context generation and request id). The context is **not** terminated.
  - While the context is still busy, no new request is sent, and each such tick uses the `timeout` fallback without waiting.
  - Hard limit: max(1,000 ms, 10× timeout). Past it the context is terminated, its state is lost, and it is recreated with `init(reason:"recovered")`.
  - **Disable after 3 consecutive terminations.** Only ticks where the algorithm was called count; any non-timeout answer resets the count; frozen and manual ticks leave it unchanged.
  - If recreation fails mid-game, the agent shows Error and stays on fallback for the rest of the game.
- **Host stalls are not charged to students.** If the timer fires more than 20 ms late, process any replies already waiting first. Log a System `host_stall` event.
- Ban `alert`, `confirm` and `prompt`. All confirmations use `<dialog>`, and the game keeps ticking under the dialog.
- **AC-23 / Pause** (OQ-1): Pause is acknowledged within 100 ms ("Pausing…"). With the default timeout the game is Paused within 250 ms; with a longer timeout, when the tick in progress completes (at most timeout + 25 ms). Stop and Restart discard the tick in progress at once and terminate contexts. Use a game-generation token so stale replies and queued interventions are dropped.
- **Restart (fixes the AC-10 vs AC-15 contradiction)**: Restart starts a new game with a new record, using the **current** settings, seed and loaded algorithms, on the **map snapshot from the last Start**. Confirm before Restart while Running or Paused. Disable Step while a step is resolving.
- Queued interventions: on Pause they apply immediately. On Stop, Restart or end they are discarded and each is logged as `intervention_dropped`. The UI shows a pending state (for example "Freezing…") until the event confirming it has applied arrives.
- **AC-69**: stream console output as it is produced; buffering until the reply loses it exactly on timeouts. The limit is about 5 lines per agent per tick.
- AC-31: document the `performance.now()` resolution (it can be 1 ms outside Chrome). Add a **Loading** status; Start is disabled while any agent is loading.

## 6. Reference E: action sources and fallback reasons (new, closed list)
- Sources: `algorithm | fallback | manual | frozen`.
- Reasons: `none, missing_function, load_error, init_error, invalid_return, exception, crashed, timeout, disabled, sandbox_unavailable`.
- For each reason give the status shown, and whether its event fires **once at onset** (persistent conditions such as `load_error`) or **per occurrence**.
- `protocol_error` is an event only: the forged message is discarded and the tick ends on time or as `timeout`.
- **Only `algorithm`-sourced actions count toward student metrics** (invalid moves etc.). GM manual moves are counted separately (FQ5).
- **Validation on the host is authoritative.** Coerce return values to primitives inside the worker. Handle `new String("UP")`, Proxies (DataCloneError) and rejecting Promises.
- Observation v1 adds `lastAction: {action, source} | null`.

## 7. Match record (experimental)
- `recordFormatVersion: "0.1.0"`, marked **experimental, no compatibility promise until the replay run**.
- The record stores **inputs only**:
  - per-tick actions with their source;
  - interventions in primitive form: setCells, setSpawn, teleport, freeze on/off, manual on/off, manual direction set, stop;
  - rejected interventions with their reason;
  - per-agent `{source: random|example|file, name, sha256}`.
- Each intervention is stamped `boundary = N`: applied after N completed ticks, with `seq` for order.
- Displacements, captures and rejections are **re-derived** on replay and never replayed.
- A tick is appended only after it resolves.
- Ready and Ended actions are session events with `tick: null`.
- **AC-52/53**: a key press or toggle is one GM event. Each tick's manual action lives **only** in the action list, with source `manual`. Drop the "teleport and any displacement it causes" clause.
- The initial map snapshot is deep-copied, and frozen in tests.
- **Make AC-54, AC-55 and AC-68 agree**: the in-memory full log is bounded (for example 100,000 events), and older events are dropped with a notice. Do not claim the record holds them.

## 8. Sandbox security (practice-grade)
- **AC-25 cannot be met by removing globals alone.** Add a Must AC: the app is served with a **Content Security Policy** that applies to sandbox contexts (blob-URL workers inherit it) and blocks script loading from, and connections to, other origins.
  - Note that `new Function` would need `'unsafe-eval'`; prefer a blob that concatenates the harness and the student script.
  - Vite dev HMR needs `ws:`.
- Delete capabilities from the real global **and its prototypes**, after capturing the harness's own `postMessage`.
- Add hostile fixtures for:
  - `import('https://…')`, `Function('return this')()`, `self.onmessage`, `self.close()`, `BroadcastChannel`;
  - `caches`, `navigator.storage`/OPFS, `WebTransport`, `setInterval` side-work.
- Reword the network check: "no request leaves the browser; devtools may list it as blocked".
- A gap found in one browser during QA is **documented** in the API docs, not fixed with a heavier sandbox.
- **Planning**: run a 1-day cross-browser spike (blob-worker CSP inheritance, `import()` blocking, prototype recovery, `terminate()` on `while(true){}`) **before** the sandbox ADR.
- Keep the map library in `localStorage`, which does not exist in workers.
- **Imported map JSON is untrusted**:
  - cap the file at 1 MB before parsing;
  - build the map field by field (no `Object.assign`, because of `__proto__`);
  - require integer in-range coordinates and an integer `formatVersion`.

## 9. Map editing and live interventions
- **A stroke is one unit**:
  - preview during the drag, with line interpolation and pointer capture;
  - commit at pointer-up as **one intervention** (queued while Running, immediate while Paused);
  - apply all tile changes, skipping spawn cells, then resolve displacement once against the resulting map, Runner first then Virus, each avoiding the other's cell;
  - Fill is computed when it applies;
  - report rejections by outlining the affected cells, plus one message in a polite status region.
- **Undo** the last stroke or fill (Ctrl/Cmd+Z and a button). Undo is recorded as a new inverse intervention, so the record stays append-only.
- **Pointer modes**: Inspect (default), Edit(tool, mode), or Teleport-target(agent), with a visible mode label. Esc cancels. Teleport targets are validated when the teleport applies.
- **Save/Save as/Export after Start** captures the **authored map**: the Start snapshot plus GM edits, with eaten food restored (FQ4). Show a "Loaded"/"Modified" badge.
- Manhattan "nearest free cell" ignores walls, so it can place an agent in a sealed pocket. This is acceptable; document it.

## 10. UI (layout, input, rendering, accessibility, testability)
- **AC-45**:
  - target an **inner** viewport of at least 1280×720, also checked at 1280×600;
  - no vertical page scroll at that size, though columns may scroll internally with sticky headers;
  - below that size the page may scroll, but panels never overlap.
- **Control placement** (FQ3):
  - Settings go in a `<dialog>` opened from GM Controls;
  - the map library is a list inside Map Preview, which is **not** a minimap;
  - file actions and validation go in Map Editing Tools;
  - the Players panel is one comparison table (Runner and Virus columns), with an expandable row for fallback reasons;
  - the Event Log is about 150 px high and collapsible.
- **Keyboard**:
  - steering keys work **only while the maze has focus**; turning manual control on moves focus there and shows a steering banner;
  - match keys on `event.code` (AZERTY-safe); the last key in a tick wins;
  - a "Keyboard shortcuts" on/off switch covers `P` (WCAG 2.1.4);
  - `P` ignores modifier keys, form fields, open dialogs and IME input;
  - implement this as a pure `keyToCommand(...)`.
- **Rendering**:
  - timers drive ticks, and animation frames only paint;
  - the renderer reads an immutable per-tick snapshot that carries jump flags;
  - tween for the shorter of the tick interval and about 100 ms, then hold; snap on capture, teleport, displacement or restart;
  - cache the static tile layer; use whole device pixels per cell; handle pixel-ratio changes;
  - **no flashing** cues (WCAG 2.3.1); show a countdown ring for vulnerability;
  - wrap each frame in try/catch.
- Correct the **background-tab** wording (prd.md lines ~42 and ~338): hidden tabs throttle timers to about 1/s, and Chrome drops to about 1/min after 5 minutes.
- **AC-31/46**: "shows the latest completed tick within 250 ms". Coalesce updates to one per frame and refresh metric text at about 4 Hz. Update text and attributes only; never rebuild controls (this keeps focus). AC-49 uses a single Pause/Resume toggle, or moves focus to the newly enabled button.
- **Event Log**:
  - rows from a ring buffer, appended once per frame, fixed height;
  - consecutive identical agent events are grouped with exact counts;
  - a "Jump to latest" button appears when the user has scrolled up;
  - `aria-live="off"`, plus a separate hidden announcer limited to one announcement per second.
- **File input** (the G1 practice loop):
  - reset `input.value` after every read so the same file can be picked again;
  - show the file name, size and load time;
  - warn when the file name suggests the other role.
- **Accessibility**:
  - the maze is focusable, with a grid cursor; Enter applies a tool or confirms a teleport target;
  - a polite region describes the cursor cell, and a "Describe positions" button announces both agents;
  - add the 3:1 non-text contrast rule to AC-71;
  - use `aria-disabled` with a visible reason, not bare `disabled`;
  - indicators are badges plus a change in sprite shape.
- **New Must AC**: UI decision logic lives in a `ui/model` layer that never touches the DOM (lint-enforced) and has Vitest tests in Node. Split AC-11: scheduler logic is unit-tested with a fake clock, and the ±10% rate over 30 s is a manual check.
- **AC-74** is promoted to Must, with a 50 ms long-task budget.
- `index.html` shows a static "run it with the start script" message, which the app removes on boot (because `file://` breaks module workers).
- Header links are built from package.json's `repository` field. Use the system font stack and inline SVG icons, so no font files need bundling.
- **Framework**: a Planning decision. The frontend review recommends vanilla JS on Vite, with Preact + signals as the hedge.

## 11. Public repo hygiene
- **AC-59**: licence = **MIT**. Contributions come in under the same licence, with no CLA.
- **AC-57** naming check: allowlist `docs/features/*/00-recon/**` and `state.json`. Later phase docs must not quote the source PRD's legacy name. The check also scans asset file names.
