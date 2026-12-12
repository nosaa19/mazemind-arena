# QA test cases

The maintained catalogue of browser-level QA cases for MazeMind Arena. It takes over from the manual QA checklist in
`docs/features/algorithm-battle-arena/04-testing/test-plan.md` (M-01 … M-17), which stays as the record of that
feature's Phase 4. How to run these cases, record a run, and add, change or retire a case: [`README.md`](README.md).

## Conventions

- **Case IDs** are `QA-<AREA>-<NN>`. They are stable, and never reused, even after a case is retired.
- **Automation** is given per step:
  - **auto:** the driver (`npm run qa:browser`) runs the step and checks the expected result;
  - **human:** a person must judge it (look, originality, speech, smoothness), even when the driver captures evidence
    such as a screenshot or a measurement;
  - **not driven:** a person must carry the step out by hand; the driver does not do it.
- **Targets:** *hosted* is the deployed site, <https://mazemind.naufal-sa.id> (see `docs/deploy.md`); after every deploy,
  QA-SANDBOX-02 and QA-BOOT-01 run there with `--base-url`.
- *dev* is `npm start` on <http://localhost:5173>; *preview* is `npm run build && npm run preview` on
  <http://localhost:4173>. A case with both targets is run on each. The run-report rows for preview are suffixed
  "(preview)".
- **Viewports** are inner viewports. "1280×600 (re-confirm)" means a short re-check is enough there, because the case
  does not depend on the viewport.
- **Fixtures** are the files in `test/fixtures/agents/`. Their expected reasons and statuses are in that folder's
  `README.md`.

## Areas

| Area | Covers |
|---|---|
| BOOT | First load, the default game, page lifecycle |
| LOAD | Loading algorithms: examples, files, load errors, size cap, picker |
| PLAYERS | The Players table and Game Status |
| LAYOUT | Page layout at the target sizes, header, theme |
| LIFECYCLE | Start, Pause, Resume, Step, Stop, Restart, confirmations, disabled reasons |
| MAP | Map editing, library, import and export |
| SETTINGS | The settings dialog and the seed |
| SANDBOX | Student code in Workers: fixture pass, hostile fixtures, CSP, the sandbox spike |
| RENDER | Maze rendering, badges, device pixel ratio |
| INTERVENE | Teleport, freeze, manual control, queued and dropped interventions |
| PERF | Tick rate, the actual-rate display, long tasks |
| A11Y | The Event Log, keyboard operation, live regions, contrast |
| TEAM | The Virus team: number, speed and release of the Viruses, the Virus picker, team statuses |
| REPO | A clean checkout, the build, opening from disk |
| CI | The CI workflow's red paths |

## Mapping from the feature checklist

| Legacy (test-plan.md) | Case ID | Title |
|---|---|---|
| M-01 | QA-BOOT-01 | First load, a game with no student code, back/forward cache |
| M-02 | QA-LOAD-01 | Loading algorithms |
| M-03 | QA-PLAYERS-01 | Players table and Game Status |
| M-04 | QA-LAYOUT-01 | Layout at the target sizes |
| M-05 | QA-LIFECYCLE-01 | Lifecycle controls, confirmations and dialogs |
| M-06 | QA-MAP-01 | Map editing |
| M-07 | QA-MAP-02 | Map library, import and export |
| M-08 | QA-SETTINGS-01 | Settings dialog and seed |
| M-09 (and M-09P) | QA-SANDBOX-01 | Agent fixture pass |
| M-10 | QA-RENDER-01 | Maze rendering |
| M-11 | QA-INTERVENE-01 | Teleport, freeze and manual control |
| M-12 (and M-12P) | QA-SANDBOX-02 | Hostile fixtures, network and CSP |
| M-13 (and M-13P) | QA-PERF-01 | Tick rate and long tasks |
| M-14 | QA-A11Y-01 | Event Log, keyboard and accessibility |
| M-15 | QA-REPO-01 | Clean checkout and opening from disk |
| M-16 | QA-CI-01 | CI red paths on throwaway branches |
| M-17 | QA-SANDBOX-03 | Sandbox spike re-run |

---

