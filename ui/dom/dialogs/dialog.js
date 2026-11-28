// A modal <dialog> shell shared by the confirmation, settings, new-map and name dialogs (AC-15, AC-49, AC-89).
//
// It never blocks the page: the game keeps ticking underneath (the runtime runs on timers, not on this dialog).
// Esc closes it as a cancel. Its form never submits anywhere: the submit event is always prevented, which also
// keeps the production CSP's `form-action 'none'` quiet. Focus returns to whatever had it when the dialog opened.
import { el, uid } from '../dom.js';

/**
 * @param {{ className?: string, title: string }} options
 */
export function createModal({ className = '', title }) {
  const titleNode = el('h2', { class: 'dialog-title', id: uid('dialog-title'), text: title });
  const body = el('div', { class: 'dialog-body' });
  const actions = el('div', { class: 'dialog-actions' });
  const form = el('form', { class: 'dialog-form', attrs: { novalidate: true } }, [titleNode, body, actions]);
  const dialog = el('dialog', { class: `dialog ${className}`.trim(), attrs: { 'aria-labelledby': titleNode.id } }, [form]);
  document.body.append(dialog);

  /** @type {{ resolve: (value: unknown) => void, value: unknown } | null} */
  let pending = null;
  let returnFocus = null;
  let onSubmit = () => {};

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onSubmit();
  });
  dialog.addEventListener('close', () => {
    if (pending === null) return;
    const { resolve, value } = pending;
    pending = null;
    if (returnFocus !== null && typeof returnFocus.focus === 'function' && returnFocus.isConnected) returnFocus.focus();
    returnFocus = null;
    resolve(value);
  });

  return {
    dialog,
    form,
    titleNode,
    body,
    actions,
    /** What Enter or the submit button does. */
    setSubmit(handler) {
      onSubmit = handler;
    },
    get isOpen() {
      return dialog.open;
    },
    /** Opens the dialog; resolves with the value given to close(), or null on Esc / Cancel. */
    open() {
      if (pending !== null) this.close(null);
      returnFocus = document.activeElement;
      return new Promise((resolve) => {
        pending = { resolve, value: null };
        dialog.showModal();
      });
    },
    close(value = null) {
      if (pending !== null) pending.value = value;
      if (dialog.open) dialog.close();
    },
  };
}

/** A dialog action button. `primary` makes it the submit button. */
export function dialogButton(label, { primary = false, destructive = false, onClick = null } = {}) {
  const classes = ['btn', primary ? 'btn-primary' : '', destructive ? 'btn-danger' : ''].filter(Boolean).join(' ');
  return el('button', {
    class: classes,
    text: label,
    attrs: { type: primary ? 'submit' : 'button' },
    on: onClick === null ? {} : { click: onClick },
  });
}

/** A labelled field with a hint and an inline error message (aria-describedby / aria-invalid). */
export function field({ label, input, hint = null }) {
  const id = input.id || uid('field');
  input.id = id;
  const hintNode = hint === null ? null : el('span', { class: 'field-hint', id: uid('hint'), text: hint });
  const error = el('p', { class: 'field-error', id: uid('error'), hidden: true });
  input.setAttribute('aria-describedby', [hintNode?.id, error.id].filter(Boolean).join(' '));
  const wrapper = el('div', { class: 'field' }, [el('label', { class: 'field-label', text: label, attrs: { for: id } }), input, hintNode, error]);
  return {
    el: wrapper,
    input,
    setError(message) {
      error.textContent = message ?? '';
      error.hidden = message === null || message === undefined || message === '';
      if (error.hidden) input.removeAttribute('aria-invalid');
      else input.setAttribute('aria-invalid', 'true');
    },
  };
}
