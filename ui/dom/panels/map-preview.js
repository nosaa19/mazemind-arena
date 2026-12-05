// Map Preview (AC-41, AC-47): the map library (bundled maps first, then saved maps), a thumbnail of the selected
// library map with its name, size and food count, and Load, Duplicate and Delete. It previews the library
// selection, never the live game. When browser storage is unavailable it says "Map library unavailable — use
// Export", and the bundled maps can still be loaded.
//
// The list is a native listbox (<select size>), so it keeps focus while its options are reconciled after a save,
// duplicate or delete; options are reused by id, never rebuilt wholesale.
import { localTimeText } from '../../model/event-store.js';
import { controlButton, el, panelFrame, reasonLine, setAttr, setHidden, setText, statusRegion } from '../dom.js';
import { icon } from '../icons.js';

const THUMB_CSS_PX = 132;
const COLORS = Object.freeze({
  '#': '#46506a', '_': '#14171e', '.': '#14171e', 'o': '#14171e', food: '#e9d98b', power: '#ffcc33', runner: '#4fd1c5', virus: '#f06292',
});

function entryLabel(entry) {
  if (!entry.readable) return `Unreadable map — ${entry.name}`;
  return entry.source === 'bundled' ? `${entry.name} (bundled)` : entry.name;
}

/** Draws a map thumbnail: tiles, food dots and both spawns, on whole device pixels. */
function drawThumbnail(canvas, map) {
  const dpr = Math.max(1, Math.round((globalThis.devicePixelRatio ?? 1) * 4) / 4);
  const context = canvas.getContext('2d');
  if (context === null) return;
  if (map === null) {
    canvas.width = 1;
    canvas.height = 1;
    context.clearRect(0, 0, 1, 1);
    return;
  }
  const cell = Math.max(1, Math.floor((THUMB_CSS_PX * dpr) / Math.max(map.width, map.height)));
  canvas.width = cell * map.width;
  canvas.height = cell * map.height;
  for (let y = 0; y < map.height; y += 1) {
    const row = map.rows[y];
    for (let x = 0; x < map.width; x += 1) {
      const ch = row[x];
      context.fillStyle = COLORS[ch] ?? COLORS._;
      context.fillRect(x * cell, y * cell, cell, cell);
      if (ch === '.' || ch === 'o') {
        const r = Math.max(1, Math.floor(cell * (ch === 'o' ? 0.3 : 0.15)));
        context.fillStyle = ch === 'o' ? COLORS.power : COLORS.food;
        context.fillRect(x * cell + Math.floor(cell / 2) - r, y * cell + Math.floor(cell / 2) - r, r * 2, r * 2);
      }
    }
  }
  for (const role of ['runner', 'virus']) {
    const spawn = map.spawns[role];
    if (spawn === null) continue;
    context.strokeStyle = COLORS[role];
    context.lineWidth = Math.max(1, Math.floor(cell / 4));
    const inset = context.lineWidth / 2;
    context.strokeRect(spawn.x * cell + inset, spawn.y * cell + inset, cell - context.lineWidth, cell - context.lineWidth);
  }
}

/**
 * @param {HTMLElement} container
 * @param {ReturnType<import('../app-context.js').createAppContext>} ctx
 */
