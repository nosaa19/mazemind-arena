# API contract — MazeMind Arena: Algorithm Battle Arena (GM Control Center slice)

> Phase 2 · Planning · owner `squad-architect`
> Status: draft · Feature slug: `algorithm-battle-arena`
>
> **This document was binding for Phase 2.** The frontend coded against it while the backend was still being
> written. It is kept as that phase's record, and code comments still cite its sections ("api-contract §…").

## Changed since: the Virus team (2026-12-12, PR #8)

API 2.0.0, rules 2.0.0 and match record 0.2.0 replace parts of this document. **Where the two disagree, the current
contract wins:** [`docs/algorithm-api.md`](../../../algorithm-api.md) for the student API and the rules, and
`engine/contract/constants.js` and `engine/contract/types.js` for constants and shapes. The text below is unchanged.

| Section | What no longer applies |
|---|---|
| §A.3 | Observation v2: one `viruses` entry per Virus (up to 4), with `releaseInTicks` and `movesThisTick`; new fields `selfIndex` and `speed`. |
| §A.1, §A.4, §A.6 | Every Virus runs its own copy of the Virus file, with its own context, `init`, time budget and termination streak. |
| §A.8 | New action source `resting`: a Virus that is not released yet, or rests for its speed, STAYs and is not asked. |
| §B, §A.7 | Six more streams, for Viruses 2 to 4. The four streams here and their known answers are unchanged; Virus 1 uses the `virus.*` ones. |
| §D | `GameState.viruses[]` replaces `virus`; `resolveTick` takes `{runner, viruses}`; `buildObservation`, `availableMoves`, `fallbackAction` and the `teleport`, `freeze` and `manual` primitives take a Virus `index`; four more exports (`virusMoves`, `releaseInTicks`, `speedAllows`, `streamNameFor`). Virus events carry `index`, `capture` carries `by`, and `power_end` has the cause `runner_captured`. |
| §E | `teleport`, `setFrozen`, `setManual` and `setManualDirection` take an optional Virus `index`; `SessionView` has `game.viruses[]`, `game.virusSpeedPercent`, `agents.virus.virusIndex` and `pending[].index`. |
| §F | Virus payloads name their Virus in `index`. |
| §G | Record 0.2.0: one action triple per Virus in each tick, and `index` on Virus interventions. |
| Shared types | `SETTINGS_BOUNDS` gains `virusCount`, `virusSpeedPercent` and `virusReleaseTicks`, and `powerPelletsEnabled` defaults to `true`; `examples/catalog.json` gains `starters`. |

§C (map format v1) and §H (sandbox protocol) still apply as written.

There are no HTTP endpoints. The app is browser-only, with no server (PRD Summary). The "API" here is six interfaces plus two shared code files:

| § | Interface | Consumers | Stability |
|---|---|---|---|
| A | Student algorithm API v1 (contract, observation v1, globals, limits, Reference E) | Students; `docs/algorithm-api.md` | **Public, semver** (AC-32) |
| B | PRNG specification | Engine, sandbox harness, future server | Part of rules version 1.0.0 (AC-78) |
| C | Map file format v1 | Users' saved and exported maps; bundled maps | **Public, `formatVersion` 1** (AC-43) |
| D | Engine module (`engine/index.js`) | Runtime, `ui/model`, `ui/dom`, plain Node | Internal, but the plain-Node entry (AC-2) |
| E | Runtime module (`runtime/index.js`): `Session`, `SessionView`, ports | `ui/dom`, `ui/model` (types only), tests | Internal, binding between the two engineers |
| F | Log events (`LogEvent` catalogue) | Event Log (`ui/model`), tests | Internal, binding |
| G | Match record `0.1.0` | Tests (AC-55); the future replay run | **Experimental, no compatibility promise** (NQ5) |
| H | Sandbox wire protocol, composer and harness | `runtime/agent-host`, `browser/sandbox`, `test/support/vm-executor` | Internal (backend only) |

## Summary

- Student contract v1 (§A): one classic script per role. It defines `decideMove(state)` and optionally `init(state)`, and returns one of five exact action strings. The observation schema v1 has 18 fields, including `lastAction`, plus `reason` in the object passed to `init`. The harness seeds `Math.random` and `crypto` and removes timers.
- PRNG (§B): counter-indexed mulberry32 over keys derived with `fmix32`. Exact algorithm and known-answer vectors are committed below.
- Map file v1 (§C): JSON with `rows` as strings of `#` `_` `.` `o` and a separate `spawns` object. Imports are parsed field by field, with 9 rejection codes.
- Engine (§D): 23 pure function exports, plus the re-exported contract constants. All are synchronous, none mutates its inputs, and every expected failure returns a result instead of throwing.
- Runtime (§E): `createSession(options)` returns a `Session` with 23 synchronous commands plus `getView()` and `subscribe()`. Ports: `Clock`, `Scheduler`, `ExecutorFactory`.
- Events (§F): one `LogEvent` shape and a closed catalogue of 46 types across 5 categories.
- Record (§G): `recordFormatVersion: "0.1.0"`, inputs only, compact per-tick entries.
- Sandbox protocol (§H): protocol `v: 1`, 2 host message types and 5 sandbox message types, each validated field by field on the host.
- Nothing breaks. This is a greenfield repo with no existing API.

## Decisions

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Result style | `{ok: true, …}` / `{ok: false, error: {code, message, details?}}`; never throw for expected failures | Exceptions | AC-10 requires that disallowed transitions return an error result. It is also uniform across layers. |
| Tile representation | Names (`"WALL"`…) in the observation, interventions and edits; characters (`#` `_` `.` `o`) in map rows, map files and serialized state | Names everywhere | Names are readable for students. Characters keep rows, saved maps and the state hash compact. |
| UI ↔ runtime coupling | The UI pulls `getView()` once per frame after an `onChange()` ping; events are pushed through `onEvents()` | Pushing a full view on every change | Coalescing to one paint per frame is a UI rule (AC-31, AC-46). Events must not be lost between frames. |
| Event ordering | A single session-wide `seq`, assigned by the runtime, also for UI-originated events (`logUiEvent`) | Separate counters for UI and runtime | One total order for the Event Log. |
| Record tick entry | A flat 6-element array per tick | An object per agent per tick | Smaller in long or unlimited games. The format is experimental. |
| Sandbox protocol | Explicit `v`, `gameGen`, `ctxGen`, `reqId` on every message; host validates every field | Trusting the worker | AC-26: the host decides. Forged or stale messages are ignored. |

## Conventions

There is no existing API in this repo to follow (`00-recon/codebase-map.md:7-13`). These conventions are set here:

- **Modules:** ESM, named exports only. Relative imports end in `.js`. Other layers import the engine only through `engine/index.js` and `engine/contract/*.js`, and the runtime only through `runtime/index.js`. Lint enforces this (ADR-005).
- **Casing:** fields are `camelCase`. Enum and wire strings are `snake_case` (`missing_function`, `host_stall`), except actions and tiles, which are `UPPER` (Reference A).
- **Numbers:** coordinates, ticks, counts, scores and seeds are integers. Durations in ms may be fractional, but only outside engine state.
- **Coordinates:** `x` is the column and `y` the row, origin top-left. Cells in lists are `[x, y]` tuples. Points are `{x, y}`.
- **Immutability:** engine functions return new objects and never mutate their arguments. `SessionView` objects are replaced, never mutated. Sub-objects that did not change keep their identity.
- **Results:** `Result<T> = ({ ok: true } & T) | { ok: false, error: { code: string, message: string, details?: object } }`. `message` is English, safe to show, and at most 500 characters.
- **Versioning:** `API_VERSION` (semver, §A), `RULES_VERSION` (semver; covers Reference B, the PRNG and the scoring rules), `MAP_FORMAT_VERSION` (integer), `RECORD_FORMAT_VERSION` (semver, experimental), `PROTOCOL_VERSION` (integer, internal). All are in `engine/contract/constants.js`.

---

## §A — Student algorithm API v1

`docs/algorithm-api.md` is the student-facing rendering of this section. It must contain the line `**API version:** 1.0.0` exactly. AC-32's test reads that line.

### A.1 File contract (AC-20, G1)

