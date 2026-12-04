# Implementation log — algorithm-battle-arena

Living log for the Developing phase, kept by the orchestrator. It records what was built, decisions made along the way, deviations from the plan and anything left partial. The planning docs are still binding; where this log adds a decision, the decision applies to all later tasks.

## Shared pass (orchestrator) — SH-1 … SH-8 · 2026-11-22

- **Files:** all 24 shared files written as specified in `02-planning/architecture.md` ("Shared file specifications"). `constants.js` is copied verbatim from api-contract "Shared types". `types.js` turns every listed type into a JSDoc typedef.
- **Install:** `npm install` on Node 26.13.1 (npm 11.20.0) with lockfileVersion 3:
  - vite 8.3.8
  - vitest 5.1.1
  - eslint 10.15.0
  - @eslint/js 10.0.1
  - globals 17.14.0
- **Checks:** lint, test (49) and check:naming are green on Node 26 and Node 22. `npm run build` stays red until FE-9 adds `index.html`, as expected.
- **Deviations:**
  - `check-naming.mjs` scans tracked **and** untracked, non-ignored files (`git ls-files --cached --others --exclude-standard`), so a local run also covers files not yet committed. The pattern is assembled from fragments so the script holds no literal copy of the legacy name.
  - npm 11 blocked the `fsevents` install script, an optional macOS file watcher used by Vite's dev server. It is left blocked, which is npm's secure default; Vite falls back to `fs.watch`.
  - The CI matrix uses an explicit `include` list: 3 OSes on `.nvmrc`, plus ubuntu on Node 22.13.
- **Node floor:** set to 22.13 rather than 22.12, because ESLint 10 needs `^22.13.0` (ADR-003).

## B1 — BE-1 sandbox spike (squad-backend) · 2026-11-22

- **Files:**
  - `engine/core/rng.js`, `runtime/sandbox/compose.js` and `runtime/sandbox/harness.js` (first cut);
  - `spike/sandbox/*`;
  - `test/engine/rng.test.js` and `test/sandbox/compose.test.js`.
- **Interruption:** the agent was cut off once by a usage limit and resumed from its saved state. No work was lost, and the dev server it started was stopped afterwards.
- **Owner run (OW-1):** Chrome 157 and Edge 158 passed 12/12. Firefox 160 and Safari 26.5 had CHECK rows, which the owner confirmed as CSP blocks from the console (`spike-owner-confirmations.md`). Firefox S10 fails. ADR-004 is **accepted with fallback F-S10**: Firefox shows "Syntax error (line unknown)".
- **Owner decisions arising from BE-1:**
  - **SB-1, "lock down first":** the harness is curried, `agentHarness(scope, rngAt)(studentFactory)`. Student text that escapes the factory therefore runs after lockdown, and `Math.random`/`crypto` throw until `boot`. api-contract §H.1 is updated; implemented in BE-18.
  - **SB-2:** after the seeded replacement is installed, `crypto` is also deleted from the prototype chain (§H.3 step 2). Implemented in BE-18.
  - **SB-3 (orchestrator call):** a top-level `return` in a student file is allowed, and reassigning `decideMove` after load has no effect. Both are documented in BE-24.

## B2 — BE-2 … BE-8 engine (squad-backend) · 2026-11-22

- **Built:**
  - map model and map file v1;
  - validation;
  - the original default map `maps/default.json`, "Pinwheel": 21×21, 4 pellets, 90° rotational symmetry. The orchestrator reviewed it as original;
  - config;
  - state, the canonical serializer, observation v1 and the fallback move;
  - displacement and interventions;
  - `resolveTick` (Reference B);
  - the `engine/index.js` entry;
  - the plain-node parity check (`test/support/headless-game.mjs`). The seed-20261121 game ends with `runner_out_of_lives` at tick 1128.
- **Checks:** lint 0, 443 tests in 18 files, naming pass. The orchestrator re-ran all three independently.
- **Additions beyond the plan:**
  - `test/support/engine-game.js`, a shared engine-only game driver;
  - a second property test that adds interventions;
  - a throughput test that also builds observations.
