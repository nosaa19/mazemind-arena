// Cases: layout (QA-LAYOUT-01), lifecycle controls and dialogs (QA-LIFECYCLE-01), map editing (QA-MAP-01).
import { readFileSync } from 'node:fs';
import { sleep } from '../lib/cdp.mjs';
import { chooseFile } from '../lib/app.mjs';

const PANELS = ['panel-game-status', 'panel-players', 'panel-map-preview', 'panel-maze', 'panel-gm-controls', 'panel-map-tools', 'panel-event-log'];
const rects = (p) => p.ev(`Object.fromEntries(${JSON.stringify(PANELS)}.map((id) => { const r = document.getElementById(id).getBoundingClientRect();
  return [id, { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }]; }))`);
const noPageScroll = (p) => p.ev(`({ ok: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight,
  sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight })`);
const overlaps = (R) => {
  const ids = Object.keys(R); const out = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = R[ids[i]]; const b = R[ids[j]];
    if (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) out.push(`${ids[i]}×${ids[j]}`);
  }
  return out;
};

async function layout(ctx) {
  const { p, app } = await ctx.fresh();
  // 1 no page scroll
  const s = await noPageScroll(p);
  ctx.ok('1', s.ok && s.iw === ctx.cfg.width && s.ih === ctx.cfg.height, `inner ${s.iw}×${s.ih}; scroll ${s.sw}×${s.sh}`);
  await ctx.shot(p, 'layout');
  // 2 panels and header
  const R = await rects(p);
  const head = await p.ev(`({ name: document.querySelector('header')?.innerText.split('\\n')[0], nav: [...document.querySelectorAll('header nav a, header a')].map(a => a.textContent.trim()) })`);
  const leftOrder = R['panel-game-status'].t < R['panel-players'].t && R['panel-players'].t < R['panel-map-preview'].t
    && Math.abs(R['panel-game-status'].l - R['panel-map-preview'].l) < 2;
  const centre = R['panel-maze'].l > R['panel-players'].r - 1 && R['panel-maze'].r < R['panel-gm-controls'].l + 1;
  const right = R['panel-gm-controls'].t < R['panel-map-tools'].t && Math.abs(R['panel-gm-controls'].l - R['panel-map-tools'].l) < 2;
  const log = R['panel-event-log'];
  const logOk = log.w >= ctx.cfg.width - 20 && log.b <= ctx.cfg.height + 1 && log.h >= 120 && log.h <= 180;
  ctx.ok('2', /MazeMind Arena/.test(head.name) && ['Control Center', 'Algorithm API docs', 'Repository'].every((n) => head.nav.includes(n)) && leftOrder && centre && right && logOk,
    `header "${head.name}", nav [${head.nav.join(', ')}]; left column ordered=${leftOrder}; maze centred=${centre}; right GM above tools=${right}; log ${log.w}×${log.h} at y=${log.t}`);
  // 3 docs dialog
  await p.click('header a', 'Algorithm API docs', { exact: true });
  await sleep(300);
  const dlg = await app.openDialog();
  const tabs = await p.ev(`[...document.querySelectorAll('dialog[open] [role=tab], dialog[open] .tab')].map(t => t.textContent.trim())`);
  await p.key('Escape'); await sleep(200);
  ctx.ok('3', !!dlg && tabs.includes('Algorithm API') && tabs.includes('Map format') && !(await app.openDialog()), `dialog "${dlg?.title}", tabs [${tabs.join(', ')}], closed by Esc`);
  // 4 repository link
  const repoUrl = JSON.parse(readFileSync(ctx.repoFile('package.json'), 'utf8')).repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
  const href = await p.ev(`[...document.querySelectorAll('header a')].find(a => a.textContent.trim() === 'Repository')?.href`);
  ctx.ok('4', href === repoUrl, `Repository → package.json repository URL (match=${href === repoUrl}, host ${new URL(href).host})`);
  // 5 collapse
  const maze0 = (await app.mazeGeom()).w;
  await app.btn('Collapse', '#panel-event-log'); await sleep(400);
  const collapsed = (await rects(p))['panel-event-log'].h; const maze1 = (await app.mazeGeom()).w;
  const expandLabel = await p.ev(`document.querySelector('.log-collapse')?.textContent.trim()`);
  await p.click('.log-collapse'); await sleep(400);
  const back = (await rects(p))['panel-event-log'].h;
  ctx.ok('5', collapsed >= 24 && collapsed <= 40 && maze1 >= maze0 && Math.abs(back - log.h) <= 2, `log ${log.h}→${collapsed}→${back} px; maze canvas ${maze0}→${maze1} px; toggle label when collapsed "${expandLabel}"`);
  // 6 internal column scroll with sticky headers (expand the fallback breakdown, start a game so it has rows)
  await app.btn('Start', '#panel-gm-controls'); await sleep(1500);
  await p.click('#panel-players button.disclosure'); await sleep(300);
  const col = await p.ev(`(() => { const pl = document.getElementById('panel-players'); let n = pl.parentElement; while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    const body = [...document.querySelectorAll('#panel-players, #panel-players *')].find(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY));
    const sc = body || n; const title = document.querySelector('#panel-players .panel-title');
    return { scroller: sc ? sc.className || sc.tagName : null, sh: sc?.scrollHeight, ch: sc?.clientHeight, sticky: getComputedStyle(title).position }; })()`);
  const s6 = await noPageScroll(p);
  ctx.ok('6', s6.ok && col.sticky === 'sticky', `players scroller "${col.scroller}" ${col.sh}/${col.ch} px (scrolls internally=${col.sh > col.ch}); panel title position ${col.sticky}; page scroll none=${s6.ok}`);
  await ctx.shot(p, 'layout-breakdown-open');
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm();
  // 8 below the targets: no overlap
  await p.viewport(1024, 600); await sleep(600);
  const R8 = await p.ev(`(() => { const out = {}; const add = (k, e) => { if (!e) return; const r = e.getBoundingClientRect(); out[k] = { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    add('header', document.querySelector('header')); add('left', document.getElementById('panel-game-status').closest('.column'));
    add('maze', document.getElementById('panel-maze')); add('right', document.getElementById('panel-gm-controls').closest('.column'));
    add('log', document.getElementById('panel-event-log')); return out; })()`);
  const ov = overlaps(R8);
  ctx.ok('8', ov.length === 0, `1024×600: overlapping regions (header, left and right columns as clipped, maze, log): ${ov.join(', ') || 'none'}; tops/bottoms ${JSON.stringify(Object.fromEntries(Object.entries(R8).map(([k, v]) => [k, [Math.round(v.t), Math.round(v.b)]])))}`);
  await ctx.shot(p, 'layout-1024x600');
  await p.viewport(ctx.cfg.width, ctx.cfg.height); await sleep(400);
  // 9 theme, system font, no font files
  const th = await p.ev(`(() => { const lum = (c) => { const m = c.match(/\\d+(\\.\\d+)?/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
    const bg = getComputedStyle(document.body).backgroundColor; const prim = getComputedStyle(document.querySelector('.btn-primary')).backgroundColor;
    return { bg, bgLum: lum(bg), primary: prim, font: getComputedStyle(document.body).fontFamily, svgIcons: document.querySelectorAll('svg.icon').length, imgs: document.querySelectorAll('img').length }; })()`);
  const fonts = ctx.conn.events.filter((e) => e.kind === 'request' && /\.(woff2?|ttf|otf)(\?|$)/.test(e.text));
  const yellow = (() => { const [r, g, b] = th.primary.match(/\d+/g).map(Number); return r > 180 && g > 140 && b < 120; })();
  ctx.ok('9', th.bgLum < 0.05 && yellow && /system-ui|-apple-system|BlinkMacSystemFont|Segoe UI/.test(th.font) && fonts.length === 0 && th.svgIcons > 0,
    `background ${th.bg} (luminance ${th.bgLum.toFixed(3)}), primary ${th.primary}, font-family "${th.font.slice(0, 80)}", ${th.svgIcons} inline SVG icons, ${th.imgs} <img>, font requests ${fonts.length}`);
  ctx.na('9a', 'judging the theme as "dark with a yellow accent" by eye: measured values above, verdict for a human (see screenshot)');
  await p.close();
}

