// Browser ExecutorFactory: one Blob classic Worker per sandbox context (api-contract §E.1, §H; ADR-004 Option A,
// accepted with fallback F-S10). AC-23, AC-24, AC-25, AC-69, AC-85.
//
// The script is composed here from the raw harness text (`?raw`, never bundled or minified), the embedded PRNG and
// the student text, exactly as the Node `vm` executor composes it (AC-82). Each program gets one blob URL, reused
// by every context of that program; each context is a fresh classic Worker. The page CSP covers blob workers
// (spike S1–S4).
//
// Port obligations: callbacks are never delivered inside post(); after terminate() no callback fires, and
// terminate() is idempotent; create() returns null when no Worker can be made (the agent gets sandbox_unavailable).
//
// Lines (orchestrator decisions R-1, R-6): Worker `error` events and failed `booted` messages report lines of the
// composed script; both are mapped to student lines here. A line in the harness becomes null, and a line past the
// student's text (an unbalanced brace reported in the template suffix) is clamped to the student's last line. Firefox reports a student
// syntax error with an empty message and no line (spike S10, fallback F-S10): that arrives as
// `{ message: "", line: null }`, which the agent host shows as "Syntax error (line unknown)".
import harnessSource from '../../runtime/sandbox/harness.js?raw';
import { ERROR_MESSAGE_MAX_LENGTH } from '../../engine/contract/constants.js';
import { mulberry32At } from '../../engine/index.js';
import { composeAgentScript, mapBootedLine, toStudentLine } from '../../runtime/sandbox/compose.js';

/** Blob URLs kept for recently used programs; older ones are revoked (a Worker keeps its script once created). */
const MAX_PROGRAM_URLS = 4;
const RNG_SOURCE = mulberry32At.toString();

const browserGlobal = (name) => (typeof globalThis[name] === 'undefined' ? undefined : globalThis[name]);

/**
 * @param {{ Worker?: Function, Blob?: Function, URL?: { createObjectURL: Function, revokeObjectURL: Function } }} [deps]
 *   for Node unit tests only (TB-2); each defaults to the browser global of the same name
 * @returns {import('../../engine/contract/types.js').ExecutorFactory}
 */
export function createWorkerExecutorFactory(deps = {}) {
  const WorkerCtor = deps.Worker !== undefined ? deps.Worker : browserGlobal('Worker');
  const BlobCtor = deps.Blob !== undefined ? deps.Blob : browserGlobal('Blob');
  const urls = deps.URL !== undefined ? deps.URL : browserGlobal('URL');
  const usable = typeof WorkerCtor === 'function' && typeof BlobCtor === 'function' && urls !== null && urls !== undefined
    && typeof urls.createObjectURL === 'function';
  /** @type {Map<string, { url: string, studentLineOffset: number, studentLineCount: number }>} text → URL, least recent first */
  const programs = new Map();

  function programFor(text) {
    const known = programs.get(text);
    if (known !== undefined) {
      programs.delete(text);
      programs.set(text, known);
      return known;
    }
    const { source, studentLineOffset, studentLineCount } = composeAgentScript(harnessSource, RNG_SOURCE, text);
    const url = urls.createObjectURL(new BlobCtor([source], { type: 'text/javascript' }));
    const program = { url, studentLineOffset, studentLineCount };
    programs.set(text, program);
    while (programs.size > MAX_PROGRAM_URLS) {
      const [oldText, old] = programs.entries().next().value;
      programs.delete(oldText);
      try {
        urls.revokeObjectURL(old.url);
      } catch {
        // Only memory is at stake.
      }
    }
    return program;
  }

  return Object.freeze({
    create(spec) {
      if (!usable) return null;
      const text = spec !== null && typeof spec === 'object' && spec.program !== null && typeof spec.program === 'object'
        ? spec.program.text : undefined;
      if (typeof text !== 'string') return null;

      let program;
      let worker;
      try {
        program = programFor(text);
        worker = new WorkerCtor(program.url, { type: 'classic', name: `mazemind-${spec.role}` });
      } catch {
        return null;
      }
      return attach(worker, program, spec);
    },
  });
}

/** Wires one Worker to the host callbacks and returns the AgentExecutor. */
function attach(worker, { studentLineOffset, studentLineCount }, spec) {
  let closed = false;
  let posting = false;
  /** Callbacks that arrived inside post() (a non-conforming Worker): delivered in order right after it. */
  let held = null;

  function forward(callback) {
    if (closed) return;
    if (posting || held !== null) {
      if (held === null) held = [];
      held.push(callback);
      return;
    }
    callback();
  }

  function flush() {
    const list = held;
    held = null;
    if (list === null) return;
    for (const callback of list) {
      if (closed) return;
      callback();
    }
  }

  function onMessageEvent(event) {
    const data = mapBootedLine(event.data, studentLineOffset, studentLineCount);
    forward(() => spec.onMessage(data));
  }

  function onErrorEvent(event) {
    // Handled here: the host reports it, so the page does not log it as an uncaught error as well.
    try {
      event.preventDefault();
    } catch {
      // A plain Event without preventDefault; nothing to cancel.
    }
    const error = describeErrorEvent(event, studentLineOffset, studentLineCount);
    forward(() => spec.onError(error));
  }

  // A `messageerror` (a message that could not be deserialized) is ignored: the host's deadline treats the missing
  // reply as a timeout, exactly as for a lost message.
  worker.addEventListener('message', onMessageEvent);
  worker.addEventListener('error', onErrorEvent);

  return Object.freeze({
    post(message) {
      if (closed) return;
      posting = true;
      try {
        worker.postMessage(message);
      } finally {
        posting = false;
        if (held !== null) queueMicrotask(flush);
      }
    },
    terminate() {
      if (closed) return;
      closed = true;
      held = null;
      try {
        worker.removeEventListener('message', onMessageEvent);
        worker.removeEventListener('error', onErrorEvent);
      } catch {
        // The closed flag already stops every callback.
      }
      try {
        worker.terminate();
      } catch {
        // terminate() must not throw into the host (api-contract §E.1).
      }
    },
  });
}

/**
 * Maps a Worker `error` event to the port's `{ message, line }` with a student line (R-1, R-6). An empty message
 * and a missing or zero `lineno` (Firefox, F-S10) give `{ message: "", line: null }`.
 */
function describeErrorEvent(event, studentLineOffset, studentLineCount) {
  let message = '';
  let lineno = null;
  try {
    if (event !== null && typeof event === 'object') {
      if (typeof event.message === 'string') message = event.message;
      lineno = event.lineno;
    }
  } catch {
    message = '';
    lineno = null;
  }
  if (message.length > ERROR_MESSAGE_MAX_LENGTH) message = message.slice(0, ERROR_MESSAGE_MAX_LENGTH);
  return { message, line: toStudentLine(lineno, studentLineOffset, studentLineCount) };
}
