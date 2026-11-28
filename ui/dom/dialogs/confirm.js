// The confirmation dialog (AC-49, AC-70, AC-89): Stop, Restart while Running or Paused, discarding unsaved map
// changes, deleting a library map, replacing a saved map. A <dialog>, never window.confirm, so the game keeps
// ticking while the GM decides. The wording comes from ui/model/controls.js (confirmationFor) or the library.
import { el } from '../dom.js';
import { createModal, dialogButton } from './dialog.js';

export function mountConfirmDialog() {
  const modal = createModal({ className: 'dialog-confirm', title: 'Confirm' });
  const message = el('p', { class: 'dialog-message' });
  modal.body.append(message);
  const cancel = dialogButton('Cancel', { onClick: () => modal.close(false) });
  const confirm = dialogButton('Confirm', { primary: true });
  modal.actions.append(cancel, confirm);
  modal.setSubmit(() => modal.close(true));

  /**
   * @param {{ title: string, message: string, confirmLabel: string, destructive?: boolean }} spec
   * @returns {Promise<boolean>}
   */
  return async function askConfirmation(spec) {
    modal.titleNode.textContent = spec.title;
    message.textContent = spec.message;
    confirm.textContent = spec.confirmLabel;
    confirm.classList.toggle('btn-danger', spec.destructive === true);
    // A destructive choice is never the default: focus starts on Cancel.
    cancel.autofocus = spec.destructive === true;
    confirm.autofocus = spec.destructive !== true;
    const answer = await modal.open();
    return answer === true;
  };
}
