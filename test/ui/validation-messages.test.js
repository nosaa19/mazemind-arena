// FE-1: one message for each map issue, reject reason and import error (AC-35, AC-40, AC-42, AC-50).
import { describe, expect, it } from 'vitest';
import { MAP_ISSUE_CODES, MAP_PARSE_ERROR_CODES, REJECT_REASONS } from '../../engine/contract/constants.js';
import { createBlankMap, validateMap } from '../../engine/index.js';
import {
  hasParseErrorText, hasRejectReasonText, importRejectedMessage, MAP_ISSUE_CODE_LIST, mapErrorsReason, mapIssueMessage,
  parseErrorText, rejectionMessage, rejectReasonText, validationList, validationSummary,
} from '../../ui/model/validation-messages.js';
import { logEvent } from './fixtures.js';

const issue = (code, extra = {}) => ({ code, severity: MAP_ISSUE_CODES.errors.includes(code) ? 'error' : 'warning', role: null, count: null, cells: null, ...extra });

describe('map issue messages (AC-40)', () => {
  it('cover every MAP_ISSUE_CODES entry with a distinct sentence', () => {
    expect(MAP_ISSUE_CODE_LIST).toEqual([...MAP_ISSUE_CODES.errors, ...MAP_ISSUE_CODES.warnings]);
    const messages = MAP_ISSUE_CODE_LIST.map((code) => mapIssueMessage(issue(code, { role: 'runner', count: 3 })));
    for (const [i, message] of messages.entries()) {
      expect(message, MAP_ISSUE_CODE_LIST[i]).toMatch(/^[A-Z0-9].*\.$/);
      expect(message).not.toMatch(/^Map problem/);
    }
    expect(new Set(messages).size).toBe(messages.length);
  });

  it('use the issue role and count', () => {
    expect(mapIssueMessage(issue('spawn_on_wall', { role: 'runner' }))).toBe('The Runner spawn is on a Wall.');
    expect(mapIssueMessage(issue('spawn_on_wall', { role: 'virus' }))).toBe('The Virus spawn is on a Wall.');
    expect(mapIssueMessage(issue('unreachable_food', { count: 1 }))).toBe("1 food cell can't be reached from the Runner spawn.");
    expect(mapIssueMessage(issue('unreachable_food', { count: 12 }))).toBe("12 food cells can't be reached from the Runner spawn.");
    expect(mapIssueMessage(issue('size_out_of_bounds'))).toBe('The map must be from 5×5 to 31×31 cells.');
  });

  it('still say something for an unknown code', () => {
    expect(mapIssueMessage(issue('mystery'))).toBe('Map problem: mystery.');
  });

  it('list errors before warnings, in the engine order, with their cells', () => {
    const blank = createBlankMap(7, 7);
    const list = validationList(validateMap(blank));
    expect(list.map((i) => i.code)).toEqual(['runner_spawn_missing', 'virus_spawn_missing', 'no_food']);
    expect(list.every((i) => i.severity === 'error' && i.severityLabel === 'Error')).toBe(true);
    const mixed = validationList({ errors: [issue('no_food')], warnings: [issue('unreachable_food', { count: 2, cells: [[1, 1], [2, 2]] })] });
    expect(mixed.map((i) => [i.severityLabel, i.cells.length])).toEqual([['Error', 0], ['Warning', 2]]);
    expect(validationSummary({ errors: [issue('no_food')], warnings: [issue('unreachable_food')] })).toBe('1 error, 1 warning');
    expect(validationSummary({ errors: [], warnings: [] })).toBe('No problems');
  });

  it('give the Start reason with the error count (AC-49)', () => {
    expect(mapErrorsReason(2)).toBe('Fix 2 map errors');
    expect(mapErrorsReason(1)).toBe('Fix 1 map error');
  });
});

