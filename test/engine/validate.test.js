// Map validation (AC-40) and the bundled maps (AC-43, AC-44).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_ISSUE_CODES, parseMapFile, serializeMapFile, validateMap } from '../../engine/index.js';
import { DEFAULT_MAP, deepFreeze } from '../support/configs.js';
import { mapFrom } from '../support/engine-game.js';

const VALID_ROWS = Object.freeze(['#######', '#..o..#', '#_###_#', '#.._..#', '#######']);
const codes = (issues) => issues.map((i) => i.code);

describe('validateMap: a valid map', () => {
  it('has no errors and no warnings', () => {
    expect(validateMap(mapFrom(VALID_ROWS, [1, 1], [5, 3]))).toEqual({ errors: [], warnings: [] });
  });

  it('never mutates its input', () => {
    const map = deepFreeze(mapFrom(['#####', '#.#.#', '#####', '#_._#', '#####'], [1, 1], [0, 0]));
    expect(() => validateMap(map)).not.toThrow();
  });
});

describe('validateMap: one case per error rule (AC-40)', () => {
  it('size_out_of_bounds for a size outside 5–31', () => {
    const small = { name: null, width: 4, height: 4, rows: ['####', '#..#', '#._#', '####'], spawns: { runner: { x: 1, y: 1 }, virus: { x: 2, y: 2 } } };
    expect(validateMap(small).errors).toEqual([{ code: 'size_out_of_bounds', severity: 'error', role: null, count: null, cells: null }]);
    const wide = mapFrom(['#'.repeat(32), `#${'.'.repeat(30)}#`, `#${'_'.repeat(30)}#`, `#${'.'.repeat(30)}#`, '#'.repeat(32)], [1, 1], [2, 2]);
    expect(codes(validateMap(wide).errors)).toEqual(['size_out_of_bounds']);
  });

  it('runner_spawn_missing', () => {
    const { errors } = validateMap(mapFrom(VALID_ROWS, null, [5, 3]));
    expect(errors).toEqual([{ code: 'runner_spawn_missing', severity: 'error', role: 'runner', count: null, cells: null }]);
  });

  it('virus_spawn_missing', () => {
    const { errors } = validateMap(mapFrom(VALID_ROWS, [1, 1], null));
    expect(errors).toEqual([{ code: 'virus_spawn_missing', severity: 'error', role: 'virus', count: null, cells: null }]);
  });

  it('spawn_on_wall, once per role, Runner first', () => {
    expect(validateMap(mapFrom(VALID_ROWS, [0, 0], [5, 3])).errors)
      .toEqual([{ code: 'spawn_on_wall', severity: 'error', role: 'runner', count: null, cells: [[0, 0]] }]);
    expect(validateMap(mapFrom(VALID_ROWS, [1, 1], [2, 2])).errors)
      .toEqual([{ code: 'spawn_on_wall', severity: 'error', role: 'virus', count: null, cells: [[2, 2]] }]);
    const both = validateMap(mapFrom(VALID_ROWS, [3, 2], [6, 4])).errors;
    expect(both.map((e) => [e.code, e.role])).toEqual([['spawn_on_wall', 'runner'], ['spawn_on_wall', 'virus']]);
  });

  it('spawns_same_cell', () => {
    const { errors } = validateMap(mapFrom(VALID_ROWS, [1, 1], [1, 1]));
    expect(errors).toEqual([{ code: 'spawns_same_cell', severity: 'error', role: null, count: null, cells: [[1, 1]] }]);
  });

  it('no_food when there is no Food or Power Pellet at all', () => {
    const { errors } = validateMap(mapFrom(['#######', '#_____#', '#_###_#', '#_____#', '#######'], [1, 1], [5, 3]));
    expect(errors).toEqual([{ code: 'no_food', severity: 'error', role: null, count: 0, cells: null }]);
  });

  it('no_reachable_food when no food is reachable from the Runner spawn', () => {
    // Left region: Runner, all Path. Right region: Virus and all four food cells.
    const { errors, warnings } = validateMap(mapFrom(['#######', '#__#..#', '#__#.o#', '#__#__#', '#######'], [1, 1], [5, 3]));
    expect(errors).toEqual([{ code: 'no_reachable_food', severity: 'error', role: 'runner', count: 4, cells: [[4, 1], [5, 1], [4, 2], [5, 2]] }]);
    // The "some food unreachable" warning is not repeated when none is reachable.
    expect(codes(warnings)).toEqual(['runner_unreachable_from_virus']);
  });

  it('a Power Pellet counts as food for both food rules', () => {
    expect(validateMap(mapFrom(['#######', '#o____#', '#_###_#', '#_____#', '#######'], [1, 1], [5, 3]))).toEqual({ errors: [], warnings: [] });
  });

  it('reports every error in MAP_ISSUE_CODES order', () => {
    expect(MAP_ISSUE_CODES.errors).toEqual(['size_out_of_bounds', 'runner_spawn_missing', 'virus_spawn_missing', 'spawn_on_wall',
      'spawns_same_cell', 'no_food', 'no_reachable_food']);
    const { errors } = validateMap(mapFrom(['#####', '#___#', '#___#', '#___#', '#####'], null, [0, 0]));
    expect(codes(errors)).toEqual(['runner_spawn_missing', 'spawn_on_wall', 'no_food']);
    const sameAndEmpty = validateMap(mapFrom(['#####', '#___#', '#___#', '#___#', '#####'], [2, 2], [2, 2]));
    expect(codes(sameAndEmpty.errors)).toEqual(['spawns_same_cell', 'no_food']);
  });
});

