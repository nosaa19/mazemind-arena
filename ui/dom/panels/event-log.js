// The Event Log panel (AC-53, AC-54, AC-69, AC-71). Full width, about 150 px high, collapsible.
// - Rows come from the FE-4 store (ui/model/event-store.js): bounded to 100,000 events with a dropped notice, a
//   separator on Restart, grouped repeats ("fallback: timeout ×12"), food collection hidden by default.
// - Fixed-height rows, windowed: only the rows in view exist in the DOM. They are patched once per frame.
// - The log follows the newest event unless the user has scrolled up; then "Jump to latest" appears.
// - Category filters in the title bar. The list is aria-live="off"; a separate hidden announcer reads lifecycle
//   changes, captures, game end and agent status changes, at most once per second.
import {
  announcementsFromEvents, announcementsFromView, createAnnouncer,
} from '../../model/announcer.js';
import { filterOptions, localTimeText, toggleFilter } from '../../model/event-store.js';
import { formatInteger } from '../../model/format.js';
import { el, panelFrame, setAttr, setClass, setCssVar, setHidden, setText, uid } from '../dom.js';
import { icon } from '../icons.js';

/** Must match --log-row in app.css. */
export const LOG_ROW_PX = 18;
const CATEGORY_CLASSES = ['gm', 'game', 'runner', 'virus', 'system'];

/**
 * @param {HTMLElement} container
 * @param {ReturnType<import('../app-context.js').createAppContext>} ctx
 */
