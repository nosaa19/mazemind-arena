// Cases: tick rate and long tasks (QA-PERF-01), Event Log, keyboard and accessibility (QA-A11Y-01).
import { sleep } from '../lib/cdp.mjs';
import { chooseFile } from '../lib/app.mjs';

async function stopIfPlaying(app) {
  const s = await app.status();
  if (/Running|Paused|Pausing/.test(s.state)) { await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200); }
}

async function perf(ctx) {
  const { p, app } = await ctx.fresh();
  // 1
  await app.settings({ initialLives: 9, 'maxTicks-unlimited': true });
  await app.btn('Start', '#panel-gm-controls'); await app.waitTick(3);
  // 2, 4: 30 s at 1×
  const measure = async (seconds) => {
    const t0 = await app.tick(); const start = Date.now(); let warned = false; let ended = false;
    while (Date.now() - start < seconds * 1000) { await sleep(500); const s = await app.status(); if (s.rateShown) warned = true; if (/Ended/.test(s.state)) { ended = true; break; } }
    const t1 = await app.tick(); return { n: t1 - t0, secs: (Date.now() - start) / 1000, warned, ended };
  };
  const m1 = await measure(30);
  ctx.ok('2', !m1.ended && m1.n >= 216 && m1.n <= 264, `1×: ${m1.n} ticks in ${m1.secs.toFixed(1)} s (expect 216–264)`);
  // 3: 4×
  // The actual rate is measured over the last 5 s, so right after a speed change it still spans the old speed.
  await app.speed('4');
  let transient = false; for (let i = 0; i < 12; i++) { await sleep(500); if ((await app.status()).rateShown) transient = true; }
  let m4 = await measure(30);
  if (m4.ended) { await app.settings({ seed: 12345 }).catch(() => null); await app.btn('Restart', '#panel-gm-controls'); await app.speed('4'); await sleep(2000); m4 = await measure(30); }
  ctx.ok('3', !m4.ended && m4.n >= 864 && m4.n <= 1056, `4×: ${m4.n} ticks in ${m4.secs.toFixed(1)} s (expect 864–1,056)`);
  ctx.ok('4', !m1.warned && !m4.warned, `actual-rate warning during the 30 s windows: 1×=${m1.warned}, 4×=${m4.warned} (4× measured after a 6 s settle)`);
  ctx.add('4-note', 'note', `in the first 6 s after switching 1× → 4× the actual-rate warning ${transient ? 'WAS' : 'was not'} shown (the 5 s window still holds 1× ticks)`);
  // 5 slow agents at 4× → actual rate shown
  await stopIfPlaying(app);
  await app.settings({ decisionTimeoutMs: 1000 }); // slow-sometimes overruns by T + 10 ms; at T = 50 the drop is only about 10%
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture('slow-sometimes.js'));
  await chooseFile(app, 'Load .js file for the Virus', '#panel-players', ctx.fixture('slow-sometimes.js')); await sleep(1200);
  await app.btn('Restart', '#panel-gm-controls'); await sleep(7000);
  const s5 = await app.status();
  ctx.ok('5', s5.rateShown && /\d/.test(s5.rate), `actual-rate row shown=${s5.rateShown}: "${s5.rate}" (target 32/s at 4×; decision timeout 1,000 ms)`);
  ctx.add('5-note', 'note', 'test-plan wording: with the default 50 ms timeout slow-sometimes only slows 4× to about 28–29 ticks/s, at the 90% line; this run used a 1,000 ms timeout');
  // 6 long tasks at 4× with both examples, 60 s
  await stopIfPlaying(app);
  await app.settings({ decisionTimeoutMs: 50 });
  await app.pickSelect('#panel-players select.picker-select', 'example:runner-nearest-food', 0);
  await app.pickSelect('#panel-players select.picker-select', 'example:virus-shortest-path', 1); await sleep(1200);
  await p.ev(`(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: false }); return true; })()`);
  await app.btn('Restart', '#panel-gm-controls'); await app.speed('4');
  // Keep playing for the whole 60 s: the example Virus often ends a game early, so restart whenever it ends.
  let played = 0; let restarts = 0; let last = await app.tick(); const end6 = Date.now() + 60000;
  while (Date.now() < end6) {
    await sleep(500); const s = await app.status(); const t = await app.tick();
    if (t > last) played += t - last; last = t;
    if (/Ended/.test(s.state)) { await app.btn('Restart', '#panel-gm-controls'); restarts += 1; last = 0; }
  }
  const t6a = 0; const t6b = played;
  const lt = await p.ev('window.__lt');
  ctx.ok('6', lt.length === 0, `60 s at 4× with both examples: ${lt.length} long tasks (> 50 ms)${lt.length ? `: ${lt.join(', ')} ms` : ''}; ${t6b - t6a} ticks played (${restarts} restarts when a game ended)`);
  ctx.add('6-note', 'note', 'measured with a PerformanceObserver("longtask") in the page; the DevTools Performance recording itself is not automated');
  ctx.na('9', 'real background-tab throttling: this run launches the browser with background throttling disabled, so hiding a tab does not reproduce it; needs a headed browser');
  await stopIfPlaying(app);
  await app.settings({ initialLives: 3, 'maxTicks-unlimited': false, maxTicks: 3000 });
  await app.speed('1');
  await p.close();
}