| Rule | Value |
|---|---|
| Files | One **classic script** per role. Docs and examples call them `runner.js` and `virus.js`. |
| Size | At most 262,144 bytes (`File.size`). Larger files are rejected before they are read. |
| Modules | No `import`, `export` or `require`. A static `import`/`export` gives `load_error` with the hint `ES modules are not supported`. `require` is undefined: a `ReferenceError`, which gives `load_error` at top level or `exception` in `decideMove`. |
| Entry point | `decideMove(state)` at top level: a function declaration, or a top-level `const`/`let`/`var` bound to a function. Required. |
| Optional | `init(state)` at top level, with the same forms. Its return value is ignored. |
| Top-level variables | Persist for the whole game, including across ticks that time out. They reset on Start, Restart, reloading the file, and recovery after termination (AC-28). |
| Reserved names | `decideMove`, `init`, `Arena`. `Arena` is `undefined` in v1 (there is no helper library). Any future platform global is a configurable property. |
| Both roles | Same contract and observation. `state.role` says which role is deciding. |

### A.2 Actions and return values (AC-19, AC-26)

`decideMove` must **synchronously return** exactly one of: `"UP"` (y−1), `"DOWN"` (y+1), `"LEFT"` (x−1), `"RIGHT"` (x+1), `"STAY"`. Matching is exact and case-sensitive. Anything else gives fallback `invalid_return`: `"up"`, `" UP"`, `undefined`, numbers, objects, `new String("UP")`, Proxies, Promises (resolved or rejected), and `async` functions. A well-formed move into a Wall or off the grid is **not** a fallback. The agent stays put, an `invalid_move` event fires, and for `algorithm`-sourced moves the invalid-move counter goes up (AC-5).

### A.3 Observation schema v1 (Reference A, AC-21, AC-22)

Plain JSON data: `JSON.parse(JSON.stringify(obs))` deep-equals `obs`. Each call receives a fresh copy, so mutating it affects nothing. Keys appear in this order:

| Field | Type | Meaning |
|---|---|---|
| `apiVersion` | string | `"1.0.0"` |
| `role` | `"runner"` \| `"virus"` | The deciding agent's role |
| `tick` | integer ≥ 0 | Ticks completed before this decision. The first decision has `0`. |
| `maxTicks` | integer \| `null` | Tick limit, or `null` if there is none |
| `width`, `height` | integer | Fixed for the game |
| `map` | `string[height][width]` | `map[y][x]` ∈ `"WALL"`, `"PATH"`, `"FOOD"`, `"POWER"`. Terrain only. |
| `self` | `{x, y}` | The deciding agent |
| `runner` | `{x, y}` | The Runner |
| `viruses` | `Array<{x, y, vulnerable: boolean}>` | Exactly 1 entry in v1. It stays an array, so more can be added in a minor version. Multiple Runners would be API v2. |
| `spawns` | `{runner: {x,y}, viruses: Array<{x,y}>}` | Current spawns |
| `availableMoves` | `string[]` | Unblocked directions for `self`, always in the order `UP, DOWN, LEFT, RIGHT`. `STAY` is never listed and is always allowed. "Blocked" means a Wall or off the grid; the other agent's cell is not blocked. |
| `score` | integer | The Runner's score |
| `remainingLives` | integer | The Runner's lives |
| `foodRemaining` | integer | Count of `FOOD` and `POWER` cells |
| `power` | `{enabled: boolean, vulnerableTicksRemaining: integer}` | 0 when the Virus is not vulnerable |
| `limits` | `{decisionTimeoutMs: integer, initTimeoutMs: integer}` | For example 50 and 2000 |
| `lastAction` | `{action: string, source: "algorithm"\|"fallback"\|"manual"\|"frozen"}` \| `null` | This agent's resolved action on the previous tick; `null` on tick 0 |
| `reason` | `"start"` \| `"recovered"` | **Only** in the object passed to `init` |

Example: the Runner's observation at tick 0 on a 7×5 map with rows `#######`, `#..o..#`, `#_###_#`, `#.._..#`, `#######`.

```json
{
  "apiVersion": "1.0.0", "role": "runner", "tick": 0, "maxTicks": 3000, "width": 7, "height": 5,
  "map": [
    ["WALL","WALL","WALL","WALL","WALL","WALL","WALL"],
    ["WALL","FOOD","FOOD","POWER","FOOD","FOOD","WALL"],
    ["WALL","PATH","WALL","WALL","WALL","PATH","WALL"],
    ["WALL","FOOD","FOOD","PATH","FOOD","FOOD","WALL"],
    ["WALL","WALL","WALL","WALL","WALL","WALL","WALL"]
  ],
  "self": {"x": 1, "y": 1}, "runner": {"x": 1, "y": 1},
  "viruses": [{"x": 5, "y": 3, "vulnerable": false}],
  "spawns": {"runner": {"x": 1, "y": 1}, "viruses": [{"x": 5, "y": 3}]},
  "availableMoves": ["DOWN", "RIGHT"],
  "score": 0, "remainingLives": 3, "foodRemaining": 9,
  "power": {"enabled": false, "vulnerableTicksRemaining": 0},
  "limits": {"decisionTimeoutMs": 50, "initTimeoutMs": 2000},
  "lastAction": null
}
```

### A.4 `init(state)` (AC-80)

It is called once per context created for a game: at Start, at Restart, and at recovery. Reloading a file during Ready or Ended counts as a new context at the next Start or Restart. Its argument is the observation for the upcoming tick plus `reason`. Top-level evaluation plus `init` must finish within **2,000 ms** (`limits.initTimeoutMs`). The first `decideMove` request is sent only after `init` returns. If `init` throws or runs past the budget, the agent uses `init_error` for the rest of the game. The throwaway load check at file-pick time runs top-level code only; it never calls `init` or `decideMove`. Console output from the load check is discarded; only its `loaded` event or its load error reaches the Event Log (orchestrator decision R-7).

### A.5 Globals (AC-81, AC-25)