export function mountEventLog(container, ctx) {
  const store = ctx.eventStore;
  const app = container.closest('.app');

  const count = el('span', { class: 'log-count' });
  const filterButtons = filterOptions(store.filters).map((option) => {
    const button = el('button', {
      class: 'btn btn-filter',
      text: option.label,
      attrs: { type: 'button', 'aria-pressed': String(option.on) },
      on: {
        click: () => {
          store.setFilters(toggleFilter(store.filters, option.key));
          ctx.markDirty();
        },
      },
    });
    return { key: option.key, button };
  });
  const filters = el('div', { class: 'log-filters', attrs: { role: 'group', 'aria-label': 'Show categories' } }, filterButtons.map((f) => f.button));
  const bodyId = uid('log-body');
  const collapseLabel = el('span', { text: 'Collapse' });
  const collapse = el('button', {
    class: 'btn btn-title log-collapse',
    attrs: { type: 'button', 'aria-expanded': 'true', 'aria-controls': bodyId },
  }, [icon('chevron', { className: 'icon disclosure-icon' }), collapseLabel]);
  const { body } = panelFrame(container, { title: 'Event Log', extra: [el('div', { class: 'title-extras' }, [count, filters, collapse])] });
  body.id = bodyId;
  body.classList.add('log-body');

  const list = el('ol', { class: 'log-rows', attrs: { 'aria-live': 'off', 'aria-label': 'Events, oldest first' } });
  const spacer = el('div', { class: 'log-spacer' }, [list]);
  const viewport = el('div', { class: 'log-viewport', attrs: { tabindex: 0, role: 'region', 'aria-label': 'Event Log entries' } }, [spacer]);
  const jump = el('button', { class: 'btn btn-small log-jump', attrs: { type: 'button' }, hidden: true }, [el('span', { text: 'Jump to latest' })]);
  const announcer = el('p', { class: 'visually-hidden', attrs: { role: 'status', 'aria-live': 'polite' } });
  body.append(viewport, jump, announcer);

  /** Pooled row nodes; more are created only when the viewport grows. */
  const pool = [];
  function ensurePool(size) {
    while (pool.length < size) {
      const tick = el('span', { class: 'log-tick' });
      const time = el('span', { class: 'log-time' });
      const category = el('span', { class: 'log-category' });
      const text = el('span', { class: 'log-text' });
      const detail = el('span', { class: 'log-detail' });
      const item = el('li', { class: 'log-row', hidden: true }, [tick, time, category, el('span', { class: 'log-message' }, [text, detail])]);
      list.append(item);
      pool.push({ item, tick, time, category, text, detail });
    }
  }

  let follow = true;
  let collapsed = false;
  let renderedKey = null;

  // Following the newest row is derived from the position alone: scrolled to the bottom (by the user or by us)
  // means follow; anywhere above means the user is reading back, and "Jump to latest" appears.
  viewport.addEventListener('scroll', () => {
    const atBottom = viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - LOG_ROW_PX / 2;
    if (atBottom !== follow) follow = atBottom;
    ctx.markDirty();
  });
  jump.addEventListener('click', () => {
    follow = true;
    viewport.focus();
    ctx.markDirty();
  });
  collapse.addEventListener('click', () => {
    collapsed = !collapsed;
    setAttr(collapse, 'aria-expanded', String(!collapsed));
    setText(collapseLabel, collapsed ? 'Expand' : 'Collapse');
    setHidden(body, collapsed);
    if (app !== null) setClass(app, 'log-collapsed', collapsed);
    setClass(container, 'is-collapsed', collapsed);
    ctx.markDirty();
  });

  // --- the hidden announcer (AC-54, AC-71) ------------------------------------------------------------------------
  const speaker = createAnnouncer();
  let previousView = null;
  let spokenToggle = false;
  ctx.onEvents((events) => speaker.offerAll(announcementsFromEvents(events)));

  function renderRows() {
    const total = store.rowCount();
    setCssVar(spacer, '--log-total', `${total * LOG_ROW_PX}px`);
    if (follow) {
      const bottom = Math.max(0, total * LOG_ROW_PX - viewport.clientHeight);
      if (Math.abs(viewport.scrollTop - bottom) >= 1) viewport.scrollTop = bottom;
    }
    const visible = Math.ceil(viewport.clientHeight / LOG_ROW_PX) + 1;
    ensurePool(visible);
    const first = Math.max(0, Math.min(Math.floor(viewport.scrollTop / LOG_ROW_PX), Math.max(0, total - visible)));
    setCssVar(list, '--log-offset', `${first * LOG_ROW_PX}px`);
    for (const [i, slot] of pool.entries()) {
      const row = i < visible ? store.rowAt(first + i) : null;
      setHidden(slot.item, row === null);
      if (row === null) continue;
      setText(slot.tick, row.tickText);
      setText(slot.time, row.at === null ? '' : localTimeText(row.at));
      setText(slot.category, row.categoryLabel ?? '');
      setText(slot.text, row.label);
      setText(slot.detail, row.detail === null ? '' : ` — ${row.detail}`);
      setClass(slot.item, 'is-separator', row.kind === 'separator');
      setClass(slot.item, 'is-notice', row.kind === 'notice');
      for (const c of CATEGORY_CLASSES) setClass(slot.item, `cat-${c}`, row.category === c);
      setAttr(slot.item, 'title', row.detail === null ? row.label : `${row.label} — ${row.detail}`);
    }
  }

  return {
    /** @param {{ view: import('../../../engine/contract/types.js').SessionView, now: number }} frame */
    update({ view, now }) {
      speaker.offerAll(announcementsFromView(previousView, view));
      previousView = view;
      const spoken = speaker.take(now);
      if (spoken !== null) {
        spokenToggle = !spokenToggle;
        setText(announcer, spokenToggle ? spoken : `${spoken}\u00a0`);
      }

      setText(count, `${formatInteger(store.size)} event${store.size === 1 ? '' : 's'}`);
      for (const { key, button } of filterButtons) setAttr(button, 'aria-pressed', String(store.filters[key] === true));
      setHidden(jump, follow || collapsed);

      if (!collapsed) {
        const key = `${store.version}|${viewport.scrollTop}|${viewport.clientHeight}|${follow}`;
        if (key !== renderedKey) {
          renderRows();
          renderedKey = `${store.version}|${viewport.scrollTop}|${viewport.clientHeight}|${follow}`;
        }
      }
      return speaker.pending;
    },
  };
}
