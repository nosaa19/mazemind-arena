# ADR-005 — Lint and purity enforcement: ESLint 10 flat config, core rules + one local import-boundary rule, self-tested

> Phase 2 · Planning · owner `squad-architect`
> Status: accepted (subject to the Planning gate) · Date: 2026-11-21

## Context

The PRD makes layer boundaries lint-enforced, and says that `lint` must fail on each violation:

- **AC-1 (engine):** a long ban list of globals (`window` … `import.meta`); no async or Promises; imports relative, ending in `.js`, with no `?`, and staying inside `engine/`. "Adding `Math.random()` to any engine file makes `lint` fail."
- **AC-77 (runtime):** a ban list of browser globals; imports only from `engine/` and `runtime/`.
- **AC-88 (`ui/model`):** no `window`, `document`, `navigator`, `localStorage`, `requestAnimationFrame` or any DOM type, and never imports `browser/`.
- **AC-89:** no `alert`, `confirm` or `prompt` in any source directory.
- **AC-33:** examples use only the documented API and the guaranteed globals.
- **AC-57:** the legacy role name appears in no tracked file path or content outside an allowlist. This is a CI step.
- **AC-64:** lint, test and build only. No other test framework.

There is also a structural need. The frontend must use the backend only through its public entries (`engine/index.js`, `runtime/index.js`), so that the engineers' ownership boundaries (`architecture.md` §File ownership) are mechanical, not a matter of convention.

## Options considered

### Option A — ESLint core rules, ES-only globals per layer, one local rule, and a Vitest self-test
- **How it works:** `languageOptions.globals` for `engine/`, `runtime/` and `ui/model/` is **empty** (ECMAScript globals come from `ecmaVersion`), so `no-undef` rejects every DOM or Node global. `no-restricted-globals`, `no-restricted-properties` and `no-restricted-syntax` cover the names and constructs that *are* ES built-ins (`Date`, `Math.random`, `Intl`, `Promise`, `async`, `import.meta`, `toLocale*`). A local rule `local/import-boundary` (`scripts/eslint/import-boundary.js`, about 60 lines) resolves each import specifier against the importing file's directory and checks it against the layer's allowed path prefixes, its extension and its query. `test/lint/boundaries.test.js` proves each rule both fires and stays quiet on clean code.
- **Pros:** three dev dependencies (`eslint`, `@eslint/js`, `globals`). Path-resolving boundaries that work at any nesting depth. The rules themselves are tested.
- **Cons:** one in-house rule to maintain.

### Option B — `eslint-plugin-boundaries` or `eslint-plugin-import-x` (`no-restricted-paths`)
- **Pros:** off-the-shelf boundary rules.
- **Cons:** more dependencies, each with its own resolver configuration and ESLint 10 compatibility risk. Overkill for 6 path zones.

### Option C — `dependency-cruiser` alongside ESLint
- **Cons:** a second analysis tool and config outside the planned recipe.

### Option D — A custom Node script with regex scanning instead of ESLint
- **Cons:** reimplements parsing badly (comments, strings, template literals). No editor integration.

## Decision

Option A. The naming check (AC-57) is a separate script, because it must scan **every tracked file and path**, including Markdown, JSON and asset names, which ESLint never sees.

### Rule matrix for `eslint.config.js` (shared; written by the orchestrator)

Every block also inherits a base layer: `@eslint/js` `recommended`; `languageOptions.ecmaVersion: 2022`; `sourceType: "module"`; `no-alert: "error"`; `no-restricted-globals` including `alert`, `confirm` and `prompt`; `no-unused-vars: ["error", {argsIgnorePattern: "^_"}]`; `prefer-const`; `eqeqeq: ["error", "always"]`. Global ignores: `dist/**`, `node_modules/**`, `coverage/**`, `test/fixtures/agents/**` (deliberately broken or hostile student code).

