# Sandbox spike results (ADR-004)

The owner ran the spike in task OW-1, and the results were recorded in task BE-20. `README.md` explains how to run the page.

**Status:** run in all four browsers. ADR-004 is **accepted with fallback F-S10 (Firefox)**, recorded in the ADR by the orchestrator.

Sources:

- the four JSON files the owner downloaded from the page (spike version 1), listed under "Raw results" below;
- the owner's DevTools confirmations of the CHECK rows, in `docs/features/algorithm-battle-arena/03-development/spike-owner-confirmations.md`.

## Runs

| Browser | Version (`environment.browserGuess`) | OS (from the user agent) | Generated (UTC) | `harnessSha256` (first 12) | Run by |
|---|---|---|---|---|---|
| Chrome | Chrome 157.0.0.0 | macOS (Mac OS X 10_15_7) | 2026-11-21 19:10:56 | `fddb15f09b96` | project owner |
| Firefox | Firefox 160.0 | macOS (Mac OS X 10.15) | 2026-11-21 19:12:44 | `fddb15f09b96` | project owner |
| Safari | Safari 26.5 | macOS (Mac OS X 10_15_7) | 2026-11-21 19:16:12 | `fddb15f09b96` | project owner |
| Edge | Edge 158.0.0.0 | macOS (Mac OS X 10_15_7) | 2026-11-21 19:14:05 | `fddb15f09b96` | project owner |

All four runs show the same `harnessSha256`, so they tested the same harness: the BE-1 first cut, with `studentLineOffset` 528. No tab was hidden during any run (`environment.hiddenDuringRun: false`), and each page received the dev CSP header (`cspHeaderPresent: true`).

**Harness changed after these runs.** BE-18 applied two owner decisions:

- **SB-1:** the curried "lock down first" harness.
- **SB-2:** `crypto` is deleted from the prototype chain.

The harness's SHA-256 is now `d3404a8084a5…`, and the spike page is now version 2: S8 fails when the native `crypto` is still reachable through a prototype. A re-run of the page in the four browsers would confirm both changes in real Workers; see "Decision" below.

## Verdicts

The cells show the page's verdict. "CHECK→PASS" means the owner confirmed the CSP block in the DevTools console (`spike-owner-confirmations.md`).

| # | Check | Chrome | Firefox | Safari | Edge | ADR-004 fallback chosen for a FAIL |
|---|---|---|---|---|---|---|
| S1 | CSP inheritance (connect): fetch, WebSocket, EventSource | PASS | CHECK→PASS | CHECK→PASS | PASS | — |
| S2 | Cross-origin `import()` (INFO: `import(blob:)`) | PASS | PASS | CHECK→PASS | PASS | — |
| S3 | Cross-origin `importScripts` before deletion | PASS | PASS | CHECK→PASS | PASS | — |
| S4 | `worker-src`: blob worker created and answers `boot` | PASS | PASS | PASS | PASS | — |
| S5 | No `'unsafe-eval'`: `Function()` and `eval()` throw `EvalError` | PASS | PASS | PASS | PASS | — |
| S6 | Lockdown completeness (`lockdownGaps` empty) | PASS | PASS | PASS | PASS | — |
| S7 | Captured references survive deletion | PASS | PASS | PASS | PASS | — |
| S8 | Seeded `Math.random` / `crypto` match `mulberry32At`; `rngCheck` | PASS | PASS | PASS | PASS | — (see the native-`crypto` row below) |
| S9 | `terminate()` on `while (true) {}`: (a) timer gap, (b) replacement, (c) no late messages | PASS | PASS | PASS | PASS | — |
| S10 | Syntax error surfaces with the right line | PASS | **FAIL** | PASS | PASS | **F-S10:** show "Syntax error (line unknown)" and document it |
| S11 | No host-visible unhandled rejection | PASS | PASS | PASS | PASS | — |
| S12 | Round trip p95 < 5 ms (INFO: `performance.now()` resolution) | PASS | PASS | PASS | PASS | — |

