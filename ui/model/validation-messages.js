// Messages for map validation issues, rejected interventions and rejected imports (AC-35, AC-40, AC-42, AC-50).
//
// One sentence per code, in plain English, safe to show and to read out in a polite status region. Every code in
// MAP_ISSUE_CODES, REJECT_REASONS and MAP_PARSE_ERROR_CODES has an entry; an unknown code still gets a sentence.
import {
  MAP_ISSUE_CODES, MAP_MAX_SIZE, MAP_MIN_SIZE, MAP_PARSE_ERROR_CODES, MAX_MAP_FILE_BYTES, REJECT_REASONS,
} from '../../engine/contract/constants.js';
import { agentLabel, formatCell, formatInteger, plural, roleLabel, tileLabel } from './format.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/** Map issue code → message builder. The issue carries `role`, `count` and `cells` (MapIssue). */
const ISSUE_MESSAGES = Object.freeze({
  size_out_of_bounds: () => `The map must be from ${MAP_MIN_SIZE}×${MAP_MIN_SIZE} to ${MAP_MAX_SIZE}×${MAP_MAX_SIZE} cells.`,
  runner_spawn_missing: () => 'Place a Runner spawn.',
  virus_spawn_missing: () => 'Place a Virus spawn.',
  spawn_on_wall: (issue) => `The ${issue.role === null ? 'spawn' : `${roleLabel(issue.role)} spawn`} is on a Wall.`,
  spawns_same_cell: () => 'The Runner and Virus spawns are on the same cell.',
  no_food: () => 'Add at least one Food or Power Pellet.',
  no_reachable_food: () => 'No food can be reached from the Runner spawn.',
  unreachable_food: (issue) => `${issue.count === null ? 'Some food' : plural(issue.count, 'food cell')} can't be reached from the Runner spawn.`,
  runner_unreachable_from_virus: () => "The Runner spawn can't be reached from the Virus spawn.",
});

/** Every code in MAP_ISSUE_CODES, errors first (the order validateMap reports them in). */
export const MAP_ISSUE_CODE_LIST = Object.freeze([...MAP_ISSUE_CODES.errors, ...MAP_ISSUE_CODES.warnings]);

/**
 * @param {import('../../engine/contract/types.js').MapIssue} issue
 * @returns {string}
 */
export function mapIssueMessage(issue) {
  const code = issue !== null && typeof issue === 'object' ? issue.code : undefined;
  if (typeof code === 'string' && hasOwn(ISSUE_MESSAGES, code)) {
    return ISSUE_MESSAGES[code]({ role: issue.role ?? null, count: issue.count ?? null, cells: issue.cells ?? null });
  }
  return `Map problem: ${String(code)}.`;
}

/**
 * The validation list shown in Map Editing Tools (AC-40): errors, then warnings, in the engine's order.
 * @param {{ errors: import('../../engine/contract/types.js').MapIssue[], warnings: import('../../engine/contract/types.js').MapIssue[] }} validation
 * @returns {Array<{ code: string, severity: 'error' | 'warning', severityLabel: string, text: string, cells: Array<[number, number]> }>}
 */
export function validationList(validation) {
  const items = [];
  for (const issue of validation.errors) items.push(listItem(issue, 'error'));
  for (const issue of validation.warnings) items.push(listItem(issue, 'warning'));
  return items;
}

function listItem(issue, severity) {
  return Object.freeze({
    code: issue.code,
    severity,
    severityLabel: severity === 'error' ? 'Error' : 'Warning',
    text: mapIssueMessage(issue),
    cells: Array.isArray(issue.cells) ? issue.cells : [],
  });
}

/** A one-line summary for the validation list header: "2 errors, 1 warning" or "No problems". */
export function validationSummary(validation) {
  const e = validation.errors.length;
  const w = validation.warnings.length;
  if (e === 0 && w === 0) return 'No problems';
  const parts = [];
  if (e > 0) parts.push(plural(e, 'error'));
  if (w > 0) parts.push(plural(w, 'warning'));
  return parts.join(', ');
}

/** The Start button's disabled reason while the map has errors (AC-40, AC-49): "Fix 2 map errors". */
export function mapErrorsReason(count) {
  return `Fix ${formatInteger(count)} map error${count === 1 ? '' : 's'}`;
}

/** Reject reason (engine and runtime, REJECT_REASONS) → a short clause. */
const REJECT_TEXT = Object.freeze({
  out_of_bounds: 'outside the map',
  spawn_cell: "a Wall can't go on a spawn cell",
  no_free_cell: 'no free cell to move the agent to',
  all_cells_rejected: 'every cell was rejected',
  wall: 'the target is a Wall',
  other_spawn: "the other agent's spawn is there",
  occupied: 'the cell is taken (the Runner and a Virus never share a cell)',
  nothing_to_undo: 'nothing to undo',
  not_manual: 'that agent is not under manual control',
});

