// StoragePort over localStorage (data-model §6; AC-41, AC-47). The library rules live in ui/model/library.js; this
// adapter only moves strings and turns every storage failure into a result.
//
// Availability is probed once: setItem then removeItem of `mazemind-arena/v1/probe`. Private modes, disabled
// storage, a SecurityError on access, or a full quota all make the port unavailable, and Map Preview then shows
// "Map library unavailable — use Export". A `set` is one setItem: it either succeeds or throws and leaves the old
// value in place, so a failed save never corrupts a map (AC-41).

export const PROBE_KEY = 'mazemind-arena/v1/probe';

function failure(error, fallback) {
  const name = error !== null && typeof error === 'object' && typeof error.name === 'string' ? error.name : 'Error';
  return { ok: false, error: { code: 'storage_failed', message: fallback, details: { name } } };
}

/** The page's localStorage, or null when even reading the property throws (blocked storage). */
function defaultStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function probe(storage) {
  if (storage === null || storage === undefined) return false;
  try {
    storage.setItem(PROBE_KEY, '1');
    storage.removeItem(PROBE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {Storage | null} [storage]   a Storage-like object (getItem, setItem, removeItem, key, length);
 *   defaults to window.localStorage. Tests inject an in-memory one.
 * @returns {{ available: boolean, keys(): string[], get(key: string): string | null,
 *   set(key: string, value: string): { ok: true } | { ok: false, error: { code: 'storage_failed', message: string } },
 *   remove(key: string): { ok: true } | { ok: false, error: { code: 'storage_failed', message: string } } }}
 */
export function createLocalStoragePort(storage = defaultStorage()) {
  const available = probe(storage);
  const unavailable = { ok: false, error: { code: 'storage_failed', message: 'Map library unavailable — use Export.' } };

  return Object.freeze({
    available,
    keys() {
      if (!available) return [];
      try {
        const out = [];
        for (let i = 0; i < storage.length; i += 1) {
          const key = storage.key(i);
          if (typeof key === 'string') out.push(key);
        }
        return out;
      } catch {
        return [];
      }
    },
    get(key) {
      if (!available) return null;
      try {
        const value = storage.getItem(key);
        return typeof value === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      if (!available) return unavailable;
      try {
        storage.setItem(key, value);
        return { ok: true };
      } catch (error) {
        return failure(error, 'The browser refused to save (storage full or blocked). Use Export instead.');
      }
    },
    remove(key) {
      if (!available) return unavailable;
      try {
        storage.removeItem(key);
        return { ok: true };
      } catch (error) {
        return failure(error, 'The browser refused to delete the map.');
      }
    },
  });
}
