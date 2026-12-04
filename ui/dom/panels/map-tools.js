// Map Editing Tools (AC-34 to AC-36, AC-40 to AC-42, AC-47, AC-70, AC-86, AC-87).
// - Six tools (Wall, Path, Food, Power Pellet, Runner spawn, Virus spawn) and three modes (Draw, Erase, Fill).
//   The selected tool and mode are always marked; choosing one puts the maze in Edit mode, and Esc (or "Inspect")
//   goes back. Modes are unavailable for the placement tools.
// - Map actions: New, Save, Save as, Import, Export and Undo. Save and Save as store the authored map after a
//   Start; a map is always named before it is saved (decision E-5); exporting an unnamed map asks for the name to
//   write into the file and leaves the working map unnamed (decision F-4). Replacing a map with unsaved changes,
//   or a saved map of the same name, asks first in a <dialog>.
// - The validation list, and one polite status message per rejected edit.
import { serializeMapFile } from '../../../engine/index.js';
import { downloadText } from '../../../browser/files/download.js';
import { readFromInput, readMapFile } from '../../../browser/files/read-file.js';
import { copyName, exportFileName, workingMapBadge } from '../../model/library.js';
import {
  cancelPointerMode, modeOptions, pointerModeLabel, selectMode, selectTool, toolOptions,
} from '../../model/pointer-mode.js';
import { importRejectedMessage, rejectionMessage, validationList, validationSummary } from '../../model/validation-messages.js';
import { controlButton, el, panelFrame, reasonLine, setClass, setHidden, setText, statusRegion } from '../dom.js';
import { icon } from '../icons.js';

const TOOL_ICONS = Object.freeze({
  WALL: 'wall', PATH: 'path', FOOD: 'food', POWER: 'power', RUNNER_SPAWN: 'runnerSpawn', VIRUS_SPAWN: 'virusSpawn',
});
const MODE_ICONS = Object.freeze({ draw: 'draw', erase: 'erase', fill: 'fill' });
/** At most two issues per code (spawn_on_wall for each role), nine codes: ten slots cover every case. */
const ISSUE_SLOTS = 10;

/**
 * @param {HTMLElement} container
 * @param {ReturnType<import('../app-context.js').createAppContext>} ctx
 */
