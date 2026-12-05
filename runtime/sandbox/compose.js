// Sandbox script composer (api-contract §H.1, ADR-004). Pure: text in, text out.
//
// Both executors evaluate the identical output: the browser Worker executor from a Blob, and the Node `vm` test
// executor with vm.Script (AC-82). The student text sits inside a factory function that is textually outside the
// harness function, so student code cannot see harness locals.
//
// Lock down first (owner decision SB-1, 2026-11-22): the harness is curried. The composed script calls
// `agentHarness(self, rngAt)` first, which captures, locks down and starts listening, and only then evaluates the
// argument list that holds the student factory. Student text that escapes the factory (`}, expr, function () {`)
// is part of that argument list, so it runs after the lockdown, never before it.
//
// Line numbers (orchestrator decisions R-1, R-6): an engine reports lines of the COMPOSED script. Both executors map
// them to student lines with toStudentLine() before the agent host sees them, for executor errors and for `booted`
// lines. A line in the harness gives null; a line past the student's text (an error the engine reports in the
// template suffix, such as an unbalanced brace) is clamped to the student's last line.

// Every ECMAScript LineTerminatorSequence; CRLF counts once, as engines count it for error line numbers.
const LINE_TERMINATORS = /\r\n|[\n\r\u2028\u2029]/g;

const STUDENT_PREFIX_TAIL = ')(function () {\n';
const STUDENT_SUFFIX =
  '\n;return { decideMove: typeof decideMove === "function" ? decideMove : undefined,\n' +
  '          init: typeof init === "function" ? init : undefined };\n' +
  '});\n';

/**
 * Joins the harness, the PRNG function and the student script into one classic script:
 *
 *     <harnessSource>(self, <rngSource>)(function () {
 *     <studentText>
 *     ;return { decideMove: …, init: … };
 *     });
 *
 * @param {string} harnessSource exact text of runtime/sandbox/harness.js (Vite `?raw` or `fs`)
 * @param {string} rngSource `mulberry32At.toString()`
 * @param {string} studentText the student's classic script, unchanged
 * @returns {{ source: string, studentLineOffset: number, studentLineCount: number }} `studentLineOffset` is the
 *   number of line breaks before the student text: a line reported by the engine maps to student line
 *   `lineno - studentLineOffset`. `studentLineCount` is the number of lines in the student text as an editor numbers
 *   them (a final line break does not start another line; an empty text has 1 line).
 */
export function composeAgentScript(harnessSource, rngSource, studentText) {
  if (typeof harnessSource !== 'string' || typeof rngSource !== 'string' || typeof studentText !== 'string') {
    throw new TypeError('composeAgentScript expects three strings');
  }
  // A trailing ";" (or anything after the closing parenthesis) would turn the call below into a separate
  // statement, so the harness would never run. Fail loudly instead of producing a dead script.
  if (!/\)\s*$/.test(harnessSource)) {
    throw new TypeError('harnessSource must end with the closing parenthesis of the harness function expression');
  }
  if (!/^\s*function\b/.test(rngSource)) {
    throw new TypeError('rngSource must be the source of a function (mulberry32At.toString())');
  }

  const prefix = `${harnessSource}(self, ${rngSource}${STUDENT_PREFIX_TAIL}`;
  return {
    source: prefix + studentText + STUDENT_SUFFIX,
    studentLineOffset: countLineBreaks(prefix),
    studentLineCount: countStudentLines(studentText),
  };
}

/**
 * Maps a line of the composed script to a line of the student's file (R-1, R-6): subtract `studentLineOffset`. A
 * result of 0 or less (a line in the harness or the PRNG) gives null, and so does anything that is not an integer
 * (for example Firefox's missing `lineno`, ADR-004 fallback F-S10). A result past `studentLineCount` is clamped to
 * `studentLineCount`.
 *
 * @param {unknown} composedLine a 1-based line number reported for the composed script
 * @param {number} studentLineOffset from composeAgentScript()
 * @param {number} [studentLineCount] from composeAgentScript(); without it, nothing is clamped
 * @returns {number | null}
 */
export function toStudentLine(composedLine, studentLineOffset, studentLineCount) {
  if (!Number.isInteger(composedLine) || !Number.isInteger(studentLineOffset)) return null;
  const line = composedLine - studentLineOffset;
  if (line <= 0) return null;
  return Number.isInteger(studentLineCount) && studentLineCount >= 1 && line > studentLineCount ? studentLineCount : line;
}

/**
 * Rewrites the `line` of a failed `booted` message from a composed-script line to a student line (R-1, R-6). Any
 * other value is returned unchanged; so is a `line` that is not an integer, which the host's protocol check rejects.
 * Reads own properties only, as runtime/sandbox/protocol.js does.
 *
 * @param {unknown} data a sandbox → host message, already structured-cloned
 * @param {number} studentLineOffset from composeAgentScript()
 * @param {number} [studentLineCount] from composeAgentScript()
 * @returns {unknown}
 */
export function mapBootedLine(data, studentLineOffset, studentLineCount) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return data;
  const own = (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : undefined);
  if (own('type') !== 'booted' || own('ok') !== false || !Number.isInteger(own('line'))) return data;
  return { ...data, line: toStudentLine(own('line'), studentLineOffset, studentLineCount) };
}

function countLineBreaks(text) {
  const matches = text.match(LINE_TERMINATORS);
  return matches === null ? 0 : matches.length;
}

/** Lines as an editor numbers them: a final line break ends the last line instead of starting a new one. */
function countStudentLines(text) {
  const breaks = countLineBreaks(text);
  const endsWithBreak = /(?:\r\n|[\n\r\u2028\u2029])$/.test(text);
  return Math.max(1, breaks + (endsWithBreak ? 0 : 1));
}
