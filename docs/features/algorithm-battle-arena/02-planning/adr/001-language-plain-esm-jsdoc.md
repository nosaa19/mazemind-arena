# ADR-001 — Plain ESM JavaScript with JSDoc types in every layer

> Phase 2 · Planning · owner `squad-architect`
> Status: accepted (subject to the Planning gate) · Date: 2026-11-21

## Context

The PRD fixes the engine's language and leaves the rest to Planning (PRD Decisions, "Engine language" and "Left to Planning"; `open-questions.md`, "Still unresolved"). The constraints:

- **AC-2:** a plain `node` child process, "with no bundler, loader or extra flags", imports the engine entry **as committed** and plays a game. So `engine/` must be plain ESM JavaScript.
- **AC-1:** a Vitest purity test plays the AC-2 game "through the engine **and the runtime**". AC-55 replays records in Node. AC-77 and AC-88 run the runtime and UI model in Node. Each of these layers is imported both by Vitest and by the browser bundle.
- **Node floor:** Node 22.13 (ADR-003). Type stripping is unflagged only from 22.18 / 23.6 and covers only erasable syntax, so a plain `node` on the 22.13 floor cannot be relied on to import TypeScript.
- **The repo is public and open to contributors** (K5). The README quickstart is at most 3 commands (AC-60), and CONTRIBUTING must explain the layers simply (AC-61).
- **Verification recipe** is Vitest + lint + build, and nothing else may be added as a side effect (AC-64, `00-recon/codebase-map.md:26-31`).

## Options considered

### Option A — Plain ESM JavaScript + JSDoc everywhere, with no type-check gate
- **How it works:** every `.js` file is native ESM. Shapes are declared once as JSDoc `@typedef`s in `engine/contract/types.js` and referenced with `import('…').Type` in JSDoc. Editors give IntelliSense; nothing checks types in CI.
- **Pros:** one language and one toolchain. No compile step anywhere, so what you read is what Node and the browser run. The AC-2 child process and every Vitest test import source directly. The lowest barrier for student-level contributors. Zero extra dependencies.
- **Cons:** type mistakes are caught only by tests and review. JSDoc is more verbose than TS annotations.

### Option B — TypeScript for `runtime/`, `browser/` and `ui/`; JavaScript for `engine/`
- **How it works:** `.ts` files compiled by Vite (esbuild/oxc strip types); Vitest transforms them. The engine stays `.js`.
- **Pros:** static checking where most of the logic lives (runtime, UI model).
- **Cons:** two languages in one repo. The engine's types would have to be duplicated or hand-maintained in `.d.ts`. Real type checking still needs `tsc` (another dependency and another CI step outside the locked recipe, because Vite only strips types). Contributors need TS. The runtime is no longer importable by plain Node, which a future server run would want.

### Option C — Option A plus `tsc --noEmit --checkJs` as part of `lint`
- **How it works:** add `typescript` as a dev dependency and a `jsconfig.json`; `npm run lint` also type-checks the JSDoc.
- **Pros:** static checking with no compile step.
- **Cons:** another dependency and config. JSDoc-checked codebases produce noisy errors for newcomers (generic and narrowing friction). It enlarges "lint" beyond what the PRD planned. It can be added later at no cost to existing code.

### Option D — TypeScript everywhere, run through Node type stripping
- **How it works:** `.ts` sources executed directly by Node.
- **Pros:** one language, statically typed.
- **Cons:** not available without flags on the 22.13 floor, and AC-2 forbids flags. Rejected.

## Decision

Option A: every layer is plain ESM JavaScript with JSDoc types, and there is no type-check gate this run.

**Why:** AC-2 already forces the engine to be build-free JavaScript, and the runtime has to run in the same plain-Node conditions for the purity, replay and full-game tests. Splitting languages would buy static checking for only part of the code, at the price of a second toolchain and duplicated types. The behaviour that matters most (determinism, timing, rules) is pinned by unit tests, not types. The tradeoff accepted: type errors surface in tests and review, not in the editor gate.

## Consequences

**Now easier:** the AC-2 child process, Vitest, the browser and a future server all run the same source files unchanged. Onboarding is "know modern JavaScript". There are no build artefacts to keep in sync.

**Now harder:** refactoring shared shapes relies on search plus tests. The contract types file (`engine/contract/types.js`) has to be kept accurate by review.

**Locked in:** low. Adding `checkJs` later is a config change. Moving a layer to TypeScript later is mechanical but touches every file in it (days, not weeks).

**Revisit when:** the server run starts (it will likely be on Node ≥ 22, where type stripping is native); or reviews repeatedly catch shape bugs that a type checker would have caught; or contributors ask for it.
