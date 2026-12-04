// App-level helpers for MazeMind Arena on top of cdp.mjs. Reading the DOM is observation; every action goes through
// real mouse or keyboard events (Page.clickAt / key / drag) or DOM.setFileInputFiles (the file picker).
import { sleep } from './cdp.mjs';

const FIND_BTN = `(label, scope) => {
  const root = scope ? document.querySelector(scope) : document;
  const all = [...root.querySelectorAll('button')].filter((b) => {
    const r = b.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return false;
    const l = b.querySelector('.btn-label');
    const t = (l ? l.textContent : b.textContent).trim();
    return t === label || b.getAttribute('aria-label') === label;
  });
  return all;
}`;

export class App {
  /** Clicks a field, clears it like a user (select all, delete) and types `value`. */
  async fill(selector, value) {
    const c = await this.p.ev(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await this.p.clickAt(c.x, c.y);
    await this.p.selectAll();
    await this.p.key('Backspace', { code: 'Backspace', keyCode: 8, commands: ['deleteBackward'] });
    if (value !== '') await this.p.type(String(value));
    return this.p.ev(`document.querySelector(${JSON.stringify(selector)}).value`);
  }

  constructor(p) { this.p = p; }

  async btnInfo(label, scope = null, index = 0) {
    return this.p.ev(`(() => { const b = (${FIND_BTN})(${JSON.stringify(label)}, ${JSON.stringify(scope)})[${index}];
      if (!b) return null; const r = b.getBoundingClientRect();
      const reasonEl = b.getAttribute('aria-describedby') ? document.getElementById(b.getAttribute('aria-describedby')) : null;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, disabled: b.getAttribute('aria-disabled') === 'true',
        pressed: b.getAttribute('aria-pressed'), busy: b.getAttribute('aria-busy'), reason: reasonEl ? reasonEl.textContent.trim() : null,
        label: (b.querySelector('.btn-label')?.textContent ?? b.textContent).trim() }; })()`);
  }

  /** Clicks the visible button whose label is exactly `label` (real mouse events). */
  async btn(label, scope = null, { index = 0, after = 150 } = {}) {
    // Scroll to the centre (sticky panel titles cover the top edge of a scrolled column) and confirm the hit target.
    const info = await this.p.ev(`(() => { const b = (${FIND_BTN})(${JSON.stringify(label)}, ${JSON.stringify(scope)})[${index}];
      if (!b) return null; b.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = b.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2; const hit = document.elementFromPoint(x, y);
      return { x, y, disabled: b.getAttribute('aria-disabled') === 'true', hitOk: !!hit && (hit === b || b.contains(hit)),
        hit: hit ? hit.tagName + '.' + hit.className : null }; })()`);
    if (info && !info.hitOk) throw new Error(`button "${label}" is covered by ${info.hit}`);
    if (!info) throw new Error(`no visible button "${label}" in ${scope ?? 'page'}`);
    await this.p.clickAt(info.x, info.y);
    await sleep(after);
    return info;
  }

  /** Clicks the primary (confirming) button of the open <dialog>; returns its label. */
  async confirm() {
    const c = await this.p.ev(`(() => { const b = document.querySelector("dialog[open] .btn-primary"); if (!b) return null; const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: b.textContent.trim() }; })()`);
    if (!c) throw new Error("confirm: no open dialog with a primary button");
    await this.p.clickAt(c.x, c.y);
    await sleep(150);
    return c.label;
  }

  /** Closes the open dialog without applying it: Cancel, else Close, else Esc. */
  async closeDialog() {
    for (const l of ['Cancel', 'Close']) if (await this.btnInfo(l, 'dialog[open]')) { await this.btn(l, 'dialog[open]'); return l; }
    await this.p.key('Escape'); return 'Escape';
  }

  /** Clicks an agent's control by position, whatever its current label: 0 Teleport, 1 Freeze/Unfreeze, 2 Take/Release control. */
  async agentBtn(role, which) {
    const i = { teleport: 0, freeze: 1, manual: 2 }[which];
    const c = await this.p.ev(`(() => { const b = document.querySelectorAll('.agent-row.role-${role} button')[${i}]; b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: b.querySelector('.btn-label').textContent.trim(), disabled: b.getAttribute('aria-disabled') === 'true' }; })()`);
    await this.p.clickAt(c.x, c.y); await sleep(150);
    return c;
  }
  async agentLabel(role, which) {
    const i = { teleport: 0, freeze: 1, manual: 2 }[which];
    return this.p.ev(`(() => { const b = document.querySelectorAll('.agent-row.role-${role} button')[${i}]; return { label: b.querySelector('.btn-label').textContent.trim(), busy: b.getAttribute('aria-busy'), disabled: b.getAttribute('aria-disabled') === 'true', reason: document.getElementById(b.getAttribute('aria-describedby'))?.textContent.trim() }; })()`);
  }
  /** Start from Ready, Restart from Ended. */
  async play() {
    const s = await this.status();
    if (/Ended/.test(s.state)) await this.btn('Restart', '#panel-gm-controls'); else await this.btn('Start', '#panel-gm-controls');
  }

  async openDialog() {
    return this.p.ev(`(() => { const d = document.querySelector('dialog[open]'); if (!d) return null;
      return { cls: d.className, title: d.querySelector('h2,h3,.dialog-title')?.textContent.trim() ?? null, text: d.innerText.slice(0, 300) }; })()`);
  }

  async status() {
    return this.p.ev(`(() => { const v = (c) => document.querySelector('#panel-game-status .status-' + c)?.textContent.trim() ?? null;
      const rate = document.querySelector('#panel-game-status .status-actualRate')?.closest('.status-row');
      const toggle = document.querySelector('#panel-gm-controls .btn-large .btn-label')?.textContent.trim();
      return { state: v('state-text') ?? document.querySelector('#panel-game-status .status-state-text')?.textContent.trim(),
        detail: document.querySelector('#panel-game-status .status-detail')?.textContent.trim(),
        tick: v('tick'), score: v('score'), lives: v('lives'), food: v('food'), speed: v('speed'), seed: v('seed'), power: v('power'),
        rateShown: rate ? !rate.hidden : false, rate: v('actualRate'), toggle }; })()`);
  }

  async tick() {
    const t = (await this.status()).tick;
    return t ? Number(t.split('/')[0].replace(/[^0-9]/g, '')) : null;
  }

  async players() {
    return this.p.ev(`(() => { const out = {}; for (const tr of document.querySelectorAll('#panel-players table tbody tr')) {
      if (tr.hidden) continue; const th = tr.querySelector('th')?.textContent.trim(); const tds = [...tr.querySelectorAll('td')].map(td => td.innerText.trim());
      if (th) out[th] = tds; }
      out._messages = [...document.querySelectorAll('#panel-players .player-message, #panel-players .player-warning')].filter(e => !e.hidden).map(e => e.textContent.trim());
      out._status = [...document.querySelectorAll('#panel-players .status-line')].map(e => e.textContent.trim()).filter(Boolean);
      return out; })()`);
  }

  async statusLines() {
    return this.p.ev(`[...document.querySelectorAll('.status-line')].map(e => ({ panel: e.closest('section')?.id, text: e.textContent.trim(), top: Math.round(e.getBoundingClientRect().top), bottom: Math.round(e.getBoundingClientRect().bottom) })).filter(e => e.text)`);
  }

  /** Every Event Log row, by scrolling the windowed viewport from top to bottom; then back to following. */
  async logAll() {
    const rows = await this.p.ev(`(async () => {
      const vp = document.querySelector('#panel-event-log .log-viewport'); const seen = new Map();
      const grab = () => { for (const li of vp.querySelectorAll('li.log-row:not([hidden])')) {
        const r = { cls: li.className, tick: li.querySelector('.log-tick')?.textContent, time: li.querySelector('.log-time')?.textContent,
          cat: li.querySelector('.log-category')?.textContent, text: li.querySelector('.log-text')?.textContent, detail: li.querySelector('.log-detail')?.textContent,
          id: li.dataset.rowId ?? li.getAttribute('data-id') };
        seen.set((r.id ?? '') + '|' + r.tick + '|' + r.time + '|' + r.cat + '|' + r.text + '|' + r.detail, r); } };
      const frame = () => new Promise((res) => { requestAnimationFrame(() => requestAnimationFrame(res)); setTimeout(res, 120); });
      for (let top = 0; top <= vp.scrollHeight; top += Math.max(20, vp.clientHeight - 20)) { vp.scrollTop = top; await frame(); grab(); }
      vp.scrollTop = vp.scrollHeight; await frame(); grab();
      return [...seen.values()]; })()`);
    const jump = await this.btnInfo('Jump to latest', '#panel-event-log');
    if (jump) await this.btn('Jump to latest', '#panel-event-log');
    return rows;
  }

  async mazeGeom() {
    return this.p.ev(`(() => { const c = document.querySelector('canvas.maze-canvas'); const r = c.getBoundingClientRect();
      const m = (c.getAttribute('aria-label') || '').match(/(\\d+) by (\\d+)/); const cols = m ? +m[1] : 21, rows = m ? +m[2] : 21;
      return { left: r.left, top: r.top, w: r.width, h: r.height, cols, rows, cell: r.width / cols, aria: c.getAttribute('aria-label'), dpr: devicePixelRatio,
               cw: c.width, ch: c.height }; })()`);
  }

  async cellXY(x, y) {
    const g = await this.mazeGeom();
    return { x: g.left + (x + 0.5) * g.cell, y: g.top + (y + 0.5) * g.cell };
  }

  async clickCell(x, y) {
    const c = await this.cellXY(x, y);
    await this.p.clickAt(c.x, c.y);
    await sleep(120);
  }

  async pointerBadge() {
    return this.p.ev(`document.querySelector('.pointer-mode-badge')?.textContent.trim()`);
  }

  async liveTexts() {
    return this.p.ev(`[...document.querySelectorAll('[aria-live=polite],[aria-live=assertive]')].map(e => ({ cls: e.className, text: e.textContent.trim() })).filter(e => e.text)`);
  }

  async speed(value) {
    const c = await this.p.ev(`(() => { const i = document.querySelector('input[type=radio][value="${value}"]'); const l = i.labels?.[0] || i;
      l.scrollIntoView({ block: 'nearest' }); const r = l.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await this.p.clickAt(c.x, c.y);
    await sleep(150);
  }

  /**
   * Selects a <select> option the way a keyboard user would: focus the control, then type the first letter of the
   * option (type-to-select). Arrow keys open the native menu on macOS, which headless browsers cannot drive.
   */
  async pickSelect(selector, value, index = 0) {
    const info = await this.p.ev(`(() => { const s = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; s.scrollIntoView({ block: "nearest" }); s.focus();
      const o = [...s.options].find((x) => x.value === ${JSON.stringify(value)}); return o ? o.textContent.trim() : null; })()`);
    if (!info) throw new Error(`pickSelect: no option ${value}`);
    const ch = info[0].toUpperCase();
    for (let i = 0; i < 4; i++) {
      await this.p.key(ch, { code: "Key" + ch, keyCode: ch.charCodeAt(0) });
      await sleep(1100); // let the type-ahead buffer expire so the next letter starts a new search
      if ((await this.p.ev(`document.querySelectorAll(${JSON.stringify(selector)})[${index}].value`)) === value) break;
    }
    return this.p.ev(`document.querySelectorAll(${JSON.stringify(selector)})[${index}].value`);
  }

  /** Picks a file with the role's "Load .js…" picker (0 = Runner, 1 = Virus). */
  async loadAgent(role, file) {
    const idx = role === 'runner' ? 0 : 1;
    await this.p.setFiles('#panel-players input[type=file]', [file], idx);
    await sleep(300);
  }

  async waitTick(n, timeout = 10000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { const t = await this.tick(); if (t !== null && t >= n) return t; await sleep(50); }
    return this.tick();
  }

  async waitState(state, timeout = 5000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { const s = await this.status(); if (s.state && s.state.startsWith(state)) return true; await sleep(30); }
    return false;
  }

  /** Opens Settings, sets fields (id → value; booleans for checkboxes by clicking), saves. Returns errors shown. */
  async settings(values, { save = true } = {}) {
    const label = (await this.btnInfo('Settings', '#panel-gm-controls')) ? 'Settings' : 'View settings';
    await this.btn(label, '#panel-gm-controls');
    await sleep(200);
    for (const [field, value] of Object.entries(values)) {
      const sel = `#setting-${field}`;
      if (typeof value === 'boolean') {
        const checked = await this.p.ev(`document.querySelector('${sel}').checked`);
        if (checked !== value) {
          const c = await this.p.ev(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
          await this.p.clickAt(c.x, c.y);
        }
      } else {
        const c = await this.p.ev(`(() => { const e = document.querySelector('${sel}'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        await this.p.clickAt(c.x, c.y);
        await this.p.selectAll();
        await this.p.key('Backspace', { code: 'Backspace', keyCode: 8, commands: ['deleteBackward'] });
        if (value !== '') await this.p.type(String(value));
      }
    }
    let errors = [];
    if (save) {
      await this.btn('Save settings', 'dialog[open]');
      await sleep(200);
      errors = await this.p.ev(`[...document.querySelectorAll('dialog[open] .field-error, dialog[open] [id$=-error], dialog[open] .error')].map(e => e.textContent.trim()).filter(Boolean)`);
    }
    return { errors, open: await this.openDialog() };
  }
}

/** Clicks a button that opens a native file chooser, intercepts it, and supplies `file` (or nothing, to cancel). */
export async function chooseFile(app, label, scope, file, { index = 0 } = {}) {
  const p = app.p;
  await p.send('Page.setInterceptFileChooserDialog', { enabled: true });
  let opened = null;
  const h = (m) => { if (m.method === 'Page.fileChooserOpened' && m.sessionId === p.sessionId) opened = m.params; };
  p.conn.handlers.push(h);
  await app.btn(label, scope, { index });
  const end = Date.now() + 3000;
  let confirmed = null;
  while (!opened && Date.now() < end) {
    await sleep(30);
    // Some actions ask first (for example "Discard unsaved changes?" before Import); confirm, then wait for the chooser.
    if (!confirmed && !opened) { const dlg = await app.openDialog(); if (dlg && /dialog-confirm/.test(dlg.cls)) confirmed = await app.confirm(); }
  }
  p.conn.handlers.splice(p.conn.handlers.indexOf(h), 1);
  if (opened && file) await p.send('DOM.setFileInputFiles', { backendNodeId: opened.backendNodeId, files: [file] });
  await p.send('Page.setInterceptFileChooserDialog', { enabled: false });
  return opened;
}
