// The Players panel (AC-17, AC-23, AC-30, AC-31, AC-72): one comparison table, a Runner column and a Virus column.
//
// - Source picker per role: Random (default), a built-in example for that role, or a local .js file through the
//   "Load .js file…" button (the picker is reset after every read, so the same file can be picked again). Only in
//   Ready and Ended; otherwise the controls are aria-disabled with the reason.
// - A help line under the pickers for first-time visitors: what a .js file is for, download buttons for starter
//   runner.js and virus.js files (commented, random moves: a starting point to edit and load back; available in
//   every state), and a link to the Algorithm API docs.
// - Status with a dot and a text label (never colour alone), the file name, size and load time, the error or
//   fallback message, and the non-blocking role-name warning.
// - Metrics to 1 decimal place, refreshed about 4 times a second; a Random agent's moves are "random moves"
//   (decision R-5); the fallback breakdown by reason expands in place; GM manual moves are their own row.
// Built once; afterwards only text and attributes change, so focus is never lost.
import { FALLBACK_REASONS, ROLES } from '../../../engine/contract/constants.js';
import { downloadText } from '../../../browser/files/download.js';
import { readFromInput, readStudentFile } from '../../../browser/files/read-file.js';
import { createMetricThrottle, FALLBACK_REASON_LABELS, metricsOf, playersTable, starterDownloads } from '../../model/players.js';
import { el, isUnavailable, panelFrame, setAttr, setClass, setHidden, setText, statusRegion, uid } from '../dom.js';
import { icon } from '../icons.js';

const ROLE_NAMES = Object.freeze({ runner: 'Runner', virus: 'Virus' });
const TONES = ['neutral', 'busy', 'good', 'warn', 'bad', 'info'];

/** Metric rows: [key in the column model, row label]. */
const METRIC_ROWS = Object.freeze([
  ['decisions', 'Decisions'],
  ['avgMs', 'Avg decision'],
  ['maxMs', 'Max decision'],
]);
const COUNT_ROWS = Object.freeze([
  ['invalidMoves', 'Invalid moves'],
  ['timeouts', 'Timeouts'],
  ['terminations', 'Terminations'],
  ['manualMoves', 'GM manual moves'],
  ['captures', 'Captures'],
]);

function selectValue(selection) {
  if (selection.kind === 'example') return `example:${selection.exampleId}`;
  return selection.kind === 'file' ? 'file' : 'random';
}

/**
 * @param {HTMLElement} container
 * @param {ReturnType<import('../app-context.js').createAppContext>} ctx
 */
