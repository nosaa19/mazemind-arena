// Cases: maze rendering (QA-RENDER-01) and GM interventions: teleport, freeze, manual control (QA-INTERVENE-01).
import { readFileSync } from 'node:fs';
import { sleep } from '../lib/cdp.mjs';

const DIRS = { UP: [0, -1], DOWN: [0, 1], LEFT: [-1, 0], RIGHT: [1, 0] };
const KEY = { UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight' };

/** Shortest path (as directions) on a map file's rows, avoiding walls and `avoid` cells. */
function bfs(rows, from, isGoal, avoid = []) {
  const key = (x, y) => `${x},${y}`; const seen = new Map([[key(...from), null]]); const q = [from];
  const blocked = new Set(avoid.map((c) => key(...c)));
  while (q.length) {
    const [x, y] = q.shift();
    if (isGoal(x, y)) { const path = []; let k = key(x, y); while (seen.get(k)) { const [px, py, d] = seen.get(k); path.unshift(d); k = key(px, py); } return path; }
    for (const [d, [dx, dy]] of Object.entries(DIRS)) {
      const nx = x + dx; const ny = y + dy; const k = key(nx, ny);
      if (rows[ny]?.[nx] && rows[ny][nx] !== '#' && !seen.has(k) && !blocked.has(k)) { seen.set(k, [x, y, d]); q.push([nx, ny]); }
    }
  }
  return null;
}

async function positions(p, app) {
  await app.btn('Describe positions', '#panel-maze'); await sleep(250);
  const t = await p.ev(`[...document.querySelectorAll('.visually-hidden')].map(e => e.textContent).find(s => /Runner/.test(s) && /column/i.test(s)) || ''`);
  const num = (re) => { const m = t.match(re); return m ? [Number(m[1]), Number(m[2])] : null; };
  return { text: t, runner: num(/Runner[^.]*?column (\d+), row (\d+)/i), virus: num(/Virus[^.]*?column (\d+), row (\d+)/i) };
}

const cellClip = async (app, x, y, pad = 0.15) => {
  const g = await app.mazeGeom();
  return { x: g.left + (x - pad) * g.cell, y: g.top + (y - pad) * g.cell, width: g.cell * (1 + 2 * pad), height: g.cell * (1 + 2 * pad) };
};
const pix = async (p, clip) => (await p.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } })).data;