/** @param {string | null} reason */
export function rejectReasonText(reason) {
  if (typeof reason === 'string' && hasOwn(REJECT_TEXT, reason)) return REJECT_TEXT[reason];
  return reason === null || reason === undefined ? 'rejected' : String(reason).replace(/_/g, ' ');
}

/** True for every REJECT_REASONS entry (used by the tests to prove the table is complete). */
export function hasRejectReasonText(reason) {
  return REJECT_REASONS.includes(reason) && hasOwn(REJECT_TEXT, reason);
}

/** The distinct per-cell reasons of a rejectedCells list, as clauses, in first-seen order. */
function cellReasons(rejectedCells) {
  const seen = [];
  for (const cell of rejectedCells) {
    const text = rejectReasonText(Array.isArray(cell) ? cell[2] : null);
    if (!seen.includes(text)) seen.push(text);
  }
  return seen.join('; ');
}

const STROKE_KIND = Object.freeze({ stroke: 'stroke', fill: 'fill' });

/**
 * One status message for a gm intervention event that was rejected, or that had some cells rejected (AC-35,
 * AC-50, AC-87). Null when the event needs no message (it applied in full, or it is not an intervention).
 * @param {import('../../engine/contract/types.js').LogEvent} event
 * @returns {string | null}
 */
export function rejectionMessage(event) {
  if (event === null || typeof event !== 'object' || event.category !== 'gm') return null;
  const p = event.payload ?? {};
  const rejected = p.outcome === 'rejected';
  const rejectedCells = Array.isArray(p.rejectedCells) ? p.rejectedCells : [];
  switch (event.type) {
    case 'edit': {
      const what = `${tileLabel(p.tile)} ${hasOwn(STROKE_KIND, p.kind) ? STROKE_KIND[p.kind] : 'edit'}`;
      if (rejected) return `${what} rejected: ${rejectedCells.length > 0 ? cellReasons(rejectedCells) : rejectReasonText(p.reason)}.`;
      if (rejectedCells.length > 0) return `${what}: ${plural(rejectedCells.length, 'cell')} rejected (${cellReasons(rejectedCells)}).`;
      return null;
    }
    case 'undo':
      if (rejected) return `Undo rejected: ${rejectedCells.length > 0 ? cellReasons(rejectedCells) : rejectReasonText(p.reason)}.`;
      if (rejectedCells.length > 0) return `Undo: ${plural(rejectedCells.length, 'cell')} not restored (${cellReasons(rejectedCells)}).`;
      return null;
    case 'spawn_move':
      return rejected ? `${roleLabel(p.role)} spawn move to ${formatCell(p.to)} rejected: ${rejectReasonText(p.reason)}.` : null;
    case 'teleport':
      return rejected ? `Teleport of ${p.role === 'runner' ? 'the Runner' : agentLabel(p.role, Number.isInteger(p.index) ? p.index : null)} to ${formatCell(p.to)} rejected: ${rejectReasonText(p.reason)}.` : null;
    case 'manual_direction':
      return rejected ? `Steering the ${roleLabel(p.role)} rejected: ${rejectReasonText(p.reason)}.` : null;
    default:
      return null;
  }
}

/** Map import parse error code (§C) → a sentence. */
const PARSE_TEXT = Object.freeze({
  too_large: `The file is larger than 1 MB (${formatInteger(MAX_MAP_FILE_BYTES)} bytes).`,
  invalid_json: 'The file is not valid JSON.',
  not_an_object: 'The file must contain a JSON object.',
  unsupported_format_version: 'The file has an unsupported formatVersion; this build reads version 1.',
  invalid_dimensions: `Width and height must be whole numbers from ${MAP_MIN_SIZE} to ${MAP_MAX_SIZE}.`,
  invalid_rows: '"rows" must have one string per row, each as long as the map is wide.',
  unknown_tile: 'The map uses an unknown tile character; use # _ . or o.',
  invalid_spawn: 'A spawn is not a whole-number cell inside the map.',
});

/** @param {string} code a MAP_PARSE_ERROR_CODES entry */
export function parseErrorText(code) {
  return typeof code === 'string' && hasOwn(PARSE_TEXT, code) ? PARSE_TEXT[code] : 'The map file could not be read.';
}

/** True for every MAP_PARSE_ERROR_CODES entry. */
export function hasParseErrorText(code) {
  return MAP_PARSE_ERROR_CODES.includes(code) && hasOwn(PARSE_TEXT, code);
}

/**
 * The status message for a rejected import (AC-42), from the `importMap` error result or the file adapter's
 * `too_large` result. The engine's own message is specific (it names the cell of an unknown tile), so it is used
 * when present.
 * @param {string} fileName
 * @param {{ code: string, message?: string, details?: { code?: string } }} error
 */
export function importRejectedMessage(fileName, error) {
  const code = error !== null && typeof error === 'object'
    ? (error.code === 'map_parse_error' && error.details !== undefined ? error.details.code : error.code)
    : undefined;
  const detail = typeof error?.message === 'string' && error.message !== '' ? error.message : parseErrorText(code);
  return `Import of “${fileName}” rejected: ${detail}`;
}
