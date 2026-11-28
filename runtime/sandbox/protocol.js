// Sandbox wire protocol v1 (api-contract §H.2; AC-26). The host decides: every sandbox → host message is
// validated field by field here, and anything that fails is a protocol error that the agent host discards.
//
// Validation reads own properties only and returns a fresh message holding the known fields, so nothing the
// sandbox attached (extra keys, odd prototypes) reaches the rest of the runtime.
import {
  ACTIONS, CONSOLE_CHARS_PER_LINE, CONSOLE_LINES_PER_TICK, ERROR_MESSAGE_MAX_LENGTH, PROTOCOL_VERSION,
} from '../../engine/contract/constants.js';

export const SANDBOX_MESSAGE_TYPES = Object.freeze(['evaluated', 'booted', 'decision', 'console', 'console_dropped']);
export const CONSOLE_LEVELS = Object.freeze(['log', 'info', 'warn', 'error', 'debug']);
export const BOOT_FAILURE_REASONS = Object.freeze(['load_error', 'missing_function', 'init_error']);
export const DECISION_FAILURE_REASONS = Object.freeze(['invalid_return', 'exception']);

/** Lockdown gap names are short global names; these caps only bound what a forged message can make us store. */
const MAX_LOCKDOWN_GAPS = 64;
const MAX_GAP_NAME_LENGTH = 200;

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const field = (obj, key) => (hasOwn(obj, key) ? obj[key] : undefined);

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const isBoolean = (v) => typeof v === 'boolean';
const isDuration = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isCappedString = (v, max) => typeof v === 'string' && v.length <= max;
const isPositiveInteger = (v) => Number.isInteger(v) && v >= 1;

function reject(detail) {
  return { ok: false, detail };
}

/**
 * Validates one message received from a sandbox context.
 *
 * @param {unknown} data the message as delivered by the executor (already structured-cloned)
 * @param {{ gameGen: number, ctxGen: number, pendingReqId: number | null, lastReqId: number }} expected
 *   `pendingReqId` is the request awaiting a decision (null when there is none); `lastReqId` is the newest request
 *   sent to this context (0 before the first), which bounds the `reqId` of console lines.
 * @returns {{ ok: true, message: import('../../engine/contract/types.js').SandboxMessage } | { ok: false, detail: string }}
 */
export function validateSandboxMessage(data, expected) {
  try {
    return validate(data, expected);
  } catch {
    // Executors structured-clone every message, so getters cannot survive; this guards adapters that do not.
    return reject('unreadable message');
  }
}

function validate(data, expected) {
  if (!isPlainObject(data)) return reject('not a plain object');
  if (field(data, 'v') !== PROTOCOL_VERSION) return reject('wrong protocol version');
  const type = field(data, 'type');
  if (typeof type !== 'string' || !SANDBOX_MESSAGE_TYPES.includes(type)) return reject('unknown message type');
  if (field(data, 'gameGen') !== expected.gameGen) return reject('wrong gameGen');
  if (field(data, 'ctxGen') !== expected.ctxGen) return reject('wrong ctxGen');
  const envelope = { v: PROTOCOL_VERSION, type, gameGen: expected.gameGen, ctxGen: expected.ctxGen };
  switch (type) {
    case 'evaluated': return evaluated(data, envelope);
    case 'booted': return booted(data, envelope);
    case 'decision': return decision(data, envelope, expected);
    case 'console': return consoleLine(data, envelope, expected);
    default: return consoleDropped(data, envelope, expected);
  }
}

function evaluated(data, envelope) {
  const hasDecideMove = field(data, 'hasDecideMove');
  const hasInit = field(data, 'hasInit');
  const evalMs = field(data, 'evalMs');
  if (!isBoolean(hasDecideMove) || !isBoolean(hasInit)) return reject('evaluated: hasDecideMove and hasInit must be booleans');
  if (!isDuration(evalMs)) return reject('evaluated: evalMs must be a finite number >= 0');
  return { ok: true, message: { ...envelope, hasDecideMove, hasInit, evalMs } };
}

