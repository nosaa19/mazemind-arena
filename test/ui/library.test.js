// FE-6: the map library rules over an in-memory StoragePort (AC-41, AC-47; data-model §6).
import { describe, expect, it } from 'vitest';
import { MAP_NAME_MAX_LENGTH } from '../../engine/contract/constants.js';
import { countFood, createBlankMap, serializeMapFile } from '../../engine/index.js';
import {
  checkMapName, copyName, createLibrary, exportFileName, MAP_KEY_PREFIX, mapKey, workingMapBadge,
} from '../../ui/model/library.js';
import { DEFAULT_MAP } from '../support/configs.js';
import { createTestSession } from '../support/fake-time.js';

const SAVED_AT = '2026-11-22T10:00:00.000Z';

/** An in-memory StoragePort. `failSet` makes every set fail like a full quota. */
function memoryPort({ available = true, failSet = false, failRemove = false } = {}) {
  const data = new Map();
  return {
    data,
    available,
    keys: () => [...data.keys()],
    get: (key) => (data.has(key) ? data.get(key) : null),
    set(key, value) {
      if (failSet) return { ok: false, error: { code: 'storage_failed', message: 'quota' } };
      data.set(key, value);
      return { ok: true };
    },
    remove(key) {
      if (failRemove) return { ok: false, error: { code: 'storage_failed', message: 'nope' } };
      data.delete(key);
      return { ok: true };
    },
  };
}

const BUNDLED = [{ id: 'default', map: DEFAULT_MAP }];
const small = (name = null) => ({ ...createBlankMap(7, 5), name, rows: ['#######', '#..o..#', '#_###_#', '#.._..#', '#######'], spawns: { runner: { x: 1, y: 1 }, virus: { x: 5, y: 3 } } });
const lib = (storage = memoryPort()) => ({ storage, library: createLibrary({ storage, bundled: BUNDLED, wallTimeIso: () => SAVED_AT }) });

describe('names (data-model §6)', () => {
  it('are trimmed and 1–40 characters', () => {
    expect(checkMapName('  Maze  ')).toEqual({ ok: true, name: 'Maze' });
    expect(checkMapName('x'.repeat(MAP_NAME_MAX_LENGTH)).ok).toBe(true);
    expect(checkMapName('x'.repeat(MAP_NAME_MAX_LENGTH + 1)).error.code).toBe('invalid_name');
    expect(checkMapName('   ').error.code).toBe('invalid_name');
    expect(checkMapName(null).error.code).toBe('invalid_name');
  });

  it('become keys under mazemind-arena/v1/map/, exactly and case-sensitively, any characters allowed', () => {
    expect(MAP_KEY_PREFIX).toBe('mazemind-arena/v1/map/');
    expect(mapKey('A/b c')).toBe('mazemind-arena/v1/map/A/b c');
  });
});

