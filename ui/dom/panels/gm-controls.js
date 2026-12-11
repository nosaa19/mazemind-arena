// GM Controls (AC-11, AC-12, AC-15, AC-49 to AC-52, AC-65, AC-71, AC-89): grouped controls in the layout
// reference's style.
// - Lifecycle: a large Pause/Resume toggle ("Pausing…" while a pause is pending), then Start, Step, Restart and
//   Stop. Stop, and Restart while Running or Paused, ask in a <dialog>; the game keeps ticking underneath.
// - Simulation speed: 0.25× … 4×, in every state.
// - Per agent: Teleport (enters Teleport-target mode on the maze), Freeze and Manual control, with pending labels
//   ("Freezing…") until the toggle applies at the next boundary. The Virus row has a "Virus 1–4" picker: its three
//   controls act on the picked Virus.
// - Settings (a <dialog>) and the "Keyboard shortcuts" switch for the P key (WCAG 2.1.4).
// Unavailable controls stay focusable with aria-disabled and show their reason. Nothing is rebuilt after mount.
import { ROLES, SPEEDS } from '../../../engine/contract/constants.js';
import { virusChoices } from '../../model/controls.js';
import { agentLabel } from '../../model/format.js';
import { rejectionMessage } from '../../model/validation-messages.js';
import { startTeleport } from '../../model/pointer-mode.js';
import { controlButton, el, panelFrame, reasonLine, setAttr, setClass, setHidden, setText, statusRegion, uid } from '../dom.js';
import { icon } from '../icons.js';

const ROLE_NAMES = Object.freeze({ runner: 'Runner', virus: 'Virus' });

/**
 * @param {HTMLElement} container
 * @param {ReturnType<import('../app-context.js').createAppContext>} ctx
 */
