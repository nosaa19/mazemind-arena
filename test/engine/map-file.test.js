// Map file format v1 (api-contract §C; AC-42, AC-43).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_PARSE_ERROR_CODES, MAX_MAP_FILE_BYTES, parseMapFile, serializeMapFile, validateMap } from '../../engine/index.js';
import { DEFAULT_MAP } from '../support/configs.js';

const EXAMPLE = Object.freeze({
  formatVersion: 1,
  name: 'Example',
  width: 7,
  height: 5,
  rows: ['#######', '#..o..#', '#_###_#', '#.._..#', '#######'],
  spawns: { runner: { x: 1, y: 1 }, virus: { x: 5, y: 3 } },
});

/** The example file with some fields replaced (or removed with `undefined`). */
function fileWith(overrides) {
  const file = { ...structuredClone(EXAMPLE), ...overrides };
  for (const key of Object.keys(file)) if (file[key] === undefined) delete file[key];
  return JSON.stringify(file);
}

function errorCode(text) {
  const result = parseMapFile(text);
  expect(result.ok).toBe(false);
  return result.error.code;
}

describe('parseMapFile: a valid file', () => {
  it('builds MapData from the §C example', () => {
    const result = parseMapFile(JSON.stringify(EXAMPLE));
    expect(result).toEqual({
      ok: true,
      map: {
        name: 'Example',
        width: 7,
        height: 5,
        rows: ['#######', '#..o..#', '#_###_#', '#.._..#', '#######'],
        spawns: { runner: { x: 1, y: 1 }, virus: { x: 5, y: 3 } },
      },
    });
    expect(Object.keys(result.map)).toEqual(['name', 'width', 'height', 'rows', 'spawns']);
  });

  it('ignores other keys and never copies them', () => {
    const result = parseMapFile(fileWith({ extra: 1, theme: { dark: true } }));
    expect(result.ok).toBe(true);
    expect(Object.keys(result.map)).toEqual(['name', 'width', 'height', 'rows', 'spawns']);
    const spawnsExtra = parseMapFile(fileWith({ spawns: { runner: { x: 1, y: 1, z: 9 }, virus: { x: 5, y: 3 }, ghost: {} } }));
    expect(spawnsExtra.map.spawns).toEqual({ runner: { x: 1, y: 1 }, virus: { x: 5, y: 3 } });
  });

  it('trims the name to 1–40 characters, or uses null (the importer then falls back to the file name)', () => {
    expect(parseMapFile(fileWith({ name: '  Spiral  ' })).map.name).toBe('Spiral');
    expect(parseMapFile(fileWith({ name: 'x'.repeat(40) })).map.name).toBe('x'.repeat(40));
    for (const name of [undefined, null, '', '   ', 'x'.repeat(41), 42, ['a'], { a: 1 }]) {
      const result = parseMapFile(fileWith({ name }));
      expect(result.ok).toBe(true);
      expect(result.map.name).toBeNull();
    }
  });

  it('accepts null or absent spawns, and loads gameplay-invalid maps (AC-42)', () => {
    const noSpawns = parseMapFile(fileWith({ spawns: undefined }));
    expect(noSpawns.ok).toBe(true);
    expect(noSpawns.map.spawns).toEqual({ runner: null, virus: null });
    expect(parseMapFile(fileWith({ spawns: null })).map.spawns).toEqual({ runner: null, virus: null });
    const oneMissing = parseMapFile(fileWith({ spawns: { runner: null, virus: { x: 5, y: 3 } } }));
    expect(oneMissing.ok).toBe(true);
    expect(validateMap(oneMissing.map).errors.map((e) => e.code)).toEqual(['runner_spawn_missing']);

    const onWall = parseMapFile(fileWith({ spawns: { runner: { x: 0, y: 0 }, virus: { x: 5, y: 3 } } }));
    expect(onWall.ok).toBe(true);
    expect(validateMap(onWall.map).errors.map((e) => e.code)).toEqual(['spawn_on_wall']);

    const noFood = parseMapFile(fileWith({ rows: ['#######', '#_____#', '#_###_#', '#_____#', '#######'] }));
    expect(noFood.ok).toBe(true);
    expect(validateMap(noFood.map).errors.map((e) => e.code)).toEqual(['no_food']);
  });

  it('accepts a file of exactly the size limit', () => {
    const base = JSON.stringify(EXAMPLE);
    const text = base + ' '.repeat(MAX_MAP_FILE_BYTES - base.length);
    expect(text.length).toBe(MAX_MAP_FILE_BYTES);
    expect(parseMapFile(text).ok).toBe(true);
  });
});

