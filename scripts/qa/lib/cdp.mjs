// Minimal Chrome DevTools Protocol client for the browser QA suite: Node's built-in WebSocket and fetch only (no Playwright/Puppeteer).
// One flat browser-level connection; the page and its Workers are attached as flattened sessions, so console output,
// exceptions, Log entries (including CSP violations) and network requests are collected from Workers too.
import { writeFileSync } from 'node:fs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect(port, label) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  let id = 0;
  const pending = new Map();
  const handlers = [];
  const events = []; // {t, kind, session, text, ...}
  const sessions = new Map(); // sessionId -> {type, url}
  const t0 = Date.now();
  const rec = (kind, sessionId, text, extra = {}) => {
    const s = sessions.get(sessionId);
    events.push({ t: Date.now() - t0, kind, where: s ? s.type : 'browser', text: String(text).slice(0, 600), ...extra });
  };
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    const sid = m.sessionId;
    switch (m.method) {
      case 'Runtime.consoleAPICalled':
        rec(`console.${m.params.type}`, sid, m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
        break;
      case 'Runtime.exceptionThrown': {
        const d = m.params.exceptionDetails;
        rec('exception', sid, `${d.exception?.description ?? d.text} @${d.url ?? ''}:${d.lineNumber ?? ''}`);
        break;
      }
      case 'Log.entryAdded':
        rec(`log.${m.params.entry.source}.${m.params.entry.level}`, sid, `${m.params.entry.text} ${m.params.entry.url ?? ''}`);
        break;
      case 'Network.requestWillBeSent':
        rec('request', sid, m.params.request.url, { method: m.params.request.method, requestId: m.params.requestId });
        break;
      case 'Network.loadingFailed':
        rec('request.failed', sid, `${m.params.errorText} blocked=${m.params.blockedReason ?? ''} cors=${m.params.corsErrorStatus?.corsError ?? ''}`, { requestId: m.params.requestId });
        break;
      case 'Network.responseReceived':
        rec('response', sid, `${m.params.response.status} ${m.params.response.url}`, { requestId: m.params.requestId });
        break;
      case 'Target.attachedToTarget': {
        const { sessionId, targetInfo } = m.params;
        sessions.set(sessionId, { type: targetInfo.type, url: targetInfo.url });
        // Enable the same domains on the new target (page or worker), then let it run.
        (async () => {
          await sendRaw('Runtime.enable', {}, sessionId);
          await sendRaw('Log.enable', {}, sessionId);
          await sendRaw('Network.enable', {}, sessionId);
          if (targetInfo.type === 'page') {
            await sendRaw('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId);
          }
          await sendRaw('Runtime.runIfWaitingForDebugger', {}, sessionId);
        })();
        break;
      }
      default:
        break;
    }
    for (const h of handlers) h(m);
  });
  function sendRaw(method, params = {}, sessionId) {
    return new Promise((resolve) => {
      id += 1;
      pending.set(id, resolve);
      const msg = { id, method, params };
      if (sessionId) msg.sessionId = sessionId;
      ws.send(JSON.stringify(msg));
    });
  }
  return { ws, sendRaw, events, sessions, handlers, label, port, close: () => ws.close() };
}

