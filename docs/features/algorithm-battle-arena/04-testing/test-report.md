# Test report: algorithm-battle-arena

> Phase 4 · Testing · run by the orchestrator · 2026-11-29
> Subject: the Developing commit `d5f3467`, plus the Phase 4 review fixes in the working tree.
> Test plan: [`test-plan.md`](test-plan.md) · Code review: [`code-review-findings.md`](code-review-findings.md)

## Verdict

**The automated checks are green, and the result can be repeated.** The browser-level acceptance criteria have **not** been verified yet. They depend on the owner's manual QA run (OW-3, the `test-plan.md` checklist M-01 … M-17), and every cell in that checklist is *pending owner QA*. CI has never run on GitHub, because nothing has been pushed, so the workflow is verified only statically (`test/qa/ci-workflow.test.js`).

**Confidence:**
- **High** for the engine, runtime, sandbox protocol, UI model and repository rules: 1457 Node tests, green on Node 26 and 22, and green under heavy CPU load.
- **Medium** for real-browser behaviour. The evidence is the owner's spike run (OW-1, four browsers), the agents' headless-Chrome smoke runs, and my preview check below. There is no Firefox, Safari or Edge evidence for the full app yet.

## Verification recipe (locked: `test-runner`)

These are the actual outputs, all on Node 26.13.1 (npm 11.20.0) on macOS.

```text
$ npm run verify            # lint && test && build && check:naming
verify exit=0
 Test Files  69 passed (69)
      Tests  1457 passed (1457)
dist/index.html                   1.85 kB │ gzip:  0.79 kB
dist/assets/index-BR_xLnmd.css   15.99 kB │ gzip:  4.17 kB
dist/assets/index-C-f-N3YH.js   245.47 kB │ gzip: 81.17 kB
✓ built in 78ms
Naming check passed (257 files scanned).
```

`npm run lint` exits 0 with `--max-warnings=0`.

| Run | Node | Result |
|---|---|---|
| Full `vitest run` × 3, after the flake fix | 26.13.1 | 1457/1457 each |
| Full `vitest run` × 1 | 22.23.2 | 1457/1457 |
| Full `npm test` × 5 under 12 CPU hogs (run by squad-backend; load average 36→161) | 26.13.1 | 1457/1457 each |

## Production preview check (in place of `/verify`, which is not available in this session)

`vite preview --port 4173 --strictPort` was started, queried with `curl`, then stopped. Port 4173 is free afterwards.

```text
HTTP/1.1 200 OK
Content-Type: text/html
Content-Security-Policy: default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'none'; style-src 'self'; img-src 'self' data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; manifest-src 'none'
<script type="module" crossorigin src="/assets/index-C-f-N3YH.js">
<link rel="stylesheet" crossorigin href="/assets/index-BR_xLnmd.css">
id="boot-notice"
```

The bundle contains `docs/algorithm-api.md`: the `API version:` line is present once. The only absolute URLs in `dist/` are the Repository URL and the SVG namespace identifier (F-7).

## Coverage (from `test-plan.md`)

| Status | Count | Notes |
|---|---|---|
| covered-automated | 70 | AC-57, AC-62 and AC-75 are verified statically until CI first runs on GitHub. |
| covered-manual | 18 | AC-17, 23, 25, 45, 46, 47, 56, 58, 60, 61, 69, 70, 72, 74, 79, 85, 90, 91: pending owner QA (OW-3) or the PR checklist (SH-9). |
| not-covered | 3 | AC-66, 67, 68: deferred by owner decision NQ6, not built in this run, excluded from done by AC-91. |

Phase 4 added 6 test files (141 tests) under `test/qa/`:

| File | Covers |
|---|---|
| `csp-policy.test.js` | The CSP equals ADR-004 verbatim. |
| `ci-workflow.test.js` | The workflow shape. |
| `naming-check.test.js` | The AC-57 red paths, run in a temporary git repo. |
| `lint-ban-lists.test.js` | Every banned global triggers its own rule, and a mutation shows the checks are not vacuous. |
| `restart-resets.test.js` | AC-10: Restart clears manual control. |
| `repo-docs.test.js` | LICENSE, quickstart, links, CONTRIBUTING and SECURITY. |

## Defects found in Phase 4 and what happened to them