- **Contract clarifications decided by the orchestrator** (they bind B3 onwards):
  - **E-1:** engine `manual` primitives emit an internal event `{type: 'manual', role, data: {on, otherTurnedOff}}`. It is **not** a `game` log event. The runtime uses it only to fill the gm `manual` payload's `otherTurnedOff` and never forwards it into the Event Log as category `game`.
  - **E-2:** `capture` and `life_lost` fire only when the Runner is caught. A vulnerable Virus being caught emits `virus_captured` and `power_end`, but no `capture`.
  - **E-3:** in a swap capture, `capture.data.at` is the Runner's post-move cell. On a respawn, `displaced.data.from` is the occupied spawn cell.
  - **E-4:** an imported map name is trimmed, and must be 1–40 characters or it is replaced by the file name. It is never truncated.
  - **E-5:** `serializeMapFile` can write `"name": null`. **The session and UI must make sure a name is set before Save or Export** (FE / BE-15).
  - **E-6:** malformed primitives (unknown type, role or tile; non-integer coordinates; non-boolean `on`) throw `TypeError`. **The runtime validates every command argument first and returns `invalid_argument`**; it never lets engine `TypeError`s escape to the UI (BE-13, BE-15).
  - **E-7:** if a pellet is collected on the last vulnerable tick, the same tick emits `power_end` and then `power_start`. Accepted.
  - **E-8:** when no food is reachable, only `no_reachable_food` is reported and the `unreachable_food` warning is suppressed. `runner_unreachable_from_virus` has `role: null` and lists both spawns.
  - **E-9:** settings error codes: a wrong type, NaN or missing value gives `invalid_value`; ±Infinity gives `out_of_range`; a fraction gives `not_integer`.
  - **E-10:** the map file `too_large` check compares `text.length` (UTF-16 code units), exactly as §C says. Separately, the browser file adapter enforces the 1 MB **byte** cap on `File.size` before reading (FE-8).

## B3 — BE-9 … BE-16 runtime (squad-backend) · 2026-11-22