export function mountPlayers(container, ctx) {
  const { body } = panelFrame(container, { title: 'Players' });
  const status = statusRegion();
  const table = el('table', { class: 'players-table' });
  const head = el('thead', {}, [el('tr', {}, [
    el('th', { class: 'players-corner', attrs: { scope: 'col' } }, [el('span', { class: 'visually-hidden', text: 'Metric' })]),
    ...ROLES.map((role) => el('th', { class: `players-role role-${role}`, attrs: { scope: 'col' } }, [icon(role), el('span', { text: ROLE_NAMES[role] })])),
  ])]);
  const main = el('tbody');
  const breakdownBody = el('tbody', { class: 'players-breakdown', id: uid('breakdown'), hidden: true });
  const tail = el('tbody');
  table.append(head, main, breakdownBody, tail);
  const pickerBlock = el('div', { class: 'pickers', attrs: { role: 'group', 'aria-label': 'Choose the algorithms' } });
  const help = pickersHelp();
  // The status line sits right under the pickers that cause its messages, above the long table (QA M-02); the help
  // line follows it.
  body.append(pickerBlock, status.el, help, table);

  /** "Each role is played by a JavaScript file…": the starter downloads and the docs link, for first-time visitors. */
  function pickersHelp() {
    const downloads = starterDownloads(ctx.starters).map((starter) => {
      const button = el('button', {
        class: 'btn btn-small btn-download',
        attrs: { type: 'button', 'aria-label': starter.ariaLabel, title: starter.ariaLabel },
      }, [icon('download'), el('span', { text: starter.label })]);
      button.addEventListener('click', () => {
        const result = downloadText(starter.file, starter.text, { type: 'text/javascript' });
        status.show(result.ok ? starter.done : result.error.message);
        ctx.markDirty();
      });
      return button;
    });
    const docs = el('a', {
      class: 'help-link',
      attrs: { href: `${ctx.repositoryUrl}/blob/main/docs/algorithm-api.md`, target: '_blank', rel: 'noopener noreferrer' },
      on: {
        click: (event) => {
          if (ctx.dialogs.docs === null) return;
          event.preventDefault();
          ctx.dialogs.docs();
        },
      },
      text: 'Algorithm API docs',
    });
    const parts = [el('span', { text: 'Each role is played by a JavaScript file. ' })];
    if (downloads.length > 0) {
      parts.push(el('span', { text: 'Download a starter that moves at random: ' }), ...downloads,
        el('span', { text: '. Edit it, then use “Load .js…” to play your version. ' }));
    }
    parts.push(el('span', { text: 'How to write one: ' }), docs, el('span', { text: '.' }));
    return el('p', { class: 'pickers-help' }, parts);
  }

  /** A row with a header cell and one cell per role; returns { row, header, cells }. */
  function row(parent, label, className = '') {
    const header = el('th', { attrs: { scope: 'row' }, text: label });
    const cells = {};
    for (const role of ROLES) cells[role] = el('td', { class: `cell-${role}` });
    const tr = el('tr', { class: className }, [header, ...ROLES.map((r) => cells[r])]);
    parent.append(tr);
    return { row: tr, header, cells };
  }

  // --- algorithm picker -------------------------------------------------------------------------------------------
  const pickers = {};
  const algorithmRow = row(main, 'Algorithm', 'players-algorithm');
  for (const role of ROLES) {
    const select = el('select', { class: 'picker-select', attrs: { id: uid('picker') } });
    select.append(el('option', { text: 'Random (default)', attrs: { value: 'random' } }));
    for (const example of ctx.examples.filter((e) => e.role === role)) {
      select.append(el('option', { text: example.name, attrs: { value: `example:${example.id}` } }));
    }
    const fileOption = el('option', { text: 'File: use “Load .js file…”', attrs: { value: 'file', disabled: true } });
    select.append(fileOption);
    const input = el('input', { class: 'visually-hidden', attrs: { type: 'file', accept: '.js,text/javascript', tabindex: -1, 'aria-hidden': 'true' } });
    const reason = el('span', { id: uid('reason'), hidden: true });
    const load = el('button', {
      class: 'btn btn-small',
      attrs: { type: 'button', 'aria-describedby': reason.id, 'aria-label': `Load .js file for the ${ROLE_NAMES[role]}` },
    }, [icon('load'), el('span', { text: 'Load .js…' })]);
    select.setAttribute('aria-describedby', reason.id);
    const label = el('label', { class: 'picker-label', attrs: { for: select.id } }, [icon(role), el('span', { text: ROLE_NAMES[role] })]);
    pickerBlock.append(el('div', { class: `picker-row role-${role}` }, [label, select, load, input, reason]));
    pickers[role] = { select, fileOption, input, load, reason };

    select.addEventListener('change', () => {
      const control = ctx.controls().loadAlgorithm[role];
      const current = ctx.session.getView().agents[role].selection;
      if (!control.enabled) {
        select.value = selectValue(current);
        status.show(`${ROLE_NAMES[role]}: ${control.reason}.`);
        return;
      }
      const value = select.value;
      let result;
      if (value === 'random') result = ctx.session.selectAgent(role, { kind: 'random' });
      else if (value.startsWith('example:')) {
        const example = ctx.examples.find((e) => `example:${e.id}` === value);
        if (example === undefined || example.sha256 === null) {
          select.value = selectValue(current);
          status.show(`${ROLE_NAMES[role]}: this example could not be prepared in this browser.`);
          return;
        }
        result = ctx.session.selectAgent(role, { kind: 'example', id: example.id, name: example.name, text: example.text, sha256: example.sha256 });
      } else return;
      status.show(result.ok ? '' : `${ROLE_NAMES[role]}: ${result.error.message}`);
      ctx.markDirty();
    });
    load.addEventListener('click', () => {
      if (isUnavailable(load)) return;
      input.click();
    });
    input.addEventListener('change', async () => {
      const read = await readFromInput(input, readStudentFile);
      if (!read.ok) {
        if (read.error.code !== 'no_file') status.show(`${ROLE_NAMES[role]}: ${read.error.message}`);
        return;
      }
      const control = ctx.controls().loadAlgorithm[role];
      if (!control.enabled) {
        status.show(`${ROLE_NAMES[role]}: ${control.reason}.`);
        return;
      }
      const result = ctx.session.selectAgent(role, read.selection);
      status.show(result.ok ? `${ROLE_NAMES[role]}: checking ${read.selection.name}…` : `${ROLE_NAMES[role]}: ${result.error.message}`);
      ctx.markDirty();
    });
  }

  // --- status, details and messages -------------------------------------------------------------------------------
  const statusRow = row(main, 'Status');
  const statusParts = {};
  for (const role of ROLES) {
    const dot = el('span', { class: 'status-dot', attrs: { 'aria-hidden': 'true' } });
    const label = el('span', { class: 'status-text' });
    statusRow.cells[role].append(dot, label);
    statusParts[role] = { dot, label };
  }
  const detailsRow = row(main, 'Source');
  const messageRow = row(main, 'Messages', 'players-messages');
  const messageParts = {};
  for (const role of ROLES) {
    const message = el('p', { class: 'player-message' });
    const warning = el('p', { class: 'player-warning', hidden: true }, [icon('warning'), el('span')]);
    const diagnostics = el('p', { class: 'player-diagnostics', hidden: true });
    messageRow.cells[role].append(message, warning, diagnostics);
    messageParts[role] = { message, warning, warningText: warning.lastChild, diagnostics };
  }

  // --- metrics --------------------------------------------------------------------------------------------------
  const metricRows = METRIC_ROWS.map(([key, label]) => ({ key, ...row(main, label) }));
  const fallbackRow = row(main, '');
  const toggle = el('button', {
    class: 'disclosure',
    attrs: { type: 'button', 'aria-expanded': 'false', 'aria-controls': breakdownBody.id },
  }, [icon('chevron', { className: 'icon disclosure-icon' }), el('span', { class: 'disclosure-label', text: 'Fallbacks' })]);
  fallbackRow.header.append(toggle);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    setAttr(toggle, 'aria-expanded', String(open));
    setHidden(breakdownBody, !open);
    ctx.markDirty();
  });
  // One pre-built row per reason; rows with nothing to show are hidden, never removed.
  const reasonRows = FALLBACK_REASONS.map((reason) => ({ reason, ...row(breakdownBody, FALLBACK_REASON_LABELS[reason], 'breakdown-row') }));
  const countRows = COUNT_ROWS.map(([key, label]) => ({ key, ...row(tail, label) }));

  const throttle = createMetricThrottle();
  let metrics = null;

  return {
    /** @param {{ view: import('../../../engine/contract/types.js').SessionView, controls: object, now: number }} frame */
    update({ view, controls, now }) {
      metrics = metricsOf(view, metrics);
      const shown = throttle.select(metrics, now);
      const columns = playersTable(view, shown);

      for (const role of ROLES) {
        const col = columns[role];
        const agent = view.agents[role];
        const picker = pickers[role];
        const control = controls.loadAlgorithm[role];
        const value = selectValue(agent.selection);
        setText(algorithmRow.cells[role], col.name);
        setText(picker.fileOption, agent.selection.kind === 'file' ? `File: ${agent.selection.name}` : 'File: use “Load .js file…”');
        if (picker.select.value !== value) picker.select.value = value;
        setAttr(picker.select, 'aria-disabled', control.enabled ? null : 'true');
        setAttr(picker.load, 'aria-disabled', control.enabled ? null : 'true');
        setText(picker.reason, control.enabled ? '' : control.reason);

        const parts = statusParts[role];
        setText(parts.label, col.statusLabel);
        for (const tone of TONES) setClass(parts.dot, `tone-${tone}`, tone === col.statusTone);
        setClass(statusRow.cells[role], 'is-loading', col.status === 'loading');

        const details = [col.source];
        if (col.size !== null) details.push(col.size);
        if (col.loadTime !== null) details.push(`loaded in ${col.loadTime}`);
        setText(detailsRow.cells[role], details.join(' · '));

        const m = messageParts[role];
        setText(m.message, col.message ?? '');
        setHidden(m.message, col.message === null);
        setText(m.warningText, col.warning ?? '');
        setHidden(m.warning, col.warning === null);
        const gaps = col.diagnostics.length > 0 ? `Sandbox diagnostics: ${col.diagnostics.join('; ')}` : '';
        setText(m.diagnostics, gaps);
        setHidden(m.diagnostics, gaps === '');

        for (const r of metricRows) setText(r.cells[role], col[r.key]);
        for (const r of countRows) setText(r.cells[role], col[r.key] ?? '—');
      }
      setHidden(messageRow.row, ROLES.every((role) => columns[role].message === null && columns[role].warning === null && columns[role].diagnostics.length === 0));

      // R-5: a Random agent's `none` ticks are its moves, labelled "random moves", never "fallbacks".
      const labels = ROLES.map((role) => columns[role].fallbacks.label);
      const header = labels.every((l) => l === 'Random moves') ? 'Random moves' : 'Fallbacks';
      setText(toggle.lastChild, header);
      for (const role of ROLES) {
        const f = columns[role].fallbacks;
        setText(fallbackRow.cells[role], f.label !== header ? `${f.totalText} random moves` : f.totalText);
      }
      for (const r of reasonRows) {
        let any = false;
        for (const role of ROLES) {
          const item = columns[role].fallbacks.breakdown.find((b) => b.reason === r.reason);
          setText(r.cells[role], item === undefined ? '0' : item.countText);
          any = any || item !== undefined;
        }
        setHidden(r.row, !any);
      }
      return throttle.stale;
    },
  };
}