describe('save (AC-41)', () => {
  it('writes one key holding {savedAt, map: map file v1}', () => {
    const { storage, library } = lib();
    expect(library.save(' Mine ', small())).toEqual({ ok: true, name: 'Mine', id: 'saved:Mine' });
    expect([...storage.data.keys()]).toEqual(['mazemind-arena/v1/map/Mine']);
    const stored = JSON.parse(storage.data.get('mazemind-arena/v1/map/Mine'));
    expect(stored).toEqual({ savedAt: SAVED_AT, map: JSON.parse(serializeMapFile({ ...small(), name: 'Mine' })) });
    expect(stored.map.name).toBe('Mine'); // decision E-5: a saved map always has its name
    expect(Object.keys(stored.map)).toEqual(['formatVersion', 'name', 'width', 'height', 'rows', 'spawns']);
  });

  it('asks for confirmation before overwriting an existing name, then overwrites when told to', () => {
    const { storage, library } = lib();
    library.save('Mine', small());
    const before = storage.data.get(mapKey('Mine'));
    const changed = { ...small(), rows: ['#######', '#.....#', '#_###_#', '#.._..#', '#######'] };
    const again = library.save('Mine', changed);
    expect(again).toMatchObject({ ok: false, error: { code: 'confirm_overwrite' } });
    expect(storage.data.get(mapKey('Mine'))).toBe(before);
    expect(library.checkSaveName('Mine')).toEqual({ ok: true, name: 'Mine', exists: true });
    expect(library.checkSaveName('Other')).toEqual({ ok: true, name: 'Other', exists: false });
    expect(library.save('Mine', changed, { overwrite: true }).ok).toBe(true);
    expect(JSON.parse(storage.data.get(mapKey('Mine'))).map.rows[1]).toBe('#.....#');
  });

  it('refuses bundled names (they are reserved) and invalid names', () => {
    const { storage, library } = lib();
    expect(library.save('Pinwheel', small())).toMatchObject({ ok: false, error: { code: 'name_reserved' } });
    expect(library.save('Pinwheel', small(), { overwrite: true }).error.code).toBe('name_reserved');
    expect(library.isReserved(' Pinwheel ')).toBe(true);
    expect(library.save('', small()).error.code).toBe('invalid_name');
    expect(storage.data.size).toBe(0);
  });

  it('a set that fails returns storage_failed and leaves the old value intact', () => {
    const storage = memoryPort();
    const ok = createLibrary({ storage, bundled: BUNDLED, wallTimeIso: () => SAVED_AT });
    ok.save('Mine', small());
    const before = storage.data.get(mapKey('Mine'));
    const failing = { ...storage, set: () => ({ ok: false, error: { code: 'storage_failed', message: 'QuotaExceededError' } }) };
    const library = createLibrary({ storage: failing, bundled: BUNDLED, wallTimeIso: () => SAVED_AT });
    const result = library.save('Mine', { ...small(), rows: ['#######', '#.....#', '#_###_#', '#.._..#', '#######'] }, { overwrite: true });
    expect(result).toMatchObject({ ok: false, error: { code: 'storage_failed' } });
    expect(result.error.message).toContain('unchanged');
    expect(storage.data.get(mapKey('Mine'))).toBe(before);
  });
});

describe('list (AC-47)', () => {
  it('puts bundled maps first, then saved maps in code-unit order', () => {
    const { library } = lib();
    for (const name of ['beta', 'Zeta', 'alpha', 'Été', 'Alpha']) library.save(name, small());
    const names = library.list().map((e) => e.name);
    expect(names).toEqual(['Pinwheel', 'Alpha', 'Zeta', 'alpha', 'beta', 'Été']);
    const [bundled, saved] = library.list();
    expect(bundled).toMatchObject({ id: 'bundled:default', source: 'bundled', readable: true, canDelete: false, canOverwrite: false, canDuplicate: true, width: 21, height: 21, food: countFood(DEFAULT_MAP) });
    expect(saved).toMatchObject({ id: 'saved:Alpha', source: 'saved', readable: true, canDelete: true, savedAt: SAVED_AT, width: 7, height: 5, food: countFood(small()) });
  });

  it('an empty library lists only the bundled maps', () => {
    expect(lib().library.list().map((e) => e.id)).toEqual(['bundled:default']);
  });

  it('ignores keys outside the prefix', () => {
    const { storage, library } = lib();
    storage.data.set('something-else', '1');
    storage.data.set('mazemind-arena/v1/probe', '1');
    expect(library.list()).toHaveLength(1);
  });

  it('parses stored values as untrusted, lists failures as "Unreadable map", and never deletes them', () => {
    const { storage, library } = lib();
    library.save('Good', small());
    storage.data.set(mapKey('Broken JSON'), '{not json');
    storage.data.set(mapKey('Wrong shape'), JSON.stringify([1, 2, 3]));
    storage.data.set(mapKey('Bad map'), JSON.stringify({ savedAt: SAVED_AT, map: { formatVersion: 2 } }));
    const file = serializeMapFile(small('x')).trim();
    storage.data.set(mapKey('Polluted'), `{"__proto__":{"polluted":true},"savedAt":"${SAVED_AT}","map":{"__proto__":{"polluted":true},${file.slice(1)}}`);
    storage.data.set(`${MAP_KEY_PREFIX} padded`, JSON.stringify({ savedAt: SAVED_AT, map: JSON.parse(serializeMapFile(small('x'))) }));
    const entries = Object.fromEntries(library.list().map((e) => [e.name, e]));
    for (const name of ['Broken JSON', 'Wrong shape', 'Bad map', ' padded']) {
      expect(entries[name], name).toMatchObject({ label: 'Unreadable map', readable: false, canLoad: false, canDuplicate: false, canDelete: true, map: null });
    }
    expect(entries.Good.readable).toBe(true);
    expect(entries.Polluted).toMatchObject({ readable: true });
    expect(entries.Polluted.map.name).toBe('Polluted'); // the key is the name
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(storage.data.size).toBe(6);
    expect(library.load('saved:Broken JSON').error.code).toBe('unreadable');
  });
});