- **Built:**
  - fake time and the scripted executor;
  - the lifecycle machine, log events, match record 0.1.0 and metrics;
  - the sandbox protocol validator and agent-source checks;
  - the agent host (one test per test-strategy §5 timing scenario, #1–#21);
  - the intervention queue and authored map;
  - the tick loop;
  - the session façade, with `runtime/index.js` exporting exactly `createSession`, `replayRecord` and `LOG_EVENT_TYPES`;
  - engine-only replay. The AC-55 round trip is byte-identical.
- **Checks:** lint 0, 826 tests in 32 files (also green on Node 22), naming pass. The orchestrator re-ran them independently. 30 new files, all inside the backend bucket.
- **Agent's gap-filling choices accepted as written:**
  - Ready edits return `seq: null`.
  - Interventions issued during a Step are queued until it resolves.
  - Pause while starting stays "Pausing…" until boot finishes.
  - Event `tick` and `gameGen` stamping follows the agent's rule.
  - A fill with off-map coordinates returns `invalid_argument`.
  - The host applies its own console cap.
  - `createSession` throws `TypeError` on bad ports.
- **Orchestrator decisions on its open questions** (they bind B4 and the frontend):
  - **R-1:** executors (BE-18 `vm` and BE-21 Worker) rewrite **both** `onError.line` and `booted.line` from composed-script lines to student lines (subtract `studentLineOffset`; a result ≤ 0 becomes `null`). The host treats every line it receives as a student line. No contract change.
  - **R-2:** in Ready, `edit` and `undo` return `seq: null`. `engine/contract/types.js` is updated to `seq: number | null` (a JSDoc-only shared change, made by the orchestrator).
  - **R-3:** crash guard: after 3 crashes in a row with no decision reply, the next recovery is refused, so 2 recoveries actually happen; the status is then `crashed`/Error for the rest of the game. This matches test-strategy §5 #16.
  - **R-4:** Restart while a load check is still running is allowed and boots a game context as normal. No `agent_loading` error on Restart.
  - **R-5:** `fallbacksTotal` counts a Random agent's `none` ticks. The frontend shows the per-reason breakdown, and for a Random agent labels these "random moves", not "fallbacks".

## B4a — BE-17 … BE-21 sandbox and browser ports (squad-backend) · 2026-11-22

- **Interruption:** cut off by a usage limit just after starting, then resumed. Only `runtime/sandbox/compose.js` had been touched; nothing was lost.
- **Built:**
  - **BE-17:** `browser/platform/clock.js` and `browser/platform/scheduler.js` (free-function timers, `defer` = `setTimeout(fn, 0)`, no `requestAnimationFrame`).
  - **BE-18:** the curried harness (SB-1). `Math.random`, `crypto.getRandomValues` and `crypto.randomUUID` throw until `boot`. A missing factory gives `load_error`. SB-2 `crypto` prototype deletion. R-1 helpers `toStudentLine` and `mapBootedLine` in `compose.js`. The `vm` executor in `test/support/vm-executor.js`, whose contexts are shaped like a worker global and where `eval`/`Function` throw as under the CSP.
  - **BE-19:** 41 agent fixtures under `test/fixtures/agents/`, plus a README with one row per fixture.
  - **BE-20:** `spike/sandbox/RESULTS.md`, completely filled in. No leftover lockdown names in any browser. S8 found native `crypto` reachable through the prototype chain in all four browsers; SB-2 fixes this.
  - **BE-21:** `browser/sandbox/worker-executor.js`. One blob URL per program, the 4 most recent kept and older ones revoked, one classic Worker per context, R-1 line mapping, F-S10 handling, and `null` when a Worker can't be created.
  - **SB-1 escape proof:** the `}, expr, function () {` probe sees every denylisted name gone. The same probe under a non-lockdown harness sees them all, so the test is not vacuous.
- **Checks:** lint 0, 1004 tests in 39 files, naming pass. The orchestrator re-ran all three independently. 53 new files, all inside the backend bucket. Port 5173 free.
- **Deviations accepted:**
  1. `RESULTS.md` lists the four JSON files with byte counts and SHA-256 instead of pasting about 125 KB inline. The files themselves are committed, per the owner's evidence decision.
  2. `crypto` is deleted from the prototype chain at lockdown **and** after boot. This is stricter than §H.3, so §H.3 has been updated to match.
  3. The harness listeners are registered in the outer (lockdown) half. §H.3 step 3 has been updated.
  4. `spike.js` S8 is now stricter (it fails if native `crypto` is reachable through a prototype), and `SPIKE_VERSION` is 2.
  5. Robustness additions in the Worker executor:
     - Worker options `{type: 'classic', name: 'mazemind-<role>'}`;
     - callbacks that a non-conforming Worker fires inside `post()` are delivered later;
     - `messageerror` is ignored, so a lost reply becomes a timeout.
  6. `loadAgentSource` takes an optional third `options` argument (§H.4 updated).
- **Shared change by the orchestrator:** `test/lint/boundaries.test.js` now uses the curried harness shape for its clean sample.
- **Orchestrator decisions on the agent's open questions** (they bind B4b and the frontend):
  - **R-6:** a composed line past the end of the student's text, such as an unbalanced-brace error reported in the template suffix, is **clamped to the student's last line**. `composeAgentScript` also returns `studentLineCount`, and `toStudentLine(line, offset, lineCount)` clamps. Lines inside the harness still map to `null`. Implemented in B4b.
  - **R-7:** console output from the throwaway **load-check** context is discarded. Only its `loaded` event or its load error reaches the Event Log, so top-level `console` output appears once, from the game context. Implemented in B4b; api-contract §A (init paragraph) gets a sentence.
  - **R-8:** a Worker script that fails to load arrives as an empty message with no line, so it is shown as "Syntax error (line unknown)". It cannot be told apart from F-S10. This is accepted, and documented in BE-24: under our CSP (`worker-src blob:`) this only happens on a misconfigured host.
  - **R-9:** floating promise rejections under the `vm` executor are accepted. Fixtures handle their own promises, and spike S11 covers containment in real browsers.
  - **R-10:** re-running spike v2 in all four browsers is folded into OW-3. The Phase 4 `test-plan.md` gets a step for it.
  - **Documented in BE-24, not fixed:**
    - `addEventListener` stays available, so a student can read host messages (their own observations) but cannot reply.
    - Function declarations in deliberately escaped text can only break the agent's own context.
    - An escaped throw is worded as "Syntax error on line N: Uncaught …".

## B4b — BE-22 … BE-25, R-6, R-7 (squad-backend) · 2026-11-22 · backend exit

- **Built:**
  - **R-6:** `composeAgentScript` returns `studentLineCount`, and `toStudentLine` clamps to it. Both executors use it. The real V8 unbalanced-brace error now lands on the last student line.
  - **R-7:** the agent host drops `console` and `console_dropped` messages from the load-check context.
  - **BE-22:** `examples/runner.js`, a BFS nearest-food seeker that steers around a dangerous Virus, and `examples/virus.js`, a BFS chaser that runs away while vulnerable. Both are original.
    - Against the Random fallback under the standard test config, each makes zero fallbacks and zero invalid moves.
    - The slowest decision was 1.19 ms, against a 50 ms budget.
  - **BE-23:** `docs/map-format.md`. Its first JSON example round-trips byte for byte through the serializer.
  - **BE-24:** `docs/algorithm-api.md` (API 1.0.0) covers every AC-32 topic, plus F-S10, R-8, SB-3, `addEventListener`, escaped-text behaviour, the pre-boot placeholders, "practice only" and the per-browser gaps. It ends with a changelog.
  - **BE-25:**
    - **Purity test:** the AC-2 game is played through the session on fake time with every non-deterministic global stubbed to throw. Its hash equals the plain-node headless game's.
    - **Full-game test:** both examples on the vm executor reach an end, and the record replays identically.
- **Backend exit:** the orchestrator re-ran lint 0, 1042 tests in 43 files on Node 26.13.1 **and** Node 22.23.2, and the naming check (182 files). There are 8 new files plus 10 edited ones, all inside the backend bucket, and no ownership violations. Port 5173 is free.
- **Deviations accepted:**
  - `studentLineCount` counts lines the way an editor does: a final line break doesn't start a new line, and empty text is 1 line.
  - The map-format example uses the serializer's layout so it can round-trip exactly.
  - The docs and examples tests check more than the breakdown asked (doc versus engine tables, ESLint on the examples, replay reproducibility).
- **Orchestrator decisions on the agent's open questions:**
  - **R-11 (SB-3 meaning):** a bare top-level `return;` ends the file before `decideMove` is picked up, so the agent gets `missing_function`. Returning an object whose `decideMove`/`init` are used also works. This is the intended meaning of "allowed": nothing is unsafe, and code after `return` simply never runs. It is documented as built.
  - **R-12 (SB-2 gaps row):** **BE-26 is no longer optional.** After the R-10 spike re-run in OW-3, BE-26 rewrites the SB-2 row of "Known per-browser gaps" in `docs/algorithm-api.md`. It either removes the row or names any browser where native `crypto` is still reachable, along with any other gaps OW-3 reports.

## F1 — FE-1 … FE-8 UI model and browser adapters (squad-frontend) · 2026-11-22

- **Built:**
  - 16 DOM-free `ui/model` modules: controls (Reference C), pointer modes, pending, validation messages, keyboard, stroke, event store, announcer, players, status, tick rate, settings form, library, layout, render snapshot and `format.js`;
  - `browser/storage/local-storage.js`, plus `browser/files/read-file.js` and `browser/files/download.js`;
  - 17 test files plus `test/ui/fixtures.js`, 239 tests in all. Every module is also tested against a real `createTestSession`.
- **Checks:** lint 0; 1281 tests in 60 files on Node 26.13.1 and 22.23.2; naming pass (220 files). The orchestrator re-ran all three. 37 new files, all inside the frontend bucket; no existing file was changed. The build is still red (no `index.html`), as expected until FE-9.
- **R7 early warning:** at 1280×600 and DPR 1, a 31×31 map gets 11 device px per cell. That is above the 10 px threshold, but it is the tightest case.
- **Deviations accepted** (as reported):
  - extra files `ui/model/format.js` and `test/ui/fixtures.js`;
  - `downloadText` takes injected dependencies;
  - event-store grouping and separator rules;
  - keyboard matching rules;
  - pointer-mode rules;
  - the E-5 Save/Export flows (`needsName`, `overwrite`, `confirm_overwrite`);
  - Import asks before discarding unsaved changes;
  - library ordering and the "Unreadable map" rule;
  - UI-event payloads `map_exported {name, fileName}`, `map_duplicated {name, from}`, `map_saved {name}` and `map_deleted {name}`;
  - the labels "Take control" / "Release control" and "Teleporting…";
  - announcer de-duplication.
- **Layout contract for FE-9:** the `LAYOUT` page metrics in `ui/model/layout.js` are binding on `ui/dom/styles/app.css`: header 40, Event Log 150 (32 collapsed), left column 280, right column 300, gap 6, panel title 24, padding 6, border 1.
- **Orchestrator decisions on the agent's open questions** (they bind F2 and F3):
  - **F-1:** consecutive `host_stall` events of the same role stay grouped. The PRD edge case ("consecutive stalls are grouped") is upstream of data-model §8.
  - **F-2:** for `fallback` events with reason `timeout`, the grouping key **leaves out `payload.message`**, so a run of timeouts collapses into one row that shows the latest message. Other events keep the data-model §8 key. Implemented in F2, in `ui/model/event-store.js`; the runtime's message is unchanged.
  - **F-3:** `P` matches on `event.key`, the letter the user sees, which is kinder for WCAG 2.1.4. Steering stays on `event.code`.
  - **F-4:** exporting an unnamed map asks for a file name each time and does not name the working map. Save as stays the path for naming it. This works even when the library is unavailable.

## F2 — FE-9 … FE-12 shell and panels, F-2 (squad-frontend) · 2026-11-28

- **Built:**
  - **F-2:** timeouts group without their message. One existing test case was adjusted.
  - **FE-9:**
    - `index.html`: static `#boot-notice`, one stylesheet `<link>`, one module script, nothing inline;
    - `ui/dom/main.js`: the seed comes from `crypto.getRandomValues`; bundled maps and examples are loaded with `?raw` and hashed with SHA-256; the session runs on the browser clock, scheduler and Worker executor; the library uses localStorage;
    - `dom.js`, `frame-loop.js`, `icons.js` (original SVG built with `createElementNS`), `styles/app.css` (`LAYOUT` as custom properties) and `panels/header.js`.
  - **FE-10:** Game Status and Players.
  - **FE-11:** GM Controls, plus the confirm and settings dialogs.
  - **FE-12:** Map Editing Tools and Map Preview, plus the new-map and map-name dialogs.
  - **Extras:** `ui/dom/app-context.js`, `ui/dom/shortcuts.js`, `ui/dom/dialogs/dialog.js` and the interim `ui/dom/panels/placeholders.js`, which F3 deletes. New tests: `test/ui/frame-loop.test.js` and `test/ui/shell.test.js` (source rules plus `app.css` = `LAYOUT`).
- **Checks:** the orchestrator re-ran them. Lint 0; 1297 tests in 62 files; **`npm run build` green for the first time** (JS 187 KB, 59.5 KB gzipped); naming pass (242 files). 22 new files, all in the frontend bucket.
  - `dist/` contains no `<style>`, no `style=` and no inline script.
  - The only absolute URLs in `dist/` are the Repository link, the SVG namespace identifier, and the localhost instruction text in the boot notice.
  - Ports 5173, 4173 and 9333 are free, and no headless browser was left running.
- **Agent smoke test:** the agent drove headless Chrome over CDP from a throwaway scratchpad script. No dependency was installed and nothing was committed.
  - It ran on the production preview (production CSP) and on the dev server, with no CSP violation, console error or exception.
  - Layout: the maze box matches `LAYOUT` at 1280×600 and 1280×720, with no page scroll. It found and fixed one overflow bug, where hidden file inputs escaped the column scroller.
  - Both examples played in real Workers at 4× with 0 fallbacks.
  - This is evidence only. It does not replace OW-3.
- **Deviations accepted** (as reported):
  - The CSS loads through `<link>` (the ui/dom import rule allows only `.js`, `.json` and `.md`).
  - Visible disabled reasons are shown per control group, and each control also has `aria-describedby`.
  - The source picker sits above the table, with a separate "Load .js…" button.
  - The R-5 header reads "Random moves" or "Fallbacks".
  - The working-map name and badge sit in Map Editing Tools, beside Save and Export.
  - There is an "Inspect" button.
  - Save on a bundled map opens Save as with "‹name› copy".
  - Import confirms before discarding unsaved changes.
  - Map Preview reloads on the `storage` event.
  - The settings dialog has a "New random seed" button, a read-only "View settings" mode, and always prevents submit.
  - The thumbnail is sized through canvas attributes.
- **Orchestrator decisions on the agent's open questions:**
  - **F-5:** Freeze and Manual keep their action labels ("Freeze"/"Unfreeze", "Take control"/"Release control") with **no** `aria-pressed`. Changing the label and setting `aria-pressed` are alternatives; never use both. The visual `is-on` mark and `aria-busy` while pending stay.
  - **F-6:** the docs link keeps pointing at `blob/main/docs/algorithm-api.md`. It returns 404 only until merge, and in the app the FE-15 dialog opens instead; the link remains the fallback.
  - **F-7:** the SVG namespace string `http://www.w3.org/2000/svg` is an identifier, not a request, so it passes the FE-16 "no other origin" rule. FE-16's check must allow exactly this string plus the Repository URL.

## F3 — FE-13 … FE-16 maze, Event Log, docs dialog, hardening (squad-frontend) · 2026-11-28 · frontend exit

- **Built:**
  - **FE-13 Maze panel** (`ui/dom/panels/maze.js`), with a focusable canvas, whole device pixels, stroke capture with a preview, hover, teleport by click or Enter, the grid cursor with a live region, "Describe positions", the steering banner, and DPR re-layout.
  - **Renderer** (`render/maze-renderer.js`, `render/tiles.js`, `render/sprites.js`): a cached tile layer with per-cell redraw, overlays, and tween/snap from the FE-7 snapshots, wrapped in a per-frame try/catch.
  - **FE-14 Event Log:** windowed rows, follow and "Jump to latest", filters, collapse, and the FE-4 announcer wired in.
  - **FE-15 docs dialog:** both docs via `?raw`, shown in tabs.
  - **FE-16:** the `shell.test.js` hardening checks.
  - **Extra:** `ui/model/maze-describe.js` plus its test.
  - **Deleted:** `ui/dom/panels/placeholders.js`.
- **Art (AC-56), all original:**
  - Walls are bevelled slate blocks.
  - Food is amber diamonds, and power pellets are faceted hexagons.
  - The Runner is a teal rhombus with a heading chevron. The Virus is a spiked core; when vulnerable it becomes a hollow core with retracted spikes, plus a crack badge and a steady countdown ring.
  - Frozen has an ice frame and a snowflake badge. Manual has steering arrows and a d-pad badge.
  - Nothing blinks. `CREDITS.md` already covers original art, so no change was needed.
- **Checks:** the orchestrator re-ran them independently. **`npm run verify` exits 0:**
  - lint 0;
  - 1310 tests in 63 files, also green on Node 22.23.2;
  - build: JS 245 KB / 81 KB gzipped, CSS 16 KB;
  - naming pass (249 files).
  The only absolute URLs in `dist/` are the Repository URL and the SVG namespace (F-7). Ports 5173, 4173 and 9333 are free, and no headless browser is left running.
- **Agent smoke run** (headless Chrome over CDP from a scratchpad script; nothing installed or committed): no CSP violation, console error or exception on the preview or the dev server. It fixed a DPR-only re-layout bug. It confirmed:
  - a gap-free fast drag, Undo, cursor and steering;
  - teleport;
  - the vulnerable-plus-frozen badges;
  - the log follow, filters and collapse;
  - the docs dialog;
  - 4× for 10 s with no long task.
  This is indicative only; OW-3 decides.
- **Deviations accepted** (as reported):
  - the steering banner is a pill in the Maze title bar;
  - teleport commits on pointer-up over the same cell;
  - rejected cells get a steady outline plus a cross for 3 s, and a 4 s message area;
  - the cursor shows only while the maze has focus;
  - a DPR polling fallback;
  - the boot notice names `localhost:5173` without a scheme, which keeps F-7 exact;
  - Event Log filters are `aria-pressed` toggles;
  - render errors are reported once per page.
- **Open item for the owner (cosmetic):** the vulnerable Virus reads as a "pink cog". The change is isolated to `drawVirus` in `ui/dom/render/sprites.js`, so the owner can judge it during OW-3.

## Developing close-out · 2026-11-28

- **Ownership check:** every changed path, classified against `state.ownership`:

  | Bucket | Paths |
  |---|---|
  | backend | 138 |
  | frontend | 66 |
  | shared | 24 |
  | phase docs | 6 |
  | **unowned** | **0** |

  Per-batch snapshot diffs found no engineer edit outside its bucket. `ownership.violations` = [].
- **Public-repo hygiene scan** of every file that would be committed: no personal email, no secrets, no absolute local paths. The one finding, `state.json` `repo_root` set to an absolute home path, is now `"."`. The earlier commits 9aeb48f and 133b795 still contain that path, and neither has been pushed.
- **SH-9:** the local part is done (`npm run verify` green). CI green on a PR head, and the AC-91(c) PR checklist, need a push and a PR. Both are carried to Release; the owner pushes, and the orchestrator never does.
- **Carried to later phases:**
  - OW-2 (repository settings), OW-3 (manual QA in 4 browsers, including the R-10 spike re-run), OW-4 (CI red paths);
  - BE-26 (mandatory per R-12);
  - Phase 4 `test-plan.md`.

## Release-phase fixes (squad-frontend) · 2026-12-04 … 2026-12-05

- **QA-F1** (found by the owner at M-02 step 7): status messages in Players, Map Editing Tools, Map Preview and GM
  Controls were appended at the end of their panels, so in the scrolling left column a rejection could render out of
  view. The status lines now sit directly under the controls that trigger them, and `statusRegion` scrolls a
  non-empty message into view (`block: "nearest"`, no focus change). Guard in `test/ui/shell.test.js`. Commit
  `ca51c4b`.
- **QA-3** (owner decision (b), 2026-12-05): the vulnerable Virus read as a "pink cog" (eight even, thick stubs around
  a hollow ring). It now breaks up instead: pale, a zig-zag crack across a filled core, no knobs, spikes snapped at
  uneven lengths or missing, and two loose broken tips on cells of 14 device px and up. The normal Virus is
  pixel-identical to before. The crack badge and the countdown ring are unchanged, and nothing animates on its own.
  The change is isolated to `drawVirus` and a private `drawBrokenVirus` in `ui/dom/render/sprites.js`. New
  tests in `test/ui/sprites.test.js` (a fake 2D context) check that some spikes are missing, the lengths are uneven,
  the core is cracked, the sprite stays inside the ring, and the change is in shape, not only colour (AC-48). Four of
  them fail against the old sprite. Still original art (AC-56): no ghost or arcade shapes. `CREDITS.md` already
  covers it.