async function lifecycle(ctx) {
  const { p, app } = await ctx.fresh();
  const native = [];
  const h = (m) => { if (m.method === 'Page.javascriptDialogOpening') native.push(m.params.type); };
  ctx.conn.handlers.push(h);
  // In-page timing probe: records pointerdown time and every change of the toggle label and state text.
  const arm = () => p.ev(`(() => { window.__qa = { down: null, marks: [] }; addEventListener('pointerdown', () => { window.__qa.down = performance.now(); }, { capture: true, once: true });
    const label = document.querySelector('#panel-gm-controls .btn-large .btn-label'); const state = document.querySelector('#panel-game-status .status-state-text');
    const mo = new MutationObserver(() => window.__qa.marks.push({ t: performance.now(), label: label.textContent, state: state.textContent }));
    mo.observe(label, { childList: true, characterData: true, subtree: true }); mo.observe(state, { childList: true, characterData: true, subtree: true }); window.__qa.mo = mo; return true; })()`);
  const marks = () => p.ev(`(() => { const q = window.__qa; q.mo.disconnect(); return { down: q.down, marks: q.marks.map(m => ({ dt: Math.round(m.t - q.down), label: m.label, state: m.state })) }; })()`);
  // 1 Pause
  await app.btn('Start', '#panel-gm-controls'); await app.waitTick(8);
  await arm(); await app.btn('Pause', '#panel-gm-controls'); await sleep(400);
  const m1 = await marks();
  const paused = m1.marks.find((m) => m.state === 'Paused'); const resume = m1.marks.find((m) => m.label === 'Resume');
  ctx.ok('1', !!paused && paused.dt <= 250 && !!resume, `Paused at +${paused?.dt} ms, toggle "Resume" at +${resume?.dt} ms after pointerdown; "Pausing…" seen=${m1.marks.some((m) => /Pausing/.test(m.label + m.state))} (random agents answer at once, so a pause between ticks is immediate)`);
  // 2 paused: tick frozen
  const t2a = await app.tick(); await sleep(5000); const t2b = await app.tick();
  ctx.ok('2', t2a === t2b, `tick ${t2a} → ${t2b} over 5 s`);
  // 3 Step ×3
  const ticks3 = [await app.tick()];
  for (let i = 0; i < 3; i++) { await app.btn('Step', '#panel-gm-controls'); await sleep(300); ticks3.push(await app.tick()); }
  ctx.ok('3', ticks3.every((t, i) => i === 0 || t === ticks3[i - 1] + 1) && (await app.status()).state === 'Paused', `ticks ${ticks3.join(' → ')}, state ${(await app.status()).state}`);
  // 4 Stop, settings T = 1000, loop-decide, Restart, Pause, Step → "A step is still resolving"
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await app.waitState('Ended');
  const set4 = await app.settings({ decisionTimeoutMs: 1000 });
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture('loop-decide.js')); await sleep(1500);
  const startInfo = await app.btnInfo('Start', '#panel-gm-controls');
  await app.btn('Restart', '#panel-gm-controls'); const restartAt = Date.now(); await sleep(250);
  await arm(); await app.btn('Pause', '#panel-gm-controls'); await sleep(60);
  await app.waitState('Paused', 3000); const m4 = await marks();
  const pz = m4.marks.find((m) => /Pausing/.test(m.label + m.state)); const pd = m4.marks.find((m) => m.state === 'Paused');
  // AC-24: once busy, ticks take the timeout fallback at once. Only a fresh context (after the 10 s hard limit at T = 1,000) makes a Step wait.
  while (Date.now() - restartAt < 11000) await sleep(200);
  await app.btn('Step', '#panel-gm-controls'); await sleep(800); // boots the recovered context (a timeout at once while it boots)
  await app.btn('Step', '#panel-gm-controls');
  let stepInfo = null;
  for (let i = 0; i < 30; i++) { const s4 = await app.btnInfo('Step', '#panel-gm-controls'); if (s4.disabled && /resolving/.test(s4.reason ?? '')) { stepInfo = s4; break; } await sleep(50); }
  const visibleReason = await p.ev(`[...document.querySelectorAll('#panel-gm-controls *')].some((e) => e.children.length === 0 && /A step is still resolving/.test(e.textContent) && e.getBoundingClientRect().height > 0 && !e.closest('.visually-hidden'))`);
  await app.waitState('Paused', 4000); await sleep(1500);
  ctx.ok('4', set4.errors.length === 0 && startInfo.disabled && !!stepInfo,
    `settings saved (errors: ${set4.errors.join('; ') || 'none'}); in Ended Start reason "${startInfo.reason}"; Pause during tick 0: "Pausing…" seen=${!!pz} (+${pz?.dt ?? '?'} ms), Paused at +${pd?.dt ?? '?'} ms; Step after the hard-limit recovery: disabled, reason "${stepInfo?.reason}" (shown as visible text=${visibleReason})`);
  ctx.add('4-note', 'note', 'test-plan wording: with loop-decide a Step waits about a second only after a hard-limit recovery; the AC-24 busy rule makes every other tick a timeout at once. This run waited 11 s past Restart, stepped once to boot the recovered context, then stepped again.');
  // 5 Resume, Stop → dialog
  await app.btn('Resume', '#panel-gm-controls'); await sleep(300);
  await app.btn('Stop', '#panel-gm-controls'); await sleep(200);
  const d5 = await app.openDialog();
  ctx.ok('5', !!d5 && /dialog-confirm/.test(d5.cls), `dialog "${d5?.title}"`);
  await ctx.shot(p, 'stop-dialog');
  // 6 ticks under the dialog
  const t6a = await app.tick(); await sleep(5000); const t6b = await app.tick();
  ctx.ok('6', t6b > t6a && !!(await app.openDialog()), `tick ${t6a} → ${t6b} in 5 s with the dialog open`);
  // 7 Cancel, then Stop + confirm → Ended at once, keeps last tick
  await app.btn('Cancel', 'dialog[open]'); await sleep(200);
  const st7 = (await app.status()).state;
  await app.btn('Stop', '#panel-gm-controls'); await arm(); const tBefore = await app.tick(); await app.confirm(); await sleep(300);
  const m7 = await marks(); const end7 = m7.marks.find((m) => /Ended/.test(m.state)); const s7 = await app.status();
  ctx.ok('7', st7 === 'Running' && /Ended/.test(s7.state) && /stopped|GM/i.test(`${s7.state} ${s7.detail}`) && !!end7 && end7.dt <= 250,
    `after Cancel: ${st7}; after confirm: "${s7.state} ${s7.detail}" at +${end7?.dt} ms; tick ${tBefore} → ${await app.tick()}`);
  // 8 Restart from Ended: no dialog; Restart while Running: dialog
  await app.btn('Restart', '#panel-gm-controls'); await sleep(300);
  const d8a = await app.openDialog(); const s8 = (await app.status()).state;
  await app.btn('Restart', '#panel-gm-controls'); await sleep(200);
  const d8b = await app.openDialog();
  if (d8b) await app.btn('Cancel', 'dialog[open]');
  ctx.ok('8', !d8a && s8 === 'Running' && !!d8b, `from Ended: dialog=${!!d8a}, state ${s8}; while Running: dialog "${d8b?.title}"`);
  // 9 visible reasons + aria-disabled, and no native dialogs
  const stepRun = await app.btnInfo('Step', '#panel-gm-controls');
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(300);
  const startEnded = await app.btnInfo('Start', '#panel-gm-controls');
  await app.pickSelect('#panel-players select.picker-select', 'random', 0);
  const { p: p2, app: app2 } = await ctx.fresh();
  const stopReady = await app2.btnInfo('Stop', '#panel-gm-controls');
  const visible = await p2.ev(`(() => { const b = [...document.querySelectorAll('#panel-gm-controls button')].find(b => b.querySelector('.btn-label')?.textContent.trim() === 'Stop');
    const reason = document.getElementById(b.getAttribute('aria-describedby')).textContent.trim(); const vis = [...document.querySelectorAll('#panel-gm-controls *')].filter((e) => e.children.length === 0 && e.textContent.includes(reason) && !e.closest('.visually-hidden') && e.getBoundingClientRect().height > 0); return { aria: b.getAttribute('aria-disabled'), visible: vis.length > 0, where: vis.map((e) => e.className + ': ' + e.textContent.trim().slice(0, 80)) }; })()`);
  await p2.close();
  await p.activate();
  ctx.ok('9', /The game has ended — use Restart/.test(startEnded.reason ?? '') && /Pause the game first/.test(stepRun.reason ?? '') && /Start a game first/.test(stopReady.reason ?? '')
    && visible.aria === 'true' && visible.visible && native.length === 0,
    `Ended Start "${startEnded.reason}"; Running Step "${stepRun.reason}"; Ready Stop "${stopReady.reason}" (aria-disabled=${visible.aria}, shown as visible text=${visible.visible}: ${JSON.stringify(visible.where)}); native alert/confirm/prompt: ${native.length}`);
  // 10 restore T = 50
  const set10 = await app.settings({ decisionTimeoutMs: 50 });
  ctx.ok('10', set10.errors.length === 0, 'decision timeout back to 50 ms');
  ctx.conn.handlers.splice(ctx.conn.handlers.indexOf(h), 1);
  await p.close();
}

