// The map library (AC-41, AC-47; data-model §6). Rules only: storage is a StoragePort the view injects
// (browser/storage/local-storage.js in the app, an in-memory port in tests), so this module never touches the DOM.
//
// - One key per map: `mazemind-arena/v1/map/<name>`, the name exact and case-sensitive, trimmed, 1–40 characters.
//   The value is JSON `{savedAt, map: <map file v1 object>}`; a save is one `set`, so it is atomic (AC-41).
// - Bundled maps are listed first and are read-only: they can be duplicated but never overwritten or deleted, and
//   their names are reserved. Saved maps follow in code-unit order (no localeCompare, so the order is the same on
//   every machine).
// - Stored values are untrusted: each is parsed with JSON.parse and then the map-file parser. One that fails is
//   listed as "Unreadable map" and is never deleted automatically.
// - Saving over an existing name needs confirmation (`confirm_overwrite`), unless the caller says it is overwriting
//   on purpose. Duplicate picks "‹name› copy", "‹name› copy 2", …, truncating the base to fit 40 characters.
// Every function returns a Result and never throws.
import { MAP_NAME_MAX_LENGTH } from '../../engine/contract/constants.js';
import { countFood, parseMapFile, serializeMapFile } from '../../engine/index.js';
import { quoted } from './format.js';

export const MAP_KEY_PREFIX = 'mazemind-arena/v1/map/';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const codeUnitOrder = (a, b) => (a < b ? -1 : (a > b ? 1 : 0));

const fail = (code, message, details) => ({ ok: false, error: details === undefined ? { code, message } : { code, message, details } });

/** @param {string} name a valid, trimmed map name */
export function mapKey(name) {
  return MAP_KEY_PREFIX + name;
}

/**
 * Checks and trims a map name (1–40 characters after trimming).
 * @returns {{ ok: true, name: string } | { ok: false, error: { code: 'invalid_name', message: string } }}
 */
export function checkMapName(value) {
  if (typeof value !== 'string') return fail('invalid_name', `A map name must be 1–${MAP_NAME_MAX_LENGTH} characters.`);
  const name = value.trim();
  if (name.length < 1 || name.length > MAP_NAME_MAX_LENGTH) {
    return fail('invalid_name', `A map name must be 1–${MAP_NAME_MAX_LENGTH} characters.`);
  }
  return { ok: true, name };
}

/** The first `max` code units of `text`, never splitting a surrogate pair. */
function truncate(text, max) {
  if (text.length <= max) return text;
  let cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return cut;
}

/** A name for a copy: "‹name› copy", then "‹name› copy 2", … The base is truncated so the result fits 40. */
export function copyName(name, taken) {
  for (let n = 1; ; n += 1) {
    const suffix = n === 1 ? ' copy' : ` copy ${n}`;
    const base = truncate(name, MAP_NAME_MAX_LENGTH - suffix.length).trimEnd();
    const candidate = `${base}${suffix}`;
    if (!taken(candidate)) return candidate;
  }
}

/** A safe download file name for a map: path and reserved characters replaced, ".json" added. */
export function exportFileName(name) {
  let base = '';
  if (typeof name === 'string') {
    for (const char of name) base += char.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(char) ? '-' : char;
    base = base.trim();
  }
  return `${base === '' ? 'map' : base}.json`;
}

/**
 * The working map's name and badge (AC-41): "Loaded" until an edit makes it "Modified".
 * @param {import('../../engine/contract/types.js').SessionView['workingMap']} workingMap
 */
export function workingMapBadge(workingMap) {
  return Object.freeze({
    name: workingMap.name ?? 'Untitled map',
    named: workingMap.name !== null,
    badge: workingMap.dirty ? 'Modified' : 'Loaded',
  });
}

/** Parses a stored value as untrusted data. Returns the map (named after its key) or null. */
function parseStored(text, name) {
  if (typeof text !== 'string') return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value) || !hasOwn(value, 'map')) return null;
  let mapText;
  try {
    mapText = JSON.stringify(value.map);
  } catch {
    return null;
  }
  if (typeof mapText !== 'string') return null;
  const parsed = parseMapFile(mapText);
  if (!parsed.ok) return null;
  const savedAt = hasOwn(value, 'savedAt') && typeof value.savedAt === 'string' ? value.savedAt : null;
  return { map: { ...parsed.map, name }, savedAt };
}