| Kind | Names |
|---|---|
| **Guaranteed** | The ECMAScript built-ins. `console.log/info/warn/error/debug`. Seeded `Math.random`. Seeded `crypto.getRandomValues` and `crypto.randomUUID` (and nothing else on `crypto`). `Date` and `performance` are native and **non-deterministic**: `performance.now()` can be 1 ms or coarser outside Chrome. |
| **Removed before your code runs** | `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval`, `queueMicrotask`, `MessageChannel`, `MessagePort` |
| **Blocked (deleted from the global and its prototypes; CSP-backed)** | `postMessage`, `close`, `importScripts`, `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `EventSource`, `WebTransport`, `Worker`, `SharedWorker`, `BroadcastChannel`, `indexedDB`, `caches`, `navigator` (and so `navigator.storage`/OPFS), `requestAnimationFrame`, `cancelAnimationFrame`, `onmessage`, `onmessageerror`. `eval` and `Function(...)` throw under the CSP (no `'unsafe-eval'`). |
| **Not guaranteed** | Everything else that a browser happens to expose. It may be absent on the future server. |

Isolation is **best-effort for practice and is not a security boundary**. Per-browser gaps found in QA are listed in `docs/algorithm-api.md` (AC-25). There is **no memory limit**. A context the browser kills is treated as `crashed`.

### A.6 Timing and limits (AC-24, AC-83, Reference D)

| Rule | Value |
|---|---|
| Decision timeout `T` | 50 ms by default, configurable from 10 to 1,000. Measured **inside the sandbox** around `decideMove`. |
| On time | Measured time ≤ `T` **and** the reply reaches the host within `T + 25` ms of the request. If the host itself was stalled by more than 20 ms, only the measured time counts. |
| Late | That tick uses fallback `timeout`. The late reply is discarded. The context and its top-level variables are **kept**. |
| Busy | While a context is still working on an earlier request, no new request is sent, and each such tick is `timeout` at once. |
| Hard limit | A request unanswered after max(1,000 ms, 10 × `T`) of wall-clock time, including time Paused, gets its context terminated (state lost). A fresh context is created at the next tick boundary, with `init(reason: "recovered")`. |
| Disable | 3 consecutive terminations: `disabled` for the rest of the game ("Disabled — timeouts"). Only ticks where the algorithm was called count. Any non-timeout answer resets the count. Frozen and manual ticks leave it unchanged. Restart or reloading the file re-enables the agent. |
| Frozen or manual | Your algorithm is **not called** on those ticks. Your top-level state simply skips them. |

### A.7 Randomness (AC-29, AC-78)

`Math.random()`, `crypto.getRandomValues()` and `crypto.randomUUID()` draw from one sequential stream per context: `runner.student` or `virus.student`. It is seeded from (game seed, role, number of contexts already created for that role in this game). The first game context is number 0. A recovered context is number 1, then 2, and so on. The same seed gives the same moves after Restart, as long as no decision times out in either run. The algorithm is §B. Exact draw rules:

- `Math.random()`: one draw `u` gives `u / 4294967296`.
- `crypto.getRandomValues(a)`: `a` must be an integer TypedArray (`Int8`, `Uint8`, `Uint8Clamped`, `Int16`, `Uint16`, `Int32`, `Uint32`, `BigInt64`, `BigUint64`), otherwise a `TypeError` is thrown. If `a.byteLength > 65536`, an `Error` named `QuotaExceededError` is thrown. For each index in ascending order: 8-, 16- and 32-bit arrays take one draw and store `u & 0xFF`, `u & 0xFFFF` or `u` respectively (signed arrays wrap as two's complement). 64-bit arrays take two draws `hi`, then `lo`, and store `(BigInt(hi) << 32n) | BigInt(lo)`. It returns `a`.
- `crypto.randomUUID()`: four draws, each written big-endian, give 16 bytes. Then `b[6] = (b[6] & 0x0F) | 0x40` and `b[8] = (b[8] & 0x3F) | 0x80`. The result is lowercase hex in the form `8-4-4-4-12`.

### A.8 Action sources and fallback reasons (Reference E; closed list)

Every resolved action has exactly one **source**: `algorithm`, `fallback`, `manual` or `frozen`. Only `algorithm`-sourced actions count toward student metrics (decisions, decision time, invalid moves). Manual moves are counted separately. Frozen ticks are counted nowhere.

| Reason | When | Status shown | Agent event `fallback` fires |
|---|---|---|---|
| `none` | "Random (default)" is selected | Random (default) | never |
| `missing_function` | Empty file, or no top-level `decideMove` function | Error | once, at onset |
| `load_error` | Over 256 KB, a syntax error, a top-level throw, or top-level code past the load budget | Error | once, at onset |
| `init_error` | `init` threw or ran past the budget (rest of the game) | Error | once, at onset |
| `invalid_return` | Not exactly one of the five strings | Fallback | every occurrence |
| `exception` | `decideMove` threw (including when calling a removed capability) | Fallback | every occurrence |
| `crashed` | The context died unexpectedly; a fresh one is created at the next boundary. If recreation fails (including 3 consecutive crash-recoveries with no answer), it applies for the rest of the game. | Fallback; Error once final | every occurrence; once more when final |
| `timeout` | Not on time, or the context is still busy or booting | Fallback | every occurrence |
| `disabled` | 3 consecutive terminations (rest of the game) | Disabled — timeouts | once, at onset |
| `sandbox_unavailable` | No isolated context could be created | Sandbox unavailable | once, at onset |

The fallback move is chosen uniformly from `availableMoves` using that agent's fallback stream at the current tick (§B.4). It is `STAY` only if no direction is open (AC-18). `protocol_error` is an event, not a reason. Adding a reason is a minor API version bump.

### A.9 Console (AC-69)

`console.log/info/warn/error/debug` lines are streamed to the host **as they are produced**, so output from a decision that later times out is still shown. Limits: 5 lines per agent per tick and 200 characters per line. Truncation is marked, and dropped lines are counted. Arguments are joined with spaces. Strings are shown as they are. Other primitives use `String(v)`. Functions show as `[Function name]`. Objects use `JSON.stringify`, falling back to `Object.prototype.toString` when that fails.

### A.10 Versioning and changelog (AC-32)

Semver. **Major:** removing or renaming a field, or changing what a rule means (Reference B, timing, PRNG). **Minor:** adding a field, a fallback reason or an optional global. **Patch:** documentation only. `docs/algorithm-api.md` keeps a `## Changelog` section; it starts with `1.0.0 — initial version`.

---

## §B — PRNG specification (ADR-006; identifier `mulberry32-ctr/fmix32@1`)

Integer operations only. Every intermediate is coerced to 32 bits with `| 0` or `>>> 0`.

```js
// B.1 murmur3 finalizer
function fmix32(h) {
  h >>>= 0; h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0;
}
// B.2 mulberry32 output for counter `index` (index 0 = the first output of canonical mulberry32(key))
// MUST be self-contained: it references only its parameters and Math.imul (it is embedded in the sandbox via toString()).
function mulberry32At(key, index) {
  let z = (key + Math.imul(index + 1, 0x6D2B79F5)) | 0;
  z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return (z ^ (z >>> 14)) >>> 0;
}
// B.3 stream keys. STREAMS = { "runner.fallback": 1, "virus.fallback": 2, "runner.student": 3, "virus.student": 4 }
function deriveStreamKey(seed, streamName, contextIndex /* 0 for fallback streams */) {
  let h = fmix32((seed ^ 0x9E3779B9) >>> 0);
  h = fmix32((h ^ Math.imul(STREAMS[streamName], 0x85EBCA77)) >>> 0);
  h = fmix32((h + Math.imul(contextIndex, 0xC2B2AE3D)) >>> 0);
  return h;
}
// B.4 derived values
streamUnit(seed, streamName, index, contextIndex = 0) = mulberry32At(deriveStreamKey(seed, streamName, contextIndex), index) / 4294967296
fallbackUnit(seed, role, tick) = streamUnit(seed, role + ".fallback", tick, 0)
fallback choice: moves = availableMoves(state, role); if (moves.length === 0) "STAY";
                 else moves[Math.floor((u32 * moves.length) / 4294967296)], where u32 = mulberry32At(key(role.fallback), state.tick)
student stream:  value n (n = 0, 1, 2, … per context) = mulberry32At(deriveStreamKey(seed, role + ".student", contextIndex), n)
```

**Known-answer vectors.** Commit these to `test/engine/rng.test.js`. They must match in Vitest and in the plain-node child process (AC-78, AC-2). `mulberry32At(12345, 0..2)` = `4207900869, 1317490944, 2079646450` (identical to canonical mulberry32).

| seed | stream | key (ctx 0) | `mulberry32At(key, 0..2)` | unit[0] |
|---|---|---|---|---|
| 0 | `runner.fallback` | `0x7e1e6665` | 172204367, 1796771874, 3836215737 | 0.04009445360861719 |
| 0 | `virus.fallback` | `0x1396dbfb` | 1726243417, 3780738679, 1358161132 | 0.4019223658833653 |
| 0 | `runner.student` | `0x5af8808e` | 2258026330, 4209176785, 654755520 | 0.525737723801285 |
| 0 | `virus.student` | `0x4d3f374e` | 3806993740, 998867601, 204581935 | 0.8863848028704524 |
| 4294967295 | `runner.fallback` | `0xb4e7e035` | 3133852228, 836368875, 1569137622 | 0.7296568313613534 |
| 4294967295 | `virus.fallback` | `0x5f91b167` | 3298801773, 2247136963, 2030058608 | 0.7680621400941163 |
| 4294967295 | `runner.student` | `0x04631a28` | 1381501691, 3478111446, 3740283840 | 0.3216559279244393 |
| 4294967295 | `virus.student` | `0x12c73c81` | 3035270636, 2817282996, 3415199888 | 0.7067040158435702 |

Also: `deriveStreamKey(0, "runner.student", 1)` = `0x99f05f70`, and its first value is 2299843243. For both seeds, the first 1,000 units of each stream are in [0, 1), are not all equal, and the four streams are pairwise distinct. These properties were verified while writing this spec.

---

## §C — Map file format v1 (ADR-007, AC-42, AC-43)

```json
{
  "formatVersion": 1,
  "name": "Example",
  "width": 7,
  "height": 5,
  "rows": ["#######", "#..o..#", "#_###_#", "#.._..#", "#######"],
  "spawns": { "runner": { "x": 1, "y": 1 }, "virus": { "x": 5, "y": 3 } }
}
```

| Field | Rule |
|---|---|
| `formatVersion` | Integer; must be `1` in this build |
| `name` | String, trimmed to 1–40 characters. Optional on import; if missing or invalid, the importer uses the file name without `.json`, truncated to 40 characters. |
| `width`, `height` | Integers from 5 to 31 |
| `rows` | Exactly `height` strings, each exactly `width` characters, from `#` WALL, `_` PATH, `.` FOOD, `o` POWER |
| `spawns.runner`, `spawns.virus` | `{x, y}` with integer in-range coordinates, or `null` or absent (then it loads with a validation error) |
| Other keys | Ignored, and never copied |

**Serializer** (`serializeMapFile`): keys in the order above, `JSON.stringify(obj, null, 2) + "\n"`.

**Parser** (`parseMapFile(text)`). Checks run in order, and the first failure rejects the whole file. The map is built field by field from own properties (`Object.prototype.hasOwnProperty.call`), never with `Object.assign` or spread. `__proto__`, `constructor` and `prototype` are never read as fields.