async function render(ctx) {
  const { p, app } = await ctx.fresh();
  const map = JSON.parse(readFileSync(ctx.repoFile('maps/default.json'), 'utf8'));
  // 1 cell types and empty spawns
  const kinds = { wall: [0, 0], path: [10, 1], food: [1, 1], pellet: [13, 3], runnerSpawn: [map.spawns.runner.x, map.spawns.runner.y], virusSpawn: [map.spawns.virus.x, map.spawns.virus.y] };
  const imgs = {};
  for (const [k, [x, y]] of Object.entries(kinds)) imgs[k] = await pix(p, await cellClip(app, x, y, 0));
  const distinct = new Set(Object.values(imgs)).size;
  ctx.ok('1', distinct === 6, `${distinct} of 6 distinct cell images (wall, path, food, pellet, Runner spawn, Virus spawn) in Ready`);
  await ctx.shot(p, 'ready-map');
  ctx.na('2', 'originality of the sprites and tiles is a human judgement; screenshots ready-map, frozen, manual, vulnerable-virus-closeup');
  // 3 frozen and manual badges change the sprite
  await app.speed('0.25'); await app.btn('Start', '#panel-gm-controls'); await sleep(200);
  await app.btn('Pause', '#panel-gm-controls'); await app.waitState('Paused');
  let pos = await positions(p, app);
  const vBefore = await pix(p, await cellClip(app, ...pos.virus));
  await app.agentBtn('virus', 'freeze'); await sleep(250);
  const vFrozen = await pix(p, await cellClip(app, ...pos.virus));
  await ctx.clip(p, 'frozen', { ...(await cellClip(app, ...pos.virus, 1.5)), scale: 3 });
  const rBefore = await pix(p, await cellClip(app, ...pos.runner));
  await app.agentBtn('runner', 'manual'); await sleep(250);
  const rManual = await pix(p, await cellClip(app, ...pos.runner));
  await ctx.clip(p, 'manual', { ...(await cellClip(app, ...pos.runner, 1.5)), scale: 3 });
  const pl3 = await app.players();
  // Freeze acts on the Virus picked in GM Controls (Virus 1). The Players column sums up the team, so it reads Frozen
  // only when every Virus is frozen; the picked Virus's button says Unfreeze.
  const unfreeze3 = (await app.agentLabel('virus', 'freeze')).label === 'Unfreeze';
  ctx.ok('3', vBefore !== vFrozen && rBefore !== rManual && unfreeze3 && pl3.Status[0] === 'Manual', `Virus sprite changed when frozen=${vBefore !== vFrozen}; Runner sprite changed under manual control=${rBefore !== rManual}; Virus 1 button "Unfreeze"=${unfreeze3}; Players ${pl3.Status.join(' / ')}`);
  // 4 power pellets on: steer the Runner (one Step per move) to the nearest pellet
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200);
  await app.settings({ powerPelletsEnabled: true });
  await app.btn('Restart', '#panel-gm-controls'); await sleep(150); await app.btn('Pause', '#panel-gm-controls'); await app.waitState('Paused');
  await app.agentBtn('virus', 'freeze'); await app.agentBtn('runner', 'manual'); await sleep(200);
  pos = await positions(p, app);
  const path = bfs(map.rows, pos.runner, (x, y) => map.rows[y][x] === 'o', [pos.virus]);
  let last = null;
  for (const d of path ?? []) {
    // Steering keys work only while the maze has focus; clicking Step moved it, so click the maze first (Inspect: no edit).
    if (d !== last) { await p.click('canvas.maze-canvas'); await p.key(KEY[d]); last = d; } // repeats every tick until changed
    await app.btn('Step', '#panel-gm-controls'); await sleep(180);
  }
  const s4 = await app.status(); const at4 = (await positions(p, app)).runner;
  await app.agentBtn('virus', 'freeze'); await sleep(200); // unfreeze so only the vulnerable look shows
  pos = await positions(p, app);
  const vul0 = await pix(p, await cellClip(app, ...pos.virus, 0.4));
  await ctx.clip(p, 'vulnerable-virus-closeup', { ...(await cellClip(app, ...pos.virus, 0.6)), scale: 4 });
  await ctx.shot(p, 'vulnerable');
  await app.agentBtn('virus', 'freeze'); await sleep(200);
  await app.btn('Step', '#panel-gm-controls'); await sleep(250); await app.btn('Step', '#panel-gm-controls'); await sleep(250);
  const s4b = await app.status();
  const vul1 = await pix(p, await cellClip(app, ...pos.virus, 0.4));
  ctx.ok('4', !!path && /\d+/.test(s4.power) && /On/i.test(s4.power) && s4b.power !== s4.power && vul0 !== vul1,
    `steered ${path?.length} moves to a pellet (Runner now ${JSON.stringify(at4)}); Game Status power "${s4.power}" → after 2 Steps "${s4b.power}"; countdown ring pixels changed between steps=${vul0 !== vul1}`);
  ctx.na('5', 'whether the vulnerable Virus "reads well" or looks like a "pink cog" is the owner\'s call (QA-3); see vulnerable-virus-closeup');
  // 6 flashing: sample a 3 s window of the maze at about 10 frames per second while running at 1×
  if ((await app.agentLabel('runner', 'manual')).label === 'Release control') await app.agentBtn('runner', 'manual');
  await app.speed('1'); await app.btn('Resume', '#panel-gm-controls'); await sleep(300);
  const g = await app.mazeGeom(); const frames = [];
  for (let i = 0; i < 30; i++) { frames.push(await pix(p, { x: g.left, y: g.top, width: g.w, height: g.h })); await sleep(70); }
  ctx.na('6', `flash rate needs frame-accurate capture; sampled ${new Set(frames).size} distinct maze frames in 30 samples while running (movement makes most differ), verdict for a human`);
  ctx.na('7', 'tween smoothness and snap-without-slide are real-time visual qualities; not measurable from screenshots');
  // 8 zoom: device pixel ratio 1.25 and 2 keep whole device pixels per cell
  const res8 = [];
  for (const dpr of [1.25, 2]) {
    await p.send('Emulation.setDeviceMetricsOverride', { width: ctx.cfg.width, height: ctx.cfg.height, deviceScaleFactor: dpr, mobile: false }); await sleep(700);
    const m = await app.mazeGeom();
    const devCell = (m.w / m.cols) * dpr;
    res8.push({ dpr, cssW: m.w, backing: m.cw, devCell: +devCell.toFixed(3), whole: Math.abs(devCell - Math.round(devCell)) < 0.01 && Math.abs(m.cw - m.w * dpr) < 1 });
  }
  await ctx.shot(p, 'dpr-2');
  await p.viewport(ctx.cfg.width, ctx.cfg.height); await sleep(400);
  ctx.ok('8', res8.every((r) => r.whole), JSON.stringify(res8));
  // 9 a 31×31 map fits without scrolling
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200);
  await app.btn('New', '#panel-map-tools'); await sleep(250);
  if (/dialog-confirm/.test((await app.openDialog())?.cls ?? '')) { await app.confirm(); await sleep(200); }
  await app.fill('#new-map-width', 31); await app.fill('#new-map-height', 31); await app.btn('Create map', 'dialog[open]'); await sleep(400);
  const m9 = await app.mazeGeom();
  const fit = await p.ev(`(() => { const c = document.querySelector('canvas.maze-canvas').getBoundingClientRect(); const b = document.querySelector('#panel-maze').getBoundingClientRect();
    const sc = document.querySelector('#panel-maze .panel-body'); return { inside: c.top >= b.top - 0.5 && c.bottom <= b.bottom + 0.5 && c.left >= b.left - 0.5 && c.right <= b.right + 0.5, scroll: sc ? sc.scrollHeight > sc.clientHeight + 1 : false }; })()`);
  ctx.ok('9', m9.aria.includes('31 by 31') && fit.inside && !fit.scroll && Number.isInteger(m9.cell), `31×31: cell ${m9.cell} px, canvas inside the maze panel=${fit.inside}, panel scrolls=${fit.scroll}`);
  await ctx.shot(p, 'map-31x31');
  await app.settings({ powerPelletsEnabled: false });
  await p.close();
}

