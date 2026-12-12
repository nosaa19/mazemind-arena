// The Game Status panel (AC-12, AC-16, AC-46, AC-72): label–value rows built once and patched as text. The state
// shows "Pausing…" within a frame of the Pause click; the actual tick rate appears only when it is more than 10%
// below the target.
import { gameStatus } from '../../model/status.js';
import { el, panelFrame, setClass, setHidden, setText } from '../dom.js';

const ROWS = Object.freeze([
  ['state', 'State'],
  ['tick', 'Tick'],
  ['score', 'Score'],
  ['lives', 'Runner lives'],
  ['food', 'Food left'],
  ['speed', 'Speed'],
  ['seed', 'Seed'],
  ['power', 'Power pellets'],
  ['viruses', 'Viruses'],
  ['actualRate', 'Actual rate'],
]);

/**
 * @param {HTMLElement} container
 */
export function mountGameStatus(container) {
  const { body } = panelFrame(container, { title: 'Game Status' });
  const list = el('dl', { class: 'status-list' });
  const values = {};
  const rows = {};
  for (const [key, label] of ROWS) {
    const value = el('dd', { class: `status-value status-${key}` });
    const row = el('div', { class: 'status-row' }, [el('dt', { class: 'status-label', text: label }), value]);
    values[key] = value;
    rows[key] = row;
    list.append(row);
  }
  const detail = el('span', { class: 'status-detail' });
  const stateText = el('span', { class: 'status-state-text' });
  values.state.append(stateText, detail);
  const rate = el('span', { class: 'status-rate' });
  values.actualRate.append(rate);
  body.append(list);

  return {
    /** @param {{ view: import('../../../engine/contract/types.js').SessionView }} frame */
    update({ view }) {
      const s = gameStatus(view);
      setText(stateText, s.state);
      setText(detail, s.stateDetail === null ? '' : ` — ${s.stateDetail}`);
      setClass(values.state, 'is-pausing', s.pausing);
      setClass(values.state, `is-${view.lifecycle}`, true);
      for (const lifecycle of ['ready', 'running', 'paused', 'ended']) {
        if (lifecycle !== view.lifecycle) setClass(values.state, `is-${lifecycle}`, false);
      }
      for (const key of ['tick', 'score', 'lives', 'food', 'speed', 'seed', 'power', 'viruses']) setText(values[key], s[key]);
      // AC-72: shown only while the actual rate is more than 10% below the target.
      setHidden(rows.actualRate, s.actualRate === null);
      setText(rate, s.actualRate === null ? '' : `${s.actualRate} (target ${s.targetRate})`);
    },
  };
}