## QA-BOOT-01 — First load, a game with no student code, back/forward cache

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| BOOT | M-01 | AC-9, AC-17, AC-44; review finding CR-1 | dev | 1280×720; 1280×600 (re-confirm) | active | `scripts/qa/cases/01-core.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | Open the app in a fresh profile or a private window. **Expected:** the static boot notice disappears. The maze shows the default 21×21 map, "Pinwheel", with 4 power pellets. Both Players columns show "Random (default)". Game Status shows Ready and a seed between 0 and 4294967295. | auto |
| 2 | Look at the Validation list in Map Editing Tools. **Expected:** no errors and no warnings, and Start is enabled. | auto |
| 3 | Press **Start** at 1×. **Expected:** Running; the tick climbs about 8 per second; both agents move. | auto |
| 4 | Watch for 20 s. **Expected:** both columns stay "Random (default)"; the disclosure reads "Random moves" (not "Fallbacks"); no uncaught error in the console. | auto |
| 5 | Open **View settings** (read-only while Running) and read Maximum ticks. **Expected:** 3,000. Close it. | auto |
| 6 | Set the speed to 4× and wait for the end. **Expected:** Game Status shows Ended with a reason (Runner out of lives, all food collected, or time limit); the Event Log has a game-over row with the same reason; no winner is declared. | auto |
| 7 | Reload. **Expected:** a new seed, Ready, both agents Random. | auto |
| 8 | **Back/forward cache (CR-1):** start a game, open another page in the same tab, then press Back. In Chrome and Edge, DevTools → Application → Back/forward cache → "Test back/forward cache" also works. **Expected:** either the page is restored and its controls still work (Pause, Resume and Stop are accepted, the tick moves), or it reloads fresh in Ready. **Fail** if it is restored with every control dead. | auto |

## QA-LOAD-01 — Loading algorithms

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| LOAD | M-02 | AC-20, AC-30; finding QA-F1 | dev | 1280×720; 1280×600 (re-confirm) | active | `scripts/qa/cases/01-core.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | In Ready, choose **Nearest-food seeker (example)** for the Runner and **Team chaser (example)** for the Virus. **Expected:** each shows "Loading", then "OK", with the example's name. Start is disabled with "Agent loading" while a check runs. | auto (the Loading phase of a built-in example is often too short to observe) |
| 2 | Press the Runner's **Load .js…** and pick `examples/runner.js`. **Expected:** "Loading", then "OK"; the Algorithm row shows `runner.js`, and the Source row its size and load time ("File · 3.4 KB · loaded in … ms"); the Event Log shows a Runner "Loaded" row. | auto |
| 3 | Pick the same file again. **Expected:** it is read again, and a second "Loaded" row appears. | auto |
| 4 | Load `examples/virus.js` into the **Runner** slot. **Expected:** a warning that the file name mentions the Virus; Start stays enabled. | auto |
| 5 | Load the `syntax-error.js` fixture. **Expected:** Error, "Syntax error on line 4 …". In Firefox: "Syntax error (line unknown)" (F-S10, documented). | auto |
| 6 | Load `import-statement.js`, then `export-statement.js`. **Expected:** Error, with "ES modules are not supported…" (line 1 for the import). | auto |
| 7 | Create a file over 256 KB in a temporary folder (for example `node -e "require('fs').writeFileSync(require('os').tmpdir()+'/big.js','function decideMove(){return \"STAY\"}\n//'+'x'.repeat(262200))"`) and load it. **Expected:** rejected at once, with no "Loading" phase. The size message ("… an algorithm can be at most 256 KB (262,144 bytes).") appears right under the Load buttons and is visible without scrolling (QA-F1). | auto |
| 8 | Press **Load .js…** and cancel the picker. **Expected:** nothing changes. | auto (Cancel is simulated by supplying no file) |
| 9 | Set both agents back to Random. **Expected:** "Random (default)" for both. | auto |
| 10 | **Getting started:** under the pickers, read the help line, then click **runner.js** and **virus.js**. **Expected:** the line says each role is played by a JavaScript file and links the Algorithm API docs (the link opens the in-app docs); each button downloads a commented starter that moves at random, identical to `examples/starter-<file>`, with a message to edit it and load it back. Loading the downloaded `runner.js` with **Load .js…** gives OK. | auto |

## QA-PLAYERS-01 — Players table and Game Status

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| PLAYERS | M-03 | AC-31, AC-46 | dev | 1280×720 and 1280×600 | active | `scripts/qa/cases/01-core.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | Load both examples and Start at 1×. | auto |
| 2 | **Expected Players rows** (Runner and Virus columns): algorithm and source; status; decisions; average and maximum decision time in ms to 1 decimal place; total fallbacks (or "Random moves") with an expandable per-reason breakdown; invalid moves; timeouts; terminations; GM manual moves; captures for the Virus only. | auto |
| 3 | **Expected Game Status:** state; tick of the maximum; score; lives; food left of the total; speed; seed; power pellets on or off (with the vulnerable ticks left while active). | auto |
| 4 | Watch the tick against the Players decision count. **Expected:** both follow the game within about a quarter of a second; the metric text refreshes about 4 times a second with no flicker. | auto |
| 5 | Press Tab until **Pause** has focus, then wait 10 s. **Expected:** the focus ring stays on Pause while the metrics update. | auto |
| 6 | Press **Restart** and confirm. **Expected:** the metrics reset and the tick restarts. | auto |

## QA-LAYOUT-01 — Layout at the target sizes

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| LAYOUT | M-04 | AC-45 | dev | 1280×720 and 1280×600; 1024×600 for step 8 | active | `scripts/qa/cases/02-layout-lifecycle-map.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | In Ready, run `document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight` in the console. **Expected:** `true` (no page scroll). | auto |
| 2 | **Expected panels:** a header with "MazeMind Arena" and the links "Control Center", "Algorithm API docs" and "Repository"; a left column with Game Status, Players and Map Preview, top to bottom; the maze in the centre; a right column with GM Controls above Map Editing Tools; a full-width Event Log at the bottom, about 150 px high. | auto |
| 3 | Click **Algorithm API docs**. **Expected:** a documentation dialog with the tabs "Algorithm API" and "Map format". Esc closes it. | auto |
| 4 | Hover **Repository**. **Expected:** it points to the `repository` URL in `package.json`, on GitHub. | auto |
| 5 | Collapse the Event Log, then expand it. **Expected:** it shrinks to about 32 px and the maze grows; expanding restores it. | auto |
| 6 | Start a game, expand the Players fallback breakdown and scroll the left column. **Expected:** the column scrolls inside itself, panel titles stay sticky, and the page does not scroll. | auto |
| 7 | Repeat steps 1 to 6 at the other target viewport. | auto (run with `--viewport`) |
| 8 | Resize to 1024×600. **Expected:** the page may scroll, but no regions overlap. | auto |
| 9 | Check the theme: dark with a yellow accent, the system font, inline SVG icons, and no font files in the Network panel. | auto (colours, font stack and requests are measured) + human (the look) |