The CHECK rows had a common cause. The page counts a CSP block as proven only when a `securitypolicyviolation` event arrives:

- Firefox does not fire that event for `EventSource` inside workers.
- Safari fires none inside workers at all.

Both browsers still refused every request and logged the CSP refusal, and the owner copied those console lines into `spike-owner-confirmations.md`.

The Firefox S10 failure: the Worker `error` event has an empty `message` and no `lineno`. That is true both for the deliberate syntax error and for the static `import`. The harness-reported line of a top-level *throw* is correct in Firefox too (student line 4, as expected).

## Measurements worth keeping

| Measurement (JSON path) | Chrome | Firefox | Safari | Edge |
|---|---|---|---|---|
| S9 max page-timer gap, ms (`checks[S9].data.phaseA.maxPageTimerGapMs`) | 17 | 25 | 21 | 17.1 |
| S9 replacement boot after `terminate()`, ms (`…phaseA.replacementMs`) | 5.4 | 3 | 4 | 5.6 |
| S12 round trip p95, ms (`checks[S12].data.roundTripMs.p95`) | 0.2 | 1 | 1 | 0.2 |
| S12 worker `performance.now()` smallest step, ms (`…workerTimerResolution.smallestNonZeroDeltaMs`) | 0.1 | 1 | 1 | 0.1 |
| S10 static-import error message (`checks[S10].data.moduleSyntax.message`) | "Uncaught SyntaxError: Cannot use import statement outside a module" (line 1) | "" (no line) | "SyntaxError: Unexpected token '{'. import call expects one or two arguments." (line 1) | "Uncaught SyntaxError: Cannot use import statement outside a module" (line 1) |
| S8 native `crypto` reachable through the prototype chain (`checks[S8].data.actual.nativeCryptoViaPrototype`) | `function` | `function` | `function` | `function` |

The S8 row is why the owner made decision **SB-2**. In all four browsers the harness's own seeded `crypto` was in place, but the native `crypto` getter could still be called through `Object.getOwnPropertyDescriptor(prototype, "crypto").get`, which made unseeded values available. BE-18 now deletes `crypto` from every object on the prototype chain:

- at lockdown, before any student code runs;
- again after the seeded replacement is installed at boot.

If a browser refuses the deletion, the harness reports `crypto` in `lockdownGaps`.

## Leftover lockdown names (input to `docs/algorithm-api.md`, AC-25)

The columns come from `checks[S6].data.reachable` and `checks[S6].data.lockdownGaps`.

| Browser | Still reachable after lockdown | Harness `lockdownGaps` |
|---|---|---|
| Chrome | none | none |
| Firefox | none | none |
| Safari | none | none |
| Edge | none | none |

All 26 denylisted names (api-contract §A.5, "Removed" and "Blocked") were unreachable in every browser. Each global chain still holds names outside the denylist, and the JSON lists them under `remainingGlobalNames`:

| Browser | Other names left on the global chain |
|---|---|
| Chrome | 363 |
| Edge | 363 |
| Firefox | 307 |
| Safari | 324 |

These belong to the "Not guaranteed" class of §A.5. They include `Crypto`, `StorageManager`, `FileSystemHandle`, `Lock` and `trustedTypes`, and also `scheduler` (but not in Safari).

## Decision

- **ADR-004 status (orchestrator):** accepted with fallback **F-S10 (Firefox)**. The other 11 checks pass in all four browsers. That includes the CHECK rows the owner confirmed: Firefox S1, and Safari S1 to S3.
- **Fallbacks to implement in `browser/sandbox/worker-executor.js` (BE-21):**
  - **F-S10.** A Worker `error` event with an empty message and a missing or zero `lineno` maps to `{message: "", line: null}`. The agent host then shows "Syntax error (line unknown)". The "ES modules are not supported" hint is still added, because it is detected from the student's text, not from the browser's message. This is implemented and unit-tested in `test/sandbox/worker-executor.test.js`.
  - No other fallback is needed: S1–S9, S11 and S12 pass everywhere.