export function mountGmControls(container, ctx) {
  const { body } = panelFrame(container, { title: 'GM Controls' });
  const status = statusRegion();
  const session = ctx.session;

  function report(result, what) {
    if (result.ok) status.clear();
    else status.show(`${what}: ${result.error.message}`);
    ctx.markDirty();
  }

  /** Runs a lifecycle command after its confirmation dialog, re-checking that it is still available. */
  async function confirmThen(name, what, run) {
    const control = ctx.controls()[name];
    if (!control.enabled) return;
    if (control.confirm !== null && control.confirm !== undefined) {
      const ok = await ctx.dialogs.confirm(control.confirm);
      if (!ok) return;
      const now = ctx.controls()[name];
      if (!now.enabled) {
        status.show(`${what}: ${now.reason}.`);
        ctx.markDirty();
        return;
      }
    }
    report(run(), what);
  }

  // --- lifecycle ------------------------------------------------------------------------------------------------
  const pauseIcon = icon('pause');
  const resumeIcon = icon('play');
  const pauseToggle = controlButton({
    label: 'Pause',
    icon: null,
    className: 'btn btn-primary btn-large',
    onClick: () => ctx.actions.togglePause(),
  });
  pauseToggle.el.prepend(pauseIcon, resumeIcon);
  ctx.actions.togglePause = () => {
    const control = ctx.controls().pauseResume;
    if (!control.enabled || control.action === null) return;
    report(control.action === 'pause' ? session.pause() : session.resume(), control.action === 'pause' ? 'Pause' : 'Resume');
  };

  const start = controlButton({ label: 'Start', icon: icon('play'), onClick: () => confirmThen('start', 'Start', () => session.start()) });
  const step = controlButton({ label: 'Step', icon: icon('step'), onClick: () => confirmThen('step', 'Step', () => session.step()) });
  const restart = controlButton({ label: 'Restart', icon: icon('restart'), onClick: () => confirmThen('restart', 'Restart', () => session.restart()) });
  const stop = controlButton({ label: 'Stop', icon: icon('stop'), className: 'btn btn-danger', onClick: () => confirmThen('stop', 'Stop', () => session.stop()) });
  const lifecycleReasons = reasonLine();
  for (const c of [pauseToggle, start, step, restart, stop]) lifecycleReasons.track(c);
  const lifecycleGroup = el('div', { class: 'control-group' }, [
    pauseToggle.el,
    el('div', { class: 'button-row button-row-4' }, [start.el, step.el, restart.el, stop.el]),
    lifecycleReasons.el,
  ]);

  // --- speed ----------------------------------------------------------------------------------------------------
  const speedName = uid('speed');
  const speedInputs = SPEEDS.map((speed) => {
    const input = el('input', { attrs: { type: 'radio', name: speedName, value: String(speed), id: uid('speed-option') } });
    input.addEventListener('change', () => {
      if (input.checked) report(session.setSpeed(speed), 'Speed');
    });
    return input;
  });
  const speedGroup = el('fieldset', { class: 'control-group segmented' }, [
    el('legend', { class: 'group-title', text: 'Simulation speed' }),
    el('div', { class: 'segmented-options' }, speedInputs.map((input) => el('label', { class: 'segment', attrs: { for: input.id } }, [input, el('span', { text: `${input.value}×` })]))),
  ]);

  // --- agents ---------------------------------------------------------------------------------------------------
  const agentReasons = reasonLine();
  const agentControls = {};
  const nameOf = (role, index) => (role === 'runner' ? 'the Runner' : agentLabel('virus', index));
  // The Virus picker: which Virus the Virus row's controls act on. Its options follow the number of Viruses.
  const virusPicker = el('select', {
    class: 'virus-picker',
    attrs: { id: uid('virus-picker'), 'aria-label': 'Virus to control' },
    on: { change: (event) => ctx.ui.setVirusIndex(Number(event.target.value)) },
  });
  let pickerCount = 0;
  const agentRows = ROLES.map((role) => {
    const teleport = controlButton({
      label: 'Teleport',
      icon: icon('teleport'),
      className: 'btn btn-small',
      onClick: () => {
        const view = session.getView();
        const control = ctx.controls().teleport[role];
        ctx.ui.setPointer(startTeleport(ctx.ui.pointer, role, view.lifecycle, control.index));
        if (ctx.maze !== null && ctx.ui.pointer.kind === 'teleport') ctx.maze.focus();
      },
    });
    const freeze = controlButton({
      label: 'Freeze',
      icon: icon('freeze'),
      className: 'btn btn-small',
      onClick: () => {
        const control = ctx.controls().freeze[role];
        if (control.enabled) report(session.setFrozen(role, control.nextOn, control.index), `Freeze ${nameOf(role, control.index)}`);
      },
    });
    const manual = controlButton({
      label: 'Take control',
      icon: icon('manual'),
      className: 'btn btn-small',
      onClick: () => {
        const control = ctx.controls().manual[role];
        if (!control.enabled) return;
        const result = session.setManual(role, control.nextOn, control.index);
        report(result, `Manual control of ${nameOf(role, control.index)}`);
        // AC-52: turning manual control on moves focus to the maze, where the steering keys work.
        if (result.ok && control.nextOn && ctx.maze !== null) ctx.maze.focus();
      },
    });
    agentReasons.track(teleport, 'Teleport');
    agentReasons.track(freeze, 'Freeze');
    agentReasons.track(manual, 'Manual control');
    agentControls[role] = { teleport, freeze, manual };
    const name = role === 'virus'
      ? el('span', { class: 'agent-name' }, [icon(role), virusPicker])
      : el('span', { class: 'agent-name' }, [icon(role), el('span', { text: ROLE_NAMES[role] })]);
    return el('div', { class: `agent-row role-${role}`, attrs: { role: 'group', 'aria-label': ROLE_NAMES[role] } }, [
      name, teleport.el, freeze.el, manual.el,
    ]);
  });
  const agentGroup = el('div', { class: 'control-group' }, [
    el('h3', { class: 'group-title', text: 'Agents' }),
    ...agentRows,
    agentReasons.el,
  ]);

  // --- settings and shortcuts -------------------------------------------------------------------------------------
  const settings = controlButton({ label: 'Settings', icon: icon('settings'), className: 'btn btn-small', onClick: () => ctx.dialogs.settings() });
  const shortcutsLabel = el('span', { class: 'switch-label', text: 'Keyboard shortcuts (P)' });
  const shortcuts = el('button', {
    class: 'switch',
    attrs: { type: 'button', role: 'switch', 'aria-checked': 'true' },
    on: { click: () => ctx.ui.setShortcutsEnabled(!ctx.ui.shortcutsEnabled) },
  }, [el('span', { class: 'switch-track', attrs: { 'aria-hidden': 'true' } }, [el('span', { class: 'switch-thumb' })]), shortcutsLabel]);
  const settingsNote = el('p', { class: 'group-note', hidden: true });
  const extrasGroup = el('div', { class: 'control-group' }, [
    el('div', { class: 'button-row' }, [settings.el, shortcuts]),
    settingsNote,
  ]);

  // The status line sits right under the lifecycle buttons, at the top of the column where it is always in view;
  // agent messages (teleport, steering) appear just above the agent controls.
  body.append(lifecycleGroup, status.el, speedGroup, agentGroup, extrasGroup);

  // Rejected teleports and steering get one polite message (AC-50).
  ctx.onEvents((events) => {
    for (const event of events) {
      if (event.category !== 'gm' || (event.type !== 'teleport' && event.type !== 'manual_direction')) continue;
      const message = rejectionMessage(event);
      if (message !== null) status.show(message);
    }
  });

  return {
    /** @param {{ view: import('../../../engine/contract/types.js').SessionView, controls: ReturnType<import('../../model/controls.js').controlStates> }} frame */
    update({ view, controls }) {
      const pr = controls.pauseResume;
      pauseToggle.update({ enabled: pr.enabled, reason: pr.reason, label: pr.label });
      setHidden(pauseIcon, pr.action === 'resume');
      setHidden(resumeIcon, pr.action !== 'resume');
      setAttr(pauseToggle.el, 'aria-busy', pr.pending ? 'true' : null);
      start.update(controls.start);
      step.update(controls.step);
      restart.update(controls.restart);
      stop.update(controls.stop);
      lifecycleReasons.refresh();

      for (const input of speedInputs) {
        const checked = Number(input.value) === view.speed;
        if (input.checked !== checked) input.checked = checked;
      }

      const count = virusChoices(view);
      if (count !== pickerCount) {
        pickerCount = count;
        virusPicker.replaceChildren(...Array.from({ length: count }, (_, i) => el('option', { attrs: { value: String(i) }, text: agentLabel('virus', i) })));
      }
      if (virusPicker.value !== String(controls.virusIndex)) virusPicker.value = String(controls.virusIndex);
      if (ctx.ui.virusIndex !== controls.virusIndex) ctx.ui.setVirusIndex(controls.virusIndex);

      const pointer = ctx.ui.pointer;
      for (const role of ROLES) {
        const c = agentControls[role];
        const t = controls.teleport[role];
        const teleporting = pointer.kind === 'teleport' && pointer.role === role && (role === 'runner' || pointer.index === t.index);
        c.teleport.update({ enabled: t.enabled, reason: t.reason, label: t.label, pressed: teleporting });
        // Freeze and Manual name the action they take ("Unfreeze", "Release control"), so they are not
        // aria-pressed toggles (a pressed "Unfreeze" reads backwards); the on state is a visual mark plus the label.
        const f = controls.freeze[role];
        c.freeze.update({ enabled: f.enabled, reason: f.reason, label: f.label });
        setClass(c.freeze.el, 'is-on', f.pressed);
        setAttr(c.freeze.el, 'aria-busy', f.pending ? 'true' : null);
        const m = controls.manual[role];
        c.manual.update({ enabled: m.enabled, reason: m.reason, label: m.label });
        setClass(c.manual.el, 'is-on', m.pressed);
        setAttr(c.manual.el, 'aria-busy', m.pending ? 'true' : null);
      }
      agentReasons.refresh();

      settings.update({ enabled: true, label: controls.settings.editable ? 'Settings' : 'View settings' });
      setText(settingsNote, controls.settings.editable ? '' : `${controls.settings.lockedReason}.`);
      setHidden(settingsNote, controls.settings.editable);
      setAttr(shortcuts, 'aria-checked', String(ctx.ui.shortcutsEnabled));
    },
  };
}
