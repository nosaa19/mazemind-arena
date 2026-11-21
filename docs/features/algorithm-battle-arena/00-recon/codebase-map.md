# Codebase map — algorithm-battle-arena

Recon date: 2026-11-21 · Branch: `feature/algorithm-battle-arena` · Base: `3278862` (Initial commit)

## Repo state

**This is a new project with no existing code.** The repository holds one file:

| Path | Content |
|---|---|
| `README.md` | One sentence: "A browser-based AI algorithm competition platform where students program autonomous Pac-Man and Virus agents using JavaScript." |

There is no package manifest, source code, test setup, CI config, lint config, licence, CONTRIBUTING guide, CLAUDE.md or AGENTS.md. The two recon explorers were not run because there is nothing to trace. Every convention below is **to be established** by this feature, not inherited.

Remote: `github.com/nosaa19/mazemind-arena` is **public and open to outside contributors**. Everything committed, including these docs, is public.

## Environment available on the maintainer machine

- Node v20.19.6, npm 10.8.2, pnpm 12.16.1
- macOS (darwin)

Contributors will be on other platforms. Tooling must not assume macOS.

## Verification recipe (locked)

Precedence result: no CLAUDE.md, no existing runner → `none-found`. At kickoff the owner **explicitly chose to add Vitest** as part of the scaffold. Locked recipe:

- unit tests: Vitest (engine rules, collisions, fallback, seeded determinism)
- plus build + lint

The exact commands are fixed by Planning once the package layout exists. No other test framework may be added as a side effect of a later phase.

## Kickoff decisions (2026-11-21)

| Decision | Value | Why |
|---|---|---|
| Scope of this run | PRD phases 1–3, browser-only: engine, algorithm interface + seeded random fallback, sandboxed practice execution, Game Master Control Center | The full PRD is a 6-phase platform. This slice matches the supplied dashboard layout. |
| Out of scope (later runs) | Student accounts, code editor/upload management, server-side execution, tournaments/role reversal, leaderboard, replay UI | Deferred; the engine must be written so it can later run unchanged in Node. |
| Role naming | The PRD's "Pac-Man" role is **Runner** everywhere: student API (`state.runner`, `runner.js`), UI and code. The chaser stays **Virus**. Product name: **MazeMind Arena**. | Do not recreate a trademarked game's name, characters or look. The repo is public. |
| Visual direction | Keep the owner's dashboard layout (header nav; left column Game Status / Players / Map Preview; centre maze; right column GM Controls / Map Editing Tools; bottom Event Log) and the dark + yellow-accent dashboard palette. Agents and maze use **original** art, not the classic neon-blue-wall maze, chomping yellow circle or ghost sprites. | Same reason as the naming decision. |
| Branch | `feature/algorithm-battle-arena`, base `3278862` | — |

## Inputs

- Source PRD (verbatim): `00-recon/source-prd.md`
- Layout reference: the owner's screenshot of the Game Master Control Center, described panel by panel above. It is not committed because it uses the original game's branding.

## Implications for design

1. The simulation must be **pure and deterministic** (seeded RNG, no DOM, no wall clock inside the step function), so the same engine can run in a Web Worker now and in Node for official matches later (PRD FR-07, NFR 7.3/7.4).
2. Student code runs untrusted. In the browser that means a dedicated Worker per agent with a per-tick timeout and termination on overrun. This is practice-grade isolation only, not the server sandbox the PRD requires for tournaments.
3. Every Game Master intervention must already be a timestamped, tick-stamped event (FR-03/FR-08), because replay and tournament fairness (FR-12, FR-15) depend on it later.
4. The project is public and open to contributors, so it needs a licence, CONTRIBUTING notes, a CI workflow that runs the locked recipe, and a README that gets a newcomer running in a few commands.