describe('parseMapFile: rejection codes in §C order', () => {
  it('uses exactly the contract codes', () => {
    expect(MAP_PARSE_ERROR_CODES).toEqual(['too_large', 'invalid_json', 'not_an_object', 'unsupported_format_version',
      'invalid_dimensions', 'invalid_rows', 'unknown_tile', 'invalid_spawn']);
  });

  it('1 too_large: more than 1,048,576 characters, checked before parsing', () => {
    expect(errorCode(' '.repeat(MAX_MAP_FILE_BYTES + 1))).toBe('too_large');
    const valid = JSON.stringify(EXAMPLE);
    expect(errorCode(valid + ' '.repeat(MAX_MAP_FILE_BYTES + 1 - valid.length))).toBe('too_large');
  });

  it.each(['', '{', '{"formatVersion": 1,}', 'undefined', "{'a': 1}", 'NaN'])('2 invalid_json: %j', (text) => {
    expect(errorCode(text)).toBe('invalid_json');
  });

  it('2 invalid_json for a non-string input (never throws)', () => {
    expect(errorCode(undefined)).toBe('invalid_json');
    expect(errorCode({ formatVersion: 1 })).toBe('invalid_json');
  });

  it.each(['[]', '[{"formatVersion":1}]', 'null', '42', '"map"', 'true'])('3 not_an_object: %s', (text) => {
    expect(errorCode(text)).toBe('not_an_object');
  });

  it.each([undefined, 2, 0, -1, 1.5, '1', null, true, [1]])('4 unsupported_format_version: %j', (formatVersion) => {
    expect(errorCode(fileWith({ formatVersion }))).toBe('unsupported_format_version');
  });

  it.each([
    { width: 4 }, { width: 32 }, { height: 4 }, { height: 32 }, { width: 7.5 }, { width: '7' }, { width: undefined },
    { height: null }, { width: 0, height: 0 },
  ])('5 invalid_dimensions: %j', (overrides) => {
    expect(errorCode(fileWith(overrides))).toBe('invalid_dimensions');
  });

  it.each([
    ['not an array', { rows: '#######' }],
    ['absent', { rows: undefined }],
    ['too few rows', { rows: ['#######', '#..o..#', '#_###_#', '#######'] }],
    ['too many rows', { rows: [...EXAMPLE.rows, '#######'] }],
    ['a short row', { rows: ['#######', '#..o.#', '#_###_#', '#.._..#', '#######'] }],
    ['a long row', { rows: ['#######', '#..o..##', '#_###_#', '#.._..#', '#######'] }],
    ['a non-string row', { rows: ['#######', 1234567, '#_###_#', '#.._..#', '#######'] }],
    ['an array row', { rows: ['#######', ['#', '.', '.', 'o', '.', '.', '#'], '#_###_#', '#.._..#', '#######'] }],
  ])('6 invalid_rows: %s', (_label, overrides) => {
    expect(errorCode(fileWith(overrides))).toBe('invalid_rows');
  });

  it('7 unknown_tile reports the first bad cell in row-major order with details {x, y, char}', () => {
    const result = parseMapFile(fileWith({ rows: ['#######', '#..o..#', '#_#R#X#', '#.. ..#', '#######'] }));
    expect(result).toEqual({ ok: false, error: { code: 'unknown_tile', message: expect.any(String), details: { x: 3, y: 2, char: 'R' } } });
    for (const char of [' ', 'O', '0', '-', 'G', '\t']) {
      const bad = parseMapFile(fileWith({ rows: ['#######', `#..o.${char}#`, '#_###_#', '#.._..#', '#######'] }));
      expect(bad.error.code).toBe('unknown_tile');
      expect(bad.error.details).toEqual({ x: 5, y: 1, char });
    }
  });

  it.each([
    ['x out of range', { runner: { x: 7, y: 1 }, virus: { x: 5, y: 3 } }],
    ['y out of range', { runner: { x: 1, y: 1 }, virus: { x: 5, y: 5 } }],
    ['a negative coordinate', { runner: { x: -1, y: 1 }, virus: { x: 5, y: 3 } }],
    ['a fractional coordinate', { runner: { x: 1.5, y: 1 }, virus: { x: 5, y: 3 } }],
    ['a string coordinate', { runner: { x: '1', y: 1 }, virus: { x: 5, y: 3 } }],
    ['a missing coordinate', { runner: { x: 1 }, virus: { x: 5, y: 3 } }],
    ['an array spawn', { runner: [1, 1], virus: { x: 5, y: 3 } }],
    ['a number spawn', { runner: 7, virus: { x: 5, y: 3 } }],
    ['a string spawn', { runner: { x: 1, y: 1 }, virus: 'center' }],
  ])('8 invalid_spawn: %s', (_label, spawns) => {
    expect(errorCode(fileWith({ spawns }))).toBe('invalid_spawn');
  });

  it.each([[[]], [5], ['spawns']])('8 invalid_spawn: spawns that is not an object (%j)', (spawns) => {
    expect(errorCode(fileWith({ spawns }))).toBe('invalid_spawn');
  });

  it('reports only the first failing check', () => {
    expect(errorCode(fileWith({ formatVersion: 2, width: 99, rows: 'x' }))).toBe('unsupported_format_version');
    expect(errorCode(fileWith({ width: 99, rows: 'x', spawns: 5 }))).toBe('invalid_dimensions');
    expect(errorCode(fileWith({ rows: ['#######', '#..o.#'], spawns: 5 }))).toBe('invalid_rows');
    expect(errorCode(fileWith({ rows: ['#######', '#..R..#', '#_###_#', '#.._..#', '#######'], spawns: 5 }))).toBe('unknown_tile');
  });

  it('error results carry an English message of at most 500 characters', () => {
    for (const text of ['{', '[]', fileWith({ formatVersion: 2 }), fileWith({ width: 3 }), fileWith({ rows: [] }),
      fileWith({ spawns: 5 }), ' '.repeat(MAX_MAP_FILE_BYTES + 1)]) {
      const { error } = parseMapFile(text);
      expect(typeof error.message).toBe('string');
      expect(error.message.length).toBeGreaterThan(0);
      expect(error.message.length).toBeLessThanOrEqual(500);
    }
  });
});