/** Reads cells through the maze's grid cursor and its live region (what a screen-reader user hears). */
async function readCells(p, app, cells) {
  const g = await app.mazeGeom();
  const live = () => p.ev(`[...document.querySelectorAll('#panel-maze [aria-live]')].map((e) => e.textContent).join(' | ')`);
  const where = (t) => (t.match(/Column (\d+), row (\d+)/) || [null, 0, 0]).slice(1).map(Number);
  await p.key('Escape');
  await p.clickAt(g.left + 1, g.top + 1); await sleep(80); // focus the maze in Inspect (clicks change nothing)
  // Move out and back so the cursor announces its current cell, whatever was said before.
  await p.key('ArrowRight'); await p.key('ArrowLeft'); await sleep(60);
  let cur = where(await live());
  if (cur[0] === g.cols - 1) { await p.key('ArrowLeft'); await p.key('ArrowRight'); await sleep(60); cur = where(await live()); }
  const out = {};
  for (const [x, y] of cells) {
    let moved = false;
    while (cur[0] < x) { await p.key('ArrowRight'); cur[0] += 1; moved = true; }
    while (cur[0] > x) { await p.key('ArrowLeft'); cur[0] -= 1; moved = true; }
    while (cur[1] < y) { await p.key('ArrowDown'); cur[1] += 1; moved = true; }
    while (cur[1] > y) { await p.key('ArrowUp'); cur[1] -= 1; moved = true; }
    if (!moved) { const k = x > 0 ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft']; await p.key(k[0]); await p.key(k[1]); }
    await sleep(60);
    const t = await live();
    const m = t.match(/Column (\d+), row (\d+): ([^.|]+)/);
    out[`${x},${y}`] = m && Number(m[1]) === x && Number(m[2]) === y ? m[3].trim() : `? (${t.slice(0, 60)})`;
  }
  return out;
}

async function positions(p, app) {
  await app.btn('Describe positions', '#panel-maze'); await sleep(250);
  const t = await p.ev(`[...document.querySelectorAll('#panel-maze [aria-live], #panel-maze .visually-hidden, body > .visually-hidden, .visually-hidden')].map(e => e.textContent).find(s => /Runner/.test(s)) || ''`);
  const num = (re) => { const m = t.match(re); return m ? [Number(m[1]), Number(m[2])] : null; };
  return { text: t, runner: num(/Runner[^.]*?column (\d+), row (\d+)/i), virus: num(/Virus[^.]*?column (\d+), row (\d+)/i),
    runnerSpawn: num(/Runner spawn at column (\d+), row (\d+)/i), virusSpawn: num(/Virus spawn at column (\d+), row (\d+)/i) };
}

async function newMap(app, w, h) {
  await app.btn('New', '#panel-map-tools'); await sleep(250);
  const d = await app.openDialog();
  if (d && /dialog-confirm/.test(d.cls)) { await app.confirm(); await sleep(250); }
  await app.fill('#new-map-width', w); await app.fill('#new-map-height', h);
  await app.btn('Create map', 'dialog[open]'); await sleep(300);
}

async function mapEditing(ctx) {
  const { p, app } = await ctx.fresh();
  const toolsText = () => p.ev(`document.querySelector('#panel-map-tools .panel-body').innerText`);
  // 1 New 7×7
  await newMap(app, 7, 7);
  const cells1 = await readCells(p, app, [[0, 0], [6, 0], [0, 6], [3, 0], [1, 1], [3, 3], [5, 5]]);
  const errs1 = (await toolsText()).match(/(\d+) errors?/)?.[1];
  const st1 = await app.btnInfo('Start', '#panel-gm-controls');
  ctx.ok('1', (await app.mazeGeom()).aria.includes('7 by 7') && ['0,0', '6,0', '0,6', '3,0'].every((k) => cells1[k] === 'Wall') && ['1,1', '3,3', '5,5'].every((k) => cells1[k] === 'Path')
    && st1.disabled && st1.reason === `Fix ${errs1} map errors`, `cells ${JSON.stringify(cells1)}; validation ${errs1} errors; Start "${st1.reason}"`);
  // 2 bounds
  const bounds = [];
  for (const [w, h] of [[4, 4], [32, 32]]) {
    await app.btn('New', '#panel-map-tools'); await sleep(250);
    if (/dialog-confirm/.test((await app.openDialog())?.cls ?? '')) { await app.confirm(); await sleep(200); }
    await app.fill('#new-map-width', w); await app.fill('#new-map-height', h); await app.btn('Create map', 'dialog[open]'); await sleep(250);
    bounds.push({ w, open: !!(await app.openDialog()), err: await p.ev(`[...document.querySelectorAll('dialog[open] .field-error')].map(e => e.textContent.trim()).join(' ')`) });
    await app.btn('Cancel', 'dialog[open]'); await sleep(150);
  }
  ctx.ok('2', bounds.every((b) => b.open && /5 to 31/.test(b.err)) && (await app.mazeGeom()).aria.includes('7 by 7'), JSON.stringify(bounds));
  // 3 Food tool, pointer label, hover highlight
  await app.btn('Food', '#panel-map-tools');
  const badge = await app.pointerBadge(); const pressed = (await app.btnInfo('Food', '#panel-map-tools')).pressed;
  const c33 = await app.cellXY(3, 3); const g = await app.mazeGeom();
  const clip = { x: c33.x - g.cell / 2, y: c33.y - g.cell / 2, width: g.cell, height: g.cell };
  await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.left - 30, y: g.top - 30 }); await sleep(150);
  const before = (await p.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } })).data;
  await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c33.x, y: c33.y }); await sleep(150);
  const hover = (await p.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } })).data;
  ctx.ok('3', badge === 'Edit — Food · Draw' && pressed === 'true' && before !== hover, `pointer label "${badge}"; Food pressed=${pressed}; hovered cell pixels changed=${before !== hover}`);
  // 4 fast diagonal drag: 4 samples over 5 cells, preview while dragging, one edit row
  const pts = [await app.cellXY(1, 1), await app.cellXY(2.4, 2.4), await app.cellXY(3.8, 3.8), await app.cellXY(5, 5)];
  await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pts[0].x, y: pts[0].y });
  await p.mouse('mousePressed', pts[0].x, pts[0].y);
  for (const q of pts.slice(1)) { await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: q.x, y: q.y, button: 'left', buttons: 1 }); await sleep(10); }
  await sleep(120); await ctx.shot(p, 'drag-preview');
  const rowsBefore = (await app.logAll()).filter((r) => /stroke/i.test(r.text)).length;
  await p.mouse('mouseReleased', pts[3].x, pts[3].y); await sleep(300);
  const strokeRows = (await app.logAll()).filter((r) => /stroke/i.test(r.text));
  const diag = await readCells(p, app, [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]);
  ctx.ok('4', rowsBefore === 0 && strokeRows.length === 1 && Object.values(diag).every((v) => v === 'Food'), `edit rows during drag ${rowsBefore}, after release ${strokeRows.length} ("${strokeRows[0]?.text}"); diagonal ${JSON.stringify(diag)}`);
  // 5 spawns by single click; modes unavailable
  await app.btn('Runner spawn', '#panel-map-tools'); await app.clickCell(1, 5);
  const modes = await Promise.all(['Draw', 'Erase', 'Fill'].map((m) => app.btnInfo(m, '#panel-map-tools')));
  await app.btn('Virus spawn', '#panel-map-tools'); await app.clickCell(5, 1);
  const pos5 = await positions(p, app);
  ctx.ok('5', JSON.stringify(pos5.runnerSpawn) === '[1,5]' && JSON.stringify(pos5.virusSpawn) === '[5,1]' && modes.every((m) => m.disabled && /single click/.test(m.reason ?? '')),
    `spawns ${JSON.stringify(pos5.runnerSpawn)} / ${JSON.stringify(pos5.virusSpawn)}; modes disabled with "${modes[0].reason}"`);
  // 6 Virus spawn onto a Wall → rejected, outline, one message
  await app.clickCell(0, 3); await sleep(200);
  await ctx.shot(p, 'rejection-outline');
  const msg6 = (await app.statusLines()).filter((l) => l.panel === 'panel-map-tools');
  const pos6 = await positions(p, app);
  ctx.ok('6', JSON.stringify(pos6.virusSpawn) === '[5,1]' && msg6.length === 1 && /reject|wall|can't|cannot/i.test(msg6[0].text), `message "${msg6[0]?.text}" (y=${msg6[0]?.top}); Virus spawn still ${JSON.stringify(pos6.virusSpawn)}`);
  ctx.na('6a', 'the red outline is checked by screenshot (rejection-outline); pixel-level judgement left to a human');
  // 7 Wall stroke across the Runner spawn and two other cells
  await app.btn('Wall', '#panel-map-tools'); await app.btn('Draw', '#panel-map-tools');
  await p.drag([await app.cellXY(1, 4), await app.cellXY(1, 5), await app.cellXY(2, 5), await app.cellXY(3, 5)], 15); await sleep(300);
  const c7 = await readCells(p, app, [[1, 4], [1, 5], [2, 5], [3, 5]]);
  const msg7 = (await app.statusLines()).filter((l) => l.panel === 'panel-map-tools');
  ctx.ok('7', c7['1,5'] !== 'Wall' && c7['1,4'] === 'Wall' && c7['2,5'] === 'Wall' && c7['3,5'] === 'Wall' && msg7.length === 1, `cells ${JSON.stringify(c7)}; message "${msg7[0]?.text}"`);
  // 8 Fill a Path region; Erase a Food cell
  const editsBefore = (await app.logAll()).filter((r) => r.cat === 'GM').length;
  await app.btn('Path', '#panel-map-tools'); await app.btn('Fill', '#panel-map-tools'); await app.clickCell(1, 1); await sleep(300);
  const fillCells = await readCells(p, app, [[1, 1], [3, 3], [5, 5]]);
  const editsAfter = (await app.logAll()).filter((r) => r.cat === 'GM').length;
  await app.btn('Food', '#panel-map-tools'); await app.btn('Draw', '#panel-map-tools'); await app.clickCell(4, 2);
  await app.btn('Erase', '#panel-map-tools'); await app.clickCell(4, 2);
  const erased = await readCells(p, app, [[4, 2]]);
  ctx.ok('8', fillCells['1,1'] === 'Path' && editsAfter === editsBefore + 1 && /Path/.test(erased['4,2']), `fill (on the Food region at 1,1) → ${JSON.stringify(fillCells)}, GM rows +${editsAfter - editsBefore}; erased 4,2 → ${erased['4,2']}`);
  // 9 Undo button, then Ctrl/Cmd+Z
  await app.btn('Undo', '#panel-map-tools'); await sleep(200);
  const u1 = await readCells(p, app, [[4, 2]]); const undoInfo = await app.btnInfo('Undo', '#panel-map-tools');
  await app.btn('Wall', '#panel-map-tools'); await app.btn('Draw', '#panel-map-tools'); await app.clickCell(3, 3);
  await p.click('#panel-map-tools .panel-title'); // focus outside text fields
  await p.key('z', { modifiers: process.platform === 'darwin' ? 4 : 2 }); await sleep(250);
  const u2 = await readCells(p, app, [[3, 3]]);
  ctx.ok('9', /Food/.test(u1['4,2']) && undoInfo.disabled && /Nothing to undo/.test(undoInfo.reason ?? '') && u2['3,3'] !== 'Wall',
    `Undo reverted the erase → ${u1['4,2']}; then "${undoInfo.reason}"; Cmd/Ctrl+Z reverted 3,3 → ${u2['3,3']}`);
  // 10 Esc → Inspect; clicks change nothing
  await app.btn('Wall', '#panel-map-tools'); await p.key('Escape'); await sleep(100);
  const b10 = await app.pointerBadge(); await app.clickCell(3, 3); const c10 = await readCells(p, app, [[3, 3]]);
  ctx.ok('10', b10 === 'Inspect' && c10['3,3'] !== 'Wall', `badge "${b10}"; click in Inspect left 3,3 as ${c10['3,3']}`);
  // 11 Load default map; Running at 0.25×: queued stroke pending until the next tick
  await app.btn('Load', '#panel-map-preview'); await sleep(250);
  if (/dialog-confirm/.test((await app.openDialog())?.cls ?? '')) await app.confirm();
  await sleep(300);
  await app.speed('0.25'); await app.btn('Start', '#panel-gm-controls'); await app.waitTick(2);
  const st11 = await app.status();
  await app.btn('Wall', '#panel-map-tools');
  // Timestamp, in the page, the click, every tick change and the moment the edit's log row appears.
  await p.ev(`(() => { const q = window.__q11 = { down: 0, ticks: [], row: null };
    addEventListener('pointerdown', () => { q.down = performance.now(); }, { capture: true, once: true });
    const tick = document.querySelector('#panel-game-status .status-tick');
    new MutationObserver(() => q.ticks.push(performance.now())).observe(tick, { childList: true, characterData: true, subtree: true });
    new MutationObserver(() => { if (!q.row && [...document.querySelectorAll('#panel-event-log li.log-row:not([hidden]) .log-text')].some((e) => /Wall stroke/.test(e.textContent))) q.row = performance.now(); })
      .observe(document.querySelector('#panel-event-log .log-rows'), { childList: true, characterData: true, subtree: true });
    return true; })()`);
  await app.clickCell(1, 10);
  await ctx.shot(p, 'pending-stroke');
  await sleep(1200);
  const q11 = await p.ev('window.__q11');
  const tickAfterClick = q11.ticks.find((t) => t > q11.down);
  const rowDelay = q11.row ? Math.round(q11.row - q11.down) : null; const fromBoundary = q11.row && tickAfterClick ? Math.round(q11.row - tickAfterClick) : null;
  ctx.ok('11', st11.state === 'Running' && q11.row !== null && tickAfterClick !== undefined && q11.row >= tickAfterClick - 5,
    `state ${st11.state}; edit row appeared ${rowDelay} ms after the click, ${fromBoundary} ms after the next tick change (queued, applied at the boundary); pending outline in screenshot pending-stroke`);
  // 12 Pause; Wall on the Runner's cell → displaced; Undo does not move it back
  await app.btn('Pause', '#panel-gm-controls'); await app.waitState('Paused');
  let pos12 = await positions(p, app);
  for (let i = 0; i < 12 && JSON.stringify(pos12.runner) === JSON.stringify(pos12.runnerSpawn ?? [10, 19]); i++) { await app.btn('Step', '#panel-gm-controls'); await sleep(200); pos12 = await positions(p, app); }
  const r12 = pos12.runner;
  await app.btn('Wall', '#panel-map-tools'); await app.clickCell(...r12); await sleep(250);
  const moved = (await positions(p, app)).runner;
  const displaced = (await app.logAll()).filter((r) => /displaced/i.test(r.text));
  await app.btn('Undo', '#panel-map-tools'); await sleep(250);
  const afterUndo = (await positions(p, app)).runner; const cell12 = await readCells(p, app, [r12]);
  ctx.ok('12', JSON.stringify(moved) !== JSON.stringify(r12) && displaced.length >= 1 && JSON.stringify(afterUndo) === JSON.stringify(moved) && cell12[r12.join(',')] !== 'Wall',
    `Runner ${JSON.stringify(r12)} → ${JSON.stringify(moved)} ("${displaced.at(-1)?.text}"); after Undo cell is ${cell12[r12.join(',')]}, Runner stays ${JSON.stringify(afterUndo)}`);
  // 13 rejected edit after 60 s idle (paused): message under the actions; steady outline + cross ≈3 s
  await sleep(60000);
  const spawn = (await positions(p, app)).runnerSpawn ?? [10, 19];
  const sc = await app.cellXY(...spawn); const gg = await app.mazeGeom();
  const cclip = { x: sc.x - gg.cell / 2, y: sc.y - gg.cell / 2, width: gg.cell, height: gg.cell, scale: 1 };
  await app.btn('Wall', '#panel-map-tools'); await app.btn('Draw', '#panel-map-tools');
  const away = { x: gg.left - 20, y: gg.top + 10 }; await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...away }); await sleep(200);
  const base2 = (await p.send('Page.captureScreenshot', { format: 'png', clip: cclip })).data;
  await app.clickCell(...spawn); await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...away }); // keep the hover highlight out of the samples
  const frames = [];
  for (let i = 0; i < 9; i++) { await sleep(500); frames.push((await p.send('Page.captureScreenshot', { format: 'png', clip: cclip })).data !== base2); if (i === 0) await ctx.shot(p, 'rejected-after-idle'); }
  const msg13 = (await app.statusLines()).filter((l) => l.panel === 'panel-map-tools');
  const actions = await app.btnInfo('Undo', '#panel-map-tools');
  const onFor = frames.lastIndexOf(true) + 1; const steady = frames.slice(0, frames.indexOf(false) === -1 ? frames.length : frames.indexOf(false)).every(Boolean);
  ctx.ok('13', frames[0] && !frames.at(-1) && steady && onFor >= 5 && onFor <= 7 && msg13.length === 1 && msg13[0].top > actions.top && msg13[0].top - actions.bottom < 120,
    `outline visible at 0.5 s=${frames[0]}, still at ${onFor * 0.5} s, cleared by 4.5 s=${!frames.at(-1)}, no gap (steady)=${steady}; message "${msg13[0]?.text}" ${msg13[0] ? Math.round(msg13[0].top - actions.bottom) : '?'} px under the action buttons`);
  // 14 Stop → editing unavailable with a reason
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(300);
  const wall14 = await app.btnInfo('Wall', '#panel-map-tools');
  const toolsReason = (await toolsText()).match(/[^\n]*(Ended|Load or create|game has ended)[^\n]*/)?.[0];
  ctx.ok('14', wall14.disabled && !!(wall14.reason || toolsReason), `Wall disabled=${wall14.disabled}, reason "${wall14.reason ?? toolsReason}"`);
  await app.speed('1');
  await p.close();
}

export const cases = [
  { id: 'QA-LAYOUT-01', legacy: 'M-04', title: 'Layout at the target sizes', run: layout },
  { id: 'QA-LIFECYCLE-01', legacy: 'M-05', title: 'Lifecycle controls, confirmations and dialogs', run: lifecycle },
  { id: 'QA-MAP-01', legacy: 'M-06', title: 'Map editing: tools, strokes, rejections, undo, live edits', run: mapEditing },
];
