# MazeMind Arena map format

**Format version:** 1

A MazeMind Arena map is a JSON file. Two kinds of map are stored in this format:

- the maps that ship with the app (`maps/*.json`);
- the maps you save, export and import in the Control Center.

Every file carries an integer `formatVersion`, which is `1` in this build. A later build either reads version 1 files as they are or migrates them.

## Example

A 7×5 map with a Runner spawn at the top left and a Virus spawn at the bottom right. This is exactly what Export writes.

```json
{
  "formatVersion": 1,
  "name": "Example",
  "width": 7,
  "height": 5,
  "rows": [
    "#######",
    "#..o..#",
    "#_###_#",
    "#.._..#",
    "#######"
  ],
  "spawns": {
    "runner": {
      "x": 1,
      "y": 1
    },
    "virus": {
      "x": 5,
      "y": 3
    }
  }
}
```

## Fields

| Field | Type | Rule |
|---|---|---|
| `formatVersion` | integer | Must be `1`. |
| `name` | string | 1 to 40 characters after trimming spaces at both ends. Optional when importing (see "Names" below). |
| `width` | integer | From 5 to 31. |
| `height` | integer | From 5 to 31. |
| `rows` | array of strings | Exactly `height` strings, each exactly `width` characters long, made of the tile characters below. `rows[0]` is the top row. |
| `spawns.runner` | `{x, y}` or `null` | The Runner's spawn: integer coordinates inside the grid. `null` or a missing value means "not placed yet". |
| `spawns.virus` | `{x, y}` or `null` | The Virus spawn, with the same rules. Every Virus of the team starts here and returns here. |

Any other key is ignored. It is never copied into the map, and it is dropped on the next save.

### Tiles

| Character | Tile | Meaning |
|---|---|---|
| `#` | Wall | Blocks movement. |
| `_` | Path | Open floor with nothing on it. |
| `.` | Food | Open floor with food; the Runner scores food points for eating it. |
| `o` | Power Pellet | Open floor with a pellet. With power pellets on (the default), eating it makes every Virus vulnerable for a while. With power pellets off, it counts as Food and scores the food points. |

### Coordinates

`x` is the column and `y` is the row, counted from 0 at the top-left corner. `x` grows to the right and `y` grows downwards. The cell at `(x, y)` is the character `rows[y][x]`. Spawns are written as `{"x": …, "y": …}`.

## Saving and exporting

The writer always produces the same text for the same map:

- the keys appear in the order of the table above, each spawn as `x` then `y`;
- the indent is two spaces;
- the file ends with a single line break.

The Control Center makes sure a map has a name before it saves or exports it.

## Importing

An imported file is untrusted. It is read field by field from the file's own keys: `__proto__`, `constructor` and `prototype` are never read as fields, and nothing from the file is merged into the app's objects. The checks run in this order, and the first one that fails rejects the whole file with that error code:

| Order | Error code | When |
|---|---|---|
| 1 | `too_large` | The text is longer than 1,048,576 characters. The browser also refuses a file over 1 MB (1,048,576 bytes) before reading it. |
| 2 | `invalid_json` | The text is not valid JSON. |
| 3 | `not_an_object` | The JSON value is not an object (for example an array, `null` or a number). |
| 4 | `unsupported_format_version` | `formatVersion` is missing, is not an integer, or is not `1`. |
| 5 | `invalid_dimensions` | `width` or `height` is not an integer from 5 to 31. |
| 6 | `invalid_rows` | `rows` is not an array of `height` strings that are each `width` characters long. |
| 7 | `unknown_tile` | A row contains a character other than `#`, `_`, `.` or `o`. The error gives the cell and the character. |
| 8 | `invalid_spawn` | A spawn is present but is not `{x, y}` with integer coordinates inside the grid. |

### Names

A name is trimmed and then kept if it is 1 to 40 characters long. A longer name is not cut short. A name that is too long, empty, missing or not a string is replaced by a name made from the file name:

- the folder and a `.json` ending are removed;
- the result is cut to 40 characters;
- if nothing is left, the name is "Imported map".

## Gameplay validation

A file that passes the import checks always loads, even if the map cannot be played yet. The Control Center lists these issues in the map tools:

- **Errors** prevent Start until they are fixed. Saving and exporting are still allowed, so you can finish a map later.
- **Warnings** never prevent Start.

| Issue | Severity | When |
|---|---|---|
| `size_out_of_bounds` | error | The width or height is outside 5 to 31. |
| `runner_spawn_missing` | error | The Runner has no spawn. |
| `virus_spawn_missing` | error | The Virus has no spawn. |
| `spawn_on_wall` | error | A spawn is on a Wall. |
| `spawns_same_cell` | error | Both spawns are on the same cell. |
| `no_food` | error | The map has no Food or Power Pellet at all. |
| `no_reachable_food` | error | No Food or Power Pellet can be reached from the Runner's spawn. |
| `unreachable_food` | warning | Some Food or Power Pellets cannot be reached from the Runner's spawn. |
| `runner_unreachable_from_virus` | warning | The Virus cannot reach the Runner's spawn from its own spawn. |

Reachability follows open (non-Wall) cells up, down, left and right; agents never block it. When no food is reachable at all, only `no_reachable_food` is reported.

## Bundled maps

Bundled maps live in `maps/` as files in this format, and a test checks that each one passes validation with no errors.

The default map is `maps/default.json`, "Pinwheel": 21×21, with 4 Power Pellets in a four-way rotational pattern.

To add a bundled map, see `CONTRIBUTING.md`.

## Versioning

`formatVersion` is an integer. Within version 1:

- new optional keys may be added; builds that do not know them ignore them, as described above;
- removing a field, renaming it or changing what it means needs a new `formatVersion`.

A build that reads version 2 must still read, or migrate, version 1 files.