describe('parseMapFile treats imports as untrusted (AC-42)', () => {
  it('a "__proto__" key leaves Object.prototype unchanged', () => {
    const text = `{"__proto__": {"polluted": true}, "formatVersion": 1, "name": "P", "width": 7, "height": 5,
      "rows": ${JSON.stringify(EXAMPLE.rows)},
      "spawns": {"__proto__": {"polluted": true}, "runner": {"__proto__": {"polluted": true}, "x": 1, "y": 1}, "virus": {"x": 5, "y": 3}}}`;
    const result = parseMapFile(text);
    expect(result.ok).toBe(true);
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect({}.polluted).toBeUndefined();
    expect(Object.getPrototypeOf(result.map)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(result.map.spawns)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(result.map.spawns.runner)).toBe(Object.prototype);
    expect(result.map.spawns.runner).toEqual({ x: 1, y: 1 });
    expect(Object.hasOwn(result.map, '__proto__')).toBe(false);
    expect(result.map.polluted).toBeUndefined();
  });

  it('never reads "constructor" or "prototype" as fields', () => {
    const text = `{"constructor": {"prototype": {"polluted": true}}, "prototype": {"polluted": true},
      "formatVersion": 1, "width": 7, "height": 5, "rows": ${JSON.stringify(EXAMPLE.rows)}}`;
    const result = parseMapFile(text);
    expect(result.ok).toBe(true);
    expect(Object.keys(result.map)).toEqual(['name', 'width', 'height', 'rows', 'spawns']);
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(result.map.constructor).toBe(Object);
  });

  it('only own properties count: inherited-looking names are not fields', () => {
    // "toString" and friends exist on Object.prototype but are never own properties of parsed JSON.
    expect(errorCode('{"width": 7, "height": 5}')).toBe('unsupported_format_version');
    const result = parseMapFile(fileWith({ name: undefined }));
    expect(result.map.name).toBeNull();
  });
});