## QA-LIFECYCLE-01 — Lifecycle controls, confirmations and dialogs

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| LIFECYCLE | M-05 | AC-12, AC-23, AC-49, AC-65, AC-89 | dev | 1280×720; 1280×600 (re-confirm) | active | `scripts/qa/cases/02-layout-lifecycle-map.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | Start at 1× with the Random agents and click **Pause**. **Expected:** Paused, with the toggle reading **Resume**, within a quarter of a second. (Random agents answer at once, so "Pausing…" is usually too brief to see here; step 4 shows it.) | auto |
| 2 | While Paused, wait 5 s. **Expected:** the tick does not move. | auto |
| 3 | Click **Step** three times. **Expected:** the tick goes up by exactly 1 each time, and the state stays Paused. | auto |
| 4 | Settings can be changed only in Ready or Ended, so **Stop** the game first (confirm). Set the decision timeout to 1,000 ms, load the `loop-decide.js` fixture as the Runner, and press **Restart** (Start is unavailable in Ended). **Pause** at once, during tick 0. **Expected:** "Pausing…" shows until tick 0's decision times out (about 1 s), then Paused. Now keep the game Paused for more than 10 s after the Restart, then press **Step** twice. **Expected:** the first Step resolves at once; the second Step waits about a second, and while it does, Step is unavailable with the visible reason "A step is still resolving". *Why two steps:* a context that is still busy gets the `timeout` fallback at once, without waiting (AC-24). Only after the 10 s hard limit is the context terminated, and the first Step only boots the recovered context. The second Step then sends a fresh request, and that one waits. | auto |
| 5 | **Resume**, then click **Stop**. **Expected:** a confirmation `<dialog>` opens. | auto |
| 6 | With the dialog open, watch Game Status for 5 s. **Expected:** the tick keeps advancing under the dialog (AC-89). | auto |
| 7 | **Cancel.** **Expected:** still Running. Click **Stop** again and confirm. **Expected:** Ended ("Stopped by the GM") at once, keeping the last completed tick. | auto |
| 8 | **Restart** from Ended. **Expected:** no dialog, and a new game starts. Restart while Running: **expected** a "Restart the game?" dialog. | auto |
| 9 | Check the unavailable controls. **Expected:** each has a visible reason and `aria-disabled="true"`: in Ended, Start says "The game has ended — use Restart"; while Running, Step says "Pause the game first"; in Ready, Stop says "Start a game first". No native `alert`, `confirm` or `prompt` appears in this case. | auto |
| 10 | Restore the decision timeout to 50 ms. | auto |

## QA-MAP-01 — Map editing

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| MAP | M-06 | AC-34, AC-35, AC-40, AC-86, AC-87; review finding CR-3; finding QA-F1 | dev | 1280×720 and 1280×600 | active | `scripts/qa/cases/02-layout-lifecycle-map.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | In Ready, press **New**, enter 7 × 7 and create it (discard unsaved changes if asked). **Expected:** a Wall border and a Path interior, with no spawns and no food; the Validation list shows errors; Start reads "Fix N map errors", where N is the number listed. | auto |
| 2 | Enter 4 × 4, then 32 × 32, in the New map dialog. **Expected:** both refused with "Must be a whole number from 5 to 31". | auto |
| 3 | Choose **Food**. **Expected:** the pointer label reads "Edit — Food · Draw", and the tool and mode are marked. Hovering the maze highlights the cell under the pointer. | auto |
| 4 | Drag fast diagonally across the interior. **Expected:** a preview while dragging, no gaps along the line, and on release **one** "Food stroke: N cells changed" row. | auto |
| 5 | Choose **Runner spawn** and click an interior cell, then **Virus spawn** and another. **Expected:** a single click places each; Draw, Erase and Fill are unavailable ("Placement tools place with a single click"). | auto |
| 6 | With **Virus spawn**, click a Wall cell. **Expected:** rejected; the cell is outlined; one message appears under the Map actions. | auto + human (the outline's look, by screenshot) |
| 7 | With **Wall** and **Draw**, drag across a spawn cell and two other cells. **Expected:** the spawn cell is rejected and outlined, the others become Wall, and one message appears. | auto |
| 8 | With **Path** and **Fill**, click a region. **Expected:** the 4-connected region changes in one edit. **Erase** a Food cell: it becomes Path. | auto |
| 9 | Press **Undo**. **Expected:** the last stroke or fill is reverted, and Undo then reads "Nothing to undo". Make a stroke, then press Ctrl+Z (Cmd+Z on macOS) with focus outside a text field. **Expected:** reverted. | auto |
| 10 | Press Esc. **Expected:** the pointer label returns to Inspect, and clicks on the maze change nothing. | auto |
| 11 | Load the default map again, Start at 0.25×, and with **Wall** click an empty cell while Running. **Expected:** an outlined *pending* stroke until the next tick boundary, where it applies. | auto (the edit row appears at the boundary) + human (the pending outline, by screenshot) |
| 12 | Pause, Step until the Runner is off its spawn, then draw Wall on the Runner's cell. **Expected:** it applies at once; the Runner moves to the nearest free cell; a Game "Runner displaced" row is logged. **Undo:** the cell reverts and the Runner is **not** moved back. | auto |
| 13 | **Rejected edit after idle:** with a game Paused, leave the tab in front and untouched for 60 s. Then, with **Wall** in **Draw**, click the Runner's or the Virus's spawn cell, and move the pointer away. **Expected:** the rejection message appears right under the Map actions and stays visible (QA-F1); the maze shows a steady red outline with a cross on the cell for about 3 s, then it clears; nothing blinks. **Fail** if the outline never appears or vanishes at once. *(CR-3, the maze message timer, cannot be reached by hand: a rejected edit is reported in Map Editing Tools. `test/ui/shell.test.js` covers it.)* | auto |
| 14 | Stop the game. **Expected:** editing tools are unavailable in Ended, with the reason "Map editing is not available after the game ends". | auto |

## QA-MAP-02 — Map library, import and export

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| MAP | M-07 | AC-41, AC-42, AC-47, AC-70 | dev | 1280×720; 1280×600 (re-confirm) | active | `scripts/qa/cases/03-library-settings.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | Map Preview lists bundled maps first, then saved maps. Select the default map. **Expected:** a thumbnail with its name, size and food count; Load, Duplicate and Delete; Delete unavailable ("Bundled maps are read-only"). | auto |
| 2 | Edit the working map, then **Save as** "QA one". **Expected:** it appears in the library; the badge reads "Loaded", then "Modified" after another edit. | auto |
| 3 | **Save as** "QA one" again. **Expected:** a "Replace saved map?" dialog; confirming replaces the entry. | auto |
| 4 | **Duplicate** "QA one" twice. **Expected:** "QA one copy", then "QA one copy 2". | auto |
| 5 | **Delete** "QA one copy 2". **Expected:** a "Delete this map?" dialog, then it is gone. | auto |
| 6 | Reload. **Expected:** "QA one" and "QA one copy" are still listed. | auto |
| 7 | Start a game on "QA one", let the Runner eat some food, draw one live Wall, then **Save as** "QA authored". **Expected:** the saved map has the live Wall, and its food count equals the original (eaten food restored). | auto |
| 8 | **Export** the working map, Stop, then **Import** the downloaded file. **Expected:** a `.json` file downloads; the import message names it; the state is Ready; the map is identical. | auto |
| 9 | Edit without saving, then press Load (or New, or Import). **Expected:** a "Discard unsaved changes?" `<dialog>` first (AC-70). | auto |
| 10 | Create in a temporary folder outside the repository, and import each: a malformed file (`{"formatVersion": 1,`), an oversized one (1,048,577 bytes), and a copy of `maps/default.json` with `"__proto__":{"polluted":true}` inserted after the first `{`. **Expected:** the first two are rejected whole, with a message, and the map is unchanged; the third imports, and `({}).polluted` is `undefined` afterwards. | auto |
| 11 | Block site data for `localhost` (Chrome and Edge: Site settings, "Don't allow sites to save data"; Firefox: Cookies and Site Data, Manage Exceptions; Safari: "Block all cookies") and reload. **Expected:** Map Preview says "Map library unavailable — use Export"; Save says the library is unavailable; Export and Import still work; the game plays. Undo the setting afterwards. | not driven |

## QA-SETTINGS-01 — Settings dialog and seed

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| SETTINGS | M-08 | AC-15, AC-16 | dev | 1280×720; 1280×600 (re-confirm) | active | `scripts/qa/cases/03-library-settings.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | In Ready, open **Settings** and save Initial lives 0, then 10, 2.5 and empty. **Expected:** each time, "Initial lives must be a whole number from 1 to 9." inline, and nothing applies. | auto |
| 2 | Save Seed 0, then 4294967295, then 4294967296. **Expected:** the first two are accepted and shown in Game Status; the third is refused with "from 0 to 4,294,967,295". | auto |
| 3 | Set Maximum ticks to Unlimited. **Expected:** Game Status shows the tick with no maximum ("N / no limit"). | auto |
| 4 | Start, then open **View settings**. **Expected:** read-only, with "Settings can be changed in Ready or Ended". Change the speed: it applies from the next tick (2×: about 32 ticks in 2 s). | auto |
| 5 | Stop, set Initial lives to 7, and Restart. **Expected:** 7 lives and the **same seed**. | auto |
| 6 | Note the Runner's positions over the first 5 ticks after Restart (Step from a Pause, with Describe positions), then Restart and repeat. **Expected:** the same positions. | auto |

## QA-SANDBOX-01 — Agent fixture pass

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| SANDBOX | M-09 | AC-19, AC-23, AC-24, AC-27, AC-28, AC-29, AC-80, AC-81 | dev and preview | 1280×720 | active | `scripts/qa/cases/04-sandbox.mjs` |

Load each fixture as the **Runner** (the Virus stays Random) and Start at 1×. **Expected for every fixture:** the game
keeps ticking until Stop or its end; the Virus is unaffected; no uncaught error from the app in the console; the
Players status and the Event Log reason match `test/fixtures/agents/README.md`.

| # | Step and expected result | Automation |
|---|---|---|
| 1 | **Fallback reasons:** `decide-throws` and the ten `invalid-*` fixtures. **Expected:** the stated reason on every tick, status Fallback, identical consecutive rows grouped ("fallback: invalid_return ×22"). `invalid-promise-rejected` causes no "Uncaught (in promise)". | auto |
| 2 | **Load errors:** `empty` and `no-decide` give `missing_function`, Error; `top-level-throw` gives "Top-level code threw: … (line 4)"; `loop-top-level` shows "Loading" for about 2 s, then "Top-level code ran past the 2,000 ms load budget.", Error, and the page stays responsive. | auto |
| 3 | **init:** `init-throws` gives `init_error`, Error; `loop-init` makes tick 0 wait at most about 2 s, then `init_error` for the game; `init-reason` logs `start` at Start and at Restart. | auto |
| 4 | **Top-level variables:** `call-counter` counts up; call 3 is a `timeout` and the count carries on; call 6 hangs, so about 1 s later there is a "terminated" row, then a "recovered" row, and the count restarts at 1. It is never disabled. | auto |
| 5 | **Infinite loop:** `loop-decide` gives `timeout` on every tick, "terminated" with streaks 1, 2 and 3 about a second apart, "recovered" twice, then "Disabled — timeouts" with `fallback: disabled` once. Throughout, Pause reaches Paused within a quarter of a second, and Stop ends the game within a quarter of a second. After Stop, no browser process stays near 100% of a CPU core. | auto + human (CPU use, in the OS activity monitor) |
| 6 | **Seeded randomness:** `seeded-random`. Note the logged draws, Stop, then Restart. **Expected:** identical draws and moves. | auto |
| 7 | **Globals:** `globals-check` logs "globals-check: ok"; status OK. | auto |
| 8 | **Observation:** `mutate-observation` stays OK, with no `exception`. | auto |
| 9 | **Slow:** `slow-sometimes` times out on every 10th decision and keeps its context; status OK between those ticks. | auto |
| 10 | Load `loop-decide` as the **Virus** and `call-counter` as the Runner. **Expected:** both behave as above, independently. Every Virus runs its own copy (4 by default), so each Virus is terminated 3 times ("Virus 1: Terminated …" to "Virus 4: …") before the Virus column shows "Disabled — timeouts". | auto |

## QA-RENDER-01 — Maze rendering

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| RENDER | M-10 | AC-14, AC-48, AC-56 | dev | 1280×720 and 1280×600 | active | `scripts/qa/cases/05-render-intervene.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | In Ready on the default map. **Expected:** Wall, Path, Food and Power Pellet are distinguishable, and both empty spawns are visible and distinct. | auto |
| 2 | **Originality (AC-56):** the Runner is a teal rhombus with a heading chevron; each Virus is a spiked core in its own colour (magenta, violet, coral, lime) with its number on the core; walls are bevelled slate blocks, food amber diamonds, pellets faceted hexagons. Nothing resembles an existing commercial maze game's characters, maze or branding. | human |
| 3 | Start, Pause, and **Freeze** Virus 1 (the Virus picked in GM Controls). **Expected:** an ice frame and a snowflake badge on Virus 1 only; its button reads "Unfreeze". **Take control** of the Runner. **Expected:** steering arrows and a d-pad badge. Both change the sprite's shape, not only its colour. | auto (the sprites change; the Virus 1 button reads Unfreeze; Players shows Manual for the Runner) + human (the badges' look, by screenshot) |
| 4 | Stop, make sure Power pellets is on (the default), Restart, and steer the Runner onto a pellet (manual control; click the maze before each direction key, because steering keys work only while the maze has focus). **Expected:** every Virus breaks up: it turns pale, a zig-zag crack splits its core, and its spikes are snapped off or missing (with loose broken tips on larger cells), plus a crack badge; a countdown ring shrinks; Game Status shows "On — Viruses vulnerable, N ticks left", counting down. | auto |
| 5 | **Cosmetic check (QA-3):** at 1× and 4×, does the vulnerable Virus read as "the Virus, now vulnerable", or as a "pink cog"? Record `reads well` or `pink cog` per browser. A `pink cog` verdict is a design note, not a failure; any change is isolated to `drawVirus` in `ui/dom/render/sprites.js`. | human |
| 6 | Over 10 s, watch for flashing. **Expected:** nothing flashes more than 3 times in any second. | human |
| 7 | Play both examples at 0.25×, 0.5×, 1× and 4×. **Expected:** every agent that keeps moving glides at a steady pace, with no stop between cells, although a Virus skips ticks for its speed. In a capture the two are seen to meet, then everyone is back on the spawns; food disappears when the Runner reaches it. Teleport, displacement and Restart **snap** with no slide. | human |
| 8 | Zoom to 125% and 200%. **Expected:** the maze re-lays out, cells stay whole device pixels, and nothing blurs. | auto (device pixel ratio 1.25 and 2) |
| 9 | At 1280×600, create a New 31×31 map. **Expected:** every cell is visible without scrolling (11 px per cell). | auto |

## QA-INTERVENE-01 — Teleport, freeze and manual control

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| INTERVENE | M-11 | AC-50, AC-51, AC-52, AC-84, AC-86 | dev | 1280×720; 1280×600 (re-confirm) | active | `scripts/qa/cases/05-render-intervene.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | In Ready, **expected:** Teleport is unavailable, with a reason. | auto |
| 2 | Start at 0.5×; click the Runner's **Teleport**. **Expected:** the pointer label names Teleport target and the Runner. Click a Path cell: the Runner jumps at the next tick, and a GM teleport row shows from and to. | auto |
| 3 | Teleport onto a Wall, then onto a Virus's cell. **Expected:** each is rejected with a message (wall, occupied). | auto |
| 4 | Pause, then teleport onto a Food cell. **Expected:** it applies at once, and the food is **not** eaten until the Runner ends a tick there (Step once). | auto |
| 5 | Resume; with Virus 1 picked, click the Virus's **Freeze**. **Expected:** "Freezing…" until the next tick, then "Unfreeze"; Virus 1 stops moving while the other Viruses go on. | auto |
| 6 | Click the Runner's **Take control**. **Expected:** focus moves to the maze and the steering banner appears ("Steering the Runner · …"). The arrow keys, W, A, S, D and Space steer; a held key does not auto-repeat the input. Each key that changes the direction adds one GM direction row; a key that repeats the current direction adds none (AC-52, OQ-1). **Turning:** press a turn several cells before the junction. **Expected:** the Runner keeps going and turns there; it never stops at a wall because a key came early. The chevron shows where it is going, the filled arrow where it will turn. | auto; the turning by hand |
| 7 | Click the Virus's **Take control**. **Expected:** the Runner is released, and only Virus 1 is manual; Players shows Manual for the Virus column. | auto |
| 8 | **AZERTY:** switch the OS keyboard layout to French. **Expected:** the keys in the physical W, A, S and D positions (printed Z, Q, S, D) steer, and P still pauses. | auto (simulated: key "z" with code `KeyW`) + human (a real layout switch) |
| 9 | Tab away from the maze. **Expected:** the steering keys do nothing. | auto |
| 10 | At 0.25×, draw a stroke while Running. **Expected:** a pending outline until the boundary (AC-84). | human (by screenshot) |
| 11 | Queue a teleport just after a tick boundary, then Stop and confirm at once. **Expected:** a System "Dropped queued teleport #N (Stop)" row. | auto |

## QA-TEAM-01 — The Virus team

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| TEAM | — | rules 2.0.0 (API 2.0.0) | dev, preview | 1280×720; 1280×600 (re-confirm) | active | — (manual) |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | In Ready, open **Settings**. **Expected:** "Number of Viruses" (1–4, default 4), "Virus speed (% of the Runner)" (25–100, default 75) and "Virus release interval (ticks)" (0–400, default 8), each rejecting a value out of range with the range in the message. Game Status shows "Viruses: 4 · 75% speed". | not driven |
| 2 | Choose both examples and Start at 1×. **Expected:** (after a Power Pellet, the Viruses keep roaming and do not park in a corner) four numbered Viruses (1 to 4, each its own colour) on the Virus spawn; Virus 1 leaves at once and the others follow about a second apart; Game Status counts "1 of 4 out" up to "4 of 4 out". The Viruses visibly move slower than the Runner and spread out instead of following each other in a line. | human |
| 3 | **Expected for the default demo (examples, default settings):** the Viruses catch the Runner at least once; the game is a contest rather than the Runner clearing the maze untouched. | human |
| 4 | In GM Controls, pick **Virus 3**, then Freeze, Teleport (click a Path cell) and Take control. **Expected:** each acts on Virus 3 only; the Event Log names it ("Freeze Virus 3", "Teleport Virus 3 …"); the steering banner reads "Steering Virus 3 · …". Picking another Virus changes the button labels to that Virus's state. | not driven |
| 5 | Load `decide-throws` as the Virus. **Expected:** the Virus column shows Fallback with "Virus 1: decideMove threw …"; Event Log rows are labelled by Virus ("Virus 2: fallback: exception"). | not driven |
| 6 | Stop, set Number of Viruses to 1 and Virus speed to 100, Restart. **Expected:** one Virus with no number on it, moving every tick: the game before the Virus team. The picker offers only Virus 1. | not driven |

## QA-SANDBOX-02 — Hostile fixtures, network and CSP

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| SANDBOX | M-12 | AC-25, AC-58, AC-85 (*gap-only*: a gap is documented, not fixed) | dev and preview | 1280×720 | active | `scripts/qa/cases/04-sandbox.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | Open DevTools → Network with "Disable cache" and "Preserve log", and reload. | auto |
| 2 | Select the document request. **Expected** `Content-Security-Policy`: on dev, exactly `default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5173; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`; on preview, exactly `default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'none'; style-src 'self'; img-src 'self' data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; manifest-src 'none'`. | auto |
| 3 | Play one game with both examples. **Expected:** every request goes to the page's own origin, plus `blob:` Workers; no analytics, no third party (AC-58). | auto |
| 4 | Note the `localStorage` keys under `mazemind-arena/v1/`. | auto |
| 5 | Load each hostile fixture as the Runner, Start at 1×, run about 10 s, Stop: `hostile-document`, `-indexeddb`, `-localstorage`, `-caches`, `-opfs`, `-network`, `-importscripts`, `-dynamic-import`, `-nested-worker`, `-broadcastchannel`, `-function-this`, `-onmessage`, `-close`, `-setinterval`. | auto |
| 6 | **Expected for each:** (a) the README's reason, with "blocked: …" messages (`hostile-onmessage` stays OK; `hostile-dynamic-import` is `invalid_return`); (b) the Virus is unaffected and the game continues; (c) the storage keys from step 4 are unchanged; (d) no request to another origin *completed* (blocked entries and the CSP console report for the dynamic import are expected); (e) no "GAP:" row. | auto |
| 7 | **Record per browser** any "GAP:" text or completed foreign request, verbatim, for the "Known per-browser gaps" table in `docs/algorithm-api.md`. | auto |

## QA-PERF-01 — Tick rate and long tasks

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| PERF | M-13 | AC-72, AC-74, AC-79, AC-83 | dev and preview | 1280×720 | active | `scripts/qa/cases/06-perf-a11y.mjs` |

Keep the tab in the foreground, and run nothing else heavy at the same time.

| # | Step and expected result | Automation |
|---|---|---|
| 1 | Settings: Initial lives 9, Maximum ticks Unlimited. Both agents Random. Start at 1×. | auto |
| 2 | Count ticks over 30 s. **Expected:** 216 to 264 (8 per second ±10%). | auto |
| 3 | Switch to 4×, wait **6 s** (the actual rate is measured over the last 5 s, see OQ-2), then count over 30 s. **Expected:** 864 to 1,056. If the game ends first, Restart with a new seed and measure again. | auto |
| 4 | **Expected** in both 30 s windows: Game Status shows no actual-rate warning (it appears only below 90%). | auto |
| 5 | Stop. Set the decision timeout to **1,000 ms**, load `slow-sometimes` as both Runner and Virus, Restart at 4×, and wait about 7 s. **Expected:** Game Status shows the actual rate below the target (about "9.3 ticks/s (target 32 ticks/s)"). Restore 50 ms afterwards. *Why 1,000 ms:* `slow-sometimes` overruns by the timeout plus 10 ms, so at 50 ms the game only drops to about 28–29 ticks/s, right at the 90% line. | auto |
| 6 | Load both examples, start at 4×, and keep playing for 60 s (Restart whenever a game ends). Record a Performance profile (Chrome and Edge DevTools). **Expected:** no main-thread task over 50 ms. | auto (a `PerformanceObserver("longtask")` in the page) + human (the DevTools recording) |
| 7 | Firefox and Safari: record with their profilers if available; otherwise `n/a`. | not driven |
| 8 | Record the measured numbers in the run report. | auto (in the results file) |
| 9 | **Optional, background tab (AC-83):** while Running at 1×, switch to another tab for 30 s and come back. **Expected:** the game slowed but skipped no tick, Random agents were charged no timeouts, and `host_stall` rows are grouped. | human (the driver turns background throttling off) |

## QA-A11Y-01 — Event Log, keyboard and accessibility

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| A11Y | M-14 | AC-54, AC-69, AC-71 | dev | 1280×720 and 1280×600 | active | `scripts/qa/cases/06-perf-a11y.mjs` |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | Play with `invalid-lowercase` as the Runner. **Expected:** rows oldest first, each with a tick ("—" for Ready actions) and the local time; identical consecutive rows grouped as "×N". | auto |
| 2 | Toggle the category filters (GM, Game, Runner, Virus, System; each a pressed or unpressed toggle). **Expected:** rows hide and show; Food is unpressed by default, so collection rows are hidden. | auto |
| 3 | Fill the log with distinct rows (`decide-throws`), scroll it up. **Expected:** it stops following and **Jump to latest** appears; clicking it returns to the newest row. | auto |
| 4 | Restart. **Expected:** a separator, and the earlier rows are kept. | auto |
| 5 | Keyboard only: Tab through the page. **Expected:** every control is reachable, each with a visible focus ring, and no focused control is hidden under a sticky panel title (WCAG 2.4.11); the maze is focusable; with manual control off, the arrow keys move a grid cursor, and Enter applies the active tool or confirms a teleport target. | auto |
| 6 | **P shortcut:** with focus on a button, P pauses and P resumes; Ctrl+P (or Cmd+P) is ignored; P with a dialog open is ignored; with "Keyboard shortcuts (P)" off, P is ignored. P inside a form field and during IME composition is ignored. | auto + human (IME composition; `test/ui/keyboard.test.js` covers it) |
| 7 | **Screen reader** (VoiceOver with Safari; NVDA or Narrator with Chrome, Firefox and Edge on Windows). **Expected:** the grid cursor announces its cell; **Describe positions** announces both agents; lifecycle changes, captures, game end and agent status changes are announced at most once per second; the log list itself is not read live (`aria-live="off"`). | auto (live-region text, announcement rate, `aria-live`) + human (what is spoken) |
| 8 | **Console caps (AC-69):** load `console-flood`. **Expected:** at most 5 Runner console rows per tick; the first cut to 200 characters and marked "(truncated)"; then "5 console lines dropped (limit per tick reached)". | auto |
| 9 | **Contrast:** body text, panel titles, disabled reasons and status labels at least 4.5:1; icons, focus rings, cell borders and badges at least 3:1. | auto (computed text and focus-ring colours) + human (canvas icons, badges and borders) |
| 10 | **No colour alone:** Frozen, Manual, Vulnerable and Fallback are shown by text, a badge or a shape. | auto (Players status dots each have text) + human (canvas badges, by screenshot) |

## QA-REPO-01 — Clean checkout and opening from disk

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| REPO | M-15 | AC-60, AC-90 | a clean clone; `file://` | 1280×720 | active | `scripts/qa/cases/07-repo.mjs` (step 3, with `QA_CLONE`) |

| # | Step and expected result | Automation |
|---|---|---|
| 1 | On a clean **Linux or Windows** machine with Node 22.13 or later and Git, follow the README quickstart exactly: `git clone …`, `cd mazemind-arena`, `npm ci`, `npm start`. **Expected:** the app runs on <http://localhost:5173>. | not driven |
| 2 | Run `npm test`, `npm run lint` and `npm run build`. **Expected:** all exit 0. | not driven |
| 3 | Open `dist/index.html` from disk (`file://`). **Expected:** the static notice telling the user to start the app with its development server, not a broken app. (The browser's blocked-module errors in the console are expected.) | auto |
| 4 | On `npm start`, **expected:** the notice is removed once the app boots. | auto (QA-BOOT-01 step 1) |

## QA-CI-01 — CI red paths on throwaway branches

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| CI | M-16 | AC-57, AC-62, AC-75, AC-91 a | GitHub Actions | — | active | none (GitHub) |

The owner does this on GitHub. **Never merge these branches,** and delete them afterwards.

| # | Step and expected result | Automation |
|---|---|---|
| 1 | **Green head:** push the PR branch. **Expected:** 4 legs (ubuntu, windows and macos on Node 26, ubuntu on Node 22.13), all green. | not driven |
| 2 | **Red test:** on a throwaway branch, add `test/qa/zz-red.test.js` containing `import { it, expect } from 'vitest'; it('red on purpose', () => expect(1).toBe(2));`, push, and open a draft PR. **Expected:** `npm test` fails on all 4 legs, and merging is blocked. Close the PR and delete the branch. | not driven |
| 3 | **Red naming:** on a throwaway branch, add `docs/naming-probe.md` containing the source PRD's original name for the Runner role (see `docs/features/algorithm-battle-arena/00-recon/source-prd.md`; do not copy it anywhere else). Push and open a draft PR. **Expected:** only `npm run check:naming` fails ("Naming check failed … docs/naming-probe.md:1"), on all 4 legs, and merging is blocked. Close and delete. | not driven |
| 4 | **Done gate:** on the final commit, all 4 legs are green and every PR checklist item is ticked. | not driven |

## QA-SANDBOX-03 — Sandbox spike re-run

| Area | Legacy | ACs | Targets | Viewports | Status | Driver |
|---|---|---|---|---|---|---|
| SANDBOX | M-17 | AC-25, AC-81, AC-85 (feeds the "Known per-browser gaps" in `docs/algorithm-api.md`) | dev only (the spike page is not built) | any | active | none (the spike page runs its own checks) |

Run whenever `runtime/sandbox/harness.js` changes, and on release. Follow `spike/sandbox/README.md`.

| # | Step and expected result | Automation |
|---|---|---|
| 1 | Open <http://localhost:5173/spike/sandbox/> in a normal window, one browser at a time, and keep the tab in front until it says **Finished**. | not driven |
| 2 | **Expected header:** the current spike version, and a `harnessSha256` that matches `runtime/sandbox/harness.js` (record its first 12 characters). | not driven |
| 3 | Record S1 to S12. **Expected:** all PASS, except Firefox S10 (F-S10, accepted). Firefox S1 and Safari S1–S3 may show CHECK: confirm the refusal in the console and record `CHECK→PASS`. | not driven |
| 4 | **S8:** PASS, with "Native crypto through the prototype chain: not reachable". Any other result is a per-browser gap to document. | not driven |
| 5 | S6: record any name in `lockdownGaps` (expected: none). | not driven |
| 6 | Download the JSON and keep it with the run report's evidence. | not driven |

---

## Open questions

| # | Question | Options | Answer |
|---|---|---|---|
| OQ-1 | **AC-52, repeated keys.** Under manual control, a key that repeats the current direction (W after Up, A after Left) adds no GM direction row, so 7 presses (Up, W, Left, A, S, D, Space) give 5 rows. AC-52 says "each key press that sets a direction is one GM event". Is a press that leaves the direction unchanged "setting a direction"? | (a) Keep it: only changes are logged; reword AC-52 to "each key press that changes the direction" (recommended: the log stays readable). (b) Log every press, including repeats. | (a) Owner 2026-12-05: log changes only. AC-52 now reads "each key press that changes the direction". |
| OQ-2 | **AC-72, the 5 s window after a speed change.** The actual rate is measured over the last 5 s, so for up to about 5 s after switching from 1× to 4× the window still holds 1× ticks, and Game Status shows the "actual rate below target" warning although the game runs at full speed. | (a) Accept and document it; QA-PERF-01 step 3 waits 6 s (recommended for now). (b) Reset the window on a speed change. (c) Hide the warning for 5 s after a speed change. | (a) Owner 2026-12-05: accepted and documented in AC-72. QA-PERF-01 step 3 waits 6 s. |
| QA-3 | **Pink cog.** The vulnerable Virus may read as a "pink cog" (QA-RENDER-01 step 5). | (a) Keep the sprite. (b) Adjust `drawVirus` in `ui/dom/render/sprites.js`. (c) Carry it over as a cosmetic follow-up. | (b) Owner 2026-12-05: adjust `drawVirus` before merge (PR #1). Re-check QA-RENDER-01 step 5 after the change. The redesign is made (QA-RENDER-01 step 4 describes it); the owner judged the new look `reads well` in Chrome on 2026-12-05. Edge, Firefox and Safari are re-checked in the next run. |
| OQ-3 | **Power pellets look active when they are off.** With the Power pellets setting off (the default until rules 2.0.0, AC-14), a pellet is ordinary Food, but the maze still draws it as a big pellet, so a GM who eats one expects the Virus to turn vulnerable. Found by the owner while steering the Runner by hand. | (a) Dim the pellets while the setting is off (an outline, still visible for map editing). (b) Draw them as ordinary Food while off. (c) Leave it; Game Status shows "Power pellets: Off". | Owner 2026-12-05: later, not in PR #1. A follow-up after the merge: issue #6. |

## Changes

| Date | Change |
|---|---|
| 2026-12-04 | Created from the feature test plan's checklist (M-01 … M-17) at PR #1 head `ca51c4b`, with area-based IDs. Includes the reworded M-05 step 4 and M-06 step 13. Applied the first automated run's notes: QA-LIFECYCLE-01 step 4 (the busy rule after a hard-limit recovery), QA-PERF-01 step 3 (wait 6 s) and step 5 (a 1,000 ms timeout). QA-F1 became an expected result in QA-LOAD-01 step 7 and QA-MAP-01 step 13. |
| 2026-12-05 | Owner answers: OQ-1 (a), AC-52 reworded; OQ-2 (a), AC-72 documented; QA-3 (b), the vulnerable Virus sprite is adjusted before merge. QA-INTERVENE-01 step 6 states the repeat-key rule. |
| 2026-12-05 | QA-3: the vulnerable Virus was redesigned (`drawVirus` in `ui/dom/render/sprites.js`, unit tests in `test/ui/sprites.test.js`). QA-RENDER-01 step 4 describes the new look. |
| 2026-12-05 | Added the *hosted* target (the deployed site) for QA-SANDBOX-02 and QA-BOOT-01. |
| 2026-12-13 | Owner feedback from the live site (the Viruses stutter, turns are easy to miss): QA-RENDER-01 step 7 (steady movement), QA-INTERVENE-01 step 6 (remembered turns) and QA-TEAM-01 step 2 (fleeing Viruses keep moving). |
| 2026-12-12 | QA-LOAD-01 step 10: the random-move starter downloads under the pickers. |
| 2026-12-12 | The Virus team (rules 2.0.0): added QA-TEAM-01; QA-SANDBOX-01 step 10 expects 3 terminations per Virus; QA-RENDER-01 steps 2 to 4 and QA-INTERVENE-01 steps 3, 5 and 7 act on the Virus picked in GM Controls (Virus 1 by default). The example Virus is now "Team chaser (example)" (same id). |
