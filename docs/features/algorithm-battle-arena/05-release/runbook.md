# Deployment runbook — MazeMind Arena: Algorithm Battle Arena (GM Control Center slice)

> Phase 5 · Release · owner `squad-qa-release`
> Status: approved (2026-12-04) · Feature slug: `algorithm-battle-arena` · Branch: `feature/algorithm-battle-arena`
>
> **This runbook is the deliverable. The squad does not deploy.** A human runs these steps.
> Write it so someone who did not build the feature can ship it at 2am.

## Summary

- **What ships:** the first slice of MazeMind Arena: the engine, the practice sandbox and the GM Control Center.
  It is a **client-only** app that people run locally with `npm start`. **There is no deploy target.** No hosting
  config, Dockerfile or deploy script exists, and hosting was deferred by owner decision Q25. "Shipping" means
  **merging a PR into `main` with green CI**.
- **What goes to GitHub:** the 4 phase commits, plus the Release commit the orchestrator makes before step 1. None of
  them has ever been pushed. Base: `3278862` on `main`, which holds only a one-line `README.md`.
- **Order:**
  1. preconditions;
  2. first push;
  3. open the PR;
  4. repository settings (OW-2);
  5. CI red paths (OW-4);
  6. manual QA, the spike re-run and BE-26 (OW-3);
  7. merge.

  Steps 8 to 10 cover optional future hosting, rollback and monitoring.
- **Most likely thing to go wrong:** pushing the scrub backup `refs/original/…`. It still contains the absolute
  local path that the history rewrite removed. A plain `git push -u origin feature/algorithm-battle-arena` never
  sends it. Never use `--mirror`. Step 2 makes you check before and after.