describe('serializeMapFile (§C)', () => {
  it('starts with formatVersion 1 and writes keys in the documented order', () => {
    const text = serializeMapFile(parseMapFile(JSON.stringify(EXAMPLE)).map);
    expect(text.startsWith('{\n  "formatVersion": 1,\n')).toBe(true);
    expect(Object.keys(JSON.parse(text))).toEqual(['formatVersion', 'name', 'width', 'height', 'rows', 'spawns']);
    expect(Object.keys(JSON.parse(text).spawns)).toEqual(['runner', 'virus']);
  });

  it('is JSON.stringify(file, null, 2) plus a trailing newline', () => {
    const text = serializeMapFile(parseMapFile(JSON.stringify(EXAMPLE)).map);
    expect(text).toBe(`${JSON.stringify(EXAMPLE, null, 2)}\n`);
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('round-trips: parse(serialize(map)) deep-equals map, and serialize(parse(text)) === text', () => {
    for (const map of [DEFAULT_MAP, parseMapFile(fileWith({ spawns: null })).map]) {
      const text = serializeMapFile(map);
      const again = parseMapFile(text);
      expect(again.ok).toBe(true);
      expect(again.map).toEqual(map);
      expect(serializeMapFile(again.map)).toBe(text);
    }
  });

  it('copies only the format fields, so extra MapData properties never reach the file', () => {
    const map = { ...DEFAULT_MAP, secret: 'x', spawns: { ...DEFAULT_MAP.spawns, extra: { x: 1, y: 1 } } };
    const file = JSON.parse(serializeMapFile(map));
    expect(file).not.toHaveProperty('secret');
    expect(file.spawns).not.toHaveProperty('extra');
  });

  it('writes a null name as null, which a later import replaces with the file name', () => {
    const text = serializeMapFile({ ...DEFAULT_MAP, name: null });
    expect(JSON.parse(text).name).toBeNull();
    expect(parseMapFile(text).map.name).toBeNull();
  });
});

describe('docs/map-format.md stays in step with the parser (AC-43)', () => {
  const doc = readFileSync(new URL('../../docs/map-format.md', import.meta.url), 'utf8');
  const firstJson = /```json\n([\s\S]*?)```/.exec(doc);

  it('its first JSON example parses, and is exactly what the serializer writes for it', () => {
    expect(firstJson).not.toBeNull();
    const result = parseMapFile(firstJson[1]);
    expect(result).toEqual({ ok: true, map: { name: 'Example', width: 7, height: 5, rows: EXAMPLE.rows, spawns: EXAMPLE.spawns } });
    expect(serializeMapFile(result.map)).toBe(firstJson[1]);
    expect(validateMap(result.map)).toEqual({ errors: [], warnings: [] });
  });

  it('states the format version and lists every import error code', () => {
    expect(doc).toContain('**Format version:** 1');
    for (const code of MAP_PARSE_ERROR_CODES) expect(doc).toContain(`| \`${code}\` |`);
  });
});