export function mountMapTools(container, ctx) {
  const { body } = panelFrame(container, { title: 'Map Editing Tools' });
  const { session, library } = ctx;
  const status = statusRegion();

  function report(result, what, success = '') {
    if (result.ok) status.show(success);
    else status.show(`${what}: ${result.error.message}`);
    ctx.markDirty();
  }

  // --- working map ----------------------------------------------------------------------------------------------
  const mapName = el('span', { class: 'working-name' });
  const badge = el('span', { class: 'badge' });
  const working = el('p', { class: 'working-map' }, [el('span', { class: 'working-label', text: 'Working map: ' }), mapName, ' ', badge]);

  // --- pointer mode, tools and modes ----------------------------------------------------------------------------
  const modeLabel = el('span', { class: 'pointer-mode-label' });
  const inspect = controlButton({
    label: 'Inspect',
    icon: icon('inspect'),
    className: 'btn btn-small',
    title: 'Back to Inspect (Esc)',
    onClick: () => ctx.ui.setPointer(cancelPointerMode(ctx.ui.pointer)),
  });
  const pointerRow = el('div', { class: 'pointer-row' }, [el('span', { class: 'pointer-prefix', text: 'Pointer: ' }), modeLabel, inspect.el]);

  const toolReasons = reasonLine();
  const toolButtons = toolOptions(ctx.ui.pointer, 'ready').map((tool) => {
    const button = controlButton({
      label: tool.label,
      icon: icon(TOOL_ICONS[tool.id]),
      className: 'btn btn-tool',
      onClick: () => ctx.ui.setPointer(selectTool(ctx.ui.pointer, tool.id, session.getView().lifecycle)),
    });
    toolReasons.track(button, 'Tools');
    return { id: tool.id, button };
  });
  const modeButtons = modeOptions(ctx.ui.pointer, 'ready').map((mode) => {
    const button = controlButton({
      label: mode.label,
      icon: icon(MODE_ICONS[mode.id]),
      className: 'btn btn-segment',
      onClick: () => ctx.ui.setPointer(selectMode(ctx.ui.pointer, mode.id, session.getView().lifecycle)),
    });
    toolReasons.track(button, 'Modes');
    return { id: mode.id, button };
  });
  const toolsGroup = el('div', { class: 'control-group', attrs: { role: 'group', 'aria-label': 'Tile tools' } }, [
    el('h3', { class: 'group-title', text: 'Tile tools' }),
    el('div', { class: 'tool-grid' }, toolButtons.map((t) => t.button.el)),
  ]);
  const modesGroup = el('div', { class: 'control-group', attrs: { role: 'group', 'aria-label': 'Modes' } }, [
    el('h3', { class: 'group-title', text: 'Modes' }),
    el('div', { class: 'segmented-buttons' }, modeButtons.map((m) => m.button.el)),
    toolReasons.el,
  ]);

  // --- actions --------------------------------------------------------------------------------------------------
  const importInput = el('input', { class: 'visually-hidden', attrs: { type: 'file', accept: '.json,application/json', tabindex: -1, 'aria-hidden': 'true' } });

  async function confirmIfNeeded(control) {
    if (control.confirm === null || control.confirm === undefined) return true;
    return ctx.dialogs.confirm(control.confirm);
  }

  async function newMap() {
    const control = ctx.controls().newMap;
    if (!control.enabled || !(await confirmIfNeeded(control))) return;
    const size = await ctx.dialogs.newMap();
    if (size === null) return;
    const now = ctx.controls().newMap;
    if (!now.enabled) {
      status.show(`New map: ${now.reason}.`);
      return;
    }
    report(session.newMap(size.width, size.height), 'New map', `New ${size.width}×${size.height} map. Place both spawns and some food, then Save as to name it.`);
  }

  /** Writes the authored map under `name`, asking before replacing an existing saved map. */
  async function persist(name, overwrite) {
    let result = library.save(name, session.getAuthoredMap(), { overwrite });
    if (!result.ok && result.error.code === 'confirm_overwrite') {
      const ok = await ctx.dialogs.confirm({ title: 'Replace saved map?', message: result.error.message, confirmLabel: 'Replace', destructive: true });
      if (!ok) return;
      result = library.save(name, session.getAuthoredMap(), { overwrite: true });
    }
    if (!result.ok) {
      status.show(result.error.code === 'name_reserved' ? `${result.error.message} Use Save as.` : result.error.message);
      return;
    }
    session.markSaved(result.name);
    session.logUiEvent('map_saved', { name: result.name });
    ctx.ui.libraryChanged();
    ctx.ui.selectEntry(result.id);
    status.show(`Saved “${result.name}”.`);
  }

  function askSaveName(initial) {
    const suggestion = initial === null || initial === '' ? ''
      : (library.isReserved(initial) ? copyName(initial, (n) => library.isReserved(n) || library.checkSaveName(n).exists === true) : initial);
    return ctx.dialogs.mapName({
      title: 'Save as',
      note: 'The map is saved in this browser’s map library. After a Start, the map as you authored it is saved, with eaten food put back.',
      initial: suggestion,
      confirmLabel: 'Save',
      validate: (name) => {
        const checked = library.checkSaveName(name);
        return checked.ok ? null : checked.error.message;
      },
    });
  }

  async function save(asNew) {
    const controls = ctx.controls();
    const control = asNew ? controls.saveAs : controls.save;
    if (!control.enabled) return;
    const view = session.getView();
    if (asNew || control.needsName) {
      const name = await askSaveName(view.workingMap.name);
      if (name !== null) await persist(name, false);
      return;
    }
    await persist(view.workingMap.name, control.overwrite === true);
  }

  async function exportMap() {
    const control = ctx.controls().export;
    if (!control.enabled) return;
    let name = session.getView().workingMap.name;
    if (control.needsName) {
      // F-4: ask for the name to write into this file; the working map itself stays unnamed.
      name = await ctx.dialogs.mapName({
        title: 'Export map',
        note: 'This map has no name yet. Choose the name to write into the exported file. Use Save as to name the map itself.',
        initial: '',
        confirmLabel: 'Export',
      });
      if (name === null) return;
    }
    const fileName = exportFileName(name);
    const result = downloadText(fileName, serializeMapFile({ ...session.getAuthoredMap(), name }));
    if (!result.ok) {
      status.show(result.error.message);
      return;
    }
    session.logUiEvent('map_exported', { name, fileName });
    status.show(`Exported “${name}” as ${fileName}.`);
  }

  async function importMap() {
    const control = ctx.controls().importMap;
    if (!control.enabled || !(await confirmIfNeeded(control))) return;
    importInput.click();
  }
  importInput.addEventListener('change', async () => {
    const fileName = importInput.files !== null && importInput.files.length > 0 ? importInput.files[0].name : '';
    const read = await readFromInput(importInput, readMapFile);
    if (!read.ok) {
      if (read.error.code !== 'no_file') status.show(importRejectedMessage(fileName, read.error));
      return;
    }
    const control = ctx.controls().importMap;
    if (!control.enabled) {
      status.show(`Import: ${control.reason}.`);
      return;
    }
    const result = session.importMap(read.text, read.name);
    if (!result.ok) status.show(importRejectedMessage(read.name, result.error));
    else status.show(`Imported “${session.getView().workingMap.name}” from ${read.name}.`);
    ctx.markDirty();
  });

  ctx.actions.undo = () => {
    const control = ctx.controls().undo;
    if (!control.enabled) {
      status.show(`Undo: ${control.reason}.`);
      return;
    }
    report(session.undo(), 'Undo');
  };

  const actions = {
    newMap: controlButton({ label: 'New', icon: icon('newMap'), className: 'btn btn-small', onClick: newMap }),
    save: controlButton({ label: 'Save', icon: icon('save'), className: 'btn btn-small', onClick: () => save(false) }),
    saveAs: controlButton({ label: 'Save as', icon: icon('saveAs'), className: 'btn btn-small', onClick: () => save(true) }),
    importMap: controlButton({ label: 'Import', icon: icon('importMap'), className: 'btn btn-small', onClick: importMap }),
    export: controlButton({ label: 'Export', icon: icon('exportMap'), className: 'btn btn-small', onClick: exportMap }),
    undo: controlButton({ label: 'Undo', icon: icon('undo'), className: 'btn btn-small', title: 'Undo the last stroke or fill (Ctrl+Z / Cmd+Z)', onClick: () => ctx.actions.undo() }),
  };
  const actionReasons = reasonLine();
  for (const a of Object.values(actions)) actionReasons.track(a);
  const actionsGroup = el('div', { class: 'control-group' }, [
    el('h3', { class: 'group-title', text: 'Map' }),
    el('div', { class: 'button-row button-row-3' }, Object.values(actions).map((a) => a.el)),
    actionReasons.el,
    importInput,
  ]);

  // --- validation -----------------------------------------------------------------------------------------------
  const summary = el('p', { class: 'validation-summary' });
  const slots = [];
  const list = el('ul', { class: 'validation-list' });
  for (let i = 0; i < ISSUE_SLOTS; i += 1) {
    const severity = el('span', { class: 'badge' });
    const text = el('span', { class: 'issue-text' });
    const item = el('li', { class: 'issue', hidden: true }, [severity, ' ', text]);
    list.append(item);
    slots.push({ item, severity, text });
  }
  const validationGroup = el('div', { class: 'control-group', attrs: { role: 'group', 'aria-label': 'Map validation' } }, [
    el('h3', { class: 'group-title', text: 'Validation' }),
    summary,
    list,
  ]);

  // The status line sits right under the map actions (New, Save, Import, Export, Undo), above the validation list.
  body.append(working, pointerRow, toolsGroup, modesGroup, actionsGroup, status.el, validationGroup);

  // One polite message per rejection (AC-35); the cells are kept for the maze outline (FE-13).
  ctx.onEvents((events) => {
    for (const event of events) {
      if (event.category !== 'gm' || !['edit', 'undo', 'spawn_move'].includes(event.type)) continue;
      const message = rejectionMessage(event);
      if (message === null) continue;
      status.show(message);
      const p = event.payload;
      const cells = Array.isArray(p.rejectedCells) && p.rejectedCells.length > 0
        ? p.rejectedCells.map(([x, y]) => [x, y])
        : (p.to !== undefined && p.to !== null ? [[p.to.x, p.to.y]] : []);
      ctx.ui.setRejection({ seq: event.seq, cells, message });
    }
  });

  return {
    /** @param {{ view: import('../../../engine/contract/types.js').SessionView, controls: ReturnType<import('../../model/controls.js').controlStates> }} frame */
    update({ view, controls }) {
      const b = workingMapBadge(view.workingMap);
      setText(mapName, b.name);
      setText(badge, b.badge);
      setClass(badge, 'badge-modified', b.badge === 'Modified');

      const pointer = ctx.ui.pointer;
      setText(modeLabel, pointerModeLabel(pointer));
      inspect.update({ enabled: pointer.kind !== 'inspect', reason: 'Already in Inspect' });

      const tools = toolOptions(pointer, view.lifecycle);
      for (const [i, tool] of tools.entries()) {
        const button = toolButtons[i].button;
        button.update({ enabled: tool.enabled, reason: tool.reason, pressed: tool.selected });
        setClass(button.el, 'is-active', tool.active);
      }
      const modes = modeOptions(pointer, view.lifecycle);
      for (const [i, mode] of modes.entries()) {
        const button = modeButtons[i].button;
        button.update({ enabled: mode.enabled, reason: mode.reason, pressed: mode.selected });
        setClass(button.el, 'is-active', mode.active);
      }
      toolReasons.refresh();

      for (const [key, action] of Object.entries(actions)) action.update(controls[key]);
      actionReasons.refresh();

      setText(summary, validationSummary(view.validation));
      setClass(summary, 'has-errors', view.validation.errors.length > 0);
      const items = validationList(view.validation);
      for (const [i, slot] of slots.entries()) {
        const item = items[i];
        setHidden(slot.item, item === undefined);
        if (item === undefined) continue;
        setText(slot.severity, item.severityLabel);
        setClass(slot.severity, 'badge-error', item.severity === 'error');
        setClass(slot.severity, 'badge-warning', item.severity === 'warning');
        setText(slot.text, item.text);
      }
    },
  };
}
