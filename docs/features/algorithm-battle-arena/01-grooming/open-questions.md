# Grooming open questions: decision log

All answers below came from the owner on 2026-11-21. Questions from the three reviewers (architect NQ, backend OQ, frontend FQ) were merged into the PRD's numbered questions (Q) where they overlapped. The change list they imply is in `review-findings.md`.

## Asked individually

| ID | Question | Answer |
|---|---|---|
| Q1 | Licence | **MIT**, contributions under the same licence, no CLA |
| NQ6 | Run sizing | **One run, trimmed**: defer AC-66/67/68. Done = automated ACs green + owner-run manual QA checklist in 4 browsers |
| NQ1 + OQ-4 | Decision timeout vs persistent student state | **Fallback, keep state**: an overrun uses the fallback and the context is kept. Kill at max(1 s, 10× timeout); recreate and call `init(reason:"recovered")`; disable after 3 consecutive kills |
| G1 + NQ2 + NQ3 + NQ4 + OQ-5 + Q11 | Student file contract | **One plain script per role, no helpers**. No import/require. 256 KB (bytes). Top-level variables persist per game. Optional `init(state)`. Seeded `Math.random`/`crypto`. Timers removed. `Date`/`performance` native but non-deterministic. `decideMove`, `init` and `Arena` reserved |
| Q4 + NQ7 + OQ-3 | Collision rules | **Swaps count**. Runner caught: both respawn. Vulnerable Virus caught: only the Virus respawns. An agent whose spawn is occupied goes to the nearest free cell |
| Q3 | Number of Viruses | **Exactly one**, with `viruses[]` kept as an array |
| Q12 | Real-browser test automation | **Vitest + manual checklist**. No Playwright and no browser mode. Sandbox core is tested in Node via a shared `loadAgentSource` |

## Accepted as one batch (the recommended option for each)

| ID | Topic | Answer |
|---|---|---|
| Q2 | Loading student code | File picker per role, plus built-in examples. Nothing persists after reload |
| Q5 | Observation schema | Reference A (map as a grid of tile names), plus `lastAction`. Plain JSON; width/height fixed per game |
| Q6 | Move into a wall | The agent stays put and an invalid move is counted (algorithm-sourced moves only). No fallback |
| Q7 | Power pellets | +50 points and 40 vulnerable ticks; +200 per Virus caught. With the option off, pellets act as Food |
| Q8 | Map storage | Library in browser `localStorage`, plus JSON export/import |
| Q9 | Map used by Restart | Snapshot from the last Start |
| Q10 | Wall painted on an agent | The agent moves to the nearest free cell |
| Q13 | Repeated timeouts | Disable after 3 consecutive **terminations** (see NQ1) |
| Q14 | Winner | None declared; show the end reason and stats |
| Q15 | Defaults | Reference D as written (50 ms decision timeout), with max map size lowered to 31×31 |
| Q16 | Default maps | One original map of about 21×21 |
| Q17 / FQ3 | Panel contents and placement | Proposed contents. Settings in a dialog; library in Map Preview; file actions and validation in Map Editing Tools |
| Q18 | Manual control input | Held direction repeats each tick, one agent at a time; keys only while the maze has focus |
| Q19 | Special tiles | Deferred |
| Q20 | Fallback STAY | Only when no direction is open |
| Q21 | Fill and Erase | Flood fill; Erase sets a cell to path |
| Q22 | Browsers and screens | Latest 2 versions of desktop Chrome, Edge, Firefox and Safari; inner viewport ≥ 1280×720 |
| Q23 | Community files | CONTRIBUTING + SECURITY.md (GitHub private vulnerability reporting) |
| Q24 | Legacy name in recon docs | Kept; allowlisted in the naming check |
| Q25 | Hosted demo | None this run |
| OQ-1 | Pause with a tick in progress | "Pausing…" right away, then the tick finishes; Stop and Restart discard it |
| OQ-2 | Fallback RNG | Counter-based: (seed, stream, tick) |
| FQ1 | Drag stroke timing | Preview while dragging; one intervention at pointer-up |
| FQ2 | Undo | Undo the last stroke or fill, recorded as an inverse intervention |
| FQ4 | Save after Start | The authored map (Start snapshot + GM edits, eaten food restored) |
| FQ5 | GM manual moves in stats | Counted separately; excluded from the algorithm's metrics |
| NQ5 | Match record stability | Experimental `0.1.0`; no compatibility promise until the replay run |

## Still unresolved (Planning decisions, not owner questions)

- UI framework: vanilla JS on Vite (frontend recommendation), or Preact + signals.
- Language: plain ESM JavaScript with JSDoc types (the architect recommends this for Node parity), or TypeScript with a build step.
- Package manager and exact verify commands.
- Sandbox mechanism ADR. It must follow a 1-day cross-browser spike: CSP inheritance by blob workers, blocking `import()`, prototype recovery, and `terminate()` on infinite loops.

## Answered at the Grooming gate

| ID | Topic | Answer |
|---|---|---|
| Q26 | Undo depth | One step, no Redo; cleared by Start, Restart, Load and New map |
| Q27 | MIT copyright line | "Copyright (c) 2026 MazeMind Arena contributors" |
