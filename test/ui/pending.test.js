// FE-1: pending interventions — "Freezing…" / "Unfreezing…" and the pending stroke cells (AC-37, AC-51, AC-84).
import { describe, expect, it } from 'vitest';
import { controlStates } from '../../ui/model/controls.js';
import { freezeToggle, manualToggle, pendingEditCells, pendingSummary, teleportLabel } from '../../ui/model/pending.js';
import { createTestSession } from '../support/fake-time.js';
import { makeView, pendingEntry, slowGame } from './fixtures.js';

describe('freezeToggle (AC-51)', () => {
  it('reads Freeze / Unfreeze from the agent, and requests the opposite', () => {
    expect(freezeToggle(makeView('running'), 'runner')).toEqual({ pressed: false, pending: false, label: 'Freeze', nextOn: true });
    const frozen = makeView('running', { game: { virus: { frozen: true } } });
    expect(freezeToggle(frozen, 'virus')).toEqual({ pressed: true, pending: false, label: 'Unfreeze', nextOn: false });
  });

  it('shows "Freezing…" and "Unfreezing…" until the toggle applies', () => {
    const freezing = makeView('running', { pending: [pendingEntry(1, 'freeze', { role: 'runner', on: true })] });
    expect(freezeToggle(freezing, 'runner')).toEqual({ pressed: false, pending: true, label: 'Freezing…', nextOn: false });
    expect(freezeToggle(freezing, 'virus').pending).toBe(false);
    const unfreezing = makeView('running', {
      game: { runner: { frozen: true } },
      pending: [pendingEntry(4, 'freeze', { role: 'runner', on: false })],
    });
    expect(freezeToggle(unfreezing, 'runner')).toEqual({ pressed: true, pending: true, label: 'Unfreezing…', nextOn: true });
  });

  it('the latest queued toggle wins', () => {
    const view = makeView('running', {
      pending: [pendingEntry(1, 'freeze', { role: 'runner', on: true }), pendingEntry(2, 'freeze', { role: 'runner', on: false })],
    });
    expect(freezeToggle(view, 'runner')).toMatchObject({ label: 'Unfreezing…', nextOn: true });
  });

  it('feeds the Freeze control', () => {
    const view = makeView('running', { pending: [pendingEntry(1, 'freeze', { role: 'virus', on: true })] });
    expect(controlStates(view).freeze.virus).toMatchObject({ enabled: true, label: 'Freezing…', pending: true });
  });
});

describe('manualToggle and teleportLabel (AC-50, AC-52)', () => {
  it('label the pending state', () => {
    const view = makeView('running', {
      game: { virus: { manual: true } },
      pending: [pendingEntry(1, 'manual', { role: 'runner', on: true }), pendingEntry(2, 'teleport', { role: 'virus', cells: [[3, 4]] })],
    });
    expect(manualToggle(view, 'runner')).toEqual({ pressed: false, pending: true, label: 'Taking control…', nextOn: false });
    expect(manualToggle(view, 'virus')).toEqual({ pressed: true, pending: false, label: 'Release control', nextOn: false });
    expect(teleportLabel(view, 'virus')).toEqual({ pending: true, label: 'Teleporting…' });
    expect(teleportLabel(view, 'runner')).toEqual({ pending: false, label: 'Teleport' });
  });
});

describe('pending stroke cells (AC-84)', () => {
  it('outlines queued strokes and fills, de-duplicated in seq order', () => {
    const view = makeView('running', {
      pending: [
        pendingEntry(1, 'stroke', { cells: [[1, 1], [2, 1], [3, 1]] }),
        pendingEntry(2, 'freeze', { role: 'runner', on: true }),
        pendingEntry(3, 'stroke', { cells: [[3, 1], [3, 2]] }),
        pendingEntry(4, 'fill', { cells: [[9, 9]] }),
        pendingEntry(5, 'teleport', { role: 'runner', cells: [[5, 5]] }),
        pendingEntry(6, 'undo'),
      ],
    });
    expect(pendingEditCells(view)).toEqual([[1, 1], [2, 1], [3, 1], [3, 2], [9, 9]]);
    const summary = pendingSummary(view);
    expect(summary.count).toBe(6);
    expect(summary.undo).toBe(true);
    expect(summary.roles.runner).toMatchObject({ freeze: true, teleport: [5, 5], manual: null });
    expect(summary.roles.virus).toMatchObject({ freeze: null, teleport: null });
  });

  it('nothing is pending without entries', () => {
    expect(pendingEditCells(makeView('ready'))).toEqual([]);
    expect(pendingSummary(makeView('paused')).count).toBe(0);
  });
});

describe('with a real session', () => {
  it('a freeze issued mid-tick is "Freezing…" until the next boundary, then the agent is frozen', () => {
    const t = slowGame();
    t.midTick();
    const result = t.session.setFrozen('runner', true);
    expect(result).toMatchObject({ ok: true, mode: 'queued' });
    expect(freezeToggle(t.view(), 'runner')).toMatchObject({ pending: true, label: 'Freezing…' });
    const stroke = t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[3, 3], [4, 3]] });
    expect(stroke.mode).toBe('queued');
    expect(pendingEditCells(t.view())).toEqual([[3, 3], [4, 3]]);

    // It stays pending through the tick in progress and applies at the next boundary.
    t.runToTick(t.view().game.tick + 1);
    expect(freezeToggle(t.view(), 'runner').label).toBe('Freezing…');
    t.time.runUntil(() => t.view().pending.length === 0);
    expect(t.eventsOf('gm', 'freeze')).toHaveLength(1);
    expect(freezeToggle(t.view(), 'runner')).toEqual({ pressed: true, pending: false, label: 'Unfreeze', nextOn: false });
    expect(pendingEditCells(t.view())).toEqual([]);
  });

  it('nothing is pending while Paused (immediate) or in Ready (session edit, seq null — R-2)', () => {
    const t = createTestSession();
    const ready = t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[1, 1]] });
    expect(ready).toEqual({ ok: true, seq: null, mode: 'session' });
    expect(t.session.undo()).toEqual({ ok: true, seq: null, mode: 'session' });
    expect(pendingSummary(t.view()).count).toBe(0);
    t.session.start();
    t.runToTick(1);
    t.session.pause();
    t.runUntilLifecycle('paused');
    expect(t.session.setFrozen('virus', true).mode).toBe('immediate');
    expect(freezeToggle(t.view(), 'virus')).toMatchObject({ pressed: true, pending: false });
  });
});
