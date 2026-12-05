# QA suite

The living, app-wide QA suite for MazeMind Arena. It holds the browser-level checks that unit tests cannot make, and
the record of every time they were run.

| Path | What it is |
|---|---|
| [`test-cases.md`](test-cases.md) | The case catalogue: every case, with its steps, expected results and automation status. This is the maintained list. The feature test plan's checklist (M-01 … M-17) was its starting point. |
| [`runs/`](runs/) | One report per QA run, made from [`runs/_template.md`](runs/_template.md). |
| [`../../scripts/qa/`](../../scripts/qa/) | An optional driver that runs the automatable steps in headless Chrome or Edge. |

## How it relates to unit tests and CI

- **The CI gate is unchanged.** Every pull request must pass `npm run lint`, `npm test` (Vitest in Node), `npm run
  build` and `npm run check:naming`. That locked recipe covers the engine, runtime, sandbox core and UI decisions.
- **The QA suite covers what only a real browser shows:** Workers and the Content-Security-Policy, layout, rendering,
  focus, timing in a real tab, files and downloads, and the look of things. A person runs it, with or without the
  driver.
- **The driver is never part of `npm test` or CI.** It has no dependencies, and it never replaces the judgement steps
  marked *human* in the catalogue.

## When to run it

| Occasion | What to run |
|---|---|
| Before merging a PR that changes UI or behaviour | The cases for the areas the PR touches, plus the smoke set: QA-BOOT-01, QA-LOAD-01, QA-MAP-01 and QA-SANDBOX-02. Chrome and Edge with the driver; Firefox and Safari by hand when the change is browser-sensitive (Workers, CSP, layout, input). |
| On release | Every active case, in the latest 2 desktop versions of Chrome, Firefox, Safari and Edge, at 1280×720 and 1280×600 (see each case's viewports), plus the preview targets. |
| After a deploy | QA-SANDBOX-02 and QA-BOOT-01 against the live site: `npm run qa:browser -- --browser=chrome --launch --base-url=https://mazemind.naufal-sa.id/ --cases=QA-SANDBOX-02,QA-BOOT-01`. See [`../deploy.md`](../deploy.md). |
| After a QA finding is fixed | The case that holds the finding's step, in the browser where it was found. |

## Running a manual pass

1. Run `nvm use` (Node 26), then `npm ci`, on the commit under test.
2. Start the app:
   - **dev:** `npm start` serves <http://localhost:5173> with the development CSP;
   - **preview:** `npm run build && npm run preview` serves <http://localhost:4173> with the production CSP. Cases
     whose targets include *preview* are run there as well, because the minified build is the only place a
     build-induced difference shows.
3. Set the browser's **inner** viewport with its responsive mode, and confirm it in the console:
   `innerWidth + "x" + innerHeight` must print `1280x720` or `1280x600`.
4. Follow each case's steps in [`test-cases.md`](test-cases.md). Agent fixtures are in `test/fixtures/agents/`, and
   their expected outcomes are in that folder's `README.md`. Create negative-test files (oversized or malformed)
   in a temporary folder **outside** the repository.
5. Record the run (see [Recording a run](#recording-a-run)).

## Running the automated pass

The driver runs the steps marked *auto* in the catalogue. It needs the app running (`npm start`, or `npm run
preview` for the preview target).

```bash
npm run qa:browser                                                 # list the cases; launches nothing
npm run qa:browser -- --browser=chrome --launch --cases=QA-BOOT-01,QA-LOAD-01
npm run qa:browser -- --browser=edge --launch --viewport=1280x600 --cases=QA-LAYOUT-01,QA-MAP-01
npm run qa:browser -- --browser=chrome --launch --base-url=http://localhost:4173/ --cases=QA-SANDBOX-01,QA-SANDBOX-02,QA-PERF-01
node scripts/qa/report.mjs > summary.md                           # Markdown summary of the latest results
```

| Flag | Environment variable | Default |
|---|---|---|
| `--browser` | `QA_BROWSER` | `chrome` (`chrome` or `edge`) |
| `--launch` | `QA_LAUNCH` | off: attach to a browser already listening on the port. With it, the driver starts a headless browser with a throwaway profile and stops it at the end. |
| `--binary` | `QA_BROWSER_BIN` | the standard install path for the OS, if present |
| `--port` | `QA_PORT` | 9350 for Chrome, 9351 for Edge |
| `--base-url` | `QA_BASE_URL` | `http://localhost:5173/` |
| `--viewport` | `QA_VIEWPORT` | `1280x720` |
| `--cases` | `QA_CASES` | none, which lists the cases |
| `--out` | `QA_OUT` | `mazemind-qa` in the OS temporary folder (never inside the repository) |
| `--repo` | `QA_REPO` | the git top level of the current directory |
| `--fixtures` | `QA_FIXTURES` | `test/fixtures/agents` in the repository |
| — | `QA_ONLY` | QA-SANDBOX-01 only: a comma-separated list of fixture files to re-check; the summary merges them into the last full run |
| — | `QA_CLONE` | QA-REPO-01 only: a clean clone that has run `npm ci && npm run build` |

**Output** (all paths under the home folder, the repository and the output folder are replaced by `~`, `<repo>`
and `<out>`):

- `results/<browser>-<viewport>-<time>.json`: one file per run, with the case ID, legacy ID, browser and exact
  version, viewport, base URL, verdict, every step's verdict and note, and screenshot paths;
- `events/<run>-<case>.json`: console messages, exceptions, CSP reports and network requests from the page and its
  Workers;
- `shots/<browser>-<WxH>-<case ID>-<what>.png`.

Step verdicts are `pass`, `fail`, `error` (the driver itself failed), `not automatable` (a human must judge),
`not observed` (the state passed too quickly to see) and `note`. A case is `pass (partly manual)` when every
automatable step passed and some steps still need a person.

**Timing cases** (QA-PERF-01) measure real tick rates: run them with no other browser run in parallel. Run one browser
at a time on a busy machine.

## Recording a run

1. Copy [`runs/_template.md`](runs/_template.md) to `runs/<YYYY-MM-DD>-<context>.md`, for example
   `runs/2026-12-04-pr1-ow3.md`.
2. Fill in the commit, the tester's **role** (owner, maintainer, contributor or QA agent), the method, the exact
   browser versions and the viewports.
3. Fill in the results table **by case ID**, one column per browser, viewport and target. For an automated pass,
   `node scripts/qa/report.mjs` gives the table and the error list to paste in.
4. Give each new finding the next free **QA-F** number (`QA-F1`, `QA-F2`, …). Numbers run across all runs and are
   never reused.
5. **Privacy:** write roles, never names. No home paths, hostnames or email addresses. Do not commit screenshots:
   name them in the report and keep the files outside the repository.

## Changing the catalogue

- **Adding a case:** take the next free number in its area, for example `QA-MAP-03`. A new area gets a new
  upper-case word. Fill in every field (area, ACs, targets, viewports, steps, automation per step). If the driver can
  run it, add one function to a file in `scripts/qa/cases/` with the same ID.
- **Changing a case:** edit its steps and add a line to the case's *Changes* note with the date and the reason. Keep
  the ID.
- **Retiring a case:** set its status to `retired`, with the date and the reason, and leave it in the file. Remove
  or skip its driver function.
- **IDs are never reused,** not even for a retired case.
- **A fixed QA finding gets a step** in the case where it would show again, with its QA-F number, so the next run
  checks the fix.

## Limits

- **The driver speaks the Chrome DevTools Protocol, so it drives Chrome and Edge only.** Firefox and Safari are run by
  hand.
- **It tests the browser version installed on the machine.** The "latest 2 versions" rule needs a person with the
  N−1 versions.
- **Headless differences:**
  - native `<select>` menus are driven by type-to-select;
  - file choosers are intercepted, so a file is supplied directly (Cancel is simulated by supplying none);
  - there is no OS keyboard layout switch (AZERTY is simulated with the event an AZERTY layout produces);
  - there is no screen reader;
  - browsers are launched with background-timer throttling off.
- **Steps marked *human*** (look, originality, speech, smoothness, flashing, CPU use) always need a person, whatever
  the driver reports.
