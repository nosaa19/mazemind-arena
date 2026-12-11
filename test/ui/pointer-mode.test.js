// FE-1: pointer modes — Inspect, Edit and Teleport target; Esc; teleport only while Running or Paused (AC-35, AC-86).
import { describe, expect, it } from 'vitest';
import { LIFECYCLE_STATES } from '../../engine/contract/constants.js';
import {
  cancelPointerMode, createPointerState, effectiveAction, modeOptions, MODES, PLACEMENT_MODE_REASON, pointerModeHint,
  pointerModeLabel, selectMode, selectTool, startTeleport, syncPointerState, teleportOffered, teleportTarget, toolOptions,
  TOOLS,
} from '../../ui/model/pointer-mode.js';

describe('the default mode', () => {
  it('is Inspect, with Wall and Draw selected so both stay marked', () => {
    const s = createPointerState();
    expect(s).toEqual({ kind: 'inspect', tool: 'WALL', mode: 'draw', role: null, index: 0 });
    expect(pointerModeLabel(s)).toBe('Inspect');
    expect(effectiveAction(s)).toBe('none'); // clicks in Inspect change nothing
    expect(pointerModeHint(s)).toBeNull();
    expect(Object.isFrozen(s)).toBe(true);
  });

  it('offers the six AC-35 tools and the three modes', () => {
    expect(TOOLS.map((t) => t.label)).toEqual(['Wall', 'Path', 'Food', 'Power Pellet', 'Runner spawn', 'Virus spawn']);
    expect(MODES.map((m) => m.label)).toEqual(['Draw', 'Erase', 'Fill']);
  });
});

describe('Edit', () => {
  it('choosing a tool enters Edit with that tool and keeps the mode', () => {
    let s = createPointerState();
    s = selectMode(s, 'erase', 'ready');
    expect(s).toMatchObject({ kind: 'edit', tool: 'WALL', mode: 'erase' });
    s = cancelPointerMode(s);
    s = selectTool(s, 'FOOD', 'ready');
    expect(s).toMatchObject({ kind: 'edit', tool: 'FOOD', mode: 'erase' });
    expect(pointerModeLabel(s)).toBe('Edit — Food · Erase');
    expect(effectiveAction(s)).toBe('erase');
  });

  it('labels every tool and mode combination', () => {
    let s = selectTool(createPointerState(), 'POWER', 'running');
    s = selectMode(s, 'fill', 'running');
    expect(pointerModeLabel(s)).toBe('Edit — Power Pellet · Fill');
    expect(pointerModeHint(s)).toContain('fill');
    s = selectTool(s, 'RUNNER_SPAWN', 'running');
    expect(pointerModeLabel(s)).toBe('Edit — Runner spawn');
    expect(effectiveAction(s)).toBe('place');
  });

  it('placement tools ignore modes: every mode is unavailable with a reason (no drag, no fill)', () => {
    const s = selectTool(createPointerState(), 'VIRUS_SPAWN', 'paused');
    expect(selectMode(s, 'fill', 'paused')).toBe(s);
    const modes = modeOptions(s, 'paused');
    expect(modes.every((m) => !m.enabled && m.reason === PLACEMENT_MODE_REASON)).toBe(true);
    expect(modes.find((m) => m.id === 'draw').selected).toBe(true); // still marked
  });

  it('tool and mode options mark the selection and the active state', () => {
    const inspect = createPointerState();
    expect(toolOptions(inspect, 'ready').find((t) => t.id === 'WALL')).toMatchObject({ selected: true, active: false, enabled: true });
    const edit = selectTool(inspect, 'PATH', 'ready');
    const tools = toolOptions(edit, 'ready');
    expect(tools.filter((t) => t.selected).map((t) => t.id)).toEqual(['PATH']);
    expect(tools.find((t) => t.id === 'PATH').active).toBe(true);
    expect(modeOptions(edit, 'ready').find((m) => m.id === 'draw')).toMatchObject({ selected: true, active: true, enabled: true });
  });

  it('is not available after the game ends', () => {
    const s = createPointerState();
    expect(selectTool(s, 'WALL', 'ended')).toBe(s);
    expect(selectMode(s, 'fill', 'ended')).toBe(s);
    expect(toolOptions(s, 'ended').every((t) => !t.enabled && t.reason !== null)).toBe(true);
  });

  it('ignores unknown tools and modes', () => {
    const s = createPointerState();
    expect(selectTool(s, 'LAVA', 'ready')).toBe(s);
    expect(selectMode(s, 'spray', 'ready')).toBe(s);
  });
});

describe('Teleport target', () => {
  it('is offered only while Running or Paused', () => {
    for (const lifecycle of LIFECYCLE_STATES) {
      const offered = lifecycle === 'running' || lifecycle === 'paused';
      expect(teleportOffered(lifecycle)).toBe(offered);
      const s = startTeleport(createPointerState(), 'runner', lifecycle);
      expect(s.kind, lifecycle).toBe(offered ? 'teleport' : 'inspect');
    }
  });

  it('names its agent, and choosing Teleport again for it cancels', () => {
    let s = startTeleport(createPointerState(), 'virus', 'running');
    expect(pointerModeLabel(s)).toBe('Teleport target — Virus 1');
    expect(effectiveAction(s)).toBe('teleport');
    s = startTeleport(s, 'runner', 'running');
    expect(pointerModeLabel(s)).toBe('Teleport target — Runner');
    s = startTeleport(s, 'runner', 'running');
    expect(s.kind).toBe('inspect');
  });

  it('a confirmed target gives one teleport command and returns to Inspect', () => {
    const s = startTeleport(createPointerState(), 'runner', 'paused');
    const result = teleportTarget(s, 4, 7);
    expect(result.command).toEqual({ kind: 'teleport', role: 'runner', index: 0, x: 4, y: 7 });
    expect(result.next.kind).toBe('inspect');
    expect(teleportTarget(createPointerState(), 4, 7)).toBeNull();
  });

  it('is dropped when the game leaves Running or Paused', () => {
    const s = startTeleport(createPointerState(), 'runner', 'running');
    expect(syncPointerState(s, 'paused')).toBe(s);
    expect(syncPointerState(s, 'ended').kind).toBe('inspect');
    expect(syncPointerState(s, 'ready').kind).toBe('inspect');
  });

  it('choosing a tool leaves Teleport target for Edit (exactly one mode at a time)', () => {
    const s = selectTool(startTeleport(createPointerState(), 'virus', 'running'), 'WALL', 'running');
    expect(s).toMatchObject({ kind: 'edit', role: null });
  });
});

describe('Esc', () => {
  it('returns every mode to Inspect and keeps the selected tool and mode', () => {
    const edit = selectMode(selectTool(createPointerState(), 'FOOD', 'ready'), 'fill', 'ready');
    expect(cancelPointerMode(edit)).toEqual({ kind: 'inspect', tool: 'FOOD', mode: 'fill', role: null, index: 0 });
    const teleport = startTeleport(createPointerState(), 'virus', 'paused');
    expect(cancelPointerMode(teleport).kind).toBe('inspect');
    const inspect = createPointerState();
    expect(cancelPointerMode(inspect)).toBe(inspect);
  });

  it('Edit is dropped when the game ends', () => {
    const edit = selectTool(createPointerState(), 'WALL', 'running');
    expect(syncPointerState(edit, 'running')).toBe(edit);
    expect(syncPointerState(edit, 'ended').kind).toBe('inspect');
    expect(syncPointerState(edit, 'ready')).toBe(edit);
  });
});
