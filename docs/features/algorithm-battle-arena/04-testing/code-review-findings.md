# Code review findings (Phase 4)

`/code-review high 133b795..d5f3467` · 2026-11-28 · run by the orchestrator in the main loop

The diff is about 36k lines, so the reviewer read selectively. Engine, runtime, sandbox and the browser adapters were read in full, plus the main UI model and panel files. Not covered: test files, `spike/`, CSS and most dialogs. The repo has no CLAUDE.md, so there were no conventions to check against.

| # | Severity | File | Finding | Orchestrator verdict | Action |
|---|---|---|---|---|---|
| 1 | important | `ui/dom/main.js:159` | `pagehide` always disposes the session. A page restored from the back/forward cache is then dead: every command returns `disposed`. | **Confirmed** in the code. | Fix: squad-frontend disposes only when `event.persisted` is false. |
| 2 | nit | `runtime/session.js:584` | Restart doesn't refuse with `agent_loading` the way Start does. | **By design (R-4):** Restart during a load check is allowed. A check that finishes mid-game logs one `loaded` line, which is the accepted cost. | No change. |
| 3 | nit | `ui/dom/panels/maze.js:110` | The toast expiry is based on a stale `frameNow`, so after an idle stretch the toast disappears on the next frame. | **Confirmed.** | Fix: squad-frontend bases it on the current time. |
| 4 | nit | `runtime/agent-host.js:624` | `crashStreak = 0` runs before the `p.judged` early return. A discarded late reply therefore resets the streak, contrary to the comment and AC-24, and an agent that keeps crashing but replies late after each timeout is never marked crashed. | **Confirmed.** | Fix: squad-backend moves the reset after the early return and adds a regression test. |