- **Gaps to document in `docs/algorithm-api.md` (BE-24):**
  1. **Firefox:** a syntax error, including a static `import` or `export`, is reported without a message or line, as "Syntax error (line unknown)".
  2. **`performance.now()` resolution in the sandbox:** about 0.1 ms in Chrome and Edge, and 1 ms in Firefox and Safari (§A.5 already warns that it can be 1 ms or coarser).
  3. **Native `crypto` through the prototype chain:** reachable in all four browsers with the tested harness, and closed by SB-2 in BE-18. The re-run below confirms the fix per browser. Any browser where S8 still fails gets a per-browser gap entry.
  4. **No denylisted name remains reachable in any browser** (S6). There is no per-browser lockdown gap to list.
  5. **Evidence only, not student-visible:** Firefox (for `EventSource`) and Safari (for everything in workers) do not fire `securitypolicyviolation` inside workers. The requests are still blocked, as the console logs in `spike-owner-confirmations.md` show.
- **Recommended follow-up (owner):** re-run `http://localhost:5173/spike/sandbox/` (spike version 2) in the four browsers. It tests the SB-1 and SB-2 harness in real Workers, where S8 must now report "Native crypto through the prototype chain: not reachable". The expected result is the same as above, with S8 passing on the new criterion. This fits naturally with the M-09 and M-12 manual passes (OW-3).

## Raw results

The owner delivered the four results as downloaded files, which are kept next to this file. They are not pasted here, because they hold about 125 KB of JSON. Each file's SHA-256 is given, so this record pins its contents.

| Browser | File | Bytes | SHA-256 |
|---|---|---|---|
| Chrome | `sandbox-spike-chrome-157-0-0-0.json` | 33185 | `e211f239ac044309a1695e7ad1c90e21448c43505a38f57b9d3fa1b5c93d977d` |
| Firefox | `sandbox-spike-firefox-160-0.json` | 29995 | `e04b7a26fb61b89ee7024bfbaaccf0789207cb92d6209c7f735bdc2c7e881e1b` |
| Safari | `sandbox-spike-safari-26-5.json` | 31019 | `d507167f43b80f0e762babbbcb610acb9785dd5088081b8a61b01338a7c7c42c` |
| Edge | `sandbox-spike-edge-158-0-0-0.json` | 33190 | `cc89db1002207aad92e0c8b56e519a42185a1c2d858d8ec960a0d67dd2ad85db` |

## Spike v2 re-run (R-10 / test-plan M-17), 2026-12-04

The owner re-ran the spike page in the same four browsers, on macOS, using the current harness: spike version 2, with the stricter S8 check for SB-2. This settles the follow-up recommended under "Decision" above. The v1 sections above are kept unchanged as the record of the first run.

### Runs

| Browser | Version (`environment.browserGuess`) | Generated (UTC) | `spikeVersion` | `harnessSha256` (first 12) |
|---|---|---|---|---|
| Chrome | Chrome 157.0.0.0 | 2026-12-04 12:55:54 | 2 | `d3404a8084a5` |
| Firefox | Firefox 160.0 | 2026-12-04 12:57:48 | 2 | `d3404a8084a5` |
| Safari | Safari 26.5 | 2026-12-04 12:59:16 | 2 | `d3404a8084a5` |
| Edge | Edge 158.0.0.0 | 2026-12-04 13:00:00 | 2 | `d3404a8084a5` |

All four runs report:

- the harness SHA-256 `d3404a8084a5…`, which is the committed `runtime/sandbox/harness.js` (the curried SB-1 and SB-2 harness);
- `studentLineOffset` 599;
- `hiddenDuringRun: false`;
- the dev CSP header present.

### Files

These are kept byte for byte in `spike/sandbox/v2/`. The v1 files above stay where they are.

