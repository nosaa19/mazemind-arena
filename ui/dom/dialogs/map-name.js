// The map name dialog: "Save as" (AC-41) and the name an unnamed map is exported under (decision F-4). The name is
// trimmed and must be 1–40 characters; the caller's validate() adds its own rules (a bundled name is reserved).
import { MAP_NAME_MAX_LENGTH } from '../../../engine/contract/constants.js';
import { checkMapName } from '../../model/library.js';
import { el, setText } from '../dom.js';
import { createModal, dialogButton, field } from './dialog.js';

export function mountMapNameDialog() {
  const modal = createModal({ className: 'dialog-map-name', title: 'Save as' });
  const note = el('p', { class: 'dialog-note' });
  const name = field({
    label: 'Map name',
    input: el('input', { attrs: { id: 'map-name-input', type: 'text', autocomplete: 'off', spellcheck: 'false' } }),
    hint: `1–${MAP_NAME_MAX_LENGTH} characters`,
  });
  modal.body.append(note, name.el);
  const confirm = dialogButton('Save', { primary: true });
  modal.actions.append(dialogButton('Cancel', { onClick: () => modal.close(null) }), confirm);

  let validate = () => null;
  modal.setSubmit(() => {
    const checked = checkMapName(name.input.value);
    const message = checked.ok ? validate(checked.name) : checked.error.message;
    name.setError(message);
    if (message !== null) name.input.focus();
    else modal.close(checked.name);
  });

  /**
   * @param {{ title: string, note?: string, initial?: string, confirmLabel?: string,
   *           validate?: (name: string) => string | null }} options
   * @returns {Promise<string | null>} the trimmed name, or null when cancelled
   */
  return function askMapName(options) {
    modal.titleNode.textContent = options.title;
    setText(note, options.note ?? '');
    note.hidden = (options.note ?? '') === '';
    confirm.textContent = options.confirmLabel ?? 'Save';
    validate = options.validate ?? (() => null);
    name.input.value = options.initial ?? '';
    name.setError(null);
    const opened = modal.open();
    name.input.select();
    return opened;
  };
}