describe('validateMap: one case per warning rule (AC-40)', () => {
  it('unreachable_food when some (not all) food is unreachable from the Runner spawn', () => {
    // Both spawns on the left with three reachable food cells; the right region holds four unreachable ones.
    const { errors, warnings } = validateMap(mapFrom(['#######', '#..#..#', '#_.#.o#', '#__#__#', '#######'], [1, 1], [2, 3]));
    expect(errors).toEqual([]);
    expect(warnings).toEqual([{ code: 'unreachable_food', severity: 'warning', role: 'runner', count: 4, cells: [[4, 1], [5, 1], [4, 2], [5, 2]] }]);
  });

  it('runner_unreachable_from_virus when the spawns are in separate regions', () => {
    const { errors, warnings } = validateMap(mapFrom(['#######', '#..#__#', '#.##__#', '#..#__#', '#######'], [1, 1], [5, 3]));
    expect(errors).toEqual([]);
    expect(warnings).toEqual([{ code: 'runner_unreachable_from_virus', severity: 'warning', role: null, count: null, cells: [[1, 1], [5, 3]] }]);
  });

  it('warnings come after errors and never become errors', () => {
    expect(MAP_ISSUE_CODES.warnings).toEqual(['unreachable_food', 'runner_unreachable_from_virus']);
    const { errors, warnings } = validateMap(mapFrom(['#######', '#..#..#', '#_.#..#', '#__#__#', '#######'], [1, 1], [5, 3]));
    expect(errors).toEqual([]);
    expect(codes(warnings)).toEqual(['unreachable_food', 'runner_unreachable_from_virus']);
  });

  it('agents never block reachability: the only route to the food runs through the Virus spawn', () => {
    const map = mapFrom(['#######', '#_____#', '#####_#', '#...._#', '#######'], [1, 1], [3, 1]);
    expect(validateMap(map)).toEqual({ errors: [], warnings: [] });
  });
});

describe('bundled maps (AC-43, AC-44)', () => {
  const mapsDir = new URL('../../maps/', import.meta.url);
  const files = readdirSync(mapsDir).filter((f) => f.endsWith('.json'));

  it('includes the default map', () => {
    expect(files).toContain('default.json');
  });

  it.each(files)('%s parses as format v1 with zero validation errors and is stored canonically', (file) => {
    const text = readFileSync(new URL(file, mapsDir), 'utf8');
    expect(JSON.parse(text).formatVersion).toBe(1);
    const result = parseMapFile(text);
    expect(result.ok).toBe(true);
    expect(validateMap(result.map).errors).toEqual([]);
    expect(serializeMapFile(result.map)).toBe(text);
  });

  it('default.json is about 21×21 with about 4 power pellets, a name, and no warnings', () => {
    expect(DEFAULT_MAP.width).toBe(21);
    expect(DEFAULT_MAP.height).toBe(21);
    const pellets = DEFAULT_MAP.rows.join('').split('').filter((c) => c === 'o').length;
    expect(pellets).toBe(4);
    expect(typeof DEFAULT_MAP.name).toBe('string');
    expect(validateMap(DEFAULT_MAP)).toEqual({ errors: [], warnings: [] });
  });
});
