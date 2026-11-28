// The Settings dialog (AC-15, AC-16; Reference D). Opened from GM Controls. Editable in Ready and Ended; read-only
// otherwise (speed is not here: it is in GM Controls and works in every state). An out-of-range value is rejected
// with an inline message naming the allowed range and nothing is applied. Changes take effect at the next Start
// or Restart.
import { el, setAttr, setHidden, setText } from '../dom.js';
import {
  fieldKind, readSettingsForm, settingsErrorMessages, settingsFormModel, SETTINGS_FIELDS, SETTINGS_FIELD_LABELS,
} from '../../model/settings-form.js';
import { createModal, dialogButton, field } from './dialog.js';

/**
 * @param {ReturnType<import('../app-context.js').createAppContext>} ctx
 */
export function mountSettingsDialog(ctx) {
  const modal = createModal({ className: 'dialog-settings', title: 'Game settings' });
  const lockedNote = el('p', { class: 'dialog-note', hidden: true });
  const formError = el('p', { class: 'field-error', attrs: { role: 'alert' }, hidden: true });
  const grid = el('div', { class: 'settings-grid' });
  modal.body.append(lockedNote, grid, formError);

  /** field → { kind, input, unlimited?, setError } */
  const fields = new Map();
  for (const name of SETTINGS_FIELDS) {
    const kind = fieldKind(name);
    if (kind === 'boolean') {
      const input = el('input', { attrs: { type: 'checkbox' } });
      const box = el('div', { class: 'field field-check' }, [input, el('label', { class: 'field-label', text: SETTINGS_FIELD_LABELS[name] })]);
      input.id = `setting-${name}`;
      box.lastChild.setAttribute('for', input.id);
      grid.append(box);
      fields.set(name, { kind, input, setError: () => {} });
      continue;
    }
    const input = el('input', { attrs: { type: 'number', step: 1, inputmode: 'numeric', id: `setting-${name}` } });
    const f = field({ label: SETTINGS_FIELD_LABELS[name], input, hint: '' });
    const entry = { kind, input, setError: f.setError, hint: f.el.querySelector('.field-hint') };
    if (kind === 'integer_or_unlimited') {
      const unlimited = el('input', { attrs: { type: 'checkbox', id: `setting-${name}-unlimited` } });
      unlimited.addEventListener('change', () => {
        input.disabled = unlimited.checked || input.readOnly;
      });
      f.el.append(el('div', { class: 'field-check' }, [unlimited, el('label', { class: 'field-label', text: 'Unlimited', attrs: { for: unlimited.id } })]));
      entry.unlimited = unlimited;
    }
    if (name === 'seed') {
      const random = dialogButton('New random seed', {
        onClick: () => {
          if (input.readOnly) return;
          input.value = String(crypto.getRandomValues(new Uint32Array(1))[0]);
        },
      });
      random.classList.add('btn-small');
      f.el.append(random);
      entry.random = random;
    }
    grid.append(f.el);
    fields.set(name, entry);
  }

  const close = dialogButton('Close', { onClick: () => modal.close(null) });
  const save = dialogButton('Save settings', { primary: true });
  modal.actions.append(close, save);

  function clearErrors() {
    for (const entry of fields.values()) entry.setError(null);
    setHidden(formError, true);
  }

  function showErrors(errors) {
    for (const { field: name, message } of errors) fields.get(name)?.setError(message);
    const first = errors.length > 0 ? fields.get(errors[0].field) : undefined;
    if (first !== undefined) first.input.focus();
  }

  function values() {
    const out = {};
    for (const [name, entry] of fields) {
      if (entry.kind === 'boolean') out[name] = entry.input.checked;
      else out[name] = entry.input.value;
      if (entry.unlimited !== undefined) out.maxTicksUnlimited = entry.unlimited.checked;
    }
    return out;
  }

  modal.setSubmit(() => {
    const view = ctx.session.getView();
    if (!ctx.controls().settings.editable) {
      modal.close(null);
      return;
    }
    clearErrors();
    const read = readSettingsForm(values(), view.settings);
    if (!read.ok) {
      showErrors(read.errors);
      return;
    }
    if (Object.keys(read.patch).length === 0) {
      modal.close(null);
      return;
    }
    const result = ctx.session.updateSettings(read.patch);
    if (result.ok) {
      modal.close(true);
      return;
    }
    const messages = settingsErrorMessages(result.error);
    if (messages.length > 0) showErrors(messages);
    else {
      setText(formError, result.error.message);
      setHidden(formError, false);
    }
  });

  return function openSettings() {
    const view = ctx.session.getView();
    const access = ctx.controls().settings;
    clearErrors();
    for (const model of settingsFormModel(view.settings, access)) {
      const entry = fields.get(model.field);
      if (entry.kind === 'boolean') {
        entry.input.checked = model.value;
        entry.input.disabled = model.readOnly;
        continue;
      }
      entry.input.value = model.value;
      entry.input.readOnly = model.readOnly;
      setAttr(entry.input, 'min', model.min);
      setAttr(entry.input, 'max', model.max);
      if (entry.hint !== null) setText(entry.hint, `Allowed: ${model.range}`);
      if (entry.unlimited !== undefined) {
        entry.unlimited.checked = model.unlimited === true;
        entry.unlimited.disabled = model.readOnly;
        entry.input.disabled = model.unlimited === true;
      }
      if (entry.random !== undefined) setHidden(entry.random, model.readOnly);
    }
    setText(lockedNote, access.editable ? '' : `${access.lockedReason}. Speed can be changed at any time in GM Controls.`);
    setHidden(lockedNote, access.editable);
    setHidden(save, !access.editable);
    close.textContent = access.editable ? 'Cancel' : 'Close';
    modal.open();
  };
}