/**
 * @typedef {object} LibraryEntry
 * @property {string} id            "bundled:<id>" or "saved:<name>"
 * @property {'bundled' | 'saved'} source
 * @property {string} name
 * @property {string} label         the name, or "Unreadable map"
 * @property {boolean} readable
 * @property {import('../../engine/contract/types.js').MapData | null} map
 * @property {string | null} bundledId
 * @property {string | null} savedAt
 * @property {number | null} width
 * @property {number | null} height
 * @property {number | null} food
 * @property {boolean} canLoad
 * @property {boolean} canDuplicate
 * @property {boolean} canDelete
 * @property {boolean} canOverwrite
 */

/**
 * @param {object} options
 * @param {{ available: boolean, keys(): string[], get(key: string): string | null,
 *           set(key: string, value: string): { ok: boolean, error?: object }, remove(key: string): { ok: boolean, error?: object } }} options.storage
 * @param {Array<{ id: string, map: import('../../engine/contract/types.js').MapData }>} [options.bundled]
 *   the bundled maps (maps/*.json), in the order to list them
 * @param {() => string} [options.wallTimeIso]   the `savedAt` clock
 */
export function createLibrary({ storage, bundled = [], wallTimeIso = () => new Date().toISOString() }) {
  const bundledEntries = bundled.map(({ id, map }) => {
    const name = typeof map.name === 'string' && map.name.trim() !== '' ? map.name.trim() : id;
    return Object.freeze({
      id: `bundled:${id}`,
      source: 'bundled',
      name,
      label: name,
      readable: true,
      map: Object.freeze({ ...map, name }),
      bundledId: id,
      savedAt: null,
      width: map.width,
      height: map.height,
      food: countFood(map),
      canLoad: true,
      canDuplicate: true,
      canDelete: false,
      canOverwrite: false,
    });
  });
  const reserved = new Set(bundledEntries.map((e) => e.name));
  const available = storage !== null && storage !== undefined && storage.available === true;

  function savedNames() {
    if (!available) return [];
    let keys;
    try {
      keys = storage.keys();
    } catch {
      return [];
    }
    return keys.filter((k) => typeof k === 'string' && k.startsWith(MAP_KEY_PREFIX)).map((k) => k.slice(MAP_KEY_PREFIX.length));
  }

  function exists(name) {
    if (!available) return false;
    return storage.get(mapKey(name)) !== null;
  }

  function savedEntry(name) {
    const valid = checkMapName(name);
    const stored = valid.ok && valid.name === name ? parseStored(storage.get(mapKey(name)), name) : null;
    return Object.freeze({
      id: `saved:${name}`,
      source: 'saved',
      name,
      label: stored === null ? 'Unreadable map' : name,
      readable: stored !== null,
      map: stored === null ? null : Object.freeze(stored.map),
      bundledId: null,
      savedAt: stored === null ? null : stored.savedAt,
      width: stored === null ? null : stored.map.width,
      height: stored === null ? null : stored.map.height,
      food: stored === null ? null : countFood(stored.map),
      canLoad: stored !== null,
      canDuplicate: stored !== null,
      canDelete: true,
      canOverwrite: true,
    });
  }

  function find(id) {
    if (typeof id !== 'string') return null;
    if (id.startsWith('bundled:')) return bundledEntries.find((e) => e.id === id) ?? null;
    if (id.startsWith('saved:') && available) {
      const name = id.slice('saved:'.length);
      return storage.get(mapKey(name)) === null ? null : savedEntry(name);
    }
    return null;
  }

  const unavailable = () => fail('storage_failed', 'Map library unavailable — use Export.');

  const library = {
    /** False when the storage probe failed: Map Preview shows "Map library unavailable — use Export". */
    available,

    /** @returns {LibraryEntry[]} bundled maps first, then saved maps in code-unit order */
    list() {
      const saved = savedNames().sort(codeUnitOrder).map(savedEntry);
      return [...bundledEntries, ...saved];
    },

    /** @param {string} id @returns {LibraryEntry | null} */
    get(id) {
      return find(id);
    },

    /** True when the name is a bundled map's (reserved). */
    isReserved(name) {
      const checked = checkMapName(name);
      return checked.ok && reserved.has(checked.name);
    },

    /**
     * Checks a name for Save as before saving, so the view can ask for confirmation first.
     * @returns {{ ok: true, name: string, exists: boolean } | { ok: false, error: { code: string, message: string } }}
     */
    checkSaveName(value) {
      const checked = checkMapName(value);
      if (!checked.ok) return checked;
      if (reserved.has(checked.name)) return fail('name_reserved', `${quoted(checked.name)} is a bundled map name; choose another name.`);
      return { ok: true, name: checked.name, exists: exists(checked.name) };
    },

    /**
     * Saves a map under a name (one `set`). An existing name needs `overwrite: true`; otherwise the result is
     * `confirm_overwrite` and nothing is written. A failed write is `storage_failed` and the old value is intact.
     * @param {string} value the name
     * @param {import('../../engine/contract/types.js').MapData} map  the map to save (the authored map after Start)
     * @param {{ overwrite?: boolean }} [options]
     * @returns {{ ok: true, name: string, id: string } | { ok: false, error: { code: string, message: string } }}
     */
    save(value, map, { overwrite = false } = {}) {
      const checked = library.checkSaveName(value);
      if (!checked.ok) return checked;
      if (!available) return unavailable();
      if (checked.exists && overwrite !== true) {
        return fail('confirm_overwrite', `A map named ${quoted(checked.name)} already exists. Replace it?`, { name: checked.name });
      }
      let mapFile;
      try {
        mapFile = JSON.parse(serializeMapFile({ ...map, name: checked.name }));
      } catch {
        return fail('invalid_map', 'This map could not be saved.');
      }
      const result = storage.set(mapKey(checked.name), JSON.stringify({ savedAt: wallTimeIso(), map: mapFile }));
      if (!result.ok) return fail('storage_failed', `Saving ${quoted(checked.name)} failed; any earlier version is unchanged. Use Export instead.`);
      return { ok: true, name: checked.name, id: `saved:${checked.name}` };
    },

    /**
     * The map and the `loadMap` meta for an entry.
     * @returns {{ ok: true, map: import('../../engine/contract/types.js').MapData,
     *             meta: { name: string, origin: 'bundled' | 'library', bundledId?: string } }
     *   | { ok: false, error: { code: string, message: string } }}
     */
    load(id) {
      const entry = find(id);
      if (entry === null) return fail('not_found', 'That map is no longer in the library.');
      if (!entry.readable) return fail('unreadable', `${quoted(entry.name)} cannot be read.`);
      const meta = entry.source === 'bundled'
        ? { name: entry.name, origin: 'bundled', bundledId: entry.bundledId }
        : { name: entry.name, origin: 'library' };
      return { ok: true, map: entry.map, meta };
    },

    /**
     * Saves a copy as "‹name› copy" (or the next free number) with one `set`. Bundled maps can be duplicated.
     * @returns {{ ok: true, name: string, id: string, from: string } | { ok: false, error: { code: string, message: string } }}
     */
    duplicate(id) {
      const entry = find(id);
      if (entry === null) return fail('not_found', 'That map is no longer in the library.');
      if (!entry.readable) return fail('unreadable', `${quoted(entry.name)} cannot be read, so it cannot be duplicated.`);
      if (!available) return unavailable();
      const name = copyName(entry.name, (candidate) => reserved.has(candidate) || exists(candidate));
      const saved = library.save(name, entry.map, { overwrite: false });
      return saved.ok ? { ...saved, from: entry.name } : saved;
    },

    /**
     * Deletes a saved map (one `remove`). The view confirms first (controls confirmationFor('deleteMap')).
     * Bundled maps are read-only.
     */
    remove(id) {
      const entry = find(id);
      if (entry === null) return fail('not_found', 'That map is no longer in the library.');
      if (entry.source === 'bundled') return fail('read_only', 'Bundled maps cannot be deleted.');
      if (!available) return unavailable();
      const result = storage.remove(mapKey(entry.name));
      if (!result.ok) return fail('storage_failed', `Deleting ${quoted(entry.name)} failed.`);
      return { ok: true, name: entry.name };
    },
  };
  return Object.freeze(library);
}
