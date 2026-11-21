# ADR-003 — npm with a committed lockfile; develop on Node 26 LTS, support Node ≥ 22.13; Vitest 5

> Phase 2 · Planning · owner `squad-architect` (revised by the orchestrator at the owner's request)
> Status: accepted · Date: 2026-11-22 · Resolves OQ-P1

## Context

- **The maintainer machine** has nvm with Node 20.19.6 (the nvm default), 22.23.2, 24.22.0, and 26.13.1 (installed 2026-11-22 for this project). Contributors use Windows, macOS and Linux (`00-recon/codebase-map.md`).
- **The Node release line on 2026-11-22** (`nvm ls-remote --lts`):
  - Latest LTS: **26.13.1 "Lithium"**.
  - Node 24 "Krypton": maintenance LTS.
  - Node 22 "Jod": maintenance LTS until April 2027.
  - Node 20: end of life since 2026-04-30.
- **Registry facts** (`npm view`, 2026-11-21):

  | Package | Version | `engines.node` |
  |---|---|---|
  | vite | 8.3.8 | `^20.19.0 \|\| >=22.12.0` |
  | eslint / @eslint/js | 10.15.0 / 10.0.1 | `^20.19.0 \|\| ^22.13.0 \|\| >=24` |
  | globals | 17.14.0 | `>=18` |
  | vitest | 5.1.1 | `^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0` |

- **Why the floor is 22.13, not 22.12:** ESLint 10 requires `^22.13.0` on the 22 line, and `engine-strict` would make `npm ci` fail on 22.12. The floor is the highest minimum across all five dev dependencies.
- **Owner decision (2026-11-22, OQ-P1):** use the latest stable Node for development, and keep a floor that still admits contributors on Node 22 and 24, which are common on school machines.

## Options considered

### Option A — floor 20.19, Vitest 4.1.x (the original proposal)
- **Pros:** matched the first PRD wording and the maintainer's default Node.
- **Cons:** an EOL runtime, and Vitest held one major behind. **Rejected by the owner.**

### Option B — pin 26, support ≥ 22.13, Vitest 5 (chosen)
- **How it works:**
  - `package-lock.json` is committed and CI uses `npm ci`.
  - `.nvmrc` = `26`; `engines.node` = `>=22.13.0`; `.npmrc` sets `engine-strict=true`.
  - CI runs the 3-OS matrix (ubuntu, windows, macos) on the `.nvmrc` Node, plus one `ubuntu-latest` job on **22.13** to prove the floor.
- **Pros:**
  - Current toolchain majors on a supported, active LTS.
  - The floor covers Node 22, 24 and 26.
  - Every dependency's `engines` range admits the whole span.
- **Cons:**
  - The maintainer runs `nvm use` in the repo (the nvm default stays 20).
  - Odd-numbered releases (23, 25) are rejected by `engine-strict` because of Vitest's `engines`. That is acceptable, because neither is LTS.

### Option C — require Node 26+
- **Pros:** simplest CI.
- **Cons:** locks out contributors on 22 and 24. Rejected.

## Decision

Option B.

**Dependency list** (all `devDependencies`; there are no runtime `dependencies`):

| Package | Range | Why |
|---|---|---|
| `vite` | `^8.3.8` | Dev server (with CSP headers), `?raw` and `import.meta.glob` imports, production build |
| `vitest` | `^5.1.1` | The locked test runner (K3) |
| `eslint` | `^10.15.0` | Lint (AC-1, AC-77, AC-88, AC-89) |
| `@eslint/js` | `^10.0.1` | `recommended` rule set |
| `globals` | `^17.14.0` | Browser, worker and node global sets for the layers allowed to use them |

## Consequences

**Now easier:**
- One supported toolchain line with no pinned-behind major.
- Deterministic installs.
- Identical commands on all three OSes. On Windows `npm run …` uses `cmd.exe`, where `&&` works, and no script uses POSIX-only syntax.

**Now harder:**
- Code must not use any Node API newer than 22.13 in anything the tests or the AC-2 plain-`node` check run. The 22.13 CI job enforces this.
- The README tells contributors to run `nvm use` (or install Node 22.13+).

**Locked in:** low. The floor, the pin and the package manager are all config.

**Revisit when:**
- Node 22 reaches end of life (April 2027): raise the floor to 24.
- Vite, ESLint or Vitest publishes a major that drops 22.
