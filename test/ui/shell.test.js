// FE-9: static checks on the app shell — index.html, the production-CSP rules for ui/dom, and the LAYOUT contract
// between ui/model/layout.js and ui/dom/styles/app.css (AC-45, AC-58, AC-85, AC-89, AC-90).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LAYOUT } from '../../ui/model/layout.js';
import { LOG_ROW_PX } from '../../ui/dom/panels/event-log.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (relative) => readFileSync(path.join(ROOT, relative), 'utf8');

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const relative = `${dir}/${name}`;
    if (statSync(path.join(ROOT, relative)).isDirectory()) out.push(...sourceFiles(relative));
    else if (name.endsWith('.js')) out.push(relative);
  }
  return out;
}

/** Source text without comments, so a rule explained in a comment does not trip its own check. */
function code(relative) {
  return read(relative).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const PANEL_IDS = ['app-header', 'panel-game-status', 'panel-players', 'panel-map-preview', 'panel-maze', 'panel-gm-controls', 'panel-map-tools', 'panel-event-log'];

describe('index.html (AC-90, AC-85)', () => {
  const html = read('index.html');

  it('has the static boot notice with the start command', () => {
    expect(html).toMatch(/<div id="boot-notice"[^>]*>[\s\S]*npm start[\s\S]*<\/div>/);
  });

  it('loads exactly one module script, from a file, and no inline script or style', () => {
    const scripts = html.match(/<script\b[^>]*>/g) ?? [];
    expect(scripts).toEqual(['<script type="module" src="/ui/dom/main.js">']);
    expect(html).not.toMatch(/<script\b[^>]*>(?!\s*<\/script>)/); // no inline script body
    expect(html).not.toMatch(/<style\b/i);
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i); // no inline event handlers
  });

  it('has every panel container main.js mounts into', () => {
    const main = read('ui/dom/main.js');
    for (const id of PANEL_IDS) {
      expect(html, id).toContain(`id="${id}"`);
      expect(main, id).toContain(`'${id}'`);
    }
  });

  it('requests nothing from another origin, and names no URL at all (FE-16)', () => {
    expect(html).not.toMatch(/(src|href)="(https?:)?\/\//i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).toContain('localhost:5173');
  });
});

describe('ui/dom under the production CSP (style-src \'self\'; ADR-002, ADR-004)', () => {
  const files = sourceFiles('ui/dom');

  it('finds the view sources', () => {
    expect(files).toContain('ui/dom/main.js');
    expect(files.length).toBeGreaterThan(10);
  });

  it('never uses innerHTML, outerHTML, insertAdjacentHTML or document.write', () => {
    for (const file of files) expect(code(file), file).not.toMatch(/\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);
  });

  it('never writes a style attribute; only CSS custom properties go through the CSSOM', () => {
    for (const file of files) {
      const text = code(file);
      expect(text, file).not.toMatch(/setAttribute\(\s*['"]style['"]/);
      expect(text, file).not.toMatch(/['"]style['"]\s*:/);
      expect(text, file).not.toMatch(/\.style\.(?!setProperty|getPropertyValue)\w/);
      expect(text, file).not.toMatch(/\.style\s*=/);
    }
  });

  it('never uses eval, new Function or the blocking dialogs (AC-89)', () => {
    for (const file of files) {
      const text = code(file);
      expect(text, file).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
      // A bare or window. call of the browser dialogs; ctx.dialogs.confirm(...) is our own <dialog>.
      expect(text, file).not.toMatch(/(?<![\w.$])(alert|confirm|prompt)\s*\(|\bwindow\.(alert|confirm|prompt)\b/);
    }
  });

  it('never fetches anything at run time (connect-src \'none\')', () => {
    for (const file of files) expect(code(file), file).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource/);
  });
});

describe('FE-16: no other origins (AC-58; decision F-7)', () => {
  /** The only absolute URL allowed in view code: the SVG namespace identifier given to createElementNS. */
  const ALLOWED = new Set(['http://www.w3.org/2000/svg']);

  it('ui/dom names no URL except the SVG namespace; the Repository URL comes from __APP_REPOSITORY_URL__', () => {
    for (const file of sourceFiles('ui/dom')) {
      for (const url of code(file).match(/https?:\/\/[^\s'"`)]+/g) ?? []) expect(ALLOWED.has(url), `${file}: ${url}`).toBe(true);
    }
    expect(read('ui/dom/main.js')).toContain('__APP_REPOSITORY_URL__');
  });

  it('ui/model names no URL at all', () => {
    for (const file of sourceFiles('ui/model')) expect(code(file), file).not.toMatch(/https?:\/\//);
  });

  it('the bundled docs mention no other origin (they are bundled into the app with ?raw)', () => {
    for (const doc of ['docs/algorithm-api.md', 'docs/map-format.md']) {
      expect(read(doc), doc).not.toMatch(/https?:\/\/[a-z0-9-]+\.[a-z]/i);
    }
  });
});

describe('panel status messages stay in view (QA M-02 step 7)', () => {
  /** The arguments of a panel's `body.append(...)` call, in order. */
  function appendArgs(file) {
    const match = code(file).match(/body\.append\(([\s\S]*?)\);/);
    expect(match, file).not.toBeNull();
    return match[1].split(',').map((a) => a.trim()).filter((a) => a !== '');
  }

  it('no panel appends its status line last, below its large groups', () => {
    for (const file of ['players', 'map-tools', 'map-preview', 'gm-controls'].map((n) => `ui/dom/panels/${n}.js`)) {
      const args = appendArgs(file);
      expect(args, file).toContain('status.el');
      expect(args[args.length - 1], file).not.toBe('status.el');
    }
    expect(appendArgs('ui/dom/panels/players.js').slice(0, 2)).toEqual(['pickerBlock', 'status.el']);
    const tools = appendArgs('ui/dom/panels/map-tools.js');
    expect(tools.indexOf('status.el')).toBe(tools.indexOf('actionsGroup') + 1);
  });

  it('a non-empty message scrolls its region into view without moving focus', () => {
    const region = code('ui/dom/dom.js').match(/export function statusRegion[\s\S]*?\n\}/)[0];
    expect(region).toMatch(/scrollIntoView\(\{ block: 'nearest'/);
    expect(region).toMatch(/textContent !== ''/);
    expect(region).not.toMatch(/\.focus\(/);
    expect(region).toMatch(/role: 'status', 'aria-live': 'polite'/);
  });
});

describe('page lifecycle (Phase 4 review)', () => {
  it('disposes the session only on a real unload, never when the page enters the back/forward cache', () => {
    const main = code('ui/dom/main.js');
    expect(main).toMatch(/addEventListener\('pagehide',\s*\(event\)\s*=>\s*\{\s*if\s*\(!event\.persisted\)\s*session\.dispose\(\);/);
    expect(main).not.toMatch(/addEventListener\('pagehide',\s*\(\)\s*=>\s*session\.dispose\(\)/);
    expect(main).toMatch(/addEventListener\('pageshow',\s*\(event\)\s*=>\s*\{\s*if\s*\(event\.persisted\)\s*loop\.markDirty\(\);/);
  });

  it('times the maze toast from when it is shown, not from the last frame', () => {
    const maze = code('ui/dom/panels/maze.js');
    expect(maze).toMatch(/toastUntil = performance\.now\(\) \+ TOAST_MS;/);
    expect(maze).not.toMatch(/frameNow/);
  });
});

describe('FE-13 … FE-15 wiring', () => {
  it('main.js mounts the real Maze and Event Log and wires the docs dialog to the header link', () => {
    const main = code('ui/dom/main.js');
    expect(main).toContain('mountMaze(');
    expect(main).toContain('mountEventLog(');
    // One docs dialog, shared by the header link and the Players help line.
    expect(main).toMatch(/ctx\.dialogs\.docs = mountDocsDialog\(/);
    expect(main).toMatch(/header\.onDocs\(ctx\.dialogs\.docs\)/);
    expect(main).not.toMatch(/placeholder/i);
    expect(() => statSync(path.join(ROOT, 'ui/dom/panels/placeholders.js'))).toThrow();
  });

  it('the docs dialog bundles exactly the two docs as raw text', () => {
    const imports = code('ui/dom/dialogs/docs.js').match(/from\s+'[^']+'/g) ?? [];
    const docs = imports.filter((i) => i.includes('/docs/'));
    expect(docs).toEqual(["from '../../../docs/algorithm-api.md?raw'", "from '../../../docs/map-format.md?raw'"]);
  });

  it('the Event Log row height matches the stylesheet', () => {
    expect(read('ui/dom/styles/app.css')).toContain(`--log-row: ${LOG_ROW_PX}px;`);
  });

  it('the maze canvas is sized only through CSS custom properties (CSP-safe)', () => {
    const css = read('ui/dom/styles/app.css');
    for (const name of ['--maze-w', '--maze-h', '--maze-x', '--maze-y']) {
      expect(css).toContain(`var(${name})`);
      expect(code('ui/dom/panels/maze.js')).toContain(`'${name}'`);
    }
  });
});

describe('app.css matches LAYOUT (implementation log F1: the numbers are binding)', () => {
  const css = read('ui/dom/styles/app.css');
  const px = (name) => {
    const match = css.match(new RegExp(`--${name}:\\s*(\\d+)px;`));
    return match === null ? null : Number(match[1]);
  };

  it('uses the same page metrics', () => {
    expect({
      headerHeight: px('header-height'),
      eventLogHeight: px('log-height'),
      eventLogCollapsedHeight: px('log-collapsed-height'),
      leftColumnWidth: px('left-width'),
      rightColumnWidth: px('right-width'),
      gap: px('gap'),
      panelTitleHeight: px('panel-title'),
      panelPadding: px('panel-padding'),
      panelBorder: px('panel-border'),
    }).toEqual({ ...LAYOUT });
  });

  it('uses the system font stack and loads no fonts or remote images', () => {
    expect(css).toMatch(/font-family:\s*system-ui/);
    expect(css).not.toMatch(/@font-face|@import|url\(/);
  });
});
