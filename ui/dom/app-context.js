// The app context shared by the panels: the session and library, the page-level UI state (pointer mode,
// keyboard-shortcuts switch, library selection, the last rejection), the dialogs, and a fan-out for log events.
//
// UI state lives only here and in ui/model values; nothing is persisted (data-model §1: UI preferences are not).
// Every change marks the frame loop dirty, so the next frame shows it.
import { controlStates } from '../model/controls.js';
import { createPointerState } from '../model/pointer-mode.js';

/**
 * @param {object} deps
 * @param {import('../../engine/contract/types.js').Session} deps.session
 * @param {ReturnType<import('../model/library.js').createLibrary>} deps.library
 * @param {ReturnType<import('../model/event-store.js').createEventStore>} deps.eventStore
 * @param {Array<{ id: string, role: 'runner' | 'virus', name: string, file: string, text: string, sha256: string | null }>} deps.examples
 * @param {Array<{ role: 'runner' | 'virus', file: string, text: string }>} [deps.starters] the random-move starter files
 *   to download, saved under `file`
 * @param {Array<{ id: string, map: import('../../engine/contract/types.js').MapData }>} deps.bundled
 * @param {string} deps.repositoryUrl
 * @param {() => void} deps.markDirty
 */
export function createAppContext({ session, library, eventStore, examples, starters = [], bundled, repositoryUrl, markDirty }) {
  const eventListeners = new Set();
  let renderErrorLogged = false;
  let pointer = createPointerState();
  let shortcutsEnabled = true;
  let virusIndex = 0;
  let libraryVersion = 0;
  let selectedEntryId = null;
  let lastRejection = null;

  const ctx = {
    session,
    library,
    eventStore,
    examples,
    starters,
    bundled,
    repositoryUrl,
    markDirty,

    /** Controls for the view as it is right now (used at click time, so a stale frame never sends a command). */
    controls() {
      return controlStates(session.getView(), { libraryAvailable: library.available, virusIndex });
    },

    ui: {
      /** @returns {import('../model/pointer-mode.js').PointerState} */
      get pointer() {
        return pointer;
      },
      setPointer(next) {
        if (next === pointer) return;
        pointer = next;
        markDirty();
      },
      get shortcutsEnabled() {
        return shortcutsEnabled;
      },
      /** The Virus picked in GM Controls (index); its Teleport, Freeze and Manual controls act on it. */
      get virusIndex() {
        return virusIndex;
      },
      setVirusIndex(index) {
        if (!Number.isInteger(index) || index < 0 || index === virusIndex) return;
        virusIndex = index;
        markDirty();
      },
      setShortcutsEnabled(on) {
        shortcutsEnabled = on === true;
        markDirty();
      },
      /** Increments whenever the library contents change, so Map Preview re-reads it. */
      get libraryVersion() {
        return libraryVersion;
      },
      libraryChanged() {
        libraryVersion += 1;
        markDirty();
      },
      get selectedEntryId() {
        return selectedEntryId;
      },
      selectEntry(id) {
        if (id === selectedEntryId) return;
        selectedEntryId = id;
        markDirty();
      },
      /** The latest rejected cells (for the maze outline, FE-13): { seq, cells: Array<[x, y]>, message }. */
      get lastRejection() {
        return lastRejection;
      },
      setRejection(rejection) {
        lastRejection = rejection;
        markDirty();
      },
    },

    /** Dialog openers, filled in by main.js once the dialogs are mounted. */
    dialogs: {
      /** @type {(spec: { title: string, message: string, confirmLabel: string, destructive?: boolean }) => Promise<boolean>} */
      confirm: async () => false,
      /** @type {() => void} */
      settings: () => {},
      /** @type {() => Promise<{ width: number, height: number } | null>} */
      newMap: async () => null,
      /** @type {(options: object) => Promise<string | null>} */
      mapName: async () => null,
      /** @type {(() => void) | null} the in-app Algorithm API docs; null until mounted (links then open the file) */
      docs: null,
    },

    /** Shared actions, filled in by the panels that own them (the keyboard shortcuts call these too). */
    actions: {
      /** @type {() => void} */
      togglePause: () => {},
      /** @type {() => void} */
      undo: () => {},
    },

    /**
     * The maze panel's hooks, set by ui/dom/panels/maze.js (FE-13).
     * @type {{ hasFocus(): boolean, focus(): void, cursor(): { x: number, y: number } | null,
     *          grid(): { width: number, height: number } | null, handle(command: object): void } | null}
     */
    maze: null,

    /**
     * A frame or the maze renderer threw (AC-48): logged once as a System `render_error`, so a broken frame
     * cannot flood the Event Log. The next frame draws normally.
     */
    reportRenderError(error) {
      if (renderErrorLogged) return;
      renderErrorLogged = true;
      const message = error instanceof Error ? error.message : String(error);
      session.logUiEvent('render_error', { message });
    },

    /** Subscribes to log events (after they are stored). Returns an unsubscribe function. */
    onEvents(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },

    /** Called by main.js for every events batch the session delivers. */
    dispatchEvents(events) {
      eventStore.append(events);
      for (const listener of eventListeners) listener(events);
      markDirty();
    },
  };
  return ctx;
}