describe('load', () => {
  it('returns the map and the loadMap meta for bundled and saved maps', () => {
    const { library } = lib();
    library.save('Mine', small());
    expect(library.load('bundled:default')).toMatchObject({ ok: true, meta: { name: 'Pinwheel', origin: 'bundled', bundledId: 'default' } });
    const saved = library.load('saved:Mine');
    expect(saved).toMatchObject({ ok: true, meta: { name: 'Mine', origin: 'library' } });
    expect(saved.map).toMatchObject({ name: 'Mine', width: 7, height: 5 });
    expect(library.load('saved:Gone').error.code).toBe('not_found');
    expect(library.load(42).error.code).toBe('not_found');
  });
});

describe('duplicate (AC-41)', () => {
  it('names copies "‹name› copy", then "copy 2", "copy 3" …', () => {
    const { library } = lib();
    library.save('Mine', small());
    expect(library.duplicate('saved:Mine')).toEqual({ ok: true, name: 'Mine copy', id: 'saved:Mine copy', from: 'Mine' });
    expect(library.duplicate('saved:Mine').name).toBe('Mine copy 2');
    expect(library.duplicate('saved:Mine').name).toBe('Mine copy 3');
    expect(library.duplicate('saved:Mine copy').name).toBe('Mine copy copy');
  });

  it('duplicates a bundled map into the library', () => {
    const { storage, library } = lib();
    expect(library.duplicate('bundled:default')).toMatchObject({ ok: true, name: 'Pinwheel copy' });
    const stored = JSON.parse(storage.data.get(mapKey('Pinwheel copy')));
    expect(stored.map.rows).toEqual(DEFAULT_MAP.rows);
  });

  it('truncates the base so the result fits 40 characters', () => {
    const long = 'L'.repeat(40);
    expect(copyName(long, () => false)).toBe(`${'L'.repeat(35)} copy`);
    expect(copyName(long, (n) => n.endsWith(' copy'))).toBe(`${'L'.repeat(33)} copy 2`);
    const taken = new Set([`${'L'.repeat(35)} copy`, ...Array.from({ length: 8 }, (_, i) => `${'L'.repeat(33)} copy ${i + 2}`)]);
    expect(copyName(long, (n) => taken.has(n))).toBe(`${'L'.repeat(32)} copy 10`);
    for (const name of [copyName(long, () => false), copyName(long, (n) => taken.has(n))]) expect(name.length).toBeLessThanOrEqual(40);
    // A trailing space left by the cut is dropped, and a surrogate pair is never split.
    expect(copyName(`${'a'.repeat(34)} b`, () => false)).toBe(`${'a'.repeat(34)} copy`);
    expect(copyName(`${'a'.repeat(34)}😀x`, () => false)).toBe(`${'a'.repeat(34)} copy`);
  });

  it('never picks a reserved name', () => {
    const library = createLibrary({ storage: memoryPort(), bundled: [{ id: 'a', map: { ...small(), name: 'Mine copy' } }, { id: 'b', map: { ...small(), name: 'Mine' } }] });
    expect(library.duplicate('bundled:b').name).toBe('Mine copy 2');
  });

  it('cannot duplicate an unreadable entry', () => {
    const { storage, library } = lib();
    storage.data.set(mapKey('Broken'), 'x');
    expect(library.duplicate('saved:Broken').error.code).toBe('unreadable');
  });
});

