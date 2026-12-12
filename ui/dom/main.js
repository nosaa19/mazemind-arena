// Bootstrap (architecture "Control flow" §1; AC-16, AC-17, AC-45, AC-58, AC-90).
//
// 1. Remove the static boot notice. (Opened from disk, this module never runs, so the notice stays.)
// 2. Generate the page-load seed, read the bundled maps and the examples (with their SHA-256), all bundled at
//    build time: nothing is fetched at run time.
// 3. Build the session on the browser clock, scheduler and Worker executor, and the map library on localStorage.
// 4. Mount every panel once, subscribe, and repaint at most once per animation frame.
import { createSession } from '../../runtime/index.js';
import { DEFAULT_MAP_ID, parseMapFile } from '../../engine/index.js';
import { createBrowserClock } from '../../browser/platform/clock.js';
import { createBrowserScheduler } from '../../browser/platform/scheduler.js';
import { createWorkerExecutorFactory } from '../../browser/sandbox/worker-executor.js';
import { createLocalStoragePort } from '../../browser/storage/local-storage.js';
import { sha256Hex } from '../../browser/files/read-file.js';
import catalog from '../../examples/catalog.json';
import { createEventStore } from '../model/event-store.js';
import { createLibrary } from '../model/library.js';
import { syncPointerState } from '../model/pointer-mode.js';
import { createAppContext } from './app-context.js';
import { el } from './dom.js';
import { createFrameLoop } from './frame-loop.js';
import { installShortcuts } from './shortcuts.js';
import { mountConfirmDialog } from './dialogs/confirm.js';
import { mountMapNameDialog } from './dialogs/map-name.js';
import { mountNewMapDialog } from './dialogs/new-map.js';
import { mountSettingsDialog } from './dialogs/settings.js';
import { mountGameStatus } from './panels/game-status.js';
import { mountGmControls } from './panels/gm-controls.js';
import { mountHeader } from './panels/header.js';
import { mountMapPreview } from './panels/map-preview.js';
import { mountMapTools } from './panels/map-tools.js';
import { mountDocsDialog } from './dialogs/docs.js';
import { mountEventLog } from './panels/event-log.js';
import { mountMaze } from './panels/maze.js';
import { mountPlayers } from './panels/players.js';

const EXAMPLE_SOURCES = import.meta.glob('/examples/*.js', { query: '?raw', import: 'default', eager: true });
const MAP_SOURCES = import.meta.glob('/maps/*.json', { query: '?raw', import: 'default', eager: true });

/** maps/<id>.json → { id, map }, the default map first, then by id in code-unit order. */
function bundledMaps() {
  const maps = [];
  for (const [path, text] of Object.entries(MAP_SOURCES)) {
    const id = path.replace(/^.*\//, '').replace(/\.json$/, '');
    const parsed = parseMapFile(text);
    if (parsed.ok) maps.push({ id, map: { ...parsed.map, name: parsed.map.name ?? id } });
  }
  maps.sort((a, b) => {
    if (a.id === DEFAULT_MAP_ID) return -1;
    if (b.id === DEFAULT_MAP_ID) return 1;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });
  return maps;
}

/** The catalogue examples with their text and SHA-256 (null when this browser cannot hash: not a secure context). */
async function examples() {
  const out = [];
  for (const entry of catalog.examples) {
    const text = EXAMPLE_SOURCES[`/examples/${entry.file}`];
    if (typeof text !== 'string') continue;
    let sha256;
    try {
      sha256 = await sha256Hex(text);
    } catch {
      sha256 = null;
    }
    out.push({ id: entry.id, role: entry.role, name: entry.name, file: entry.file, text, sha256 });
  }
  return out;
}

/** The starter files a visitor can download (random moves, commented): role, text and the name to save it as. */
function starters() {
  return (catalog.starters ?? [])
    .map((entry) => ({ role: entry.role, file: entry.download, text: EXAMPLE_SOURCES[`/examples/${entry.file}`] }))
    .filter((entry) => typeof entry.text === 'string');
}

function container(id) {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`index.html is missing #${id}`);
  return node;
}

