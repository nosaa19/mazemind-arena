// Case: a clean checkout built and opened from disk (QA-REPO-01). The clone, `npm ci` and `npm run build` happen
// outside the browser (see the runner's README); this case only needs QA_CLONE, the path of that clone.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sleep } from '../lib/cdp.mjs';

async function fromDisk(ctx) {
  const clone = process.env.QA_CLONE;
  const index = clone ? path.join(clone, 'dist', 'index.html') : null;
  if (!index || !existsSync(index)) { ctx.add('3', 'error', 'QA_CLONE is not set or the clone has no dist/index.html'); return; }
  const from = ctx.conn.events.length;
  const { p } = await ctx.fresh(pathToFileURL(index).href);
  await sleep(1500);
  const s = await p.ev(`(() => { const n = document.getElementById('boot-notice'); if (!n) return { present: false };
    const r = n.getBoundingClientRect(); return { present: true, visible: r.width > 0 && r.height > 0 && getComputedStyle(n).display !== 'none', text: n.innerText.replace(/\\s+/g, ' ').trim() }; })()`);
  const blocked = ctx.conn.events.slice(from).filter((e) => /exception|error/.test(e.kind)).map((e) => e.text.slice(0, 160));
  ctx.ok('3', s.present && s.visible && /npm start/.test(s.text ?? ''), `boot notice visible=${s.visible}: "${s.text?.slice(0, 160)}"; browser reported ${blocked.length} load errors (expected for module scripts on file://): ${blocked.slice(0, 2).join(' | ')}`);
  await ctx.shot(p, 'file-url');
  await p.close();
}

export const cases = [
  { id: 'QA-REPO-01', legacy: 'M-15', title: 'Clean checkout: build, and the built page opened from disk', run: fromDisk },
];
