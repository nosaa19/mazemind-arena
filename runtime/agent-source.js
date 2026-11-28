// Agent source checks (architecture "Agent source checks"; AC-20, AC-30). Pure functions over the student's text.
//
// The browser rejects files over 256 KB before reading them (browser/files); the session re-checks here, because
// the size it is given is only a claim. The ES-module hint is added to a syntax-error message when the text holds
// a static `import` or `export` statement, which is a syntax error in a classic script (AC-20).
import { ERROR_MESSAGE_MAX_LENGTH, MAX_STUDENT_FILE_BYTES } from '../engine/contract/constants.js';

/** A static import or export statement at the start of a line; `import(` and identifiers such as `important` do not match. */
const ES_MODULE_SYNTAX = /^\s*(import|export)\s+[\w{*"']/m;

export const ES_MODULE_HINT = 'ES modules are not supported';

/**
 * Number of bytes `text` takes as UTF-8. A lone surrogate counts as 3 bytes (U+FFFD), as TextEncoder writes it.
 * @param {string} text
 * @returns {number}
 */
export function utf8ByteLength(text) {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xDC00 && d <= 0xDFFF) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * The authoritative size check (AC-30): both the declared size and the text's own UTF-8 length must be within
 * MAX_STUDENT_FILE_BYTES.
 * @param {string} text
 * @param {number | null | undefined} declaredSize `File.size` in bytes, when known
 * @returns {{ ok: true, bytes: number } | { ok: false, error: { code: 'file_too_large', message: string, details: { size: number, max: number } } }}
 */
export function checkAgentSize(text, declaredSize) {
  const bytes = utf8ByteLength(text);
  const size = Number.isInteger(declaredSize) && declaredSize > bytes ? declaredSize : bytes;
  if (size > MAX_STUDENT_FILE_BYTES) {
    return {
      ok: false,
      error: {
        code: 'file_too_large',
        message: `The file is ${size} bytes; the limit is ${MAX_STUDENT_FILE_BYTES} bytes (256 KB).`,
        details: { size, max: MAX_STUDENT_FILE_BYTES },
      },
    };
  }
  return { ok: true, bytes };
}

/**
 * @param {unknown} text
 * @returns {boolean} the text has a static `import` or `export` statement
 */
export function hasEsModuleSyntax(text) {
  return typeof text === 'string' && ES_MODULE_SYNTAX.test(text);
}

/**
 * @param {string} text
 * @param {number} [max]
 * @returns {string} at most `max` characters
 */
export function truncateMessage(text, max = ERROR_MESSAGE_MAX_LENGTH) {
  const value = typeof text === 'string' ? text : String(text);
  return value.length > max ? value.slice(0, max) : value;
}

/**
 * The message for an executor `onError` reported before the student's top-level code finished: a syntax error,
 * in practice. Lines are student-relative (the executor subtracts `studentLineOffset`, api-contract §H.1). Firefox
 * reports no line (ADR-004 fallback F-S10), which gives "Syntax error (line unknown)".
 * @param {{ message: string, line: number | null }} err
 * @param {string} text the student's script
 * @returns {string}
 */
export function describeSyntaxError(err, text) {
  const line = err !== null && typeof err === 'object' && Number.isInteger(err.line) && err.line > 0 ? err.line : null;
  const detail = err !== null && typeof err === 'object' && typeof err.message === 'string' ? err.message.trim() : '';
  let message = line === null ? 'Syntax error (line unknown)' : `Syntax error on line ${line}`;
  if (detail !== '') message += `: ${detail}`;
  if (hasEsModuleSyntax(text)) {
    message += `. ${ES_MODULE_HINT}: remove import and export statements and define decideMove at the top level.`;
  }
  return truncateMessage(message);
}
