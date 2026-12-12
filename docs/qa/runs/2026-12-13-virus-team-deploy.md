# QA run: 2026-12-13 — deploy of the Virus team (`41a7fad`)

The checks before merging PR #8 and after deploying it to the live site, <https://mazemind.naufal-sa.id> (see
`docs/deploy.md`).

| Field | Value |
|---|---|
| Date | 2026-12-13 |
| Commit | `41a7fad` (`main`, the merge of PR #8); the same files as the reviewed PR head `fcbaed0` |
| Tester | QA agent (automated), for the owner |
| Method | automated (`npm run qa:browser`), a one-off script for QA-TEAM-01, and `curl`/`fetch` for headers and files |
| Browsers | Chrome 159.0.8154.59 (headless); Edge 159.0.4402.55 (headless) |
| Viewports | 1280×720 |
| Targets | hosted: <https://mazemind.naufal-sa.id>; preview (`npm run preview`) for QA-TEAM-01 before the merge |
| Catalogue | `docs/qa/test-cases.md` as of `41a7fad` |

## Summary

- **The hosted checks passed** in Chrome and Edge: QA-SANDBOX-02 (the CSP header and all 14 hostile fixtures) and
  QA-BOOT-01 (first load and a full game).
- **QA-TEAM-01, run for the first time, passed** on the production build before the merge and on the live site after
  the deploy. How the movement looks (steps 2 and 3) still needs a person.
- **The upload and the headers are right:** every live file matches a clean build, and the CSP is exact, on the 404s too.
- **One finding, QA-F3,** made and fixed on PR #8 before the merge.
- **Still open:** Firefox and Safari (issue #4).

## Results

| Case | Chrome @ 1280×720 (hosted) | Edge @ 1280×720 (hosted) | Chrome @ 1280×720 (preview, before the merge) | Notes |
|---|---|---|---|---|
| QA-SANDBOX-02 | pass (auto) | pass (auto) | not run | 17 of 17 steps in each. |
| QA-BOOT-01 | pass (auto) | pass (auto) | not run | 8 of 8 steps in each. |
| QA-TEAM-01 | pass* (auto) | not run | pass* (auto) | Steps 1 to 6, by a one-off script that is not in the repository. |

## Evidence

- **Deploy:** `npm run deploy` ran the full verify on a clean copy of `41a7fad` (1,568 tests) and confirmed that the
  live page is the build. CI was green on `main` first. The previous release, `2c28f26`, stays on the server for a
  rollback.
- **Upload:** the SHA-256 of every live file matches a local build of the same commit (`index.html`,
  `assets/index-9Lw5XvMk.js`, `assets/index-CCzyVOyn.css`).
- **Headers:** all responses carry `nosniff`, `Referrer-Policy: no-referrer` and
  `strict-transport-security: max-age=31536000`.

  | Path | Status | CSP | `Cache-Control` |
  |---|---|---|---|
  | `/`, `/index.html` | 200 | exact | `no-cache` |
  | `/assets/index-9Lw5XvMk.js` | 200 | exact | `public, max-age=31536000, immutable` |
  | `/does-not-exist` | 404 | exact | none |
  | `/assets/does-not-exist.js` | 404 | exact | none |

- **QA-SANDBOX-02:** a game makes 10 requests (7 before the Virus team), all same-origin or `blob:`/`data:`. All 14
  hostile fixtures fall back or stay contained, with no "GAP:" row and no completed foreign request.
- **QA-BOOT-01:** 16 ticks in 2.0 s at 1×. The all-random game ran to "Ended — Runner out of lives", at tick 980 in
  Chrome and 723 in Edge. The back/forward cache restored the page while Running, and its controls still worked.
- **QA-TEAM-01** (the same on the live site and on preview):
  1. The defaults are 4 Viruses, 75% speed, an 8-tick release and power pellets on. Values outside the ranges are
     refused, and the message names the range.
  2. The Viruses were released at ticks 0, 8, 16 and 24. With all four out, they stood on four different cells.
  3. The default demo ended with the Runner out of lives at tick 400, caught 3 times, with 2 of 220 food left.
  4. With Virus 3 picked, Freeze, Teleport and Take control acted on Virus 3 only; the Event Log and the steering
     banner named it.
  5. `decide-throws` as the Virus gave Fallback and "Virus 1: decideMove threw …", with Event Log rows for all four
     Viruses.
  6. With one Virus at 100%, the picker offered only Virus 1, and it made 20 decisions in 20 ticks.
- **On PR #8, before the merge** (dev target, Chrome): QA-LOAD-01, QA-PLAYERS-01, QA-LAYOUT-01, QA-MAP-01,
  QA-INTERVENE-01, QA-SANDBOX-02, QA-PERF-01 and QA-A11Y-01 passed with the review fixes in place. After those runs only
  the help line changed: the QA-F3 fix (QA-A11Y-01 and QA-LAYOUT-01 ran again with it), then one full stop removed.

## Human-judgement steps

| Case and step | What to judge | Verdict |
|---|---|---|
| QA-TEAM-01 steps 2 and 3 | The Viruses look slower than the Runner, spread out, and make the demo a contest | not judged yet (the measurements above agree) |

## Findings

| ID | Case and step | Browser and viewport | What was seen | Expected | Severity | Status |
|---|---|---|---|---|---|---|
| QA-F3 | QA-A11Y-01 step 5b | Chrome @ 1280×720 (dev, on PR #8) | The "Algorithm API docs" link in the Players help line wrapped over two lines, which split its focus ring in two | One whole focus ring | low | fixed in `fcbaed0` |

## Console errors, exceptions and CSP reports

QA-BOOT-01 and QA-TEAM-01 had none. QA-SANDBOX-02 had exactly the expected three in each browser: the
`hostile-dynamic-import` fixture's cross-origin `import()` was refused by the CSP, reported in the Worker and on the
page, and its request failed with `blocked=csp`.

## Screenshots (not committed)

None kept.

## Not run

- Firefox and Safari, on the hosted site and locally: tracked in issue #4.
- 1280×600, which QA-TEAM-01 lists for a re-check.
- QA-SETTINGS-01, QA-LIFECYCLE-01, QA-RENDER-01 and the QA-SANDBOX-01 "both agents" step passed on an earlier commit of
  PR #8 and were not repeated on the final one.
- QA-MAP-02, the rest of QA-SANDBOX-01 on the final commit, QA-REPO-01, QA-CI-01 and QA-SANDBOX-03.

## Notes

- **The Captures row lags slightly.** Read at the moment the game ends it can still say 2; within a second it says 3.
  The Players panel refreshes about 4 times a second by design (AC-31), so a script should wait before reading it.
- **A wrong number in PR #8.** Its description says the default demo ends with the Runner 6 food short. It is 2, as in
  step 3 above: the 4 power pellets it had eaten were left out of the count.