/** Opens a fresh page target and returns a page driver bound to its session. */
export async function openPage(conn, { width = 1280, height = 720 } = {}) {
  const { result } = await conn.sendRaw('Target.createTarget', { url: 'about:blank' });
  const targetId = result.targetId;
  const att = await conn.sendRaw('Target.attachToTarget', { targetId, flatten: true });
  const sessionId = att.result.sessionId;
  conn.sessions.set(sessionId, { type: 'page', url: 'about:blank' });
  const send = async (method, params = {}) => {
    const r = await conn.sendRaw(method, params, sessionId);
    if (r.error) throw new Error(`${method}: ${JSON.stringify(r.error)}`);
    return r.result;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('DOM.enable');
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  // Headless browsers give animation frames only to the active tab; the app paints through requestAnimationFrame.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.bringToFront');
  const p = new Page(conn, send, sessionId, targetId);
  await p.viewport(width, height);
  return p;
}

export class Page {
  constructor(conn, send, sessionId, targetId) {
    Object.assign(this, { conn, send, sessionId, targetId });
    this.w = 1280; this.h = 720;
  }
  async viewport(width, height) {
    this.w = width; this.h = height;
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  }
  async front() {
    await this.send('Page.bringToFront');
  }
  async goto(url, wait = 2500) {
    await this.send('Page.bringToFront');
    await this.send('Page.navigate', { url });
    await sleep(wait);
  }
  /** Evaluates an expression in the page and returns its value. Throws on an exception. */
  async ev(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`eval: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n${expression.slice(0, 200)}`);
    return r.result.value;
  }
  async waitFor(expression, timeout = 5000, step = 50) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await this.ev(expression)) return true;
      await sleep(step);
    }
    return false;
  }
  /** Center of the first visible element matching a selector, optionally filtered by exact or partial text. */
  async center(selector, text = null, { exact = false, index = 0 } = {}) {
    return this.ev(`(() => {
      const t = ${JSON.stringify(text)}; const exact = ${exact};
      const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => {
        const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return false;
        if (t === null) return true;
        const s = (e.textContent || e.getAttribute('aria-label') || e.title || '').trim();
        return exact ? s === t : s.includes(t);
      });
      const e = els[${index}]; if (!e) return null;
      e.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, text: (e.textContent || '').trim().slice(0, 60),
               disabled: e.getAttribute('aria-disabled') === 'true' || e.disabled === true };
    })()`);
  }
  async mouse(type, x, y, extra = {}) {
    await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse', ...extra });
  }
  async clickAt(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, pointerType: 'mouse' });
    await this.mouse('mousePressed', x, y);
    await this.mouse('mouseReleased', x, y);
  }
  /** Clicks the element the way a user would (real mouse events at its centre). Returns its centre or null. */
  async click(selector, text = null, opts = {}) {
    const c = await this.center(selector, text, opts);
    if (!c) throw new Error(`click: no visible ${selector} ${text ?? ''}`);
    await this.clickAt(c.x, c.y);
    await sleep(opts.after ?? 120);
    return c;
  }
  async drag(points, stepDelay = 8) {
    const [first, ...rest] = points;
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: first.x, y: first.y, pointerType: 'mouse' });
    await this.mouse('mousePressed', first.x, first.y);
    for (const p of rest) {
      await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'left', buttons: 1, pointerType: 'mouse' });
      await sleep(stepDelay);
    }
    const last = points.at(-1);
    await this.mouse('mouseReleased', last.x, last.y);
  }
  /** A key press: key/code/keyCode plus modifiers (1 Alt, 2 Ctrl, 4 Meta, 8 Shift). */
  async key(key, { code, keyCode, modifiers = 0, text, commands } = {}) {
    const k = KEYS[key] ?? {};
    const base = { key, code: code ?? k.code ?? key, windowsVirtualKeyCode: keyCode ?? k.keyCode ?? 0, nativeVirtualKeyCode: keyCode ?? k.keyCode ?? 0, modifiers };
    const t = text ?? (key.length === 1 && !(modifiers & 6) ? key : undefined);
    await this.send('Input.dispatchKeyEvent', { type: t ? 'keyDown' : 'rawKeyDown', ...base, ...(t ? { text: t, unmodifiedText: t } : {}), ...(commands ? { commands } : {}) });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    await sleep(60);
  }
  /** Select-all in the focused field (Cmd/Ctrl+A with the editing command, which headless needs explicitly). */
  async selectAll() {
    await this.key('a', { modifiers: process.platform === 'darwin' ? 4 : 2, commands: ['selectAll'] });
  }
  async type(str) {
    for (const ch of str) await this.send('Input.insertText', { text: ch });
  }
  async screenshot(file) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(file, Buffer.from(data, "base64"));
    return file;
  }
  async clipShot(file, clip) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: clip.scale ?? 1 } });
    writeFileSync(file, Buffer.from(data, "base64"));
    return file;
  }
  async setFiles(selector, files, index = 0) {
    const { root } = await this.send('DOM.getDocument', { depth: -1 });
    const { nodeIds } = await this.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
    if (!nodeIds[index]) throw new Error(`setFiles: no ${selector}[${index}]`);
    await this.send('DOM.setFileInputFiles', { nodeId: nodeIds[index], files });
  }
  async close() {
    await this.conn.sendRaw('Target.closeTarget', { targetId: this.targetId });
  }
  /** Brings this tab back to the front (after another tab was opened and closed). */
  async activate() {
    await this.conn.sendRaw('Target.activateTarget', { targetId: this.targetId });
    await this.send('Page.bringToFront');
  }
}

const KEYS = {
  Escape: { code: 'Escape', keyCode: 27 }, Enter: { code: 'Enter', keyCode: 13 }, Tab: { code: 'Tab', keyCode: 9 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 }, ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 }, ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  ' ': { code: 'Space', keyCode: 32 }, p: { code: 'KeyP', keyCode: 80 }, P: { code: 'KeyP', keyCode: 80 },
  z: { code: 'KeyZ', keyCode: 90 }, w: { code: 'KeyW', keyCode: 87 }, a: { code: 'KeyA', keyCode: 65 },
  s: { code: 'KeyS', keyCode: 83 }, d: { code: 'KeyD', keyCode: 68 },
};