| # | Source | Defect | Severity | Outcome |
|---|---|---|---|---|
| CR-1 | `/code-review` | `pagehide` disposed the session even when the page entered the back/forward cache, so the restored page was dead. | important | **Fixed** (squad-frontend): `ui/dom/main.js` disposes only when `!event.persisted`, and repaints on a `pageshow` where `persisted` is true. Source check in `test/ui/shell.test.js`. Manual: M-01 step 8. |
| CR-2 | `/code-review` | Restart doesn't refuse while an algorithm is still loading. | nit | **By design (R-4).** No change. |
| CR-3 | `/code-review` | The maze toast expiry was based on a stale frame time, so the toast could vanish unseen after an idle period. | nit | **Fixed** (squad-frontend): timed from `performance.now()`. Source check in `test/ui/shell.test.js`. Manual: M-06 step 13. |
| CR-4 | `/code-review` | A discarded late reply reset the crash streak, so the R-3 guard could never trip. | nit (real logic bug) | **Fixed** (squad-backend): the reset now runs after the `p.judged` early return. Regression test in "crash guard regressions (R-3, AC-24)", `test/runtime/agent-host.timeouts.test.js`. |
| FL-1 | Orchestrator run | **Flaky test.** `test/sandbox/fixtures.test.js › console-flood` failed in 1 of 5 full runs: `AssertionError: expected [ 'timeout' ] to deeply equal []`. Cause: the `vm` executor measured `elapsedMs` with real `performance.now`, and its CPU cut-off of 30–100 ms was too tight under load. Reproduced 3 of 3 times under CPU load before the fix. | test-only (would flake CI) | **Fixed** (squad-backend): a virtual sandbox clock by default (1 ms per read; `'real'` on request), a 2,000 ms default CPU cut-off, and 500 ms for the deliberate-hang fixtures. Afterwards, 5/5 runs were green under load. The suite now takes about 11 s instead of about 6 s. No product code changed. |
| QA-5 | squad-qa-release | CI's floor leg passed both `node-version` and `node-version-file`, so setup-node warned. | cosmetic | **Fixed** (orchestrator, shared file): two setup-node steps, one input each. `ci-workflow.test.js` is still green and the YAML parses. |

The QA agent's exploratory probes found **no further product bugs**: pause timing, the hard limit while Paused, Stop or Restart during "Pausing…", and reloading a disabled agent and then restarting. One unexplained failure in the QA agent's first full run never reproduced in 7 later runs. It happened while test files were being edited in parallel, so it is recorded here and not chased further.

## Decisions on QA's open questions

- **QA-1** (the flake): settled by FL-1 above. No retries were added.
- **QA-2** (a disabled agent shows "OK" once Ended): **kept as is.** It matches api-contract §E.5, and the Event Log keeps the `fallback: disabled` row.
- **QA-3** (the vulnerable Virus may read as a "pink cog"): **the owner decides during OW-3** (M-10 step 5). A change would be isolated to `drawVirus`.
- **QA-4** (the README "Status" line names the feature branch): **update it at Release**, as part of the README, a shared file.
- **QA-5:** fixed, see above.

## Still open, carried to the owner and Release

- **OW-3:** the manual QA checklist in 4 browsers × 2 versions × 2 viewports, including M-17, the R-10 spike re-run, which feeds BE-26 (mandatory per R-12).
- **OW-4 / M-16:** prove the CI red paths after the first push.
- **SH-9:** CI green on the PR head on all 4 legs, and the AC-91(c) PR checklist.
- **PATH-SCRUB:** before the first push, rewrite the local commits so the absolute local path in `state.json` never reaches GitHub.

## Security review (`/security-review`, run 2026-12-04 at the owner's request)

**Result: no HIGH or MEDIUM vulnerability met the bar** (reviewer confidence about 8/10 that none exists). There were no candidate findings, so the false-positive filtering step had nothing to filter.

| Attack surface checked | Why it is safe |
|---|---|
| DOM sinks (XSS) | No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `srcdoc`, `eval`, `new Function` or `javascript:` anywhere in the app. All text goes through `textContent` (`ui/dom/dom.js`). Attribute names are constants. |
| Worker → main thread | Every message passes `validateSandboxMessage` (`runtime/sandbox/protocol.js`). It requires a plain object and the right versions and generations, checks types, caps string lengths, applies allowlists and builds a fresh object. `mapBootedLine` copies own properties only. |
| Console output, errors, file names | Built into strings in `event-store.js` and rendered with `setText`. |
| Map JSON import | `parseMapFile` rebuilds the map from own properties. Rows are checked character by character against `charToTile`, spawns must be in-grid integers, and the name is trimmed and capped. |
| localStorage | Treated as untrusted: it is parsed again through `parseMapFile`. Keys are never used as object keys. |
| Download file names | Control characters and reserved characters are replaced, and `.json` is always appended. The download is a Blob URL with `rel=noopener`. |
| Prototype pollution | Settings keys are allowlisted, and log payloads are deep-copied through JSON. No dynamic writes are keyed by untrusted data. |
| URLs | Every link is a constant or the build-time repository URL. |
| Sandbox | Lockdown runs before student code (SB-1). `postMessage` is captured and deleted from the whole prototype chain. A forged message could only cheat at the game, since the host still validates it. |
| CI and scripts | Plain `pull_request` trigger, `contents: read`, actions pinned to SHAs, `persist-credentials: false`. `check-naming` uses `execFileSync` with fixed arguments. |

**Noted for Release, not a vulnerability (SR-1):** the CSP exists only as Vite dev and preview headers. A plain static host (for example GitHub Pages) would serve the build **without** it. The main page would stay safe, because the Worker never touches the DOM or storage. But the student sandbox would lose its `eval` and network blocks, and `docs/algorithm-api.md`'s "a request never leaves the browser" would no longer hold. This hosting decision was already deferred in the architecture ("Revisit with GitHub Pages"). The Release runbook must state that any hosted deployment ships the PROD CSP as response headers, or adds an equivalent `<meta http-equiv>` policy where the host allows it, before it is announced.
