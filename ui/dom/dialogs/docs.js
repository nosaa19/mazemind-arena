// The in-app docs dialog (AC-45, AC-58; FE-15). "Algorithm API docs" in the header opens it. It shows
// docs/algorithm-api.md and docs/map-format.md as preformatted text, bundled at build time with `?raw`, so it works
// offline and on a branch before merge, needs no Markdown renderer, and requests nothing (decision F-6: the
// rendered file in the repository is linked as well).
import apiDoc from '../../../docs/algorithm-api.md?raw';
import mapDoc from '../../../docs/map-format.md?raw';
import { el, setAttr, setHidden, uid } from '../dom.js';
import { createModal, dialogButton } from './dialog.js';

const DOCS = Object.freeze([
  { id: 'api', label: 'Algorithm API', file: 'docs/algorithm-api.md', text: apiDoc },
  { id: 'map', label: 'Map format', file: 'docs/map-format.md', text: mapDoc },
]);

/**
 * @param {{ repositoryUrl: string }} options
 * @returns {(which?: 'api' | 'map') => void}
 */
export function mountDocsDialog({ repositoryUrl }) {
  const modal = createModal({ className: 'dialog-docs', title: 'Documentation' });
  const tabList = el('div', { class: 'tabs', attrs: { role: 'tablist', 'aria-label': 'Documents' } });
  const parts = DOCS.map((doc) => {
    const tabId = uid('doc-tab');
    const panelId = uid('doc-panel');
    const tab = el('button', {
      class: 'tab',
      text: doc.label,
      attrs: { type: 'button', role: 'tab', id: tabId, 'aria-controls': panelId, 'aria-selected': 'false', tabindex: -1 },
    });
    const pre = el('pre', { class: 'doc-text', text: doc.text, attrs: { tabindex: 0 } });
    const link = el('a', {
      class: 'doc-link',
      text: `Open ${doc.file} in the repository`,
      attrs: { href: `${repositoryUrl}/blob/main/${doc.file}`, target: '_blank', rel: 'noopener noreferrer' },
    });
    const panel = el('div', { class: 'doc-panel', id: panelId, attrs: { role: 'tabpanel', 'aria-labelledby': tabId }, hidden: true }, [link, pre]);
    tabList.append(tab);
    return { ...doc, tab, panel, pre };
  });
  modal.body.append(tabList, ...parts.map((p) => p.panel));
  modal.actions.append(dialogButton('Close', { primary: true }));
  modal.setSubmit(() => modal.close(null));

  function select(id, focus = false) {
    for (const p of parts) {
      const on = p.id === id;
      setAttr(p.tab, 'aria-selected', String(on));
      setAttr(p.tab, 'tabindex', on ? '0' : '-1');
      setHidden(p.panel, !on);
      if (on && focus) p.tab.focus();
    }
  }

  for (const [i, p] of parts.entries()) {
    p.tab.addEventListener('click', () => select(p.id));
    // The ARIA tabs pattern: arrow keys move between tabs.
    p.tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const next = parts[(i + (event.key === 'ArrowRight' ? 1 : parts.length - 1)) % parts.length];
      select(next.id, true);
    });
  }

  return function openDocs(which = 'api') {
    select(which);
    const shown = parts.find((p) => p.id === which) ?? parts[0];
    shown.tab.autofocus = true;
    for (const p of parts) if (p !== shown) p.tab.autofocus = false;
    modal.open();
    shown.pre.scrollTop = 0;
  };
}