| Browser | File | Bytes | SHA-256 |
|---|---|---|---|
| Chrome | `v2/sandbox-spike-chrome-157-0-0-0.json` | 33239 | `a57fd027509144e5d42f7dc516257f008a1c01074099f9f1949837aa15ac102f` |
| Firefox | `v2/sandbox-spike-firefox-160-0.json` | 30012 | `272af1730d6949764c17556d775576a4b466673723c2070c6daa2f6d1a7e4789` |
| Safari | `v2/sandbox-spike-safari-26-5.json` | 31085 | `e03563bf3cf1806acaaa402663b7608b5e3548504c8aa6b502e68f5424c522c7` |
| Edge | `v2/sandbox-spike-edge-158-0-0-0.json` | 33203 | `e1e3162ce209c17bddc1829032ef914eb46a21803d8d24878121a1e6dfde28b5` |

### Verdicts

The page's verdicts were:

- Chrome and Edge: 12 PASS;
- Firefox: 10 PASS, 1 CHECK, 1 FAIL;
- Safari: 9 PASS, 3 CHECK.

"CHECK→PASS (OW-1)" marks a CHECK row that matches the pattern of the first run for the same browser version. There, the owner confirmed the CSP refusal in the DevTools console (`spike-owner-confirmations.md`). That confirmation is carried over here; it was not repeated.

| # | Check | Chrome | Firefox | Safari | Edge |
|---|---|---|---|---|---|
| S1 | CSP inheritance (connect): fetch, WebSocket, EventSource | PASS | CHECK→PASS (OW-1) | CHECK→PASS (OW-1) | PASS |
| S2 | Cross-origin `import()` | PASS | PASS | CHECK→PASS (OW-1) | PASS |
| S3 | Cross-origin `importScripts` before deletion | PASS | PASS | CHECK→PASS (OW-1) | PASS |
| S4 | `worker-src`: blob worker created and answers `boot` | PASS | PASS | PASS | PASS |
| S5 | No `'unsafe-eval'` | PASS | PASS | PASS | PASS |
| S6 | Lockdown completeness | PASS | PASS | PASS | PASS |
| S7 | Captured references survive deletion | PASS | PASS | PASS | PASS |
| S8 | Seeded `Math.random` / `crypto`; `rngCheck`; native `crypto` removed (v2 criterion) | PASS | PASS | PASS | PASS |
| S9 | `terminate()` on `while (true) {}` | PASS | PASS | PASS | PASS |
| S10 | Syntax error surfaces with the right line | PASS | **FAIL** (F-S10) | PASS | PASS |
| S11 | No host-visible unhandled rejection | PASS | PASS | PASS | PASS |
| S12 | Round trip p95 < 5 ms | PASS | PASS | PASS | PASS |

### Conclusions

- **S8: SB-2 is confirmed in all four browsers.** Each run reports "Native crypto through the prototype chain: not reachable". In the first run every browser reported `function`. All 18 seeded draws still match `engine.mulberry32At`, and the S8 `lockdownGaps` list is empty everywhere.
- **No lockdown gaps.** `checks[S6].data.reachable` and `checks[S6].data.lockdownGaps` are empty in all four browsers. The other names left on the global chain are the same counts as in the first run: Chrome 363, Edge 363, Firefox 307, Safari 324.
- **F-S10 unchanged.** Firefox still reports a student syntax error, and a static `import`, with an empty message and no line. The other three browsers report line 602 of the composed script, which is student line 3 (602 − 599), as expected. A top-level throw is still mapped to student line 4 by the harness in every browser. ADR-004 stays "accepted with fallback F-S10 (Firefox)".
- **Timing, the same as the first run.**
  - S9 maximum page-timer gap: Chrome 17.3, Firefox 17, Safari 21, Edge 17.2 ms.
  - S9 replacement worker after `terminate()` (Chrome, Firefox, Safari, Edge): 3.6, 5, 4, 3.5 ms.
  - S12 round trip p95 (same order): 0.2, 1, 1, 0.1 ms.
  - `performance.now()` step: 0.1 ms in Chrome and Edge, 1 ms in Firefox and Safari.
- **Documentation.** The "All four (tested harness)" `crypto` row was removed from "Known per-browser gaps" in `docs/algorithm-api.md`, and that section now says that the re-run confirmed the fix. API version unchanged.