async function intervene(ctx) {
  const { p, app } = await ctx.fresh();
  const gm = async (re) => (await app.logAll()).filter((r) => r.cat === 'GM' && re.test(r.text));
  // 1 Ready: Teleport unavailable with a reason
  const t1 = await app.agentLabel('runner', 'teleport');
  ctx.ok('1', t1.disabled && !!t1.reason, `Teleport disabled, reason "${t1.reason}"`);
  // 2 Teleport target, click a Path cell, applied at the next tick, logged with from and to
  await app.speed('0.5'); await app.btn('Start', '#panel-gm-controls'); await app.waitTick(2);
  await app.agentBtn('runner', 'teleport');
  const badge = await app.pointerBadge();
  await ctx.shot(p, 'teleport-target');
  await app.clickCell(10, 1); await sleep(1300);
  const tp = await gm(/Teleport/i); const pos2 = await positions(p, app);
  ctx.ok('2', /Teleport/i.test(badge) && /Runner/i.test(badge) && tp.length >= 1 && /from|→|to/i.test(tp.at(-1).text), `pointer label "${badge}"; GM row "${tp.at(-1)?.text}"; Runner now ${JSON.stringify(pos2.runner)}`);
  // 3 rejected targets: Wall and the Virus's cell
  await app.agentBtn('runner', 'teleport'); await app.clickCell(0, 0); await sleep(1300);
  const v = (await positions(p, app)).virus;
  await app.btn('Pause', '#panel-gm-controls'); await app.waitState('Paused');
  const v2 = (await positions(p, app)).virus;
  await app.agentBtn('runner', 'teleport'); await app.clickCell(...v2); await sleep(300);
  const rej = (await gm(/Teleport/i)).slice(-2).map((r) => `${r.text} ${r.detail}`);
  const msgs = (await app.statusLines()).map((l) => l.text);
  ctx.ok('3', rej.some((t) => /wall/i.test(t)) && rej.some((t) => /occupied|other agent|Virus/i.test(t)), `rows: ${rej.join(' | ')}; status lines: ${msgs.join(' | ')} (Virus was at ${JSON.stringify(v)})`);
  // 4 Paused: teleport onto Food applies at once; food eaten only after a Step
  const map = JSON.parse(readFileSync(ctx.repoFile('maps/default.json'), 'utf8'));
  const occ = await positions(p, app);
  const foodCell = [[1, 1], [19, 1], [1, 19], [19, 19]].find((c) => map.rows[c[1]][c[0]] === '.' && JSON.stringify(c) !== JSON.stringify(occ.virus) && JSON.stringify(c) !== JSON.stringify(occ.runner));
  const f0 = (await app.status()).food;
  await app.agentBtn('runner', 'teleport'); await app.clickCell(...foodCell); await sleep(300);
  const at = (await positions(p, app)).runner; const f1 = (await app.status()).food;
  await app.btn('Step', '#panel-gm-controls'); await sleep(400); const f2 = (await app.status()).food;
  const n = (s) => Number(s.split('/')[0].replace(/\D/g, ''));
  ctx.ok('4', JSON.stringify(at) === JSON.stringify(foodCell) && n(f1) === n(f0) && n(f2) <= n(f1), `teleported to ${JSON.stringify(at)} at once; food ${f0} → ${f1} (not eaten) → after Step ${f2}`);
  ctx.add('4-note', 'note', `after the Step the Runner moves on (its algorithm moves it away), so the food is eaten only if it ends the tick there; food count ${n(f2) < n(f1) ? 'dropped' : 'unchanged'}`);
  // 5 Freeze the Virus while Running: "Freezing…" until the boundary, then Unfreeze
  await app.speed('0.25'); await app.btn('Resume', '#panel-gm-controls'); await sleep(100);
  await app.agentBtn('virus', 'freeze');
  const pending = await p.ev(`[...document.querySelectorAll('#panel-gm-controls button')].filter(b => /Freez/.test(b.textContent)).map(b => ({ label: b.querySelector('.btn-label')?.textContent.trim(), busy: b.getAttribute('aria-busy') }))`);
  await sleep(700);
  const after5 = (await app.agentLabel('virus', 'freeze')).label === 'Unfreeze';
  const mv0 = (await app.players())['Random moves'] ?? (await app.players()).Fallbacks; await sleep(1500); const mv1 = (await app.players())['Random moves'] ?? (await app.players()).Fallbacks;
  ctx.ok('5', pending.some((b) => /Freezing…/.test(b.label) || b.busy === 'true') && !!after5, `right after click: ${JSON.stringify(pending)}; after the boundary "Unfreeze" shown=${!!after5}; Virus random moves ${mv0?.[1]} → ${mv1?.[1]}`);
  // 6 Take control of the Runner: focus to the maze, banner, keys steer; auto-repeat ignored
  await app.agentBtn('runner', 'manual'); await sleep(200);
  const focus = await p.ev(`document.activeElement?.className`); await sleep(150); const title = await p.ev(`document.querySelector('#panel-maze .steering-banner')?.textContent.trim() ?? ''`);
  const dirRows0 = (await gm(/direction|steer|manual/i)).length;
  for (const k of ['ArrowUp', 'w', 'ArrowLeft', 'a', 's', 'd', ' ']) await p.key(k);
  await sleep(300);
  const dirRows1 = (await gm(/direction|steer|manual/i)).length;
  await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, autoRepeat: true });
  await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 }); await sleep(300);
  const dirRows2 = (await gm(/direction|steer|manual/i)).length;
  ctx.ok('6', /maze-canvas/.test(focus) && /steer|manual|Runner/i.test(title) && dirRows1 - dirRows0 === 5 && dirRows2 === dirRows1, `focus on ${focus}; banner "${title}"; 7 presses (UP, W, LEFT, A, S, D, Space = 5 direction changes) → ${dirRows1 - dirRows0} GM direction rows; auto-repeat press added ${dirRows2 - dirRows1}`);
  ctx.add('6-note', 'note', 'a key that repeats the current direction (W after Up, A after Left) adds no GM row; AC-52 says each key press that sets a direction is one GM event; owner to confirm this reading');
  // 7 Take control of the Virus releases the Runner
  await app.agentBtn('virus', 'manual'); await sleep(800);
  const pl7 = await app.players();
  ctx.ok('7', pl7.Status[1] === 'Manual' || pl7.Status[1] === 'Frozen', `Players ${pl7.Status.join(' / ')} (freeze outranks manual in the status if the Virus is still frozen)`);
  // 8 AZERTY: the physical W key prints "z"; P still pauses by its printed letter
  await p.click('canvas.maze-canvas'); await sleep(100);
  const d0 = (await gm(/direction|steer/i)).length;
  // The game runs at 0.5× here, so a key can wait a whole 250 ms tick before its row appears.
  await p.key('z', { code: 'KeyW', keyCode: 90 }); await sleep(600);
  const rowZ = (await gm(/direction|steer/i)).slice(d0).map((r) => r.text);
  ctx.ok('8', rowZ.length === 1 && /UP/i.test(rowZ[0]), `key "z" with code KeyW → ${JSON.stringify(rowZ)}`);
  ctx.add('8-note', 'note', 'AZERTY simulated by sending key "z" with code KeyW (what an AZERTY layout produces); switching the OS layout is not possible in headless mode');
  // 9 Tab away from the maze: steering keys do nothing
  await p.key('Tab'); await sleep(100);
  const d9 = (await gm(/direction|steer/i)).length; await p.key('ArrowUp'); await p.key('w'); await sleep(250);
  ctx.ok('9', (await gm(/direction|steer/i)).length === d9, `after Tab focus on "${await p.ev('document.activeElement?.className')}"; steering rows added ${(await gm(/direction|steer/i)).length - d9}`);
  // 10 pending stroke outline while Running at 0.25×
  await app.btn('Wall', '#panel-map-tools'); await app.clickCell(19, 10); await sleep(60);
  await ctx.shot(p, 'pending-stroke');
  ctx.na('10', 'the pending outline is visible only until the next boundary; captured in screenshot pending-stroke for a human to confirm');
  // 11 Stop with a queued teleport → intervention_dropped
  await p.key('Escape');
  await app.agentBtn('runner', 'teleport');
  // Queue the teleport just after a boundary (0.25×: 500 ms to the next one), then Stop and confirm at once.
  const tq = await app.tick(); await app.waitTick(tq + 1, 3000);
  const target = await app.cellXY(1, 10);
  await p.clickAt(target.x, target.y);
  await app.btn('Stop', '#panel-gm-controls', { after: 0 }); await app.confirm(); await sleep(400);
  const dropped = (await app.logAll()).filter((r) => r.cat === 'System' && /dropped/i.test(r.text));
  ctx.ok('11', dropped.length >= 1, `System rows: ${dropped.map((r) => r.text).join(' | ')}`);
  await app.speed('1');
  await p.close();
}

export const cases = [
  { id: 'QA-RENDER-01', legacy: 'M-10', title: 'Maze rendering: tiles, spawns, badges, vulnerable Virus, DPR, 31×31 fit', run: render },
  { id: 'QA-INTERVENE-01', legacy: 'M-11', title: 'Teleport, freeze, manual control, pending and dropped interventions', run: intervene },
];
