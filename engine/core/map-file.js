// Map file format v1 (api-contract §C, ADR-007; AC-42, AC-43).
//
// Imports are untrusted. The parser runs the §C checks in order and the first failure rejects the whole file.
// The MapData is built field by field from own properties only; it never uses Object.assign or spread, and
// never reads `__proto__`, `constructor` or `prototype` as fields. A file that is structurally valid but fails
// *gameplay* validation (a missing spawn, no food, …) still loads; validateMap reports its issues.
import { MAP_FORMAT_VERSION, MAX_MAP_FILE_BYTES, MAP_MAX_SIZE, MAP_MIN_SIZE, MAP_NAME_MAX_LENGTH } from '../contract/constants.js';
import { charToTile, copyPoint, isValidSize } from './map.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const ownField = (obj, key) => (hasOwn(obj, key) ? obj[key] : undefined);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(code, message, details) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return { ok: false, error };
}

/**
 * Parses map file text (§C). Never throws.
 * @param {string} text
 * @returns {import('../contract/types.js').Result<{ map: import('../contract/types.js').MapData }>}
 */
export function parseMapFile(text) {
  if (typeof text !== 'string') return fail('invalid_json', 'The map file could not be read as text.');
  if (text.length > MAX_MAP_FILE_BYTES) {
    return fail('too_large', `The map file is larger than ${MAX_MAP_FILE_BYTES} bytes.`, { max: MAX_MAP_FILE_BYTES });
  }

  let root;
  try {
    root = JSON.parse(text);
  } catch {
    return fail('invalid_json', 'The map file is not valid JSON.');
  }
  if (!isPlainObject(root)) return fail('not_an_object', 'The map file must contain a JSON object.');

  const formatVersion = ownField(root, 'formatVersion');
  if (!Number.isInteger(formatVersion) || formatVersion !== MAP_FORMAT_VERSION) {
    return fail('unsupported_format_version', `Unsupported map formatVersion; this build reads version ${MAP_FORMAT_VERSION}.`,
      { supported: [MAP_FORMAT_VERSION] });
  }

  const width = ownField(root, 'width');
  const height = ownField(root, 'height');
  if (!isValidSize(width) || !isValidSize(height)) {
    return fail('invalid_dimensions', `Width and height must be integers from ${MAP_MIN_SIZE} to ${MAP_MAX_SIZE}.`,
      { min: MAP_MIN_SIZE, max: MAP_MAX_SIZE });
  }

  const sourceRows = ownField(root, 'rows');
  if (!Array.isArray(sourceRows) || sourceRows.length !== height) {
    return fail('invalid_rows', `"rows" must be an array of ${height} strings of ${width} characters.`);
  }
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = sourceRows[y];
    if (typeof row !== 'string' || row.length !== width) {
      return fail('invalid_rows', `"rows" must be an array of ${height} strings of ${width} characters.`);
    }
    rows.push(row);
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const char = rows[y][x];
      if (charToTile(char) === null) {
        return fail('unknown_tile', `Unknown tile character at (${x}, ${y}); use # _ . or o.`, { x, y, char });
      }
    }
  }

  const spawns = parseSpawns(ownField(root, 'spawns'), width, height);
  if (spawns === null) {
    return fail('invalid_spawn', `Each spawn must be null or {x, y} with integers inside the ${width}×${height} grid.`);
  }

  return { ok: true, map: { name: parseName(ownField(root, 'name')), width, height, rows, spawns } };
}

/**
 * Serializes a map as file v1 (§C): keys in the documented order, two-space indent, trailing newline.
 * @param {import('../contract/types.js').MapData} map
 * @returns {string}
 */
export function serializeMapFile(map) {
  const file = {
    formatVersion: MAP_FORMAT_VERSION,
    name: typeof map.name === 'string' ? map.name : null,
    width: map.width,
    height: map.height,
    rows: map.rows.slice(),
    spawns: { runner: copyPoint(map.spawns.runner), virus: copyPoint(map.spawns.virus) },
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** A trimmed name of 1–40 characters, or null (the importer then falls back to the file name). */
function parseName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= MAP_NAME_MAX_LENGTH ? name : null;
}

/** @returns {{ runner: object | null, virus: object | null } | null} null when a present spawn is invalid */
function parseSpawns(value, width, height) {
  if (value === undefined || value === null) return { runner: null, virus: null };
  if (!isPlainObject(value)) return null;
  const runner = parseSpawnPoint(ownField(value, 'runner'), width, height);
  const virus = parseSpawnPoint(ownField(value, 'virus'), width, height);
  if (runner === undefined || virus === undefined) return null;
  return { runner, virus };
}

/** @returns {{x: number, y: number} | null | undefined} undefined when present and invalid */
function parseSpawnPoint(value, width, height) {
  if (value === undefined || value === null) return null;
  if (!isPlainObject(value)) return undefined;
  const x = ownField(value, 'x');
  const y = ownField(value, 'y');
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) return undefined;
  return { x, y };
}