function showFailure(error) {
  const app = document.getElementById('app');
  const message = error instanceof Error ? error.message : String(error);
  const notice = el('div', { class: 'boot-failure', attrs: { role: 'alert' } }, [
    el('h1', { text: 'MazeMind Arena could not start' }),
    el('p', { text: message }),
  ]);
  if (app !== null) app.replaceChildren(notice);
  else document.body.append(notice);
}

async function boot() {
  document.getElementById('boot-notice')?.remove();

  const bundled = bundledMaps();
  const initial = bundled.find((b) => b.id === DEFAULT_MAP_ID) ?? bundled[0];
  if (initial === undefined) throw new Error('No bundled map could be read.');
  // AC-16: a random uint32 seed at page load, from the main thread's native generator.
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const session = createSession({
    clock: createBrowserClock(),
    scheduler: createBrowserScheduler(),
    executorFactory: createWorkerExecutorFactory(),
    initialMap: initial.map,
    initialMapMeta: { name: initial.map.name, origin: 'bundled', bundledId: initial.id },
    seed,
  });
  const library = createLibrary({ storage: createLocalStoragePort(), bundled });
  const eventStore = createEventStore();
  const repositoryUrl = __APP_REPOSITORY_URL__;

  const panels = [];
  let ctx = null;
  const loop = createFrameLoop((now) => render(now), { onError: (error) => ctx?.reportRenderError(error) });
  ctx = createAppContext({
    session, library, eventStore, examples: await examples(), starters: starters(), bundled, repositoryUrl, markDirty: loop.markDirty,
  });

  ctx.dialogs.confirm = mountConfirmDialog();
  ctx.dialogs.settings = mountSettingsDialog(ctx);
  ctx.dialogs.newMap = mountNewMapDialog();
  ctx.dialogs.mapName = mountMapNameDialog();

  ctx.dialogs.docs = mountDocsDialog({ repositoryUrl });
  const header = mountHeader(container('app-header'), { repositoryUrl });
  header.onDocs(ctx.dialogs.docs);
  panels.push(
    { name: 'header', panel: header },
    { name: 'game-status', panel: mountGameStatus(container('panel-game-status')) },
    { name: 'players', panel: mountPlayers(container('panel-players'), ctx) },
    { name: 'map-preview', panel: mountMapPreview(container('panel-map-preview'), ctx) },
    { name: 'maze', panel: mountMaze(container('panel-maze'), ctx) },
    { name: 'gm-controls', panel: mountGmControls(container('panel-gm-controls'), ctx) },
    { name: 'map-tools', panel: mountMapTools(container('panel-map-tools'), ctx) },
    { name: 'event-log', panel: mountEventLog(container('panel-event-log'), ctx) },
  );

  /**
   * One frame: read the view once, derive the controls once, let every panel patch what changed. A panel that
   * throws is reported once and the others still draw.
   */
  function render(now) {
    const view = session.getView();
    ctx.ui.setPointer(syncPointerState(ctx.ui.pointer, view.lifecycle));
    const frame = { view, controls: ctx.controls(), now };
    let again = false;
    for (const { panel } of panels) {
      try {
        again = panel.update(frame) === true || again;
      } catch (error) {
        ctx.reportRenderError(error);
      }
    }
    return again;
  }

  session.subscribe({
    onChange: () => loop.markDirty(),
    onEvents: (events) => ctx.dispatchEvents(events),
  });
  installShortcuts(ctx);
  // Dispose only when the page is really going away. A page entering the back/forward cache (persisted) is
  // frozen, not unloaded: its session must survive, and on restore it only needs a repaint.
  globalThis.addEventListener('pagehide', (event) => {
    if (!event.persisted) session.dispose();
  });
  globalThis.addEventListener('pageshow', (event) => {
    if (event.persisted) loop.markDirty();
  });
  document.getElementById('app')?.removeAttribute('aria-busy');
  loop.markDirty();
  return ctx;
}

boot().catch(showFailure);