describe('delete (AC-41)', () => {
  it('removes a saved map with one remove; bundled maps are read-only', () => {
    const { storage, library } = lib();
    library.save('Mine', small());
    expect(library.remove('bundled:default')).toMatchObject({ ok: false, error: { code: 'read_only' } });
    expect(library.remove('saved:Mine')).toEqual({ ok: true, name: 'Mine' });
    expect(storage.data.size).toBe(0);
    expect(library.remove('saved:Mine').error.code).toBe('not_found');
  });

  it('can delete an unreadable entry, and reports a failed remove', () => {
    const storage = memoryPort({ failRemove: true });
    storage.data.set(mapKey('Broken'), 'x');
    const library = createLibrary({ storage, bundled: BUNDLED });
    expect(library.remove('saved:Broken').error.code).toBe('storage_failed');
    expect(storage.data.size).toBe(1);
  });
});

describe('an unavailable library', () => {
  it('lists the bundled maps, refuses to save, and still loads bundled maps', () => {
    const library = createLibrary({ storage: memoryPort({ available: false }), bundled: BUNDLED });
    expect(library.available).toBe(false);
    expect(library.list().map((e) => e.id)).toEqual(['bundled:default']);
    expect(library.save('Mine', small()).error).toMatchObject({ code: 'storage_failed', message: 'Map library unavailable — use Export.' });
    expect(library.duplicate('bundled:default').error.code).toBe('storage_failed');
    expect(library.load('bundled:default').ok).toBe(true);
    expect(createLibrary({ storage: null }).available).toBe(false);
  });
});

describe('badge and export name', () => {
  it('shows "Loaded" until an edit makes the map "Modified"', () => {
    expect(workingMapBadge({ name: 'Mine', dirty: false })).toEqual({ name: 'Mine', named: true, badge: 'Loaded' });
    expect(workingMapBadge({ name: null, dirty: true })).toEqual({ name: 'Untitled map', named: false, badge: 'Modified' });
  });

  it('makes a safe .json file name', () => {
    expect(exportFileName('Pinwheel')).toBe('Pinwheel.json');
    expect(exportFileName('a/b\\c:d*e?"f<g>h|i\u0001')).toBe('a-b-c-d-e--f-g-h-i-.json');
    expect(exportFileName('   ')).toBe('map.json');
  });
});

describe('with a real session (authored map after Start, AC-41)', () => {
  it('Save stores the authored map with eaten food restored, and markSaved clears the badge', () => {
    const t = createTestSession();
    const { storage, library } = lib();
    t.session.start();
    t.runToTick(300);
    expect(t.view().game.foodRemaining).toBeLessThan(countFood(DEFAULT_MAP)); // the Runner has eaten some food
    const authored = t.session.getAuthoredMap();
    expect(library.save('After start', authored).ok).toBe(true);
    expect(JSON.parse(storage.data.get(mapKey('After start'))).map.rows).toEqual(DEFAULT_MAP.rows);
    expect(t.session.markSaved('After start')).toEqual({ ok: true });
    expect(workingMapBadge(t.view().workingMap)).toEqual({ name: 'After start', named: true, badge: 'Loaded' });
    t.session.stop();
    const loaded = library.load('saved:After start');
    expect(t.session.loadMap(loaded.map, loaded.meta)).toEqual({ ok: true });
    expect(t.view().workingMap).toMatchObject({ name: 'After start', origin: 'library', dirty: false });
  });
});