| Order | `error.code` | Condition |
|---|---|---|
| 1 | `too_large` | `text.length > 1048576`. The browser also checks `File.size` before reading. |
| 2 | `invalid_json` | `JSON.parse` throws |
| 3 | `not_an_object` | The root is not a plain object (array, null, primitive) |
| 4 | `unsupported_format_version` | `formatVersion` is not an integer, or is not `1` |
| 5 | `invalid_dimensions` | `width` or `height` is not an integer in [5, 31] |
| 6 | `invalid_rows` | `rows` is not an array of `height` strings, each of length `width` |
| 7 | `unknown_tile` | A character outside `# _ . o`. `details: {x, y, char}`. |
| 8 | `invalid_spawn` | A present spawn that is not `{x: int in [0,width), y: int in [0,height)}` |
| — | (no error) | A failing *gameplay* validation (spawn on a wall, no food, …) loads, and its issues are shown (AC-42) |

---

## §D — Engine module: `engine/index.js`

Plain ESM. A plain `node` process imports it with no build step (AC-2). It re-exports everything in `engine/contract/constants.js`. Every function is synchronous and pure, and never mutates its arguments. Types are defined in [Shared types](#shared-types).

| Export | Signature | Semantics |
|---|---|---|
| `createBlankMap` | `(width, height) → MapData` | Wall border, Path interior, `spawns: {runner: null, virus: null}`, `name: null`. If the size is out of bounds it throws `RangeError`; callers validate first. |
| `getTile` | `(map, x, y) → TileName \| null` | `null` off the grid |
| `countFood` | `(map) → int` | `FOOD` + `POWER` cells |
| `floodFillRegion` | `(map, x, y) → Array<[x,y]>` | The 4-connected region with the same tile as `(x, y)`, sorted by `y`, then `x`. Empty if off the grid. |
| `editMap` | `(map, prim: SetCellsPrimitive \| SetSpawnPrimitive) → {map, outcome: InterventionOutcome}` | Session (Ready) edits on `MapData`, using the same validation rules as in a game (AC-36) |
| `parseMapFile` | `(text) → Result<{map: MapData}>` | §C |
| `serializeMapFile` | `(map) → string` | §C |
| `validateMap` | `(map) → {errors: MapIssue[], warnings: MapIssue[]}` | AC-40. Issues are in a fixed order: errors, then warnings, each in the code order of `MAP_ISSUE_CODES`. |
| `defaultConfig` | `() → GameConfig` | Reference D defaults |
| `validateSettings` | `(settings: Settings) → {ok: true} \| {ok: false, errors: SettingsFieldError[]}` | Ranges from `SETTINGS_BOUNDS`. `maxTicks: null` means unlimited. `seed` must be an integer in [0, 4294967295]. |
| `createGameState` | `(map, config) → GameState` | Requires `validateMap(map).errors.length === 0`, otherwise it throws `RangeError`. Agents start on their spawns, `tick` 0, `score` 0, `lives = config.initialLives`. |
| `applyIntervention` | `(state, prim: EnginePrimitive, config) → {state, outcome: InterventionOutcome, events: EngineEvent[]}` | Reference B step 1, for one primitive, validated against `state` |
| `buildObservation` | `(state, role, config, extras: {lastAction: LastAction \| null}) → ObservationV1` | §A.3 |
| `availableMoves` | `(state, role) → Action[]` | §A.3 ordering |
| `fallbackAction` | `(state, role, seed) → Action` | §B.4 |
| `resolveTick` | `(state, actions: {runner: ResolvedAction, virus: ResolvedAction}, config) → {state, events: EngineEvent[], endReason: EndReason \| null}` | Reference B steps 4–9. The resulting `state.tick` is the old value + 1. |
| `serializeState` | `(state) → string` | Canonical; see `data-model.md` §2 |
| `parseState` | `(text) → GameState` | Inverse of `serializeState`. Round trip: `serializeState(parseState(s)) === s` (AC-3c). |
| `fmix32`, `mulberry32At`, `deriveStreamKey`, `streamUnit`, `fallbackUnit` | §B | `mulberry32At` must stay self-contained |

**Primitive semantics** (Reference B step 1; AC-36 to AC-39, AC-50 to AC-52):

| Primitive | Applies | Rejection `reason` |
|---|---|---|
| `setCells {cells: [[x, y, TileName], …]}` | Each cell in order. Off-grid cells → `out_of_bounds`. Wall onto either spawn cell → `spawn_cell`. Then **one** displacement pass: the Runner first, then the Virus. An agent whose cell became Wall moves to the nearest non-Wall cell that the other agent is not on (Manhattan distance; ties go to the lowest `y`, then the lowest `x`; walls are ignored). If no such cell exists, that agent's own cell change is reverted → `no_free_cell`. | Whole primitive `rejected` with `all_cells_rejected` only if no cell applied |
| `setSpawn {role, x, y}` | Moves the spawn only, not the agent (AC-39) | `out_of_bounds`, `wall`, `other_spawn` |
| `teleport {role, x, y}` | Moves the agent. It does not collect food (AC-50). | `out_of_bounds`, `wall`, `occupied` (the other agent's cell at that moment) |
| `freeze {role, on}` | Sets the flag (idempotent) | never |
| `manual {role, on}` | Sets the flag. `on: true` also clears the other agent's flag (`events[0].data.otherTurnedOff`). | never |

`InterventionOutcome = {status: "applied"|"rejected", reason: string|null, appliedCells: Array<[x, y, beforeTile, afterTile]>, rejectedCells: Array<[x, y, reason]>}`. For non-cell primitives, both cell arrays are empty.

**Engine events** (`EngineEvent = {tick, phase: "boundary"|"tick", indexInTick, type, role, data}`). `indexInTick` starts at 0 in each engine call. Within one `resolveTick`, events come in step order. Within a step, the Runner's event comes before the Virus's (AC-3). Types and `data`:

| `type` | Step | `role` | `data` |
|---|---|---|---|
| `invalid_move` | 4 | mover | `{action, source, at: {x,y}}` |
| `capture` | 5 | `null` | `{swap: boolean, at: {x,y}, runnerTo: {x,y}, virusTo: {x,y}}` |
| `life_lost` | 5 | `"runner"` | `{livesLeft}` |
| `virus_captured` | 5 | `"virus"` | `{at: {x,y}, points, virusTo: {x,y}}` |
| `displaced` | 1 or 5 | mover | `{from: {x,y}, to: {x,y}, cause: "edit"\|"respawn"}` |
| `food_collected` | 6 | `"runner"` | `{at: {x,y}, points}` |
| `pellet_collected` | 6 | `"runner"` | `{at: {x,y}, points}` (with power off, it is reported as `food_collected` and scores food points) |
| `power_end` | 5 or 7 | `"virus"` | `{cause: "expired"\|"virus_captured"}` |
| `power_start` | 7 | `"virus"` | `{ticks}` |
| `teleported` | 1 | mover | `{from: {x,y}, to: {x,y}}` |
| `game_end` | 9 | `null` | `{reason, score, lives}` |

---

## §E — Runtime module: `runtime/index.js`

Exports: `createSession`, `replayRecord` (§G), and `LOG_EVENT_TYPES` (re-exported from the contract). Everything is synchronous and callback-driven (ADR-008). **No command throws** for an expected failure.

### E.1 Ports (injected; AC-77)

```js
/** Clock */      { now(): number /* monotonic ms, may be fractional */, wallTimeIso(): string /* ISO 8601 UTC */ }
/** Scheduler */  { setTimeout(fn, ms): TimerHandle, clearTimeout(h): void, defer(fn): TimerHandle /* after already-queued tasks */ }
/** ExecutorFactory */
{ create(spec: { role: Role, program: { text: string },
                 onMessage(data: unknown): void,
                 onError(err: { message: string, line: number | null }): void }): AgentExecutor | null }
/** AgentExecutor */ { post(message: HostMessage): void, terminate(): void }
```

Executor obligations: callbacks are always asynchronous, never inside `post()`. After `terminate()` no callback fires, and `terminate()` is idempotent. `create` returns `null` or throws when no isolated context is possible; the agent then gets `sandbox_unavailable`. Implementations: `browser/sandbox/worker-executor.js` (`createWorkerExecutorFactory(deps?)`, where the optional `deps = {Worker, Blob, URL}` defaults to the browser globals and exists only so the Node unit test can inject fakes (TB-2, owner-approved 2026-11-22); it imports `runtime/sandbox/harness.js?raw` and composes the script itself), `test/support/vm-executor.js` (`createVmExecutorFactory({...})`), and `test/support/fake-executor.js` (scripted). Browser clock: `now = performance.timeOrigin + performance.now()`. `defer` = `setTimeout(fn, 0)`.

### E.2 `createSession(options) → Session`

```js
SessionOptions {
  clock: Clock, scheduler: Scheduler, executorFactory: ExecutorFactory,
  initialMap: MapData, initialMapMeta: { name: string, origin: "bundled", bundledId: string },
  seed: number /* uint32, generated by ui/dom at page load (AC-16) */,
  config?: Partial<GameConfig>
}
```

### E.3 Commands

Lifecycle availability follows Reference C. Every command returns `Result`. A command issued in a state where it is not allowed returns `invalid_state` with `details: {lifecycle}`. Edit-type commands return `{ok: true, seq, mode}`, where `mode` is `"session"` (Ready: applied to the working map at once; no record), `"immediate"` (Paused: applied before returning) or `"queued"` (Running, including "Pausing…": applied at the next boundary).

| Command | Allowed | Arguments | Extra error codes | Emits (§F) |
|---|---|---|---|---|
| `getView()` | any | — | — | — (returns `SessionView`) |
| `subscribe(listener)` | any | `{onChange?(): void, onEvents?(events: LogEvent[]): void}` | — | — (returns an `unsubscribe()` function) |
| `start()` | Ready | — | `validation_errors {count}`, `agent_loading {roles}` | gm `start` |
| `pause()` | Running, not "Pausing…" | — | `pause_pending` | gm `pause` (at acceptance) |
| `resume()` | Paused | — | — | gm `resume` |
| `step()` | Paused, not stepping | — | `step_in_progress` | gm `step` |
| `stop()` | Running, Paused | — (the UI confirms first) | — | gm `stop`, system `intervention_dropped`×n, game `game_end` |
| `restart()` | Running, Paused, Ended | — (the UI confirms first when Running or Paused) | `validation_errors` cannot happen (it uses the Start snapshot) | gm `restart`, system `intervention_dropped`×n |
| `setSpeed(multiplier)` | any | one of `SPEEDS` | `invalid_argument` | gm `speed` |
| `updateSettings(patch)` | Ready, Ended | `Partial<Settings>` | `invalid_settings {fields: SettingsFieldError[]}` (nothing applied) | gm `settings` |
| `selectAgent(role, selection)` | Ready, Ended | `AgentSelection` | `file_too_large`, `invalid_argument` | gm `algorithm_selected`; later agent `loaded` or `fallback` |
| `newMap(width, height)` | Ready, Ended (→ Ready) | integers | `invalid_argument {min, max}` | gm `map_new` |
| `loadMap(map, meta)` | Ready, Ended (→ Ready) | `MapData`, `{name, origin: "bundled"\|"library", bundledId?}` | `invalid_argument` | gm `map_load` |
| `importMap(text, fileName)` | Ready, Ended (→ Ready) | string, string | `map_parse_error {code, …}` (§C) | gm `map_import` (with `outcome`) |
| `edit(edit)` | Ready, Running, Paused | `MapEdit` | `invalid_argument` | gm `edit` or `spawn_move` when applied or rejected |
| `undo()` | Ready, Running, Paused | — | `nothing_to_undo` | gm `undo` when applied or rejected |
| `teleport(role, x, y)` | Running, Paused | | `invalid_argument` | gm `teleport` |
| `setFrozen(role, on)` | Running, Paused | | — | gm `freeze` |
| `setManual(role, on)` | Running, Paused | | — | gm `manual` |
| `setManualDirection(role, action)` | Running, Paused | an `ACTIONS` member | `invalid_argument` | gm `manual_direction` |
| `getAuthoredMap()` | any | — | — | — (a deep copy of `MapData`: the working map in Ready; the Start snapshot plus applied GM edits, with eaten food restored, after Start) |
| `markSaved(name)` | any | 1–40 characters | `invalid_argument` | — (sets `workingMap.name` and `origin: "library"`, `dirty: false`) |
| `logUiEvent(type, payload)` | any | `type` ∈ `map_saved`, `map_exported`, `map_duplicated`, `map_deleted`, `render_error` | `invalid_argument` | that event |
| `getRecord()` | any | — | — | — (`MatchRecord` deep copy, or `null` before the first Start) |
| `dispose()` | any | — | — | — (terminates contexts, clears timers; later calls return `disposed`) |

Further semantics:

- **Undo** (AC-87): one step. It is available after a stroke or fill is committed (`edit` returned ok), and unavailable after `undo()` until the next stroke or fill. Start, Restart, `loadMap`, `importMap` and `newMap` clear it. At apply time the inverse is computed from the last *applied* stroke or fill (its `appliedCells` before-tiles). If that stroke was dropped or fully rejected, the undo is rejected with `nothing_to_undo`. Spawn moves are not undoable.
- **Fill** is converted to `setCells` **at apply time** against the map at that moment (AC-35).
- **Manual control:** turning it on for one role turns it off for the other. The direction starts as `STAY` and repeats each tick until changed. Freeze takes priority. The last `setManualDirection` before a boundary wins. Each call is one gm event.
- **Validation** of the working map gates `start()`. The UI shows the same list from `view.validation`.
- **Stop, Restart and game end** drop the queue, and each dropped item becomes one `intervention_dropped` event. Stale timers and replies are ignored by `gameGen`.

### E.4 `MapEdit` and `AgentSelection`

```js
MapEdit =
  | { kind: "stroke", tile: TileName, cells: Array<[x, y]> }   // a drag or click; Erase = tile "PATH"; duplicates removed, order kept
  | { kind: "fill",   tile: TileName, x, y }                   // flood fill computed at apply time
  | { kind: "spawn",  role: Role, x, y }                       // placement tool (single click)
AgentSelection =
  | { kind: "random" }
  | { kind: "example", id: string, name: string, text: string, sha256: string }   // from examples/catalog.json
  | { kind: "file", name: string, size: number, text: string, sha256: string }    // size = File.size in bytes
```

### E.5 `SessionView` (returned by `getView()`; immutable)

```js
SessionView {
  lifecycle: "ready" | "running" | "paused" | "ended",
  pausePending: boolean,          // "Pausing…" (AC-12): true from pause() until Paused
  stepInProgress: boolean,
  starting: boolean,              // Running, contexts booting before tick 0
  endReason: EndReason | null,
  gameGen: number,                // increments on Start and Restart
  speed: 0.25 | 0.5 | 1 | 2 | 4,
  settings: Settings,
  workingMap: { map: MapData, name: string | null, origin: "bundled" | "library" | "import" | "new" | null,
                bundledId: string | null, dirty: boolean },   // during a game, map = the authored map
  validation: { errors: MapIssue[], warnings: MapIssue[] },
  game: GameView | null,          // null in Ready
  agents: { runner: AgentView, virus: AgentView },
  pending: PendingIntervention[], // queued, not yet applied, rejected or dropped (AC-84)
  undoAvailable: boolean,
  tickRate: { targetPerSecond: number, actualPerSecond: number | null }  // actual over the last 5 s of Running
}
GameView {
  tick, maxTicks: number | null, score, lives, foodRemaining, foodTotal /* foodRemaining + collected */,
  power: { enabled, vulnerableTicksRemaining, duration },
  width, height, rows: string[] /* live map, tile characters */,
  runner: { x, y, spawn: {x,y}, frozen, manual, manualDirection: Action | null },
  virus:  { x, y, spawn: {x,y}, frozen, manual, manualDirection: Action | null, vulnerable: boolean },
  lastActions: { runner: ResolvedAction | null, virus: ResolvedAction | null }
}
AgentView {
  selection: { kind: "random" | "example" | "file", name: string, size: number | null, exampleId: string | null, sha256: string | null },
  status: "random" | "loading" | "ok" | "fallback" | "error" | "disabled" | "frozen" | "manual" | "sandbox_unavailable",
  reason: FallbackReason | null,  // current persistent reason, or the latest per-occurrence reason
  message: string | null,         // ≤ 500 chars, including the ES-module hint where it applies
  loadMs: number | null,          // load-check duration
  metrics: AgentMetrics,          // reset on Start and Restart
  diagnostics: string[]           // harness lockdown gaps and rngCheck mismatch (AC-25 documentation aid)
}
AgentMetrics { decisions, decisionMsTotal, decisionMsMax, fallbacksTotal, fallbacksByReason: { [reason]: number },
               invalidMoves, timeouts, terminations, manualMoves, captures /* Virus: Runner captures; Runner: Virus captures */ }
PendingIntervention { seq, kind: "stroke" | "fill" | "undo" | "spawn" | "teleport" | "freeze" | "manual" | "manualDirection",
                      role: Role | null, cells: Array<[x,y]> | null, on: boolean | null }
```

**Status precedence** in a game: `frozen` > `manual` > a persistent reason's status > `fallback` (the latest tick used a per-occurrence reason) > `ok`. In Ready and Ended: `loading`, `error`, `sandbox_unavailable`, `ok` or `random`.

### E.6 Subscription semantics

- `onChange()` is called synchronously after any change to the view. It can fire many times per frame; the UI coalesces (AC-31, AC-46).
- `onEvents(events)` is called with `LogEvent[]` in `seq` order, synchronously, once per runtime turn that produced events. No event is ever re-sent.
- A listener that throws is caught. One system `listener_error` is emitted per session, and the runtime continues.

---

## §F — Log events

```js
LogEvent { seq: number /* session-wide, from 1 */, tick: number | null, at: string /* clock.wallTimeIso() */,
           category: "gm" | "game" | "runner" | "virus" | "system", type: LogEventType, actor: "gm" | null,
           gameGen: number | null, payload: object }
```

`tick`: for engine events, the engine tick. For boundary actions (GM interventions), the boundary `N`. For session actions in Ready or Ended, `null` (shown as "—"). `actor` is `"gm"` for every gm event and `null` otherwise. It is kept so a GM identity can be added later (AC-53). The UI-side store keeps the latest 100,000 events (AC-54). Events are **not** part of the match record.

**gm** (one event per GM action, emitted when applied or rejected, AC-53. Interventions carry `seq` (the intervention seq), `outcome: "applied"|"rejected"` and `reason`.)

| type | payload |
|---|---|
| `start`, `restart` | `{seed, config}` |
| `pause`, `resume`, `step`, `stop` | `{}` |
| `speed` | `{from, to}` |
| `settings` | `{changes: {[field]: [before, after]}}` |
| `algorithm_selected` | `{role, kind, name, size, sha256}` |
| `map_new` | `{width, height}` |
| `map_load` | `{name, origin}` |
| `map_import` | `{name, fileName, outcome, reason}` |
| `map_saved` `map_exported` `map_duplicated` `map_deleted` | `{name, …}` (from `logUiEvent`) |
| `edit` | `{seq, kind: "stroke"\|"fill", tile, cells: [[x,y,before,after]], rejectedCells: [[x,y,reason]], outcome, reason}` |
| `undo` | `{seq, cells, rejectedCells, outcome, reason}` |
| `spawn_move` | `{seq, role, from, to, outcome, reason}` |
| `teleport` | `{seq, role, from, to, outcome, reason}` |
| `freeze`, `manual` | `{seq, role, on, outcome, otherTurnedOff?}` |
| `manual_direction` | `{seq, role, action, outcome, reason}` (`reason: "not_manual"` if the role is not under manual control) |

**game** (from engine events, §D): `capture`, `life_lost`, `virus_captured`, `displaced`, `teleported`, `food_collected`, `pellet_collected`, `power_start`, `power_end`, `game_end`. The payload is the engine event's `data` plus `role`. `food_collected` and `pellet_collected` are hidden by default in the Event Log (AC-54).

**runner / virus** (agent events; category = role)

| type | payload | Fires |
|---|---|---|
| `loaded` | `{name, loadMs, hasInit}` | after a successful load check |
| `fallback` | `{reason, message}` (message ≤ 500 chars) | per Reference E (§A.8) |
| `invalid_move` | `{action, source, at}` | each blocked move (all sources; the metric counts `algorithm` only) |
| `terminated` | `{streak}` | at the hard limit |
| `recovered` | `{contextIndex}` | when a replacement context has booted |
| `protocol_error` | `{detail}` | ≤ 1 per agent per tick |
| `console` | `{level, text, truncated}` | as produced (AC-69) |
| `console_dropped` | `{count}` | when the line cap is exceeded |

**system**

| type | payload |
|---|---|
| `host_stall` | `{role, lateMs}` |
| `intervention_dropped` | `{seq, kind, cause: "stop"\|"restart"\|"game_end"}` |
| `render_error` | `{message}` (from `logUiEvent`) |
| `listener_error` | `{message}` |
| `sandbox_diagnostic` | `{role, gaps: string[], rngMismatch: boolean}` |

That is 23 gm + 10 game + 8 agent + 5 system = 46 names, of which `map_saved` `map_exported` `map_duplicated` `map_deleted` and `render_error` are emitted through `logUiEvent`. `LOG_EVENT_TYPES` in the constants file is the authoritative list. Adding a type is a contract change raised at the gate.

---

## §G — Match record `0.1.0` (experimental; AC-55)

```json
{
  "recordFormatVersion": "0.1.0",
  "experimental": true,
  "versions": { "api": "1.0.0", "rules": "1.0.0", "mapFormat": 1, "prng": "mulberry32-ctr/fmix32@1" },
  "seed": 3141592653,
  "config": { "initialLives": 3, "maxTicks": 3000, "foodPoints": 10, "powerPelletsEnabled": false, "pelletPoints": 50,
              "vulnerableTicks": 40, "virusCapturePoints": 200, "decisionTimeoutMs": 50 },
  "initialMap": { "formatVersion": 1, "name": "…", "width": 21, "height": 21, "rows": ["…"], "spawns": { "runner": {"x":1,"y":1}, "virus": {"x":10,"y":9} } },
  "agents": {
    "runner": { "source": "file", "name": "runner.js", "sha256": "<64 hex>" },
    "virus":  { "source": "random", "name": "Random (default)", "sha256": null }
  },
  "ticks": [
    ["UP", "algorithm", null, "LEFT", "fallback", "timeout"]
  ],
  "interventions": [
    { "seq": 1, "boundary": 12, "type": "setCells", "origin": "stroke", "cells": [[3,4,"WALL"],[4,4,"WALL"]],
      "outcome": "applied", "reason": null, "rejectedCells": [] },
    { "seq": 2, "boundary": 12, "type": "teleport", "role": "runner", "x": 1, "y": 1, "outcome": "rejected", "reason": "occupied" },
    { "seq": 3, "boundary": 20, "type": "freeze", "role": "virus", "on": true, "outcome": "applied", "reason": null },
    { "seq": 4, "boundary": 25, "type": "manual", "role": "runner", "on": true, "outcome": "applied", "reason": null },
    { "seq": 5, "boundary": 25, "type": "manualDirection", "role": "runner", "action": "LEFT", "outcome": "applied", "reason": null },
    { "seq": 6, "boundary": 40, "type": "stop", "outcome": "applied", "reason": null }
  ],
  "end": { "boundary": 40, "reason": "stopped_by_gm" }
}
```

- `ticks[i]` is tick `i`: `[runnerAction, runnerSource, runnerReason|null, virusAction, virusSource, virusReason|null]`. It is appended only after the tick resolves.
- `interventions[]` use the primitive forms `setCells` (with `origin` `stroke`/`fill`/`undo`), `setSpawn`, `teleport`, `freeze`, `manual`, `manualDirection` and `stop`. `boundary = N` means applied after N completed ticks. `seq` orders them. `outcome`, `reason` and `rejectedCells` are **informational**: replay re-derives them and the AC-55 test compares.
- `agents.*.source` is `random`, `example` or `file`. `sha256` is lowercase hex of the UTF-8 text, or `null` for random.
- `initialMap` is a deep copy of the Start snapshot. Tests freeze it.
- `end` is `null` while the game is running.
- **`replayRecord(record) → {state: GameState, events: EngineEvent[], outcomes: InterventionOutcome[], endReason}`** (pure; engine only). For boundary b = 0, 1, …: apply b's interventions in `seq` order (engine primitives; `manualDirection` is checked for `not_manual` only; `stop` ends). Then, if `ticks[b]` exists, `resolveTick` with those actions. No student code runs.

---

## §H — Sandbox protocol, composer and harness (backend-internal; AC-23 to AC-27, AC-80 to AC-82, AC-85)

### H.1 Composition (`runtime/sandbox/compose.js`, pure)

`composeAgentScript(harnessSource, rngSource, studentText) → { source: string, studentLineOffset: number, studentLineCount: number }`. Here `harnessSource` is the exact text of `runtime/sandbox/harness.js` (Vite `?raw` in the browser, `fs` in Node) and `rngSource` = `mulberry32At.toString()`. Output, as one classic script:

```
<harnessSource>(self, <rngSource>)(function () {
<studentText>
;return { decideMove: typeof decideMove === "function" ? decideMove : undefined,
          init: typeof init === "function" ? init : undefined };
});
```

`harness.js` contains **exactly one** parenthesized function expression, `(function agentHarness(scope, rngAt) { "use strict"; …lockdown…; return function (studentFactory) { … }; })`. **Lock down first (owner decision, 2026-11-22):** the harness is curried, so `agentHarness(self, rngAt)` runs the whole §H.3 capture and lockdown *before* the argument list holding the student factory is evaluated. Student text that escapes the factory (for example `}, expr, function () {`) therefore runs after lockdown, never before. Until `boot` installs the seeded generator, `Math.random` and `crypto` are placeholders that throw, so escaped code cannot draw unseeded values either. It has no imports and references only its parameters and ECMAScript built-ins (lint-enforced). The student factory is textually outside the harness function, so student code cannot see harness locals. `studentLineOffset` is the number of newlines before `studentText`; host-reported line = `lineno − studentLineOffset`, via `toStudentLine(lineno, studentLineOffset, studentLineCount)`. A result ≤ 0 (a harness line) or a non-integer gives `null`. A result past `studentLineCount` (an error reported in the template suffix, such as an unbalanced brace) is clamped to `studentLineCount` (orchestrator decisions R-1, R-6).

### H.2 Messages

Every message carries `v: 1`, `gameGen` and `ctxGen`.

| Direction | `type` | Fields |
|---|---|---|
| host → sandbox | `boot` | `mode: "check"\|"game"`, `studentKey: uint32`, `rngCheck: uint32` (= `mulberry32At(studentKey, 0)` from the host), `consoleLimits: {lines: 5, chars: 200}`, `init: null \| {observation: ObservationV1 & {reason}}` |
| host → sandbox | `decide` | `reqId: int`, `observation: ObservationV1` |
| sandbox → host | `evaluated` | `hasDecideMove: boolean`, `hasInit: boolean`, `evalMs: number` (sent after top-level code finishes) |
| sandbox → host | `booted` | `ok: true, hasInit, evalMs, initMs: number\|null, lockdownGaps: string[], rngMismatch: boolean` **or** `ok: false, reason: "load_error"\|"missing_function"\|"init_error", message, line: number\|null` |
| sandbox → host | `decision` | `reqId`, `ok: true, action, elapsedMs` **or** `ok: false, reason: "invalid_return"\|"exception", message, elapsedMs` |
| sandbox → host | `console` | `reqId: int\|null, level: "log"\|"info"\|"warn"\|"error"\|"debug", text, truncated: boolean` |
| sandbox → host | `console_dropped` | `reqId: int\|null, count: int` |

**Host validation** (`runtime/sandbox/protocol.js`): plain object; `v === 1`; known `type`; `gameGen` and `ctxGen` equal the current values; `reqId` equals the pending request; `action` ∈ `ACTIONS` and `typeof === "string"`; `elapsedMs`/`evalMs`/`initMs` finite and ≥ 0; strings capped (500 for messages, 200 for console). Anything else is a `protocol_error` (≤ 1 per agent per tick) and is ignored. A budget-expiry while booting: no `evaluated` yet → `load_error`; after `evaluated` → `init_error`.

### H.3 Harness behaviour (inside each context)

1. **Capture first:** `post = scope.postMessage.bind(scope)`, `listen = scope.addEventListener.bind(scope)`, `now = scope.performance.now.bind(scope.performance)`, `promiseThen = scope.Promise.prototype.then`.
2. **Lockdown:** for each name in §A.5 "Removed" and "Blocked", delete it from `scope` and from every object on its prototype chain (`Reflect.deleteProperty`). `crypto` is deleted from every object on the prototype chain here, at lockdown, and again after the seeded replacement is installed on `boot` (step 4), so the native getter cannot be recovered (owner decision SB-2, 2026-11-22; spike S8 verifies per browser). Until `boot`, `Math.random`, `crypto.getRandomValues` and `crypto.randomUUID` are placeholders that throw "… is not available until the agent has booted" (SB-1). If a property is still reachable, define it as `undefined` where it is configurable, and add the name to `lockdownGaps`. Define `Arena` as `undefined` (configurable).
3. **Listen** (still in the outer, lockdown half of the curried harness, so the harness sees each message before any listener student code adds) with the captured `listen("message", …)` and `listen("unhandledrejection", e => e.preventDefault())` (where it exists).
4. **On `boot`:** install seeded `Math.random` and a replacement `crypto` object (§A.7) using `rngAt(studentKey, n++)`; set `rngMismatch = rngAt(studentKey, 0) !== rngCheck`; replace `console` (§A.9). Then `t0 = now()`, `entries = studentFactory()` inside try/catch (a throw gives `load_error`), and post `evaluated`. If there is no `decideMove`, post `booted` with `missing_function`. In mode `check`, post `booted ok`. In mode `game`, call `init(observation)` if present, inside try/catch (a throw gives `init_error`), then post `booted`.
5. **On `decide`:** `t0 = now()`, `r = decideMove(observation)`, `elapsedMs = now() − t0`. If `typeof r === "string"` and `r` is in the action set, post `ok`. Otherwise post `invalid_return`, with a message built from `typeof` only (no property access on `r`). For object or function results, call `promiseThen.call(r, undefined, () => {})` inside try/catch, so a returned rejected Promise never becomes an unhandled rejection. A throw posts `exception` with `String(e && e.message)`, truncated to 500 characters.

### H.4 Node executor helper (`test/support/vm-executor.js`, AC-82)

`loadAgentSource(text, globals, options?) → { ok: true, hasInit, decide(observation) → decision message, init(observation) → booted message } | { ok: false, reason, message, line }`. It builds `vm.createContext(globals)`, where `globals` supplies `self`, `postMessage`, `addEventListener` and `performance`, plus the to-be-removed timers so the lockdown is exercised. It runs `composeAgentScript(...)` with `vm.Script`, and dispatches messages synchronously with a CPU `timeout` so infinite loops are cut off. `createVmExecutorFactory(...)` wraps the same thing behind the `ExecutorFactory` port. Messages are `structuredClone`d in both directions, and a context that hit the CPU timeout stays "busy" until terminated.

---

## Shared types

These are SHARED files. The orchestrator writes them before any engineer is dispatched.

### `engine/contract/constants.js` (exact content)

```js
// SHARED — written by the orchestrator. Binding spec: docs/features/algorithm-battle-arena/02-planning/api-contract.md
const f = Object.freeze;
export const API_VERSION = '1.0.0';
export const RULES_VERSION = '1.0.0';
export const MAP_FORMAT_VERSION = 1;
export const RECORD_FORMAT_VERSION = '0.1.0';
export const PROTOCOL_VERSION = 1;
export const PRNG_ID = 'mulberry32-ctr/fmix32@1';

export const ROLES = f(['runner', 'virus']);
export const ACTIONS = f(['UP', 'DOWN', 'LEFT', 'RIGHT', 'STAY']);
export const MOVE_ACTIONS = f(['UP', 'DOWN', 'LEFT', 'RIGHT']);
export const ACTION_DELTAS = f({ UP: f([0, -1]), DOWN: f([0, 1]), LEFT: f([-1, 0]), RIGHT: f([1, 0]), STAY: f([0, 0]) });
export const TILES = f(['WALL', 'PATH', 'FOOD', 'POWER']);
export const TILE_TO_CHAR = f({ WALL: '#', PATH: '_', FOOD: '.', POWER: 'o' });
export const CHAR_TO_TILE = f({ '#': 'WALL', '_': 'PATH', '.': 'FOOD', 'o': 'POWER' });
export const ACTION_SOURCES = f(['algorithm', 'fallback', 'manual', 'frozen']);
export const FALLBACK_REASONS = f(['none', 'missing_function', 'load_error', 'init_error', 'invalid_return',
  'exception', 'crashed', 'timeout', 'disabled', 'sandbox_unavailable']);
export const ONSET_ONLY_REASONS = f(['missing_function', 'load_error', 'init_error', 'disabled', 'sandbox_unavailable']);
export const END_REASONS = f(['runner_out_of_lives', 'all_food_collected', 'time_limit', 'stopped_by_gm']);
export const LIFECYCLE_STATES = f(['ready', 'running', 'paused', 'ended']);
export const AGENT_STATUSES = f(['random', 'loading', 'ok', 'fallback', 'error', 'disabled', 'frozen', 'manual', 'sandbox_unavailable']);
export const STREAMS = f({ 'runner.fallback': 1, 'virus.fallback': 2, 'runner.student': 3, 'virus.student': 4 });
export const MAP_ISSUE_CODES = f({
  errors: f(['size_out_of_bounds', 'runner_spawn_missing', 'virus_spawn_missing', 'spawn_on_wall', 'spawns_same_cell', 'no_food', 'no_reachable_food']),
  warnings: f(['unreachable_food', 'runner_unreachable_from_virus']),
});
export const MAP_PARSE_ERROR_CODES = f(['too_large', 'invalid_json', 'not_an_object', 'unsupported_format_version',
  'invalid_dimensions', 'invalid_rows', 'unknown_tile', 'invalid_spawn']);
export const REJECT_REASONS = f(['out_of_bounds', 'spawn_cell', 'no_free_cell', 'all_cells_rejected', 'wall', 'other_spawn',
  'occupied', 'nothing_to_undo', 'not_manual']);
export const LOG_CATEGORIES = f(['gm', 'game', 'runner', 'virus', 'system']);
export const LOG_EVENT_TYPES = f({
  gm: f(['start', 'pause', 'resume', 'step', 'stop', 'restart', 'speed', 'settings', 'algorithm_selected', 'map_new',
    'map_load', 'map_import', 'map_saved', 'map_exported', 'map_duplicated', 'map_deleted', 'edit', 'undo', 'spawn_move',
    'teleport', 'freeze', 'manual', 'manual_direction']),
  game: f(['capture', 'life_lost', 'virus_captured', 'displaced', 'teleported', 'food_collected', 'pellet_collected',
    'power_start', 'power_end', 'game_end']),
  agent: f(['loaded', 'fallback', 'invalid_move', 'terminated', 'recovered', 'protocol_error', 'console', 'console_dropped']),
  system: f(['host_stall', 'intervention_dropped', 'render_error', 'listener_error', 'sandbox_diagnostic']),
});

export const SPEEDS = f([0.25, 0.5, 1, 2, 4]);
export const BASE_TICKS_PER_SECOND = 8;
export const REPLY_ALLOWANCE_MS = 25;
export const HARD_LIMIT_MIN_MS = 1000;
export const HARD_LIMIT_TIMEOUT_MULTIPLIER = 10;
export const MAX_CONSECUTIVE_TERMINATIONS = 3;
export const MAX_CONSECUTIVE_CRASH_RECOVERIES = 3;
export const INIT_TIMEOUT_MS = 2000;
export const HOST_STALL_THRESHOLD_MS = 20;
export const MAX_STUDENT_FILE_BYTES = 262144;
export const MAX_MAP_FILE_BYTES = 1048576;
export const MAP_MIN_SIZE = 5;
export const MAP_MAX_SIZE = 31;
export const MAP_NAME_MAX_LENGTH = 40;
export const EVENT_STORE_LIMIT = 100000;
export const ANNOUNCE_MIN_INTERVAL_MS = 1000;
export const CONSOLE_LINES_PER_TICK = 5;
export const CONSOLE_CHARS_PER_LINE = 200;
export const ERROR_MESSAGE_MAX_LENGTH = 500;
export const TWEEN_MAX_MS = 100;
export const PAUSE_ACK_MAX_MS = 100;
export const PANEL_LATENCY_MAX_MS = 250;
export const METRIC_REFRESH_HZ = 4;
export const TICK_RATE_WINDOW_MS = 5000;
export const DEFAULT_MAP_ID = 'default';
export const SETTINGS_BOUNDS = f({
  initialLives:        f({ min: 1, max: 9, default: 3 }),
  maxTicks:            f({ min: 100, max: 100000, default: 3000, nullable: true }),
  foodPoints:          f({ min: 0, max: 1000, default: 10 }),
  powerPelletsEnabled: f({ boolean: true, default: false }),
  pelletPoints:        f({ min: 0, max: 1000, default: 50 }),
  vulnerableTicks:     f({ min: 1, max: 500, default: 40 }),
  virusCapturePoints:  f({ min: 0, max: 5000, default: 200 }),
  decisionTimeoutMs:   f({ min: 10, max: 1000, default: 50 }),
  seed:                f({ min: 0, max: 4294967295, default: null }),
});
```

### `engine/contract/types.js` (JSDoc `@typedef` only; no runtime code except `export {};`)

The orchestrator transcribes each of the following into a JSDoc `@typedef` with identical names and fields. Consumers reference them as `/** @typedef {import('../engine/contract/types.js').GameState} GameState */`.

```ts
type Role = 'runner' | 'virus'; type Action = 'UP'|'DOWN'|'LEFT'|'RIGHT'|'STAY'; type TileName = 'WALL'|'PATH'|'FOOD'|'POWER';
type Point = { x: number, y: number };
type MapData = { name: string|null, width: number, height: number, rows: string[], spawns: { runner: Point|null, virus: Point|null } };
type MapFileV1 = { formatVersion: 1, name: string, width: number, height: number, rows: string[], spawns: { runner: Point|null, virus: Point|null } };
type MapIssue = { code: string, severity: 'error'|'warning', role: Role|null, count: number|null, cells: Array<[number,number]>|null };
type GameConfig = { initialLives, maxTicks: number|null, foodPoints, powerPelletsEnabled: boolean, pelletPoints, vulnerableTicks, virusCapturePoints, decisionTimeoutMs };
type Settings = GameConfig & { seed: number };
type SettingsFieldError = { field: keyof Settings, code: 'out_of_range'|'not_integer'|'invalid_value', min: number|null, max: number|null };
type AgentState = { x, y, spawnX, spawnY, frozen: boolean, manual: boolean };
type GameState = { tick, map: { width, height, rows: string[] }, runner: AgentState, virus: AgentState, score, lives, powerTicks,
                   counters: { runnerInvalidMoves, virusInvalidMoves, runnerCaught, virusCaught, foodCollected, pelletsCollected } };
type ActionSource = 'algorithm'|'fallback'|'manual'|'frozen';
type FallbackReason = 'none'|'missing_function'|'load_error'|'init_error'|'invalid_return'|'exception'|'crashed'|'timeout'|'disabled'|'sandbox_unavailable';
type ResolvedAction = { action: Action, source: ActionSource, reason: FallbackReason|null };
type LastAction = { action: Action, source: ActionSource };
type EndReason = 'runner_out_of_lives'|'all_food_collected'|'time_limit'|'stopped_by_gm';
type SetCellsPrimitive = { type: 'setCells', cells: Array<[number, number, TileName]> };
type SetSpawnPrimitive = { type: 'setSpawn', role: Role, x, y };
type TeleportPrimitive = { type: 'teleport', role: Role, x, y };
type FreezePrimitive = { type: 'freeze', role: Role, on: boolean };
type ManualPrimitive = { type: 'manual', role: Role, on: boolean };
type EnginePrimitive = SetCellsPrimitive | SetSpawnPrimitive | TeleportPrimitive | FreezePrimitive | ManualPrimitive;
type RecordedIntervention = (EnginePrimitive | { type: 'manualDirection', role: Role, action: Action } | { type: 'stop' })
                            & { seq, boundary, origin?: 'stroke'|'fill'|'undo', outcome: 'applied'|'rejected', reason: string|null, rejectedCells?: Array<[x,y,string]> };
type InterventionOutcome = { status: 'applied'|'rejected', reason: string|null, appliedCells: Array<[x,y,TileName,TileName]>, rejectedCells: Array<[x,y,string]> };
type EngineEvent = { tick, phase: 'boundary'|'tick', indexInTick, type: string, role: Role|null, data: object };
type ObservationV1 = { /* §A.3, fields in order */ };
type MatchRecord = { /* §G */ };
// plus: Clock, Scheduler, TimerHandle, ExecutorFactory, AgentExecutor, HostMessage, SandboxMessage (§E.1, §H.2),
//       SessionOptions, Session, SessionView, GameView, AgentView, AgentMetrics, PendingIntervention, MapEdit,
//       AgentSelection, LogEvent, Result (§E, §F)
```

### `examples/catalog.json` (exact content)

```json
{
  "examples": [
    { "id": "runner-nearest-food", "role": "runner", "name": "Nearest-food seeker (example)", "file": "runner.js" },
    { "id": "virus-shortest-path", "role": "virus", "name": "Shortest-path chaser (example)", "file": "virus.js" }
  ]
}
```

## Backwards compatibility

- **Existing clients:** none. This is a greenfield repo; nothing changes shape for anyone.
- **Student API:** v1.0.0 is the first public version. Later changes follow §A.10.
- **Map files:** `formatVersion` 1 is the first. A future build must load v1 or migrate it (AC-43). Unknown keys are ignored now, so additive fields in v1 files stay readable by this build.
- **Match records:** `0.1.0` is experimental, with no compatibility promise (NQ5). Records are not persisted or exported this run.
- **Sandbox protocol:** internal. Host and harness ship together, so there are no compatibility concerns, but the `v` field is checked.

## Open questions

| # | Question | Options | Answer |
|---|---|---|---|
| — | None on the contract itself. Platform questions (Node floor, spike runner, repo settings) are in `architecture.md`. | — | — |