/** WCAG contrast ratio between two CSS rgb() colours. */
const CONTRAST = `(() => { const lum = (c) => { const m = c.match(/[\\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const bgOf = (e) => { for (let n = e; n; n = n.parentElement) { const b = getComputedStyle(n).backgroundColor; if (b && !/rgba\\(.*, 0\\)$/.test(b) && b !== 'transparent') return b; } return 'rgb(0,0,0)'; };
  return (fg, bg) => { const a = lum(fg), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }; })()`;

async function a11y(ctx) {
  const { p, app } = await ctx.fresh();
  // 1 rows, grouping, times
  await app.btn('Describe positions', '#panel-maze'); // a Ready-state action (no row) — the first rows come from loading
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture('invalid-lowercase.js')); await sleep(800);
  await app.btn('Start', '#panel-gm-controls'); await sleep(3000);
  const rows = await app.logAll();
  const ticks = rows.map((r) => r.tick).filter((t) => t && t !== '—').map(Number);
  const ordered = ticks.every((t, i) => i === 0 || t >= ticks[i - 1]);
  const grouped = rows.find((r) => /×\s?\d+/.test(`${r.text} ${r.detail}`));
  const dash = rows.some((r) => r.tick === '—'); const times = rows.every((r) => /^\d{1,2}:\d{2}:\d{2}/.test(r.time ?? ''));
  ctx.ok('1', ordered && !!grouped && dash && times, `${rows.length} rows; ticks ascending=${ordered}; Ready rows show "—"=${dash}; local times=${times}; grouped row "${grouped?.text} ${grouped?.detail ?? ''}"`);
  // 2 filters
  const food = await app.btnInfo('Food', '#panel-event-log');
  await app.btn('Runner', '#panel-event-log');
  const hidden = (await app.logAll()).filter((r) => r.cat === 'Runner').length;
  await app.btn('Runner', '#panel-event-log');
  const shown = (await app.logAll()).filter((r) => r.cat === 'Runner').length;
  ctx.ok('2', food.pressed === 'false' && hidden === 0 && shown > 0, `Food filter pressed by default=${food.pressed}; Runner rows with the Runner filter off ${hidden}, back on ${shown}`);
  // 3 scroll up → Jump to latest (fill the log with distinct rows first)
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200);
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture('decide-throws.js')); await sleep(800);
  await app.btn('Restart', '#panel-gm-controls'); await sleep(3000);
  await p.ev(`(() => { const vp = document.querySelector('#panel-event-log .log-viewport'); vp.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, bubbles: true })); vp.scrollTop = 0; return true; })()`);
  const vpBox = await p.ev(`(() => { const r = document.querySelector('#panel-event-log .log-viewport').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: vpBox.x, y: vpBox.y, deltaX: 0, deltaY: -2000 }); await sleep(400);
  const jump = await app.btnInfo('Jump to latest', '#panel-event-log');
  if (jump) await app.btn('Jump to latest', '#panel-event-log'); await sleep(300);
  const atBottom = await p.ev(`(() => { const vp = document.querySelector('#panel-event-log .log-viewport'); return vp.scrollHeight - vp.scrollTop - vp.clientHeight < 4; })()`);
  ctx.ok('3', !!jump && atBottom, `"Jump to latest" appeared after scrolling up=${!!jump}; back at the newest row=${atBottom}`);
  // 4 Restart → separator, rows kept
  const n4 = (await app.logAll()).length;
  await app.btn('Restart', '#panel-gm-controls'); await app.confirm(); await sleep(800);
  const rows4 = await app.logAll();
  const sep = rows4.find((r) => /separator|restart/i.test(`${r.cls} ${r.text}`));
  ctx.ok('4', rows4.length > n4 && !!sep, `rows ${n4} → ${rows4.length} (kept); separator/restart row "${sep?.text}" (${sep?.cls})`);
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200);
  // 5 keyboard reach and visible focus
  await p.ev('document.activeElement?.blur(); window.scrollTo(0,0); true');
  const seen = []; const noRing = [];
  for (let i = 0; i < 90; i++) {
    await p.key('Tab');
    const f = await p.ev(`(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e);
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
      const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 8));
      const covered = hit && hit !== e && !e.contains(hit) && !(e.tagName === 'INPUT' && e.labels && [...e.labels].some((l) => l.contains(hit))) ? (hit.closest('.panel-title') ? 'sticky panel title' : hit.tagName + '.' + hit.className) : null;
      return { id: (e.querySelector?.('.btn-label')?.textContent || e.getAttribute('aria-label') || e.textContent || e.className || e.tagName).trim().slice(0, 30), ring, tag: e.tagName, covered }; })()`);
    if (!f) continue; if (seen.length && seen[0].id === f.id && seen.length > 5) break; seen.push(f); if (!f.ring) noRing.push(f.id);
    if (f.id === 'Pause' || /Start/.test(f.id)) await ctx.shot(p, 'focus-ring');
  }
  const mazeReached = seen.some((f) => f.tag === 'CANVAS');
  const obscured = seen.filter((f) => f.covered).map((f) => `${f.id} (under ${f.covered})`);
  ctx.ok('5b', obscured.length === 0, `focused controls covered by another element (WCAG 2.2 SC 2.4.11): ${obscured.join(', ') || 'none'}`);
  if (obscured.length) await ctx.shot(p, 'focus-obscured');
  ctx.ok('5', seen.length > 20 && noRing.length === 0 && mazeReached, `${seen.length} stops by Tab; maze reachable=${mazeReached}; without a visible focus ring: ${noRing.join(', ') || 'none'}`);
  // 6 P shortcut rules
  await app.play(); await sleep(400);
  await p.click('#panel-gm-controls .panel-title');
  await p.key('p'); await sleep(250); const a6 = (await app.status()).state;
  await p.key('p'); await sleep(250); const b6 = (await app.status()).state;
  await p.key('p', { modifiers: 2 }); await sleep(250); const c6 = (await app.status()).state;
  await app.btn('View settings', '#panel-gm-controls'); await sleep(200); await p.key('p'); await sleep(250); const d6 = (await app.status()).state; await app.closeDialog();
  await app.btn('Keyboard shortcuts (P)', '#panel-gm-controls'); await p.click('#panel-gm-controls .panel-title'); await p.key('p'); await sleep(250); const e6 = (await app.status()).state;
  await app.btn('Keyboard shortcuts (P)', '#panel-gm-controls');
  ctx.ok('6', a6 === 'Paused' && b6 === 'Running' && c6 === 'Running' && d6 === 'Running' && e6 === 'Running', `P → ${a6}; P → ${b6}; Ctrl+P → ${c6}; P with a dialog open → ${d6}; P with shortcuts off → ${e6}`);
  ctx.na('6a', 'P inside a form field and during IME composition: covered by test/ui/keyboard.test.js; IME composition cannot be produced over CDP key events');
  // 7 live regions and the announcer rate
  await p.ev(`(() => { window.__ann = []; for (const e of document.querySelectorAll('.visually-hidden[aria-live]')) new MutationObserver(() => window.__ann.push({ t: performance.now(), s: e.textContent })).observe(e, { childList: true, characterData: true, subtree: true }); return true; })()`);
  await app.speed('4'); await sleep(8000);
  const ann = await p.ev('window.__ann.filter(a => a.s.trim())');
  const gaps = ann.slice(1).map((a, i) => a.t - ann[i].t); const minGap = gaps.length ? Math.min(...gaps) : null;
  const logLive = await p.ev(`document.querySelector('#panel-event-log ol.log-rows').getAttribute('aria-live')`);
  await app.btn('Describe positions', '#panel-maze'); await sleep(300);
  const desc = await p.ev(`[...document.querySelectorAll('.visually-hidden')].map(e => e.textContent).find(s => /Runner/.test(s) && /column/i.test(s))`);
  ctx.ok('7', logLive === 'off' && !!desc && (minGap === null || minGap >= 990), `log list aria-live="${logLive}"; Describe positions → "${desc?.slice(0, 90)}"; announcer: ${ann.length} announcements in 8 s, smallest gap ${minGap ? Math.round(minGap) : '—'} ms`);
  ctx.na('7a', 'what a real screen reader (VoiceOver/NVDA) speaks is not observable over CDP; live-region text recorded above');
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200); await app.speed('1');
  // 8 console caps
  await chooseFile(app, 'Load .js file for the Runner', '#panel-players', ctx.fixture('console-flood.js')); await sleep(800);
  await app.btn('Restart', '#panel-gm-controls'); await sleep(1200); await app.btn('Pause', '#panel-gm-controls');
  const r8 = (await app.logAll()).filter((r) => r.cat === 'Runner');
  const consoleRows = r8.filter((r) => /^console\./.test(r.text));
  const byTick = {}; for (const r of consoleRows) byTick[r.tick] = (byTick[r.tick] ?? 0) + 1;
  const maxPerTick = Math.max(...Object.values(byTick));
  const cut = consoleRows.find((r) => /\(truncated\)/.test(r.detail ?? ''));
  const cutLen = cut ? cut.detail.replace(/^\s*—\s*/, '').replace(/\s*…\s*\(truncated\)\s*$/, '').length : null;
  const drop = r8.find((r) => /console lines dropped/i.test(r.text));
  ctx.ok('8', maxPerTick <= 5 && !!drop && /^5 /.test(drop.text) && cutLen !== null && cutLen <= 200,
    `console rows per tick ≤ ${maxPerTick} (ticks ${Object.keys(byTick).join(',')}); first line cut to ${cutLen} characters and marked "(truncated)"; notice "${drop?.text}"`);
  await app.btn('Stop', '#panel-gm-controls'); await app.confirm(); await sleep(200);
  // 9 contrast of text and non-text elements (computed colours)
  const c9 = await p.ev(`(() => { const ratio = ${CONTRAST}; const bgOf = (e) => { for (let n = e; n; n = n.parentElement) { const b = getComputedStyle(n).backgroundColor; if (!/rgba\\(\\d+, \\d+, \\d+, 0\\)/.test(b) && b !== 'transparent') return b; } return 'rgb(0, 0, 0)'; };
    const sel = { body: '.status-value', label: '.status-label', panelTitle: '.panel-title h2, .panel-title', reason: '.reason-line', status: '.status-text', logText: '.log-text', tool: '.btn-tool', btn: '.btn' };
    const out = {}; for (const [k, s] of Object.entries(sel)) { const e = [...document.querySelectorAll(s)].find(x => x.getBoundingClientRect().height > 0 && x.textContent.trim()); if (!e) continue; out[k] = +ratio(getComputedStyle(e).color, bgOf(e)).toFixed(2); }
    const b = document.querySelector('.btn'); b.focus(); const cs = getComputedStyle(b); out.focusRing = +ratio(cs.outlineColor || 'rgb(0,0,0)', bgOf(b.parentElement)).toFixed(2); b.blur();
    return out; })()`);
  const textOk = Object.entries(c9).filter(([k]) => k !== 'focusRing').every(([, v]) => v >= 4.5);
  ctx.ok('9', textOk && c9.focusRing >= 3, `contrast ratios ${JSON.stringify(c9)} (text ≥ 4.5, focus ring ≥ 3)`);
  ctx.na('9a', 'icon, cell-border and badge contrast on the canvas, and anti-aliased rendering, need a human with a contrast checker');
  // 10 no colour alone: every status has text next to its dot
  const dots = await p.ev(`[...document.querySelectorAll('#panel-players .status-dot')].map(d => d.nextElementSibling?.textContent.trim() || '')`);
  ctx.ok('10', dots.length > 0 && dots.every(Boolean), `Players status dots each paired with text: ${JSON.stringify(dots)}; canvas badges: see QA-RENDER-01 screenshots`);
  await p.close();
}

export const cases = [
  { id: 'QA-PERF-01', legacy: 'M-13', title: 'Tick rate at 1× and 4×, actual-rate display, long tasks', run: perf },
  { id: 'QA-A11Y-01', legacy: 'M-14', title: 'Event Log, keyboard operation, P shortcut, live regions, console caps, contrast', run: a11y },
];
