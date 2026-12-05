// Reading local files (AC-30, AC-41, AC-42; decision E-10).
//
// - The size cap is checked on `File.size` (bytes) **before** anything is read: 262,144 bytes for a student
//   algorithm, 1,048,576 bytes for a map file. An oversized file is never opened.
// - A student file's SHA-256 (lowercase hex of its UTF-8 text) identifies it in the match record. It uses
//   crypto.subtle, which exists on localhost and HTTPS.
// - readFromInput() resets the <input type="file"> value after every read, successful or not, so picking the same
//   file again reads it again.
// Nothing is sent anywhere; the text stays in memory only.
import { MAX_MAP_FILE_BYTES, MAX_STUDENT_FILE_BYTES } from '../../engine/contract/constants.js';

const fail = (code, message, details) => ({ ok: false, error: details === undefined ? { code, message } : { code, message, details } });

function formatBytes(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Lowercase hex SHA-256 of the UTF-8 encoding of `text`.
 * @param {string} text
 * @returns {Promise<string>}
 */
export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  let hex = '';
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

async function readText(file) {
  try {
    return { ok: true, text: await file.text() };
  } catch {
    return fail('read_failed', `“${file.name}” could not be read.`);
  }
}

function isFile(file) {
  return file !== null && typeof file === 'object' && typeof file.size === 'number' && typeof file.text === 'function';
}

/**
 * Reads a student algorithm into an AgentSelection of kind "file" (api-contract §E.4).
 * @param {File} file
 * @returns {Promise<{ ok: true, selection: { kind: 'file', name: string, size: number, text: string, sha256: string } }
 *   | { ok: false, error: { code: string, message: string, details?: object } }>}
 */
export async function readStudentFile(file) {
  if (!isFile(file)) return fail('no_file', 'No file was chosen.');
  if (file.size > MAX_STUDENT_FILE_BYTES) {
    return fail('file_too_large', `“${file.name}” is ${formatBytes(file.size)} bytes; an algorithm can be at most 256 KB (${formatBytes(MAX_STUDENT_FILE_BYTES)} bytes).`,
      { size: file.size, max: MAX_STUDENT_FILE_BYTES });
  }
  const read = await readText(file);
  if (!read.ok) return read;
  let sha256;
  try {
    sha256 = await sha256Hex(read.text);
  } catch {
    return fail('hash_failed', 'This browser cannot fingerprint the file here (crypto.subtle is unavailable). Open the app from localhost.');
  }
  return { ok: true, selection: { kind: 'file', name: file.name, size: file.size, text: read.text, sha256 } };
}

/**
 * Reads a map file for `session.importMap(text, fileName)`.
 * @param {File} file
 * @returns {Promise<{ ok: true, name: string, text: string } | { ok: false, error: { code: string, message: string, details?: object } }>}
 *   An oversized file gives code `too_large`, the same code the map parser uses (§C).
 */
export async function readMapFile(file) {
  if (!isFile(file)) return fail('no_file', 'No file was chosen.');
  if (file.size > MAX_MAP_FILE_BYTES) {
    return fail('too_large', `The file is ${formatBytes(file.size)} bytes; a map file can be at most 1 MB (${formatBytes(MAX_MAP_FILE_BYTES)} bytes).`,
      { size: file.size, max: MAX_MAP_FILE_BYTES });
  }
  const read = await readText(file);
  if (!read.ok) return read;
  return { ok: true, name: file.name, text: read.text };
}

/**
 * Reads the first file of an <input type="file"> with `read`, then resets the input's value whatever happened
 * (AC-30: the same file can be picked again). A cancelled picker gives `no_file`.
 * @template R
 * @param {{ files: ArrayLike<File> | null, value: string }} input
 * @param {(file: File) => Promise<R>} read   readStudentFile or readMapFile
 * @returns {Promise<R | { ok: false, error: { code: 'no_file', message: string } }>}
 */
export async function readFromInput(input, read) {
  try {
    const file = input.files !== null && input.files !== undefined && input.files.length > 0 ? input.files[0] : null;
    if (file === null) return fail('no_file', 'No file was chosen.');
    return await read(file);
  } finally {
    input.value = '';
  }
}