| Files | Globals | Extra rules |
|---|---|---|
| `engine/**/*.js` | none (ES only) | `no-restricted-globals`: `window, document, self, globalThis, navigator, Worker, postMessage, setTimeout, setInterval, setImmediate, queueMicrotask, requestAnimationFrame, Date, performance, crypto, process, require, Buffer, fetch, Intl, Promise, console`. `no-restricted-properties`: `Math.random`; any object's `toLocaleString`, `toLocaleDateString`, `toLocaleTimeString`, `toLocaleUpperCase`, `toLocaleLowerCase`, `localeCompare`. `no-restricted-syntax`: `:function[async=true]`, `AwaitExpression`, `ForOfStatement[await=true]`, `MetaProperty[meta.name='import']`, `ImportExpression`. `local/import-boundary`: `{allow: ["engine/"]}` |
| `runtime/**/*.js` except `harness.js` | none (ES only) | `no-restricted-globals`: the AC-77 list (`window, document, self, navigator, Worker, postMessage, requestAnimationFrame, setTimeout, setInterval, localStorage, indexedDB`) **plus** `globalThis, Date, performance, crypto, fetch, process, require, Buffer, setImmediate, queueMicrotask, Intl, Promise, console`. `no-restricted-properties`: as for the engine. `no-restricted-syntax`: as for the engine (ADR-008). `local/import-boundary`: `{allow: ["engine/index.js", "engine/contract/", "runtime/"]}` |
| `runtime/sandbox/harness.js` | none (ES only); `sourceType: "script"` | As for the runtime, plus `no-restricted-syntax`: `Program > :not(ExpressionStatement)` and `Program > ExpressionStatement > :not(FunctionExpression)` ("harness.js must be exactly one parenthesized function expression"). Also `no-unused-expressions: "off"`. A free `self`, `postMessage` and so on fails `no-undef`; the harness must use its `scope` parameter. |
| `ui/model/**/*.js` | none (ES only) | `no-restricted-globals`: `window, document, navigator, localStorage, sessionStorage, indexedDB, requestAnimationFrame, self, globalThis, Worker, fetch, console` (DOM types already fail `no-undef`). `local/import-boundary`: `{allow: ["engine/index.js", "engine/contract/", "ui/model/"]}` |
| `browser/**/*.js` | `globals.browser` | `local/import-boundary`: `{allow: ["engine/index.js", "engine/contract/", "runtime/index.js", "runtime/sandbox/", "browser/"], allowQuery: ["raw"]}` |
| `ui/dom/**/*.js` | `globals.browser` + `{__APP_REPOSITORY_URL__: "readonly"}` | `local/import-boundary`: `{allow: ["engine/index.js", "engine/contract/", "runtime/index.js", "browser/", "ui/", "maps/", "examples/", "docs/"], allowQuery: ["raw"], allowExtensions: [".js", ".json", ".md"]}` |
| `examples/*.js` | `{console: "readonly"}` only; `sourceType: "script"` | `no-unused-vars: ["error", {varsIgnorePattern: "^(decideMove\|init)$"}]` (student-script view of AC-33) |
| `spike/**/*.js` | `globals.browser` + `globals.worker` | — |
| `test/**/*.{js,mjs}`, `scripts/**/*.{js,mjs}`, `*.config.js` | `globals.node` | none of the layer rules |

### `local/import-boundary` (`scripts/eslint/import-boundary.js`)

- **Inspects** `ImportDeclaration`, `ExportNamedDeclaration` and `ExportAllDeclaration` with a `source`, and literal `ImportExpression` sources.
- **Options:** `allow: string[]` (repo-relative POSIX prefixes; an entry ending in `.js` matches that exact file), `allowQuery: string[]` (default `[]`), `allowExtensions: string[]` (default `[".js"]`).
- **Reports**, in this order:
  1. **Bare specifiers** (not starting with `.` or `/`), including `node:` builtins: there are no runtime dependencies, so no source layer may import a package.
  2. A `?query` not in `allowQuery`.
  3. An extension not in `allowExtensions`.
  4. A resolved target that is not under any `allow` prefix. Resolution is `path.resolve(dirname(context.filename), spec)`, with a leading `/` resolved against `context.cwd`, made relative to `context.cwd` and POSIX-normalized.
- Message format: `"<layer> may not import '<spec>' (resolves to <path>; allowed: <list>)"`.

### Naming check (`scripts/check-naming.mjs`, AC-57)

- **Lists files:** `git ls-files -z`.
- **Allowlist (exact):** `docs/features/*/00-recon/**`, `docs/features/*/state.json`, `scripts/check-naming.mjs`.
- **Patterns:** case-insensitive. Built from the legacy role name recorded at kickoff (K2) in every common spelling: joined, hyphenated, spaced, underscored and camel-cased. The pattern text exists only in this allowlisted script.
- **Scans:** each path, and each file's UTF-8 content. A file with a NUL byte in its first 8 KB is treated as binary, and only its path is scanned.
- **Output:** `path:line` for each hit; exit code 1 if there are any.
- Cross-platform: Node + `git` only.

## Consequences

**Now easier:** each boundary is one table row. A new contributor gets an exact, path-specific message. The frontend physically cannot reach backend internals, which also enforces the ownership split. AC-1's "adding `Math.random()` fails lint" is itself a test.

**Now harder:** adding a layer or a new allowed import edge means editing the shared config (an orchestrator change raised at the gate). Engine and runtime authors cannot use `console` for debugging; tests are the place for that.

**Locked in:** low. Rules are config. The local rule is small and covered by tests.

**Revisit when:** the server run adds a Node-side layer (it will need `node:` imports in its own zone), or the boundary count grows past about 10 zones, where a plugin would pay for itself.
