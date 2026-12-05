// The New map dialog (AC-34): a width and a height from 5 to 31. The new map has a Wall border, a Path interior
// and no spawns or food, so it fails validation until the GM completes it. Sizes are fixed afterwards.
import { MAP_MAX_SIZE, MAP_MIN_SIZE } from '../../../engine/contract/constants.js';
import { el } from '../dom.js';
import { createModal, dialogButton, field } from './dialog.js';

const DEFAULT_SIZE = 21;

function sizeInput(id) {
  return el('input', { attrs: { id, type: 'number', min: MAP_MIN_SIZE, max: MAP_MAX_SIZE, step: 1, inputmode: 'numeric' } });
}

/** Parses one size, or returns null when it is not a whole number in range. */
function readSize(text) {
  const value = text.trim();
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= MAP_MIN_SIZE && n <= MAP_MAX_SIZE ? n : null;
}

export function mountNewMapDialog() {
  const modal = createModal({ className: 'dialog-new-map', title: 'New map' });
  const message = `Must be a whole number from ${MAP_MIN_SIZE} to ${MAP_MAX_SIZE}.`;
  const width = field({ label: 'Width', input: sizeInput('new-map-width'), hint: `${MAP_MIN_SIZE}–${MAP_MAX_SIZE} cells` });
  const height = field({ label: 'Height', input: sizeInput('new-map-height'), hint: `${MAP_MIN_SIZE}–${MAP_MAX_SIZE} cells` });
  modal.body.append(
    el('p', { class: 'dialog-note', text: 'The new map has walls around the edge and nothing else. Place both spawns and some food before you start.' }),
    el('div', { class: 'settings-grid' }, [width.el, height.el]),
  );
  modal.actions.append(dialogButton('Cancel', { onClick: () => modal.close(null) }), dialogButton('Create map', { primary: true }));

  modal.setSubmit(() => {
    const w = readSize(width.input.value);
    const h = readSize(height.input.value);
    width.setError(w === null ? `Width: ${message}` : null);
    height.setError(h === null ? `Height: ${message}` : null);
    if (w === null) width.input.focus();
    else if (h === null) height.input.focus();
    else modal.close({ width: w, height: h });
  });

  /** @returns {Promise<{ width: number, height: number } | null>} */
  return function askNewMapSize() {
    width.input.value = String(DEFAULT_SIZE);
    height.input.value = String(DEFAULT_SIZE);
    width.setError(null);
    height.setError(null);
    return modal.open();
  };
}
