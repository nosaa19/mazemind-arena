// The header (AC-45): the product name, and navigation containing only working links: Control Center, Algorithm
// API docs and Repository. The Repository URL comes from package.json `repository` via __APP_REPOSITORY_URL__.
//
// "Algorithm API docs" links to the rendered file in the repository. The in-app docs dialog (FE-15) attaches to
// it through `onDocs`: when a handler is set, the click opens the dialog instead, and the link stays the fallback.
import { el } from '../dom.js';
import { icon } from '../icons.js';

/**
 * @param {HTMLElement} container
 * @param {{ repositoryUrl: string }} options
 */
export function mountHeader(container, { repositoryUrl }) {
  let docsHandler = null;
  const docsHref = `${repositoryUrl}/blob/main/docs/algorithm-api.md`;

  const brand = el('a', { class: 'brand', attrs: { href: '#control-center' } }, [
    icon('logo', { className: 'icon brand-logo' }),
    el('span', { class: 'brand-name', text: 'MazeMind Arena' }),
  ]);
  const docs = el('a', {
    class: 'nav-link',
    attrs: { href: docsHref, target: '_blank', rel: 'noopener noreferrer' },
    on: {
      click: (event) => {
        if (docsHandler === null) return;
        event.preventDefault();
        docsHandler();
      },
    },
  }, [icon('docs'), el('span', { text: 'Algorithm API docs' })]);
  const nav = el('nav', { class: 'app-nav', attrs: { 'aria-label': 'Main' } }, [
    el('ul', { class: 'nav-list' }, [
      el('li', {}, [el('a', { class: 'nav-link', attrs: { href: '#control-center', 'aria-current': 'page' } }, [icon('dashboard'), el('span', { text: 'Control Center' })])]),
      el('li', {}, [docs]),
      el('li', {}, [el('a', { class: 'nav-link', attrs: { href: repositoryUrl, target: '_blank', rel: 'noopener noreferrer' } }, [icon('repo'), el('span', { text: 'Repository' })])]),
    ]),
  ]);
  container.classList.add('app-header');
  container.replaceChildren(el('h1', { class: 'brand-heading' }, [brand]), nav);

  return {
    /** FE-15: open the in-app docs dialog instead of following the link. */
    onDocs(handler) {
      docsHandler = handler;
    },
    update() {},
  };
}
