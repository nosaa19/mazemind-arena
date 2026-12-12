# Data model — MazeMind Arena: Algorithm Battle Arena (GM Control Center slice)

> Phase 2 · Planning · owner `squad-architect`
> Status: draft · Feature slug: `algorithm-battle-arena`
>
> There is no database and no server. "Schema" here means in-memory structures, two public file formats
> (map v1, the experimental record 0.1.0), and one browser `localStorage` namespace. Field-level shapes
> are defined in `api-contract.md`. This document covers ownership, invariants, lifecycles, bounds and persistence.
>
> **Changed since (2026-12-12, PR #8, the Virus team):** in §2, `GameState.viruses[]` replaces `virus`, and each Virus
> adds `vulnerable` and `releaseTick`. Viruses may share a cell with each other, never with the Runner. In §4, queue
> entries and primitives for a Virus carry its `index`. In §5.3, there is one agent host per Virus. In §7, the record
> is 0.2.0. The current shapes are in `engine/contract/types.js`; the full list is at the top of `api-contract.md`.

## Summary

- **Only one thing is persisted:** saved maps, one `localStorage` key per map, under `mazemind-arena/v1/map/<name>`. Nothing else survives a reload (Q2, Q8, AC-30): not games, algorithms, settings, records, the event log or UI preferences.
- **Engine state (`GameState`) is exactly the AC-3 fields**, with one canonical serializer: fixed key order, no whitespace, integers, booleans, strings, arrays and plain objects only. It is the basis of every determinism and replay test.
- **Maps** exist in four roles: the *working map* (Ready), the *Start snapshot* (deep-frozen at Start, used by Restart), the *authored map* (snapshot plus applied GM edits, with eaten food restored; used for Save and Export), and the *live map* inside `GameState`.
- **Interventions** go through a fixed pipeline: GM command → queue entry (`seq`) → primitive computed at apply time → engine outcome → record entry + one gm event. Fill and undo become `setCells` at apply time.
- **The match record (`0.1.0`)** lives in memory for the current game only. It stores inputs: per-tick actions as flat arrays, plus interventions. It is about 300 KB for a default 3,000-tick game.
- **Bounds:** the event store holds 100,000 events (oldest dropped, with a notice). The record is bounded only by game length (accepted risk R8). Maps are at most 31×31.
- **Migration:** none (greenfield). The storage namespace is versioned (`v1`) and so is the map format (`formatVersion: 1`). **The change is reversible:** it only adds keys under its own prefix.

## 1. Entities at a glance

| Entity | Owner (module) | Lifetime | Serialized as | Persisted |
|---|---|---|---|---|
| `GameState` | `engine/core/state.js` | One game | `serializeState` (canonical string) | No |
| `MapData` (working map, snapshot, authored, library entries) | `engine/core/map.js`; held by `runtime/session.js` and `ui/model/library.js` | Session | Map file v1 (`serializeMapFile`) | Library entries only |
| `GameConfig` / `Settings` | `engine/core/config.js`; held by the session | Session (changes apply at the next Start or Restart) | Inside the record | No |
| Queue entry / intervention | `runtime/queue.js` | Until applied, rejected or dropped | Record `interventions[]` | No |
| `MatchRecord` | `runtime/record.js` | Current game, replaced at Start and Restart | Record 0.1.0 JSON | No (export deferred, AC-68) |
| Agent host state | `runtime/agent-host.js` | Session; per-game parts reset at Start and Restart | — | No |
| Metrics | `runtime/metrics.js` | One game | Inside `SessionView` | No |
| `LogEvent` store | `ui/model/event-store.js` | Session; kept across Restart with a separator | — | No |
| UI state (pointer mode, tool, filters, switches) | `ui/model/*` | Session | — | No |

## 2. Engine state — `GameState` (AC-3)

**Exact content** (and nothing else): `tick`; `map` (`width`, `height`, `rows`); for each agent its position, spawn, `frozen` and `manual`; `score`; `lives`; `powerTicks` (the power timer); and the action-derived counters. Host metrics, timings, sequence numbers, `lastAction`, the manual direction, the seed and the config are **not** engine state. They are passed in as arguments.

**Canonical serialization.** `serializeState` builds a fresh object in exactly this key order and returns `JSON.stringify(obj)` (no spaces). Its output for the 7×5 example map at tick 0 with 3 lives:

```json
{"tick":0,"map":{"width":7,"height":5,"rows":["#######","#..o..#","#_###_#","#.._..#","#######"]},"runner":{"x":1,"y":1,"spawnX":1,"spawnY":1,"frozen":false,"manual":false},"virus":{"x":5,"y":3,"spawnX":5,"spawnY":3,"frozen":false,"manual":false},"score":0,"lives":3,"powerTicks":0,"counters":{"runnerInvalidMoves":0,"virusInvalidMoves":0,"runnerCaught":0,"virusCaught":0,"foodCollected":0,"pelletsCollected":0}}
```

| Key | Type | Invariant |
|---|---|---|
| `tick` | int ≥ 0 | Increments by exactly 1 per `resolveTick` |
| `map.width`, `map.height` | int in [5, 31] | Fixed for the game (AC-4) |
| `map.rows` | `height` strings × `width` characters from `# _ . o` | Rows are immutable strings; a change replaces the row string and the `rows` array (copy-on-write) |
| `runner`, `virus` `.x .y` | int in range | Always on a non-Wall cell. **Never equal to each other after step 1 or step 5** (property test, AC-7). |
| `.spawnX .spawnY` | int in range | Always on a non-Wall cell; the two spawns are distinct |
| `.frozen`, `.manual` | boolean | At most one agent has `manual: true` |
| `score` | int ≥ 0 | Starts at 0 |
| `lives` | int in [0, 9] | Starts at `config.initialLives`; 0 ends the game |
| `powerTicks` | int in [0, `config.vulnerableTicks`] | Always 0 while `powerPelletsEnabled` is false |
| `counters.runnerInvalidMoves`, `.virusInvalidMoves` | int ≥ 0 | `algorithm`-sourced blocked moves only (AC-5) |
| `counters.runnerCaught` | int ≥ 0 | Virus captures of the Runner (the Virus's "captures" metric) |
| `counters.virusCaught` | int ≥ 0 | Vulnerable-Virus captures by the Runner |
| `counters.foodCollected`, `.pelletsCollected` | int ≥ 0 | A pellet with power off counts as `foodCollected` (AC-14) |

`parseState(text)` is the inverse, used by tests and replay. AC-3(c) requires `serializeState(parseState(serializeState(s))) === serializeState(s)`. No `Map`, `Set`, `undefined`, `NaN` or fractional values appear, because the serializer rejects non-integers (it throws `TypeError`; this is a programming error).

**The seed and the counter-based PRNG need no serialized RNG state** (ADR-006). The fallback value is a pure function of (seed, stream, tick).

## 3. Maps

### 3.1 `MapData` (in memory)

`{ name: string|null, width, height, rows: string[], spawns: { runner: Point|null, virus: Point|null } }`. It has the same shape as map file v1 without `formatVersion` (`api-contract.md` §C). It is converted by `serializeMapFile` and `parseMapFile`.

### 3.2 The four maps in a session

| Map | Created | Changed by | Used for |
|---|---|---|---|
| **Working map** | Page load (bundled `maps/default.json`); New map; Load; Import | Session edits in Ready (`mode: "session"`) | Validation, Start, Save/Export in Ready |
| **Start snapshot** | Every Start, as a deep copy of the working map (deep-frozen in tests) | Never | Restart (AC-10, Q9); `record.initialMap` |
| **Authored map** | Start: a copy of the snapshot | Each *applied* `setCells` (after-tiles of `appliedCells` only) and `setSpawn`. **Not** food collection. | Save, Save as, Export after Start (FQ4, AC-41, AC-42); `view.workingMap.map` during a game |
| **Live map** | `createGameState(snapshot)` | Interventions + food collection | Observations and rendering (`view.game.rows`) |

`dirty` (the "Modified" badge, AC-41; the unsaved-changes warning, AC-70) becomes `true` on any applied edit (session or in-game). It becomes `false` on New map, Load, Import and `markSaved`. Restart does not change it.

### 3.3 Bundled maps

`maps/*.json` files in format v1. The file basename is the `bundledId` (`default` is the initial working map). They are validated by a Vitest test (AC-43, AC-44). They are read-only: they can be duplicated, but never overwritten or deleted, and their names are reserved in the library (§6).

## 4. Interventions

### 4.1 Pipeline

```
GM action in UI ──► session command (edit/undo/teleport/setFrozen/setManual/setManualDirection)
   Ready   ──► engine.editMap on the working map now (no seq, no record) ──► gm event (tick null)
   Paused  ──► queue entry {seq} ──► applied at once at boundary N ──► primitive ──► engine ──► record + gm event
   Running ──► queue entry {seq} (view.pending) ──► boundary N: primitive ──► engine ──► record + gm event
   Stop / Restart / game end with entries queued ──► each dropped ──► system intervention_dropped (no record entry)
```

### 4.2 Queue entry (runtime-internal)

`{ seq: int, kind: "stroke"|"fill"|"undo"|"spawn"|"teleport"|"freeze"|"manual"|"manualDirection", role: Role|null, payload: object, issuedAt: number /* clock.now() */ }`

- `seq` starts at 1 for each game, increments on each issued intervention, and gives the order in which entries apply.
- Wall-clock ISO time comes from the `LogEvent.at` of the confirming event (taken outside the engine, AC-53).

### 4.3 Conversion to primitives (at apply time)

| Queue kind | Primitive recorded | Computed from |
|---|---|---|
| `stroke` | `setCells` (`origin: "stroke"`) | The stroke's cells and its tile |
| `fill` | `setCells` (`origin: "fill"`) | `floodFillRegion(liveMap, x, y)` **at the boundary**, all set to the tile |
| `undo` | `setCells` (`origin: "undo"`) | The inverse of the last applied stroke or fill: its `appliedCells` set back to their before-tiles. If there is none: rejected with `nothing_to_undo`. |
| `spawn` | `setSpawn` | — |
| `teleport` | `teleport` | — |
| `freeze` / `manual` | `freeze` / `manual` | — |
| `manualDirection` | `manualDirection` (runtime-only; validated `not_manual`) | — |
| (Stop command) | `stop` (runtime-only; applied at once at boundary N) | — |

**Undo slot** (one step, Q26): `{ lastApplied: {seq, appliedCells} | null, available: boolean }`. It becomes available when a stroke or fill command is accepted. It is cleared by an undo command, Start, Restart, Load, Import and New map.

## 5. Runtime state that is not engine state

### 5.1 Session (lives for the page)

`eventSeq` (the `LogEvent.seq` counter) · `settings: Settings` (applied at the next Start or Restart) · `speed` · working map + `{name, origin, bundledId, dirty}` · `validation` (recomputed when the working or authored map changes) · agent selections (`{kind, name, size, sha256, text}`; the text is held in memory only) · `gameGen` · the current game (below) or `null`.

### 5.2 Current game (reset at Start and Restart)

`lifecycle`, `pausePending`, `stepInProgress`, `starting`, `endReason` · `configAtStart` + `seed` · `startSnapshot`, `authoredMap`, `state: GameState` · `lastActions {runner, virus}` · `manualDirection {runner, virus}` (starts as `STAY`) · `queue` + `interventionSeq` + undo slot · `record` · `metrics {runner, virus}` · `lastTickStart`, the tick timer handle · tick-rate samples (tick timestamps within the last 5 s).

### 5.3 Agent host (one per role)

| Field | Reset |
|---|---|
| `selection`, `program` | When an agent is selected |
| `status`, `reason`, `message`, `loadMs`, `diagnostics` | When an agent is selected / per game |
| `check: {executor, budgetTimer} \| null` (throwaway load-check context) | After each check |
| `context: {executor, ctxGen, phase: "booting"\|"idle"\|"busy", evaluated: boolean, bootTimer} \| null` | Per game |
| `contextsCreated` (seeds `role.student` with index = contexts already created) | 0 at Start and Restart |
| `pending: {reqId, sentAt, deadlineTimer, hardTimer, judged: boolean} \| null` | Per request |
| `terminationStreak`, `crashStreak` | 0 at Start, Restart and agent selection; `terminationStreak` resets on any non-timeout answer |
| `persistentReason` + `onsetLogged` | Per game |
| `needsRecovery` | Per game |
| `protocolErrorLoggedAtTick`, `consoleLinesThisTick`, `consoleDroppedThisTick` | Per tick |

## 6. Persistence — `localStorage` (the only persisted data)

| Item | Value |
|---|---|
| **Key** | `mazemind-arena/v1/map/` + the map name (exact, case-sensitive, trimmed, 1–40 characters; any characters, including `/`) |
| **Value** | `JSON.stringify({ savedAt: "<ISO 8601>", map: <MapFileV1 object> })` |
| **Probe** | At boot, `setItem` then `removeItem` of `mazemind-arena/v1/probe`. If that fails, the library is unavailable and Map Preview shows "Map library unavailable — use Export" (PRD edge cases). |
| **List** | Iterate `localStorage.key(i)`; keep keys with the prefix; parse each value as **untrusted** (`JSON.parse`, then `parseMapFile(JSON.stringify(value.map))`). Unreadable entries are listed as "Unreadable map" and are never auto-deleted. Bundled maps come first, then saved maps sorted by code-unit order (no `localeCompare`, so the order is deterministic). |
| **Save / Save as** | One `setItem` (atomic: it succeeds or throws and leaves the old value intact, AC-41). An existing name needs confirmation in a `<dialog>` first. Bundled names are reserved: `name_reserved`. |
| **Duplicate** | Name "‹name› copy", then "‹name› copy 2", "‹name› copy 3", …; the base is truncated so the result fits in 40 characters. One `setItem`. |
| **Delete** | Confirmation in a `<dialog>`, then one `removeItem`. Bundled maps cannot be deleted. |
| **Failure** | `QuotaExceededError` or `SecurityError` returns `{ok: false, error: {code: "storage_failed"}}`. The UI shows a message, and Export is still available. |
| **Two tabs** | No sync (out of scope). Per-name keys mean saving different names never clobbers another tab's map. The same name is last-write-wins (PRD edge cases). |
| **Size** | About 1.2 KB per 31×31 map; the default 5 MB quota holds thousands. |

Implementation split: `browser/storage/local-storage.js` provides `StoragePort { available: boolean, keys(): string[], get(key): string|null, set(key, value): Result, remove(key): Result }`. `ui/model/library.js` holds the rules (names, duplicates, reserved names, sorting, parsing) and is unit-tested with an in-memory `StoragePort`, including one whose `set` throws.

## 7. Match record (in memory)

Shape: `api-contract.md` §G. Ownership and lifecycle:

- It is created at Start and Restart. The previous record is discarded (nothing is exported this run, AC-68).
- `initialMap` is a deep copy of the Start snapshot. Tests deep-freeze it to prove nothing mutates it (AC-55).
- `ticks[]` gets one flat 6-element array per resolved tick. `interventions[]` gets one entry per applied or rejected primitive. Dropped entries are not recorded; they produce `intervention_dropped` events only.
- `getRecord()` returns a deep copy.

**Size:** about 100 bytes per tick, so a default 3,000-tick game is about 300 KB, and 100,000 ticks (unlimited, about 52 minutes at 4×) is about 10 MB. This is accepted (R8). If profiling shows pressure, the internal storage may switch to typed arrays, as long as `getRecord()` still returns the documented JSON.

## 8. Event store (UI side, AC-54)

`ui/model/event-store.js`: a ring buffer with capacity `EVENT_STORE_LIMIT` (100,000) holding `LogEvent` objects as delivered, plus synthetic rows:

- A **separator** row inserted when a gm `restart` event arrives.
- A **dropped notice** row: "‹n› older events dropped".

Derived state:

- **Visible rows** are computed from filters: categories gm, game, runner, virus, system. `food_collected` and `pellet_collected` are hidden by default.
- **Grouping**: consecutive visible agent-category events with equal `(category, type, payload.reason ?? null, payload.message ?? payload.text ?? null)` collapse into one row with an exact count, for example "fallback: timeout ×12".

The store is not persisted and is not part of the record. Memory: about 200 bytes per event, so at most about 20 MB.

## 9. Schema changes, migrations and indexes

| Topic | Answer |
|---|---|
| Schema changes to existing data | None. There is no existing data, storage or code (`00-recon/codebase-map.md:7-13`). |
| Migrations | None this run. Future rules: (a) a map-format change bumps `formatVersion`, and the loader must accept v1 or migrate it on load (AC-43); (b) an incompatible storage change uses a new prefix `mazemind-arena/v2/…`, plus a one-time copy-migration that leaves the v1 keys untouched. |
| Indexes | None. All lookups are in memory: O(W·H) at most 961 cells; library listing is a key scan. |
| Backfill | None. |
| **Reversible?** | **Yes.** The feature only adds keys under `mazemind-arena/v1/`. Rolling the code back leaves orphan keys (about 1 KB each) that do no harm. A full rollback is "clear site data" for the origin, or deleting keys with that prefix. Nothing else is written anywhere. |
| Rollback of formats | Map v1 files exported by this build remain valid input for any future build (AC-43). Records are experimental and not persisted, so there is nothing to roll back. |
