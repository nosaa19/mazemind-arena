# Sandbox spike (ADR-004): how to run it

This page checks whether each browser runs MazeMind Arena's student sandbox safely: one blob Worker per agent,
the real harness and composer, and the dev server's Content-Security-Policy header. It runs checks S1 to S12
from `docs/features/algorithm-battle-arena/02-planning/adr/004-sandbox-blob-worker.md` automatically and shows
a verdict table and a JSON blob. It is a development diagnostic. It is served only by the dev server and is never
part of `npm run build`.

You need about 2 minutes per browser: the checks take under a minute, and the rest is copying the result.

## Steps

1. **Use the project's Node** (26, or anything from 22.13): run `nvm use` in the repository root.
2. **Install dependencies** if you have not already: `npm ci`.
3. **Start the dev server:** `npm start`. Leave it running. It must be `npm start` (or `npm run dev`), because that
   server sends the dev CSP header the checks rely on. `npm run preview` does not serve this page.
4. **Open the page** in each browser, in a normal (not private) window:

   **http://localhost:5173/spike/sandbox/**

   Run it in the latest stable desktop **Chrome**, **Firefox**, **Safari** and **Edge**, one at a time. Make sure
   the machine is online, so that a blocked request cannot be mistaken for being offline.
5. **Keep the tab in the foreground** until the status line says **Finished** (about 20 to 30 seconds). Do not
   switch tabs or minimise the window: background tabs are throttled, which spoils S9 and S12. If the page shows
   a red banner saying the tab was hidden, click **Run again**.
6. **Optional manual confirmations** (listed on the page too). Open DevTools before step 4 or click **Run again**
   after opening it:
   - Network panel: no request to `example.com` completed. Blocked or cancelled entries are expected.
   - Console: CSP messages such as "Refused to connect" or "violates the following Content Security Policy
     directive" are **expected**, because that is what the checks provoke. There should be no
     "Uncaught (in promise)" from the S11 worker.
   - After the run, the OS activity monitor shows no browser process stuck near 100% of one CPU core (S9).
7. **Rows marked CHECK** mean the browser blocked something but did not report enough evidence for the page to be
   sure. Each one says exactly what to look for in DevTools. If you see it, treat that row as PASS and say so
   when you hand the result back.
8. **Copy the result:** click **Copy JSON** (or **Download JSON**, which saves `sandbox-spike-<browser>.json`).
   If copying is refused, the page selects the text so you can press Ctrl+C (Cmd+C on a Mac).
9. **Hand it back:** paste each browser's JSON into `spike/sandbox/RESULTS.md` under that browser's heading, or send
   the four blobs (or the four downloaded files) to the orchestrator. Include any CHECK rows you confirmed.
10. Stop the dev server with Ctrl+C when you are done.

## What the JSON contains

The browser's user-agent string and version, the CSP header the page received, a SHA-256 of the harness that was
tested, and per-check measurements (timings, error messages, and the list of global names left after lockdown).
It contains nothing else about you or your machine apart from the CPU core count and the OS name in the
user-agent.

## Troubleshooting

| What you see | What to do |
|---|---|
| The page stays on "Loading…" | You opened the file directly or used another server. Use `npm start` and the URL above. |
| `Port 5173 is in use` when starting | Another dev server is running. Stop it (Ctrl+C in its terminal), then `npm start` again. |
| Red banner: "served WITHOUT a Content-Security-Policy header" | The page did not come from this repository's `npm start`. Stop the other server and use `npm start`. |
| Red banner: "The tab was hidden during the run" | Click **Run again** and keep the tab in front until it finishes. |
| A row says ERROR | The spike page itself failed, not the browser. Copy the JSON anyway; the error message is in it. |
| Safari has no DevTools | Safari > Settings > Advanced > "Show features for web developers", then Develop > Show Web Inspector. |

## Verdicts

- **PASS / FAIL:** the ADR-004 "PASS when" condition held or did not hold.
- **CHECK:** needs your confirmation in DevTools, as described in the row.
- **INFO:** recorded for the documentation only (several rows also carry INFO notes in their details).
- **ERROR:** the check itself crashed. This is a spike bug, not a browser result.

A FAIL is a useful result, not a problem with your run: ADR-004 names a documented fallback for every check.

## Files

| File | Role |
|---|---|
| `index.html`, `spike.css` | The page (no inline script or style, so it works under the CSP) |
| `spike.js` | Runs S1 to S12 using `runtime/sandbox/harness.js` (as raw text), `runtime/sandbox/compose.js` and `engine/core/rng.js` |
| `probe-worker.js` | Plain worker for S1 to S3, which must run before any lockdown (loaded as raw text) |
| `RESULTS.md` | Where the four results are recorded (BE-20) |
