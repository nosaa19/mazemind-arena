# QA run: <YYYY-MM-DD> — <context, for example "PR #12 head" or "release 0.2.0">

> Copy this file to `docs/qa/runs/<YYYY-MM-DD>-<context>.md`. Write roles, never names. No home paths, hostnames or
> email addresses. Do not commit screenshots: name them, and keep the files outside the repository.

| Field | Value |
|---|---|
| Date | <YYYY-MM-DD> |
| Commit | `<short sha>` (<branch or PR>) |
| Tester | <role: owner, maintainer, contributor or QA agent> |
| Method | <manual / automated (`npm run qa:browser`) / both> |
| Browsers | <name and exact version for each, for example "Chrome 158.0.8127.108 (headless)"> |
| Viewports | <for example 1280×720, 1280×600> |
| Targets | <dev (`npm start`) / preview (`npm run preview`) / other> |
| Catalogue | `docs/qa/test-cases.md` as of `<short sha>` |

## Summary

<Two to five bullets: what ran, the overall verdict, new findings, and the most important open item.>

## Results

Cell values: `pass`; `pass*` (every automatable step passed and the *human* steps are listed below); `fail (step N:
what was seen)`; `n/a (reason)`; `not run`. Add `(auto)` for the driver and `(manual)` for a person.

| Case | <Browser 1 @ 1280×720> | <Browser 1 @ 1280×600> | <Browser 2 @ 1280×720> | <…> | Notes |
|---|---|---|---|---|---|
| QA-BOOT-01 | | | | | |
| QA-LOAD-01 | | | | | |
| QA-PLAYERS-01 | | | | | |
| QA-LAYOUT-01 | | | | | |
| QA-LIFECYCLE-01 | | | | | |
| QA-MAP-01 | | | | | |
| QA-MAP-02 | | | | | |
| QA-SETTINGS-01 | | | | | |
| QA-SANDBOX-01 | | | | | |
| QA-SANDBOX-01 (preview) | | | | | |
| QA-RENDER-01 | | | | | |
| QA-INTERVENE-01 | | | | | |
| QA-SANDBOX-02 | | | | | |
| QA-SANDBOX-02 (preview) | | | | | |
| QA-PERF-01 | | | | | |
| QA-PERF-01 (preview) | | | | | |
| QA-A11Y-01 | | | | | |
| QA-REPO-01 | | | | | |
| QA-CI-01 | | | | | |
| QA-SANDBOX-03 | | | | | |

## Evidence

<Per case, the key measurements or observations, especially for anything marked pass*. For an automated pass, paste
the output of `node scripts/qa/report.mjs` here or summarise it.>

## Human-judgement steps

| Case and step | What to judge | Verdict |
|---|---|---|
| | | |

## Findings

Number each new finding with the next free QA-F number (they run across all runs).

| ID | Case and step | Browser and viewport | What was seen | Expected | Severity | Status |
|---|---|---|---|---|---|---|
| QA-Fn | | | | | | open / fixed in `<sha>` / won't fix (reason) |

## Console errors, exceptions and CSP reports

<Each one, with whether a step provoked it on purpose. "None" if there were none.>

## Screenshots (not committed)

<File names only, for example `chrome-1280x720-QA-RENDER-01-vulnerable-virus-closeup.png`.>

## Not run

<Cases, browsers, versions or viewports left out, and why.>

## Notes

<Anything else: test-data quirks, environment limits, wording problems found in a case.>