export function mountMapPreview(container, ctx) {
  const { body } = panelFrame(container, { title: 'Map Preview' });
  const { session, library } = ctx;
  const status = statusRegion();

  const unavailable = el('p', { class: 'notice notice-warn', hidden: library.available }, [icon('warning'), el('span', { text: 'Map library unavailable — use Export' })]);
  const listLabel = el('label', { class: 'group-title', text: 'Map library', attrs: { for: 'map-library-list' } });
  const list = el('select', { class: 'library-list', attrs: { id: 'map-library-list', size: 6 } });
  const canvas = el('canvas', { class: 'thumbnail', attrs: { width: 1, height: 1, 'aria-hidden': 'true' } });
  const details = {
    name: el('dd'), size: el('dd'), food: el('dd'), saved: el('dd'),
  };
  const detailList = el('dl', { class: 'thumb-details' }, [
    el('dt', { text: 'Name' }), details.name,
    el('dt', { text: 'Size' }), details.size,
    el('dt', { text: 'Food' }), details.food,
    el('dt', { text: 'Saved' }), details.saved,
  ]);
  const preview = el('div', { class: 'thumb-row' }, [canvas, detailList]);

  /** id → <option>, reused across refreshes. */
  const options = new Map();
  let entries = [];
  let listedVersion = -1;
  let drawnKey = null;

  function selected() {
    return entries.find((e) => e.id === ctx.ui.selectedEntryId) ?? null;
  }

  async function load() {
    const entry = selected();
    const control = ctx.controls().loadMap;
    if (entry === null || !entry.canLoad || !control.enabled) return;
    if (control.confirm !== null && !(await ctx.dialogs.confirm(control.confirm))) return;
    const loaded = library.load(entry.id);
    if (!loaded.ok) {
      status.show(loaded.error.message);
      return;
    }
    const result = session.loadMap(loaded.map, loaded.meta);
    status.show(result.ok ? `Loaded “${entry.name}”.` : `Load: ${result.error.message}`);
    ctx.markDirty();
  }

  function duplicate() {
    const entry = selected();
    if (entry === null) return;
    const result = library.duplicate(entry.id);
    if (!result.ok) {
      status.show(result.error.message);
      return;
    }
    session.logUiEvent('map_duplicated', { name: result.name, from: result.from });
    ctx.ui.libraryChanged();
    ctx.ui.selectEntry(result.id);
    status.show(`Saved a copy as “${result.name}”.`);
  }

  async function remove() {
    const entry = selected();
    if (entry === null || !entry.canDelete) return;
    const spec = { title: 'Delete this map?', message: `“${entry.name}” is removed from the map library. This cannot be undone.`, confirmLabel: 'Delete', destructive: true };
    if (!(await ctx.dialogs.confirm(spec))) return;
    const index = entries.findIndex((e) => e.id === entry.id);
    const result = library.remove(entry.id);
    if (!result.ok) {
      status.show(result.error.message);
      return;
    }
    session.logUiEvent('map_deleted', { name: result.name });
    ctx.ui.libraryChanged();
    const next = entries[index + 1] ?? entries[index - 1] ?? null;
    ctx.ui.selectEntry(next === null ? null : next.id);
    status.show(`Deleted “${result.name}”.`);
  }

  const loadButton = controlButton({ label: 'Load', icon: icon('load'), className: 'btn btn-small', onClick: load });
  const duplicateButton = controlButton({ label: 'Duplicate', icon: icon('duplicate'), className: 'btn btn-small', onClick: duplicate });
  const deleteButton = controlButton({ label: 'Delete', icon: icon('trash'), className: 'btn btn-small btn-danger', onClick: remove });
  const reasons = reasonLine();
  for (const b of [loadButton, duplicateButton, deleteButton]) reasons.track(b);

  list.addEventListener('change', () => ctx.ui.selectEntry(list.value === '' ? null : list.value));
  list.addEventListener('dblclick', () => load());
  list.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      load();
    }
  });
  // Another tab saved or deleted a map: re-read the library (there is no other syncing, by design).
  globalThis.addEventListener('storage', () => ctx.ui.libraryChanged());

  body.append(
    unavailable,
    listLabel,
    list,
    preview,
    el('div', { class: 'button-row button-row-3' }, [loadButton.el, duplicateButton.el, deleteButton.el]),
    status.el,
    reasons.el,
  );

  function refreshList(view) {
    entries = library.list();
    listedVersion = ctx.ui.libraryVersion;
    const keep = new Set(entries.map((e) => e.id));
    for (const [id, option] of options) {
      if (!keep.has(id)) {
        option.remove();
        options.delete(id);
      }
    }
    entries.forEach((entry, index) => {
      let option = options.get(entry.id);
      if (option === undefined) {
        option = el('option', { attrs: { value: entry.id } });
        options.set(entry.id, option);
      }
      setText(option, entryLabel(entry));
      if (list.options[index] !== option) list.insertBefore(option, list.options[index] ?? null);
    });
    if (ctx.ui.selectedEntryId === null || !keep.has(ctx.ui.selectedEntryId)) {
      const wm = view.workingMap;
      const preferred = wm.origin === 'bundled' ? `bundled:${wm.bundledId}` : (wm.origin === 'library' ? `saved:${wm.name}` : null);
      const fallback = keep.has(preferred) ? preferred : (entries[0]?.id ?? null);
      ctx.ui.selectEntry(fallback);
    }
  }

  return {
    /** @param {{ view: import('../../../engine/contract/types.js').SessionView, controls: ReturnType<import('../../model/controls.js').controlStates> }} frame */
    update({ view, controls }) {
      if (listedVersion !== ctx.ui.libraryVersion) refreshList(view);
      const entry = selected();
      if (list.value !== (entry?.id ?? '')) list.value = entry?.id ?? '';

      const key = entry === null ? null : `${entry.id}|${entry.savedAt}|${listedVersion}`;
      if (key !== drawnKey) {
        drawnKey = key;
        drawThumbnail(canvas, entry === null || !entry.readable ? null : entry.map);
      }
      setText(details.name, entry === null ? '—' : entry.label);
      setText(details.size, entry === null || entry.width === null ? '—' : `${entry.width}×${entry.height}`);
      setText(details.food, entry === null || entry.food === null ? '—' : String(entry.food));
      let saved = '—';
      if (entry !== null) saved = entry.source === 'bundled' ? 'Bundled (read-only)' : (entry.savedAt === null ? '—' : localTimeText(entry.savedAt));
      setText(details.saved, saved);
      setAttr(canvas, 'data-empty', entry === null || !entry.readable ? 'true' : null);

      let loadReason = null;
      if (entry === null) loadReason = 'Choose a map in the list';
      else if (!entry.readable) loadReason = 'This map cannot be read';
      else if (!controls.loadMap.enabled) loadReason = controls.loadMap.reason;
      loadButton.update({ enabled: loadReason === null, reason: loadReason });

      let duplicateReason = null;
      if (entry === null) duplicateReason = 'Choose a map in the list';
      else if (!library.available) duplicateReason = 'Map library unavailable — use Export';
      else if (!entry.canDuplicate) duplicateReason = 'This map cannot be read';
      duplicateButton.update({ enabled: duplicateReason === null, reason: duplicateReason });

      let deleteReason = null;
      if (entry === null) deleteReason = 'Choose a map in the list';
      else if (entry.source === 'bundled') deleteReason = 'Bundled maps are read-only';
      else if (!library.available) deleteReason = 'Map library unavailable — use Export';
      deleteButton.update({ enabled: deleteReason === null, reason: deleteReason });
      reasons.refresh();
      setHidden(unavailable, library.available);
    },
  };
}
