# ADR-007 — Map file format v1: JSON with character rows and a separate spawns object

> Phase 2 · Planning · owner `squad-architect`
> Status: accepted (subject to the Planning gate) · Date: 2026-11-21

## Context

- **AC-43:** every saved or exported map has an integer `formatVersion` (1 this run). The format is documented in `docs/map-format.md`, and bundled maps use it. A future version must load v1 maps or migrate them, so **v1 is effectively permanent**.
- **AC-42:** imports are untrusted: a 1 MB cap, parsed field by field, integer in-range coordinates, whole-file rejection on a structural error, and a gameplay-invalid map still loads with its errors shown.
- **AC-41:** saved in `localStorage`; atomic saves.
- **AC-4, AC-36, AC-40:** each cell is exactly one of Wall, Path, Food or Power Pellet; exactly one spawn per role, on a non-Wall cell.
- **Public repo:** contributors add maps by PR (AC-61), so diffs need to be reviewable.
- **Engine state** (AC-3) already stores the live map compactly. The same representation everywhere avoids conversions.

## Options considered

### Option A — `rows` as strings of tile characters (`#` `_` `.` `o`), `spawns` as a separate object
- **How it works:** `{formatVersion: 1, name, width, height, rows: ["#####", …], spawns: {runner: {x,y}, virus: {x,y}}}` (`api-contract.md` §C).
- **Pros:** one line per row in a pretty-printed file, so a git diff shows the edited cells. About 1.2 KB for 31×31. Easy to hand-edit. Identical to the engine's `rows`. A spawn keeps the tile underneath it (a spawn may sit on Food). `_` for Path is visible and is never trimmed by editors, unlike a space.
- **Cons:** single-character codes need a legend, which is in `docs/map-format.md`.

### Option B — a 2D array of tile names (as in the observation)
- **Pros:** self-describing.
- **Cons:** about 10× larger. Diffs are noisy (961 array elements). Needs conversion to and from engine rows.

### Option C — spawns embedded as `R` / `V` characters in `rows`
- **Pros:** everything in one grid.
- **Cons:** loses the tile under the spawn. "Exactly one spawn" becomes a counting rule instead of a structural property. Moving a spawn becomes a two-cell edit.

### Option D — run-length or base64 compact encoding
- **Cons:** unreadable diffs; premature at this size.

## Decision

Option A, with the character set `#` WALL, `_` PATH, `.` FOOD, `o` POWER, and pretty-printed serialization (`JSON.stringify(…, null, 2)` plus a trailing newline, keys in a fixed order).

**Why:** v1 lives forever, so it should be the format that is easiest to read, diff, hand-edit and validate, and it should match the engine's internal representation so there is nothing to translate. The tradeoff accepted: a four-character legend.

## Consequences

**Now easier:** contributors review map PRs as text. Import validation is a few structural checks (`api-contract.md` §C). Bundled maps, saved maps, exports and `record.initialMap` all share one parser.

**Now harder:** new tile types (special tiles were deferred by Q19) cannot be added to v1. An unknown character is a structural rejection in this build.

**Locked in:** **high for v1 files.** Every future build must read them (AC-43). Changing the meaning of a character is never allowed. New tiles or fields that older builds must reject need `formatVersion: 2`, plus a v1→v2 loader.

**Revisit when:** special tiles, map resize (AC-67) or multiple Virus spawns (Q3) come back into scope. Each needs a v2 design.