function booted(data, envelope) {
  const ok = field(data, 'ok');
  if (ok === true) {
    const hasInit = field(data, 'hasInit');
    const evalMs = field(data, 'evalMs');
    const initMs = field(data, 'initMs');
    const gaps = field(data, 'lockdownGaps');
    const rngMismatch = field(data, 'rngMismatch');
    if (!isBoolean(hasInit) || !isBoolean(rngMismatch)) return reject('booted: hasInit and rngMismatch must be booleans');
    if (!isDuration(evalMs)) return reject('booted: evalMs must be a finite number >= 0');
    if (initMs !== null && !isDuration(initMs)) return reject('booted: initMs must be null or a finite number >= 0');
    if (!Array.isArray(gaps) || gaps.length > MAX_LOCKDOWN_GAPS
      || !gaps.every((g) => isCappedString(g, MAX_GAP_NAME_LENGTH))) {
      return reject('booted: lockdownGaps must be an array of short strings');
    }
    return { ok: true, message: { ...envelope, ok: true, hasInit, evalMs, initMs, lockdownGaps: gaps.slice(), rngMismatch } };
  }
  if (ok === false) {
    const reason = field(data, 'reason');
    const message = field(data, 'message');
    const line = field(data, 'line');
    if (!BOOT_FAILURE_REASONS.includes(reason)) return reject('booted: unknown failure reason');
    if (!isCappedString(message, ERROR_MESSAGE_MAX_LENGTH)) return reject('booted: message must be a string of at most 500 characters');
    if (line !== null && !isPositiveInteger(line)) return reject('booted: line must be null or a positive integer');
    return { ok: true, message: { ...envelope, ok: false, reason, message, line } };
  }
  return reject('booted: ok must be a boolean');
}

function decision(data, envelope, expected) {
  const reqId = field(data, 'reqId');
  if (expected.pendingReqId === null || reqId !== expected.pendingReqId) return reject('decision: reqId does not match the pending request');
  const ok = field(data, 'ok');
  const elapsedMs = field(data, 'elapsedMs');
  if (!isDuration(elapsedMs)) return reject('decision: elapsedMs must be a finite number >= 0');
  if (ok === true) {
    const action = field(data, 'action');
    if (typeof action !== 'string' || !ACTIONS.includes(action)) return reject('decision: action is not one of the five actions');
    return { ok: true, message: { ...envelope, reqId, ok: true, action, elapsedMs } };
  }
  if (ok === false) {
    const reason = field(data, 'reason');
    const message = field(data, 'message');
    if (!DECISION_FAILURE_REASONS.includes(reason)) return reject('decision: unknown failure reason');
    if (!isCappedString(message, ERROR_MESSAGE_MAX_LENGTH)) return reject('decision: message must be a string of at most 500 characters');
    return { ok: true, message: { ...envelope, reqId, ok: false, reason, message, elapsedMs } };
  }
  return reject('decision: ok must be a boolean');
}

/** Console output belongs to boot (reqId null) or to a request already sent to this context. */
function consoleReqIdValid(reqId, expected) {
  return reqId === null || (isPositiveInteger(reqId) && reqId <= expected.lastReqId);
}

function consoleLine(data, envelope, expected) {
  const reqId = field(data, 'reqId');
  const level = field(data, 'level');
  const text = field(data, 'text');
  const truncated = field(data, 'truncated');
  if (!consoleReqIdValid(reqId, expected)) return reject('console: reqId is not a request sent to this context');
  if (!CONSOLE_LEVELS.includes(level)) return reject('console: unknown level');
  if (!isCappedString(text, CONSOLE_CHARS_PER_LINE)) return reject('console: text must be a string of at most 200 characters');
  if (!isBoolean(truncated)) return reject('console: truncated must be a boolean');
  return { ok: true, message: { ...envelope, reqId, level, text, truncated } };
}

function consoleDropped(data, envelope, expected) {
  const reqId = field(data, 'reqId');
  const count = field(data, 'count');
  if (!consoleReqIdValid(reqId, expected)) return reject('console_dropped: reqId is not a request sent to this context');
  if (!isPositiveInteger(count)) return reject('console_dropped: count must be a positive integer');
  return { ok: true, message: { ...envelope, reqId, count } };
}

// ---------------------------------------------------------------------------------------------------------------
// Host → sandbox messages
// ---------------------------------------------------------------------------------------------------------------

/**
 * @param {{ gameGen: number, ctxGen: number, mode: 'check' | 'game', studentKey: number, rngCheck: number,
 *           init: null | { observation: object } }} fields
 * @returns {import('../../engine/contract/types.js').HostMessage}
 */
export function bootMessage({ gameGen, ctxGen, mode, studentKey, rngCheck, init }) {
  return {
    v: PROTOCOL_VERSION, type: 'boot', gameGen, ctxGen, mode, studentKey, rngCheck,
    consoleLimits: { lines: CONSOLE_LINES_PER_TICK, chars: CONSOLE_CHARS_PER_LINE },
    init,
  };
}

/**
 * @param {{ gameGen: number, ctxGen: number, reqId: number, observation: object }} fields
 * @returns {import('../../engine/contract/types.js').HostMessage}
 */
export function decideMessage({ gameGen, ctxGen, reqId, observation }) {
  return { v: PROTOCOL_VERSION, type: 'decide', gameGen, ctxGen, reqId, observation };
}
