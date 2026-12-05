// FE-6: the localStorage StoragePort, run over injected Storage-like objects (data-model §6; AC-41, AC-47).
import { describe, expect, it, vi } from 'vitest';
import { createLocalStoragePort, PROBE_KEY } from '../../browser/storage/local-storage.js';
import { createLibrary, mapKey } from '../../ui/model/library.js';
import { DEFAULT_MAP } from '../support/configs.js';

/** A Storage-like object over a Map, with optional failures. */
function fakeStorage({ quota = Infinity, setThrows = null, removeThrows = null, keyThrows = false } = {}) {
  const data = new Map();
  return {
    data,
    calls: [],
    get length() {
      return data.size;
    },
    key(i) {
      if (keyThrows) throw new DOMException('denied', 'SecurityError');
      return [...data.keys()][i] ?? null;
    },
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      this.calls.push(['set', key]);
      if (setThrows !== null && setThrows(key)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      if (data.size >= quota && !data.has(key)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      data.set(key, String(value));
    },
    removeItem(key) {
      this.calls.push(['remove', key]);
      if (removeThrows !== null) throw removeThrows;
      data.delete(key);
    },
  };
}

describe('availability probe', () => {
  it('is available when setItem and removeItem of the probe key work, and leaves nothing behind', () => {
    const storage = fakeStorage();
    const port = createLocalStoragePort(storage);
    expect(port.available).toBe(true);
    expect(storage.calls).toEqual([['set', PROBE_KEY], ['remove', PROBE_KEY]]);
    expect(PROBE_KEY).toBe('mazemind-arena/v1/probe');
    expect(storage.data.size).toBe(0);
  });

  it('reports available: false when the probe fails (private mode, full quota, blocked storage)', () => {
    expect(createLocalStoragePort(fakeStorage({ quota: 0 })).available).toBe(false);
    expect(createLocalStoragePort(fakeStorage({ removeThrows: new DOMException('denied', 'SecurityError') })).available).toBe(false);
    expect(createLocalStoragePort(null).available).toBe(false);
  });

  it('reports available: false when even reading window.localStorage throws', () => {
    vi.stubGlobal('window', {
      get localStorage() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
    const port = createLocalStoragePort();
    expect(port.available).toBe(false);
    expect(port.keys()).toEqual([]);
    expect(port.get('x')).toBeNull();
    expect(port.set('x', '1')).toMatchObject({ ok: false, error: { code: 'storage_failed' } });
    expect(port.remove('x')).toMatchObject({ ok: false, error: { code: 'storage_failed' } });
  });

  it('defaults to window.localStorage', () => {
    const storage = fakeStorage();
    vi.stubGlobal('window', { localStorage: storage });
    const port = createLocalStoragePort();
    expect(port.available).toBe(true);
    expect(port.set('k', 'v')).toEqual({ ok: true });
    expect(storage.data.get('k')).toBe('v');
  });
});

describe('operations', () => {
  it('keys, get, set and remove move strings and return results', () => {
    const storage = fakeStorage();
    const port = createLocalStoragePort(storage);
    expect(port.set('a', '1')).toEqual({ ok: true });
    expect(port.set('b', '2')).toEqual({ ok: true });
    expect(port.keys()).toEqual(['a', 'b']);
    expect(port.get('a')).toBe('1');
    expect(port.get('missing')).toBeNull();
    expect(port.remove('a')).toEqual({ ok: true });
    expect(port.keys()).toEqual(['b']);
    expect(Object.isFrozen(port)).toBe(true);
  });

  it('a set that throws returns storage_failed and leaves the old value intact', () => {
    const storage = fakeStorage({ setThrows: (key) => key === 'map' && storage.data.has('map') });
    const port = createLocalStoragePort(storage);
    expect(port.set('map', 'old')).toEqual({ ok: true });
    const result = port.set('map', 'new');
    expect(result).toEqual({
      ok: false,
      error: { code: 'storage_failed', message: 'The browser refused to save (storage full or blocked). Use Export instead.', details: { name: 'QuotaExceededError' } },
    });
    expect(port.get('map')).toBe('old');
  });

  it('a remove or key listing that throws is contained', () => {
    const storage = fakeStorage({ keyThrows: true });
    const port = createLocalStoragePort(storage);
    port.set('a', '1');
    expect(port.keys()).toEqual([]);
    const failingRemove = fakeStorage();
    const port2 = createLocalStoragePort(failingRemove);
    failingRemove.removeItem = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    expect(port2.remove('a')).toMatchObject({ ok: false, error: { code: 'storage_failed', details: { name: 'SecurityError' } } });
  });
});

describe('under the library', () => {
  it('a quota failure on save keeps the earlier saved map and says so', () => {
    const storage = fakeStorage();
    const port = createLocalStoragePort(storage);
    const library = createLibrary({ storage: port, bundled: [{ id: 'default', map: DEFAULT_MAP }], wallTimeIso: () => '2026-11-22T10:00:00.000Z' });
    expect(library.save('Mine', DEFAULT_MAP).ok).toBe(true);
    const before = storage.data.get(mapKey('Mine'));
    storage.setItem = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
    const result = library.save('Mine', { ...DEFAULT_MAP, rows: DEFAULT_MAP.rows.map((r) => r.replace(/\./g, '_')) }, { overwrite: true });
    expect(result.error.code).toBe('storage_failed');
    expect(storage.data.get(mapKey('Mine'))).toBe(before);
    expect(library.list().map((e) => e.name)).toEqual(['Pinwheel', 'Mine']);
  });

  it('an unavailable port makes the library unavailable', () => {
    const library = createLibrary({ storage: createLocalStoragePort(fakeStorage({ quota: 0 })), bundled: [{ id: 'default', map: DEFAULT_MAP }] });
    expect(library.available).toBe(false);
  });
});