- **Second most likely:** with the OW-2 branch rule on, a **full revert** of the merge also deletes `ci.yml`. The
  required checks then never report, and the revert PR cannot merge without an admin bypass. See
  [Rollback](#9-rollback).
- **Downtime:** none. Nothing is hosted.
- **Feature flags:** none. **Migrations:** none (no server and no database). Users' saved maps live only in their
  own browser's `localStorage`.

## Decisions

| Decision | Chosen | Why |
|---|---|---|
| What "deploy" means | A merge to `main` via PR, with CI green on all 4 legs | No hosting this run (Q25); the architecture defers hosting ("Revisit with GitHub Pages"). |
| How to push | `git push -u origin feature/algorithm-battle-arena`, and nothing else | Sends only that branch. `--mirror` would also send `refs/original/…`, which holds the scrubbed path. |
| Merge method | **Create a merge commit**, not squash or rebase | `state.json` records the phase commit SHAs (`bd7362c`, `0eb6cc5`, `e58278b`, `3c24f79`). Squash and GitHub's rebase-merge both make new SHAs, which would break those references. A merge commit is also reverted cleanly with `git revert -m 1`. |
| Required approvals on `main` | 0 (status checks only) | With a single maintainer, a required review would block every merge, because GitHub does not let you approve your own PR. Owner decision OQ-R2, 2026-12-04. |
| When to delete `refs/original/…` | Right after the pushed branch is verified (end of step 2) | After that the backup serves no purpose, and keeping it means it could be pushed by mistake. |
| Emergency full revert | **Add "Repository admin" to the `main` ruleset bypass list** when setting up the rule (step 4) | A full revert deletes `ci.yml`, so the required checks never report. The bypass lets the owner merge it. Owner decision OQ-R3, 2026-12-04. |
| How much of OW-3 before merge | **The full M-01 … M-17 grid**, plus BE-26 landed from the M-17 results | AC-91 counts the run as done, and OW-3 is the owner's sign-off. Owner decision OQ-R4, 2026-12-04. |
| Hosting (SR-1) | **Not in this release.** Section 8 lists what a future host must do. | Without the CSP as response headers, a static host weakens the sandbox and breaks a documented guarantee. |
| Hosting, after the merge | **Hosted** at <https://mazemind.naufal-sa.id> on 2026-12-05 (owner decision, replacing OQ-R5 (a)). Caddy serves the build of `2c28f26` with the production CSP as a response header. | Section 8: items 1, 2 and 4 met; item 3 met in Chrome and Edge on the hosted URL (QA-SANDBOX-02 and QA-BOOT-01). Item 3 for Firefox and Safari on the hosted URL is **waived by the owner** (2026-12-06) and tracked in #4; the sandbox itself passed in all 4 browsers in the spike (QA-SANDBOX-03). Deploys and rollbacks: `docs/deploy.md`. |

## 1. Preconditions

Run every command from the repository root. Each command shows its expected result.

| # | Must be true | How to confirm | Expected |
|---|---|---|---|
| 1.1 | Node 26 is active | `nvm use` then `node --version` | `v26.…` (from `.nvmrc`, which contains `26`) |
| 1.2 | The orchestrator's Release commit is made, and the working tree is clean | `git status --porcelain` | **No output.** If `README.md` or `state.json` show as modified, stop and ask the orchestrator to commit them first. |
| 1.3 | On the feature branch | `git branch --show-current` | `feature/algorithm-battle-arena` |
| 1.4 | `main` has not moved, and the branch is based on it | `git fetch origin` then `git rev-parse --short origin/main` then `git merge-base --is-ancestor origin/main HEAD && echo based-on-main` | `3278862`, then `based-on-main` |
| 1.5 | The verification recipe is green | `npm ci && npm run verify` | Exit code 0. The tail shows Vitest `Test Files  69 passed (69)` and `Tests  1457 passed (1457)` (the counts may only go up), `✓ built in …`, and `Naming check passed (… files scanned).` |
| 1.6 | `verify` left the tree clean (`dist/` is git-ignored) | `git status --porcelain` | No output |
| 1.7 | The commits to push are the expected ones | `git log --oneline origin/main..HEAD` | The Release commit on top of `3c24f79 test(…)`, `e58278b feat(…)`, `0eb6cc5 docs(…): planning` and `bd7362c docs(…): grooming`. No other commits. |
| 1.8 | The absolute local path is gone from everything you will push | `git log -p origin/main..HEAD \| grep -cF "$HOME/"` | `0`. Any other number means **stop**: do not push, and tell the orchestrator. |
| 1.9 | Only noreply identities will be published | `git log --format='%ae %ce' origin/main..HEAD \| sort -u` | Only `…@users.noreply.github.com` addresses |
| 1.10 | You can push to `origin` | `git remote -v` and `git ls-remote origin` | `origin` points to the project's GitHub repository (the `repository` URL in `package.json`), and `ls-remote` lists `refs/heads/main` with no auth error |

## Configuration changes

There are **no environment variables and no secrets** anywhere in this release. CI uses no repository secrets
(`.github/workflows/ci.yml`: `permissions: contents: read`, no `secrets.`).

| Key | Component | Secret? | Value / default | Where it is set |
|---|---|---|---|---|
| Node version | dev, CI | no | `26` (pinned); floor `>=22.13.0` | `.nvmrc`; `package.json` `engines.node` |
| Content-Security-Policy (dev) | `npm start` (Vite dev server, port 5173, `strictPort`) | no | `DEV_CSP`: allows `ws://localhost:5173` and `ws://127.0.0.1:5173` for hot reload | `vite.config.js` `server.headers` |
| Content-Security-Policy (prod) | `npm run preview` (port 4173, `strictPort`) | no | `PROD_CSP`: `connect-src 'none'` (quoted in [section 8](#8-sr-1-optional-future-hosting-not-part-of-this-release)) | `vite.config.js` `preview.headers`. **This is the only place the prod CSP exists**, which is the point of SR-1. |
| CI matrix | GitHub Actions | no | ubuntu, windows and macos on `.nvmrc`, plus ubuntu on Node 22.13; `fail-fast: false` | `.github/workflows/ci.yml` |
| Private vulnerability reporting | GitHub repository setting | no | off → **on** | GitHub, Settings (step 4, OW-2) |
| Branch rule on `main` | GitHub repository setting | no | none → requires the 4 CI checks | GitHub, Settings (step 4, OW-2) |
| Saved-map storage | each user's browser | no | keys `mazemind-arena/v1/map/<name>`, plus the probe key `mazemind-arena/v1/probe` | Client-side `localStorage`, per origin (normally `http://localhost:5173`) |

## Migrations

**None.** There is no server, no database and no data that already exists. The map format starts at
`formatVersion` 1. The match record (`0.1.0`, experimental) is never persisted.

| # | Command | Duration (est.) | Reversible? | If it fails midway |
|---|---|---|---|---|
| — | none | — | — | — |

**Ordering against the code deploy:** not applicable.

## Deploy sequence

**Downtime required:** none.

### 2. First push

`refs/original/refs/heads/feature/algorithm-battle-arena` is the **local backup** that `git filter-branch` made
during the path scrub. It points at the old, pre-scrub commits, which **still contain the absolute local path**.
It must **never** be pushed.

1. **Check that the backup exists, and that it is the only thing holding the path:**
   ```bash
   git for-each-ref refs/original
   git log -p refs/original/refs/heads/feature/algorithm-battle-arena | grep -cF "$HOME/"
   git diff --stat refs/original/refs/heads/feature/algorithm-battle-arena 3c24f79
   ```
   **Expected:**
   - one line, `… refs/original/refs/heads/feature/algorithm-battle-arena` (old `1e243b4`);
   - a count above `0`, because the backup does hold the path;
   - **no diff output**, because the scrub changed history but not the final tree.
2. **Dry run.** This shows exactly what would be sent:
   ```bash
   git push --dry-run -u origin feature/algorithm-battle-arena
   ```
   **Expected:** a single line, `* [new branch]      feature/algorithm-battle-arena -> feature/algorithm-battle-arena`.
   **Stop** if any other ref appears, especially anything under `refs/original`.
3. **Push.** Use exactly this command:
   ```bash
   git push -u origin feature/algorithm-battle-arena
   ```
   **Never** use `git push --mirror`, `git push --all`, `git push origin 'refs/*'`, or any command that names
   `refs/original`.
4. **Verify what GitHub has:**
   ```bash
   git ls-remote origin
   git rev-parse feature/algorithm-battle-arena origin/feature/algorithm-battle-arena
   ```
   **Expected:**
   - `ls-remote` lists only `HEAD`, `refs/heads/main` and `refs/heads/feature/algorithm-battle-arena` (plus
     `refs/pull/…` once a PR exists), and **no `refs/original`**;
   - the two SHAs from `rev-parse` are identical.
5. **Delete the local backup** once step 4 checks out:
   ```bash
   git update-ref -d refs/original/refs/heads/feature/algorithm-battle-arena
   git for-each-ref refs/original          # expected: no output
   ```
   *Optional* local clean-up of the old objects (this rewrites only your local `.git`; skip it if unsure):
   `git reflog expire --expire=now --all && git gc --prune=now`.

### 3. Open the PR (SH-9)

`gh` is not installed on the owner's machine, so use the web UI.

1. On GitHub, open the repository. It offers "Compare & pull request" for `feature/algorithm-battle-arena`.
   Otherwise go to Pull requests, New pull request, with base `main` and compare `feature/algorithm-battle-arena`.
2. Title: `feat: MazeMind Arena — Algorithm Battle Arena (GM Control Center slice)`.
3. The body is pre-filled from `.github/pull_request_template.md`. Under "What this changes", write one or two
   sentences and link `docs/features/algorithm-battle-arena/01-grooming/prd.md`. Add a "Carried over" line: none
   expected. The deferred AC-66, AC-67 and AC-68 are excluded, so list here any Should AC that OW-3 fails.
4. **Contributor checklist:** tick each item once it is true. "CI is green" is ticked only after step 3.5.
5. **Reviewer checklist (AC-91 c).** Tick each item when its evidence exists:

   | Item | Evidence | When it can be ticked |
   |---|---|---|
   | AC-25 sandbox gaps documented | `docs/algorithm-api.md` "Known per-browser gaps", updated by BE-26 | **After step 6** |
   | AC-32 API versioning | `test/engine/api-docs.test.js` green; changelog in `docs/algorithm-api.md` | now |
   | AC-43 map format version | `docs/map-format.md`; `test/engine/map-file.test.js` | now |
   | AC-44 map docs and originality | `maps/default.json` ("Pinwheel"), reviewed as original | now |
   | AC-56 original art and credits | `CREDITS.md`; M-10 step 2 | after OW-3 M-10 |
   | AC-59 licence | `LICENSE`; `test/qa/repo-docs.test.js` | now |
   | AC-60 README quickstart | `test/qa/repo-docs.test.js`; M-15 | after OW-3 M-15 |
   | AC-61 CONTRIBUTING | read `CONTRIBUTING.md` | now |
   | AC-63 cross-platform scripts | hygiene tests; the windows and macos CI legs green | after step 3.5 |
   | AC-64 locked recipe only | `test/lint/boundaries.test.js` hygiene; `test/qa/ci-workflow.test.js` | now |
   | AC-76 SECURITY.md | `SECURITY.md`; private reporting enabled | after step 4 |
   | AC-78 PRNG documented | `docs/algorithm-api.md` randomness section | now |
   | AC-82 shared harness core | `test/sandbox/compose.test.js` | now |
   | AC-85 CSP headers | `test/qa/csp-policy.test.js`; M-12 | after OW-3 M-12 |

6. **Expected CI:** the "CI" workflow runs **4 checks**. They are expected to be named:
   - `verify (ubuntu-latest, node .nvmrc)`
   - `verify (windows-latest, node .nvmrc)`
   - `verify (macos-latest, node .nvmrc)`
   - `verify (ubuntu-latest, node 22.13)`

   The names are rendered from the job's `name:` template. Confirm the real names in the PR's Checks tab.
   **All 4 must be green.** If exactly one leg fails, open its log first. "Re-run failed jobs" once is fine for an
   infrastructure hiccup (for example a runner or network error). A second failure of the same test is real: stop
   and report it. The known flake FL-1 was fixed in Phase 4.

### 4. Repository settings (OW-2)

This step is possible only after step 3's first CI run, because GitHub offers a check as "required" only once it
has run. GitHub's menu labels change over time. The "Confirm" column is what matters.

| # | Setting | Where (as of writing) | Confirm |
|---|---|---|---|
| 4.1 | Repository is **public** (K5) | Settings, General, Danger Zone, "Change visibility" | The repository page shows "Public". `SECURITY.md` and the README assume this. |
| 4.2 | **Private vulnerability reporting: on** | Settings, then "Advanced Security" (also labelled "Code security") in the sidebar, then Private vulnerability reporting: **Enable** | The Security tab offers **"Report a vulnerability"** to visitors. Check it from a logged-out or private window. |
| 4.3 | **Branch rule on `main`** | Settings, Rules, Rulesets, New branch ruleset. (Classic alternative: Settings, Branches, Add branch protection rule.) Target: the default branch (`main`). Enable: "Require a pull request before merging" with **0** required approvals; "Require status checks to pass", adding the **4 check names** from step 3.6; "Block force pushes"; "Restrict deletions". | The open PR lists the 4 checks as **Required**. The merge button stays blocked while any check is pending or red. |
| 4.4 | Bypass for an emergency revert | Same ruleset, Bypass list: add "Repository admin" | See [Rollback](#9-rollback). **Decided (OQ-R3): add it.** The bypass list shows "Repository admin". |
| 4.5 | Merge commits allowed | Settings, General, Pull Requests: "Allow merge commits" ticked | The PR's merge button offers "Create a merge commit" |
| 4.6 | Actions allowed | Settings, Actions, General: allow actions (`actions/checkout` and `actions/setup-node` are used, pinned to SHAs) | Step 3's CI ran at all |

### 5. Prove the CI red paths (OW-4, test-plan M-16)

These are throwaway branches. **Never merge them.** CI runs only on `pull_request` and on pushes to `main`, so each
branch needs a **draft PR** to trigger it.

1. **Red test:**
   ```bash
   git switch -c qa/ci-red-test feature/algorithm-battle-arena
   printf "import { it, expect } from 'vitest';\nit('red on purpose', () => expect(1).toBe(2));\n" > test/qa/zz-red.test.js
   git add test/qa/zz-red.test.js
   git commit -m "test: red on purpose (OW-4, do not merge)"
   git push -u origin qa/ci-red-test
   ```
   Open a **draft** PR from `qa/ci-red-test` into `main`. **Expected:** all 4 checks red at the `npm test` step,
   and the merge button blocked by the ruleset. Copy the run URL.
2. **Red naming:**
   ```bash
   git switch -c qa/ci-red-naming feature/algorithm-battle-arena
   ```
   Create `docs/naming-probe.md` containing the source PRD's original name for the Runner role. You will find it
   in `docs/features/algorithm-battle-arena/00-recon/source-prd.md`; do not copy it anywhere else. Then:
   ```bash
   git add docs/naming-probe.md
   git commit -m "docs: naming probe (OW-4, do not merge)"
   git push -u origin qa/ci-red-naming
   ```
   Open a **draft** PR. **Expected:** lint, test and build pass, and the `npm run check:naming` step fails with
   `Naming check failed …` and `docs/naming-probe.md:1`. All 4 checks are red. Copy the run URL.
3. **Record:** paste both run URLs in a comment on the feature PR.
4. **Clean up:** close both draft PRs without merging, then:
   ```bash
   git push origin --delete qa/ci-red-test qa/ci-red-naming
   git switch feature/algorithm-battle-arena
   git branch -D qa/ci-red-test qa/ci-red-naming
   git ls-remote origin 'refs/heads/qa/*'      # expected: no output
   ```

### 6. Manual QA (OW-3), the spike re-run (M-17), BE-26, and the pink-cog decision (QA-3)

1. **Run the checklist** in `docs/features/algorithm-battle-arena/04-testing/test-plan.md`, "Manual QA checklist
   (OW-3)":
   - M-01 to M-17, on the PR head commit (`git switch feature/algorithm-battle-arena && git pull --ff-only && npm ci`);
   - in Chrome, Firefox, Safari and Edge, latest 2 desktop versions each, at 1280×720 and 1280×600;
   - M-09, M-12 and M-13 again on `npm run build && npm run preview`;
   - M-15 on a clean Linux or Windows machine.

   Fill in the grids (pass / fail with the step / n/a). Hand the results to the orchestrator, who records them.
2. **M-17, the spike re-run (R-10):** on `npm start`, open <http://localhost:5173/spike/sandbox/> in each browser.
   **Expected:** spike version 2 and `harnessSha256` starting `d3404a8084a5`.
   - Record S1 to S12. Firefox S10 FAIL is expected and accepted (F-S10).
   - **S8 must read "Native crypto through the prototype chain: not reachable".**
   - Click **Download JSON** and hand each file to the orchestrator.
3. **BE-26 (mandatory, R-12) happens before merge.** squad-backend updates the SB-2 row ("All four (tested
   harness)") of "Known per-browser gaps" in `docs/algorithm-api.md` from the M-17 S8 results:
   - **every browser "not reachable":** remove the row, or reword it as resolved;
   - **any browser reachable:** name that browser and what the student sees.

   Add any other gap that M-09 or M-12 reported. The orchestrator commits the change on the feature branch. Then:
   ```bash
   git pull --ff-only      # if the orchestrator pushed; otherwise:
   git push                # the owner pushes the orchestrator's local commit
   ```
   CI re-runs on the PR and **must be green on all 4 legs again**. `test/engine/api-docs.test.js` guards the docs.
   Now tick AC-25 in the PR checklist.
4. **QA-3, the "pink cog":** during M-10 step 5, decide one of the following, and give the decision to the
   orchestrator to record in `state.json`:
   - (a) keep the vulnerable-Virus sprite;
   - (b) adjust `drawVirus` in `ui/dom/render/sprites.js` before merge, which means a squad-frontend change, a push,
     CI green, and M-10 re-run in all 4 browsers;
   - (c) carry it over as a cosmetic follow-up.
5. **If a Must step fails in OW-3:** do not merge. Report the step and browser. *gap-only* steps (M-12, AC-25) are
   documented through BE-26, not fixed.

### 7. Merge criteria and how to merge

**Merge only when every box is true:**

- [ ] All 4 required checks are green on the **latest** PR head commit (including the BE-26 commit, and any QA-3 change).
- [ ] The OW-2 settings are done: private reporting is on, the `main` rule lists the 4 checks as required, and merge commits are allowed.
- [ ] OW-4: both red-path run URLs are on the PR, and `git ls-remote origin 'refs/heads/qa/*'` is empty.
- [ ] OW-3: every grid cell is filled in, with no unresolved `fail` on a Must step. M-17 is recorded.
- [ ] BE-26 is on the branch, and AC-25 is ticked.
- [ ] The QA-3 decision is recorded.
- [ ] Every PR checklist item is ticked, including the AC-91(c) reviewer items.
- [ ] `git ls-remote origin | grep -c refs/original` prints `0`.
- [ ] Locally, on the PR head: `npm ci && npm run verify` exits 0.

**How to merge:**

1. On the PR, choose **"Create a merge commit"**, not "Squash and merge" or "Rebase and merge"; see
   [Decisions](#decisions). Keep the default message. Confirm.
2. Note the merge commit SHA, which is shown on the PR, or from `git fetch origin && git rev-parse origin/main`.
   You need it for a rollback.
3. Update your local copy:
   ```bash
   git switch main && git pull --ff-only && npm ci && npm run verify
   ```
   **Expected:** exit 0.
4. Run the [smoke checks](#smoke-checks-after-merge). If they pass, delete the remote feature branch, either with
   the PR's "Delete branch" button or `git push origin --delete feature/algorithm-battle-arena`. Its commits stay
   reachable from `main` through the merge commit.

## Feature flags

**None.** There is no runtime flag system and no staged rollout: anyone who pulls `main` gets the whole slice.
Power pellets ("Classic Plus") are a per-game setting, off by default. They are not a release flag.

| Flag | Default | How to enable | Rollout plan |
|---|---|---|---|
| — | — | — | — |

## Smoke checks (after merge)

| # | Check | Command / URL | Expected result |
|---|---|---|---|
| S-1 | CI on the push to `main` | GitHub, Actions, the "CI" run for the merge commit | All 4 legs green |
| S-2 | Fresh-clone quickstart | In a temporary folder: `git clone <repository URL> mm-smoke && cd mm-smoke && npm ci && npm start`, then open <http://localhost:5173> | The boot notice disappears. Ready, with both agents "Random (default)". **Start** plays a game. Stop the server with Ctrl+C. |
| S-3 | Production preview sends the CSP | In the clone: `npm run build && npm run preview`, then in another terminal `curl -sI http://localhost:4173/ \| grep -i '^content-security-policy:'` | Exactly the PROD policy quoted in [section 8](#8-sr-1-optional-future-hosting-not-part-of-this-release). Stop the server. Ports 4173 and 5173 are free afterwards (`lsof -nP -iTCP:4173 -iTCP:5173 -sTCP:LISTEN` prints nothing). |
| S-4 | The in-app docs link now resolves | Repository home, then `docs/algorithm-api.md` on `main` (the header link's fallback URL, `blob/main/…`, F-6) | The page renders. It was a 404 before the merge. |
| S-5 | Repository front page | GitHub repository home | The README renders with the new Status line, and the sidebar shows "MIT license" |
| S-6 | Security reporting | The Security tab, from a logged-out or private window | "Report a vulnerability" is offered |
| S-7 | The backup was never published | `git ls-remote origin \| grep -c refs/original` | `0` |
| S-8 | Clean up the smoke clone | `cd .. && rm -rf mm-smoke` (outside the repository) | Done |

## 8. SR-1: optional future hosting (not part of this release)

> **Status (2026-12-05): hosted.** At the owner's request, the orchestrator deployed the release to
> <https://mazemind.naufal-sa.id>; the owner ran the one step that needs sudo (installing the Caddy site). Against the
> checklist below:
>
> 1. **Met.** Caddy sends the PROD CSP as a response header (`ops/caddy/mazemind.caddy`), on error responses too
>    since the 2026-12-06 fix from the PR #7 review.
> 2. **Met.** `curl -sI` on `/` and `/index.html` shows the exact policy.
> 3. **Met in Chrome 158 and Edge 158** on the hosted URL: QA-SANDBOX-02 (all 14 hostile fixtures blocked, no
>    foreign request completed) and QA-BOOT-01. **Firefox and Safari on the hosted URL: waived by the owner on
>    2026-12-06**, before the README announced the site, and tracked in #4. The risk is limited: the header is
>    byte-identical to the one `npm run preview` sends, and the sandbox spike passed in all 4 browsers.
> 4. **Met.** The app is served from the root of its own host name, so no `base` is needed.
>
> Run report: `docs/qa/runs/2026-12-05-live-deploy.md`. How to deploy and roll back: `docs/deploy.md`.

*Written before hosting, when Q25 had decided there would be no hosting this run.* This section is the binding
checklist for any host. Why it matters: the CSP exists **only** as Vite's dev and preview response headers
(`vite.config.js`). A plain static host would serve `dist/` **without** it. The page itself would stay safe, but the
student sandbox would lose its `eval` and network blocks. `docs/algorithm-api.md` ("What the sandbox blocks")
promises that "a request never leaves the browser", and that promise would become false.

**Required before anything is announced:**

1. **Send the PROD CSP** on every HTML response, as a response header, exactly as in `vite.config.js`'s `PROD_CSP`:
   ```text
   Content-Security-Policy: default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'none'; style-src 'self'; img-src 'self' data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; manifest-src 'none'
   ```
2. **Verify it with curl** on the real URL before telling anyone:
   ```bash
   curl -sI https://<host>/ | grep -i '^content-security-policy:'
   curl -sI https://<host>/index.html | grep -i '^content-security-policy:'
   ```
   **Expected:** the exact policy above, on both. No `'unsafe-eval'`, no `ws:`, no wildcard.
3. **Re-run the browser checks on the hosted URL:** test-plan M-12 (the hostile fixtures plus the network panel) in
   all 4 browsers. The network fixtures must send no request to another origin.
4. **Base path:** the build references assets as `/assets/…` (no `base` is set in `vite.config.js`). A host that
   serves the app under a sub-path, such as a GitHub Pages project site at `/<repo>/`, needs `base` set and a
   rebuild. **UNKNOWN** until a host is chosen.
5. **If the host cannot enforce the CSP**, either do not host, or first change `docs/algorithm-api.md`,
   `SECURITY.md` and the README so they stop claiming network isolation. That is a docs change, reviewed like code.

**GitHub Pages, honestly:** as far as this repo's planning knows, GitHub Pages does **not** let you set custom
response headers. **UNKNOWN** whether that has changed; check GitHub's Pages documentation when hosting is
planned. The only route would then be a `<meta http-equiv="Content-Security-Policy" content="…">` tag, which comes
with these conditions:

- It must be injected into the **built** `index.html` only. A dev-time meta tag would block Vite's hot-reload
  `ws:` (architecture, "CSP delivery"). That is a code change, for example a build-only Vite HTML transform, with
  its own task, tests and review. It is **not** in this release.
- `frame-ancestors` is ignored in a meta policy, so the app could be framed by other sites. The impact is low,
  because the app has no accounts or sensitive actions, but it is a regression against the header policy.
- **UNKNOWN:** whether every supported browser applies a meta-delivered policy to the `blob:` Workers it spawns.
  Verify with M-12 on the hosted URL in all 4 browsers before announcing.
- `curl -sI` cannot see a meta tag. Verify with
  `curl -s https://<host>/ | grep -i 'http-equiv="Content-Security-Policy"'`, and check that the tag comes before
  the first `<script>`.

## 9. Rollback

**Is rollback clean? For code and data, yes. For what has been published, no.** This is a client-only app with no
server, no database and no migrations. Reverting the merge commit restores `main` completely, and users' saved maps
are not touched. But once pushed, the history, the MIT licence grant and the public student API 1.0.0 cannot be
called back. Clones and forks keep them.

**Time limit:** none for the code. A revert is cleanest while `main` has no further commits on top of the merge.
After that, prefer fixing forward, because a revert may conflict. Every day `main` carries the slice, more student
files are written against API 1.0.0.

### Before merge

Close the PR without merging. Optionally delete the remote branch:
`git push origin --delete feature/algorithm-battle-arena`. Nothing reached `main`. Deleting the branch does
**not** erase the pushed commits from GitHub's caches or from anyone who fetched them (see "Something sensitive was
pushed" below).

### After merge: full revert

**Warning:** `main` before the merge (`3278862`) contained only `README.md`. A full revert therefore also deletes
`.github/workflows/ci.yml`. The revert PR then **never reports the 4 required checks**, and the OW-2 rule blocks it.
You need the admin bypass from step 4.4, or you must switch the rule off temporarily.

1. Prefer **fixing forward** with a normal PR if the problem is small.
2. If a full revert is needed:
   ```bash
   git fetch origin && git switch main && git pull --ff-only
   git switch -c revert/algorithm-battle-arena
   git revert -m 1 <merge-commit-sha>      # -m 1 keeps main's side, i.e. undoes the feature
   git ls-files                            # expected: README.md only
   git push -u origin revert/algorithm-battle-arena
   ```
3. Open a PR into `main` titled `revert: algorithm-battle-arena`. No checks run, because the workflow file is
   deleted. Merge with the **admin bypass** (Bypass list, step 4.4), or switch off the `main` rule, merge, and
   switch the rule back on straight away. Use "Create a merge commit".
4. **Expected:** `main`'s tree is `README.md` only, and the README is the one-line original. Because there is no
   workflow, CI no longer runs on `main`.
5. **To re-land later:** a merged branch cannot simply be merged again after a revert. Revert the revert commit
   (`git revert <revert-sha>`) on a new branch, fix the problem there, and open a PR. CI comes back with the
   restored workflow.

### What happens to users' saved maps

- Maps live **only in each user's browser**, in `localStorage` for the origin they ran the app on (normally
  `http://localhost:5173`). The keys are `mazemind-arena/v1/map/<name>`, plus the probe key
  `mazemind-arena/v1/probe`.
- A revert does **not** delete them, and nothing on GitHub can. They stay until the user clears them. If the slice
  comes back, they load again, because map format v1 is read as untrusted input (AC-42, AC-43).
- **Advice to give users:** to keep a map beyond the app, use **Export** (it saves a `.json` file) before deleting.
  To remove only this app's data, open DevTools, then Application (Storage in Firefox), then Local Storage, then
  `http://localhost:5173`, and delete the keys that start with `mazemind-arena/v1/`. Or run this in the console:
  `Object.keys(localStorage).filter((k) => k.startsWith('mazemind-arena/v1/')).forEach((k) => localStorage.removeItem(k))`.
- **Do not** suggest "Clear site data" for `localhost:5173`. That origin is Vite's default port, so it is shared
  with every other local project and would wipe their storage too.

### The student API is now public

- `docs/algorithm-api.md` publishes **API version 1.0.0**: the student file contract, observation schema v1,
  the rules and the PRNG. Students and instructors may write `runner.js` and `virus.js` files against it as soon as
  it is on `main`.
- A revert removes it from `main`, but not from clones, forks or anyone's saved code.
- When the slice re-lands or changes, follow the semver policy in `docs/algorithm-api.md`. Removing or renaming a
  field, or changing a rule's meaning, is a **major** bump. Map format v1 must stay loadable (AC-43).
- The match record `0.1.0` is experimental, with no compatibility promise.

### Something sensitive was pushed (for example the backup ref, or a personal detail)

A revert does **not** help: the data stays in history.

1. Delete the offending remote ref, for example `git push origin --delete refs/original/refs/heads/feature/algorithm-battle-arena`.
2. Note that GitHub may still serve the old commits by SHA from its caches, and that anyone who fetched has a copy.
3. To purge cached views, contact GitHub Support with the commit SHAs.
4. There are no secrets in this repository: CI uses none. A secret would have to be rotated, not just removed.

## 10. Monitoring — first hour

**What exists:** GitHub Actions CI (on PRs and on pushes to `main`), GitHub's Security tab for private reports
(once step 4.2 is done), and Issues and PRs.

**What does not exist, by design:**

- **No hosted app**, so there is no uptime, traffic, latency or error-rate signal.
- **No telemetry or analytics.** AC-58 forbids requests to other origins.
- **No error reporting service.**
- **No dependency bots.** Dependabot and similar are out of scope for this run.

Nobody will learn of a runtime problem except through an Issue, a vulnerability report, or a red CI run.

| Signal | Where | Normal | Roll back (or fix forward) if |
|---|---|---|---|
| CI run for the merge commit on `main` | Actions, then "CI" | 4 green legs in about 5 to 10 minutes. UNKNOWN exact duration: no run has happened yet. | A leg is red twice on the same real test or step. Fix forward if the cause is clear within the session; otherwise do a full revert ([section 9](#9-rollback)). One red leg that passes on "Re-run failed jobs" is an infrastructure hiccup: note it and move on. |
| Fresh-clone quickstart | Smoke check S-2 | The app starts and plays | It fails on a clean clone. That is a release blocker: fix forward or revert. |
| Private vulnerability reports | Security tab, then Advisories | none | A report shows code reaching the UI thread or the network. Do not revert by reflex: the sandbox is documented as practice-grade (`SECURITY.md`). Triage, document the gap (as BE-26 does), and revert only if users are actually at risk. |
| New Issues | Issues | none, or questions | A report of the legacy name, non-original art, or personal data in the repo. The name is handled by CI's naming check plus a fix. Personal data needs the "Something sensitive was pushed" steps, because a revert won't remove it. |
| Dependency advisories | none automatic. Manual: `npm audit` on `main` | not monitored | A critical advisory in a dev dependency (Vite, Vitest, ESLint) gets a normal fix-forward PR. Nothing ships to end users from `node_modules` except what Vite bundles. |

## Unknowns

| What could not be determined from the repo | What decides it / who to ask |
|---|---|
| Whether the GitHub repository is already **public** (K5 says it will be) | The owner: Settings, General. Needed before step 4.2, because private reporting is meant for public repos. |
| The exact **required check names** | The first CI run (step 3.6). The names in this runbook are rendered from the `name:` template in `ci.yml` and must be confirmed in the PR's Checks tab. |
| Whether the owner's account offers **rulesets with a bypass list**, or only classic branch protection | The owner's GitHub settings (step 4.3 and 4.4). Either works; only the revert path differs. |
| **CI duration** and runner availability for the macos and windows legs | The first run (step 3) |
| **Which browser versions** count as "latest 2" for each browser when OW-3 runs | The owner, on the day; recorded in the test-plan grids |
| **Hosting target** (none chosen) | Owner decision in a future run (Q25; architecture "Revisit with GitHub Pages") |
| Whether **GitHub Pages** now supports custom response headers | GitHub's Pages documentation at the time hosting is planned |
| Whether a **meta-tag CSP** reaches the `blob:` Workers in all 4 browsers | M-12 on a hosted URL. Untested, because no hosted build exists. |
| The **base path** a future host needs (`/` or `/<repo>/`) | The chosen host. It decides Vite's `base` setting. |
| Whether there is an **announcement** to students or a class after merge, and who sends it | The owner. Not described anywhere in the repo. |

## Open questions

| # | Question | Options | Answer |
|---|---|---|---|
| OQ-R1 | Merge method | (a) Create a merge commit **(recommended: keeps the phase SHAs in `state.json` valid; clean `revert -m 1`)**; (b) squash (one commit; breaks the recorded SHAs); (c) rebase-merge (GitHub rewrites the SHAs) || **(a) Merge commit**, owner 2026-12-04 |
| OQ-R2 | Required approvals on `main` | (a) 0 approvals, status checks only **(recommended for a single maintainer)**; (b) 1 approval, which needs a second maintainer before any merge || **(a) 0 approvals**, owner 2026-12-04 |
| OQ-R3 | How to merge an emergency full revert past the required checks (the revert deletes `ci.yml`) | (a) Add "Repository admin" to the ruleset bypass list now **(recommended)**; (b) switch the rule off temporarily when needed; (c) only ever fix forward, or revert everything except `ci.yml` || **(a) Admin bypass now**, owner 2026-12-04 |
| OQ-R4 | Does every OW-3 cell have to be filled in before merge, or only M-17 (which BE-26 depends on)? | (a) The full grid before merge **(recommended: AC-91 counts the run as done, and the owner's sign-off is OW-3)**; (b) M-17 plus BE-26 before merge, the rest within a set number of days after, with failures fixed forward || **(a) Full grid before merge**, owner 2026-12-04 |
| OQ-R5 | Hosting (SR-1) | (a) Stay unhosted this run, as Q25 decided **(recommended)**; (b) plan a hosting run with a host that supports response headers; (c) GitHub Pages with a build-only meta CSP, after the per-browser Worker check || **(a) Stay unhosted.** This is the existing decision Q25, confirmed by the orchestrator. **Changed after the merge (owner, 2026-12-05):** hosted at <https://mazemind.naufal-sa.id>. Section 8 is met, except item 3 for Firefox and Safari on the hosted URL, which the owner waived on 2026-12-06 (#4). |