describe('reject reasons and import errors', () => {
  it('every REJECT_REASONS and MAP_PARSE_ERROR_CODES entry has its own text', () => {
    for (const reason of REJECT_REASONS) expect(hasRejectReasonText(reason), reason).toBe(true);
    for (const code of MAP_PARSE_ERROR_CODES) expect(hasParseErrorText(code), code).toBe(true);
    expect(new Set(REJECT_REASONS.map(rejectReasonText)).size).toBe(REJECT_REASONS.length);
    expect(new Set(MAP_PARSE_ERROR_CODES.map(parseErrorText)).size).toBe(MAP_PARSE_ERROR_CODES.length);
    expect(rejectReasonText('some_new_reason')).toBe('some new reason');
  });

  it('a rejected import names the file and prefers the engine message', () => {
    expect(importRejectedMessage('x.json', { code: 'map_parse_error', message: 'Unknown tile character at (3, 1); use # _ . or o.', details: { code: 'unknown_tile' } }))
      .toBe('Import of “x.json” rejected: Unknown tile character at (3, 1); use # _ . or o.');
    expect(importRejectedMessage('big.json', { code: 'too_large', message: '' })).toContain('larger than 1 MB');
  });
});

describe('one status message per rejection (AC-35, AC-50, AC-87)', () => {
  it('a stroke with some rejected cells gives one message with the reasons', () => {
    const event = logEvent('gm', 'edit', {
      seq: 3, kind: 'stroke', tile: 'WALL', cells: [[2, 2, 'PATH', 'WALL']], rejectedCells: [[1, 1, 'spawn_cell'], [5, 5, 'spawn_cell']],
      outcome: 'applied', reason: null,
    });
    expect(rejectionMessage(event)).toBe("Wall stroke: 2 cells rejected (a Wall can't go on a spawn cell).");
  });

  it('a fully rejected fill, undo, teleport, spawn move and steering each give one message', () => {
    expect(rejectionMessage(logEvent('gm', 'edit', {
      kind: 'fill', tile: 'WALL', cells: [], rejectedCells: [[1, 1, 'spawn_cell']], outcome: 'rejected', reason: 'all_cells_rejected',
    }))).toBe("Wall fill rejected: a Wall can't go on a spawn cell.");
    expect(rejectionMessage(logEvent('gm', 'undo', { cells: [], rejectedCells: [], outcome: 'rejected', reason: 'nothing_to_undo' })))
      .toBe('Undo rejected: nothing to undo.');
    expect(rejectionMessage(logEvent('gm', 'teleport', { role: 'runner', from: { x: 1, y: 1 }, to: { x: 4, y: 4 }, outcome: 'rejected', reason: 'occupied' })))
      .toBe('Teleport of the Runner to (4, 4) rejected: the cell is taken (the Runner and a Virus never share a cell).');
    expect(rejectionMessage(logEvent('gm', 'spawn_move', { role: 'virus', from: { x: 1, y: 1 }, to: { x: 0, y: 0 }, outcome: 'rejected', reason: 'wall' })))
      .toBe('Virus spawn move to (0, 0) rejected: the target is a Wall.');
    expect(rejectionMessage(logEvent('gm', 'manual_direction', { role: 'virus', action: 'UP', outcome: 'rejected', reason: 'not_manual' })))
      .toBe('Steering the Virus rejected: that agent is not under manual control.');
  });

  it('applied interventions and other events give none', () => {
    expect(rejectionMessage(logEvent('gm', 'edit', { kind: 'stroke', tile: 'WALL', cells: [[1, 1, 'PATH', 'WALL']], rejectedCells: [], outcome: 'applied', reason: null }))).toBeNull();
    expect(rejectionMessage(logEvent('gm', 'teleport', { role: 'runner', outcome: 'applied', reason: null }))).toBeNull();
    expect(rejectionMessage(logEvent('game', 'capture', {}))).toBeNull();
    expect(rejectionMessage(null)).toBeNull();
  });
});
