// Sandbox protocol validation (api-contract §H.2; AC-26) and the agent-source checks (AC-20, AC-30).
import { describe, expect, it } from 'vitest';
import { MAX_STUDENT_FILE_BYTES } from '../../engine/index.js';
import {
  checkAgentSize, describeSyntaxError, ES_MODULE_HINT, hasEsModuleSyntax, truncateMessage, utf8ByteLength,
} from '../../runtime/agent-source.js';
import { bootMessage, decideMessage, validateSandboxMessage } from '../../runtime/sandbox/protocol.js';

const EXPECTED = Object.freeze({ gameGen: 3, ctxGen: 9, pendingReqId: 12, lastReqId: 12 });
const env = (fields) => ({ v: 1, gameGen: 3, ctxGen: 9, ...fields });

const VALID = Object.freeze({
  evaluated: env({ type: 'evaluated', hasDecideMove: true, hasInit: false, evalMs: 0.4 }),
  bootedOk: env({ type: 'booted', ok: true, hasInit: true, evalMs: 1, initMs: 2.5, lockdownGaps: ['caches'], rngMismatch: false }),
  bootedOkNoInit: env({ type: 'booted', ok: true, hasInit: false, evalMs: 0, initMs: null, lockdownGaps: [], rngMismatch: true }),
  bootedFail: env({ type: 'booted', ok: false, reason: 'load_error', message: 'Top-level code threw', line: 4 }),
  bootedMissing: env({ type: 'booted', ok: false, reason: 'missing_function', message: 'No decideMove', line: null }),
  decisionOk: env({ type: 'decision', reqId: 12, ok: true, action: 'LEFT', elapsedMs: 3.25 }),
  decisionFail: env({ type: 'decision', reqId: 12, ok: false, reason: 'invalid_return', message: 'returned undefined', elapsedMs: 0 }),
  console: env({ type: 'console', reqId: 12, level: 'warn', text: 'hello', truncated: false }),
  consoleBoot: env({ type: 'console', reqId: null, level: 'log', text: 'x'.repeat(200), truncated: true }),
  consoleDropped: env({ type: 'console_dropped', reqId: 11, count: 3 }),
});

describe('validateSandboxMessage: valid messages pass', () => {
  for (const [name, message] of Object.entries(VALID)) {
    it(`accepts ${name} and returns exactly its known fields`, () => {
      const result = validateSandboxMessage(structuredClone(message), EXPECTED);
      expect(result).toEqual({ ok: true, message });
    });
  }

  it('drops unknown extra fields', () => {
    const result = validateSandboxMessage({ ...VALID.decisionOk, extra: 1, __proto__: null }, EXPECTED);
    expect(result.ok).toBe(true);
    expect(Object.keys(result.message)).not.toContain('extra');
  });

  it('accepts a null-prototype object', () => {
    const data = Object.assign(Object.create(null), VALID.decisionOk);
    expect(validateSandboxMessage(data, EXPECTED).ok).toBe(true);
  });
});

describe('validateSandboxMessage: rejections', () => {
  const cases = [
    ['not an object', null],
    ['an array', [1, 2]],
    ['a string', 'decision'],
    ['an object with a foreign prototype', Object.assign(new (class Forged {})(), VALID.decisionOk)],
    ['wrong v', { ...VALID.decisionOk, v: 2 }],
    ['missing v', (() => { const m = { ...VALID.decisionOk }; delete m.v; return m; })()],
    ['unknown type', { ...VALID.decisionOk, type: 'decide' }],
    ['non-string type', { ...VALID.decisionOk, type: 7 }],
    ['wrong gameGen', { ...VALID.decisionOk, gameGen: 2 }],
    ['wrong ctxGen', { ...VALID.decisionOk, ctxGen: 8 }],
    ['wrong reqId', { ...VALID.decisionOk, reqId: 13 }],
    ['string reqId', { ...VALID.decisionOk, reqId: '12' }],
    ['non-string action', { ...VALID.decisionOk, action: ['LEFT'] }],
    ['unknown action', { ...VALID.decisionOk, action: 'up' }],
    ['padded action', { ...VALID.decisionOk, action: ' UP' }],
    ['non-boolean ok', { ...VALID.decisionOk, ok: 'true' }],
    ['negative elapsedMs', { ...VALID.decisionOk, elapsedMs: -1 }],
    ['NaN elapsedMs', { ...VALID.decisionOk, elapsedMs: Number.NaN }],
    ['infinite elapsedMs', { ...VALID.decisionOk, elapsedMs: Number.POSITIVE_INFINITY }],
    ['string elapsedMs', { ...VALID.decisionOk, elapsedMs: '3' }],
    ['unknown failure reason', { ...VALID.decisionFail, reason: 'timeout' }],
    ['over-long decision message', { ...VALID.decisionFail, message: 'm'.repeat(501) }],
    ['negative evalMs', { ...VALID.evaluated, evalMs: -0.1 }],
    ['non-boolean hasDecideMove', { ...VALID.evaluated, hasDecideMove: 1 }],
    ['infinite initMs', { ...VALID.bootedOk, initMs: Number.POSITIVE_INFINITY }],
    ['lockdownGaps not an array', { ...VALID.bootedOk, lockdownGaps: 'caches' }],
    ['over-long lockdown gap name', { ...VALID.bootedOk, lockdownGaps: ['g'.repeat(201)] }],
    ['unknown boot failure reason', { ...VALID.bootedFail, reason: 'crashed' }],
    ['over-long boot message', { ...VALID.bootedFail, message: 'm'.repeat(501) }],
    ['fractional line', { ...VALID.bootedFail, line: 1.5 }],
    ['over-long console text', { ...VALID.console, text: 'c'.repeat(201) }],
    ['unknown console level', { ...VALID.console, level: 'trace' }],
    ['console reqId never sent', { ...VALID.console, reqId: 13 }],
    ['non-boolean truncated', { ...VALID.console, truncated: 0 }],
    ['console_dropped count 0', { ...VALID.consoleDropped, count: 0 }],
  ];
  for (const [name, data] of cases) {
    it(`rejects ${name}`, () => {
      const result = validateSandboxMessage(data, EXPECTED);
      expect(result.ok).toBe(false);
      expect(typeof result.detail).toBe('string');
    });
  }

  it('rejects any decision when no request is pending (a duplicate or unsolicited reply)', () => {
    expect(validateSandboxMessage(VALID.decisionOk, { ...EXPECTED, pendingReqId: null }).ok).toBe(false);
  });

  it('never throws, even on a throwing getter', () => {
    const hostile = { ...VALID.decisionOk };
    Object.defineProperty(hostile, 'action', { get() { throw new Error('boom'); }, enumerable: true });
    expect(validateSandboxMessage(hostile, EXPECTED)).toEqual({ ok: false, detail: 'unreadable message' });
  });
});

describe('host messages', () => {
  it('builds boot and decide messages with the protocol envelope', () => {
    expect(bootMessage({ gameGen: 1, ctxGen: 2, mode: 'check', studentKey: 5, rngCheck: 6, init: null })).toEqual({
      v: 1, type: 'boot', gameGen: 1, ctxGen: 2, mode: 'check', studentKey: 5, rngCheck: 6, consoleLimits: { lines: 5, chars: 200 }, init: null,
    });
    expect(decideMessage({ gameGen: 1, ctxGen: 2, reqId: 3, observation: { tick: 0 } })).toEqual({
      v: 1, type: 'decide', gameGen: 1, ctxGen: 2, reqId: 3, observation: { tick: 0 },
    });
  });
});

describe('agent source: ES-module hint (AC-20)', () => {
  const fires = [
    'import x from "./x.js";',
    'import {a} from "b";',
    'import * as ns from "m";',
    'import "side-effect";',
    "import 'single';",
    '  export default function decideMove() {}',
    'export const decideMove = () => "UP";',
    'export { decideMove };',
    'function decideMove() { return "UP"; }\nexport function init() {}',
  ];
  const quiet = [
    'const m = import("./x.js");',
    'import ("./spaced.js");',
    'var important = 1; function decideMove() { return "UP"; }',
    'const exported = 2;',
    'import.meta;',
    '// a comment that says import things',
  ];
  for (const text of fires) it(`fires on ${JSON.stringify(text)}`, () => expect(hasEsModuleSyntax(text)).toBe(true));
  for (const text of quiet) it(`stays quiet on ${JSON.stringify(text)}`, () => expect(hasEsModuleSyntax(text)).toBe(false));

  it('adds the hint to a syntax-error message only when a static import or export is present', () => {
    const withImport = describeSyntaxError({ message: 'Cannot use import statement outside a module', line: 1 }, 'import x from "y";');
    expect(withImport).toContain('Syntax error on line 1');
    expect(withImport).toContain(ES_MODULE_HINT);
    expect(describeSyntaxError({ message: 'Unexpected token', line: 3 }, 'function (')).toBe('Syntax error on line 3: Unexpected token');
  });

  it('says "line unknown" when the browser gives no line (ADR-004 F-S10)', () => {
    expect(describeSyntaxError({ message: '', line: null }, 'x(')).toBe('Syntax error (line unknown)');
  });
});

describe('agent source: size re-check (AC-30)', () => {
  it('accepts exactly 262,144 bytes and rejects 262,145', () => {
    expect(checkAgentSize('a'.repeat(MAX_STUDENT_FILE_BYTES), MAX_STUDENT_FILE_BYTES)).toEqual({ ok: true, bytes: MAX_STUDENT_FILE_BYTES });
    const tooBig = checkAgentSize('a'.repeat(MAX_STUDENT_FILE_BYTES + 1), MAX_STUDENT_FILE_BYTES + 1);
    expect(tooBig.ok).toBe(false);
    expect(tooBig.error).toMatchObject({ code: 'file_too_large', details: { size: 262145, max: 262144 } });
  });

  it('uses the larger of the declared size and the text\'s own UTF-8 length', () => {
    expect(checkAgentSize('small', MAX_STUDENT_FILE_BYTES + 1).ok).toBe(false);
    const multibyte = '€'.repeat(87382); // 3 bytes each: 262,146 bytes in 87,382 characters
    expect(checkAgentSize(multibyte, 10).ok).toBe(false);
  });

  it('counts UTF-8 bytes like TextEncoder, including surrogate pairs and lone surrogates', () => {
    const samples = ['', 'abc', 'é', '€', '😀', 'a😀b', '\uD800', '\uDC00x', 'mixed é€😀\n'];
    for (const s of samples) expect(utf8ByteLength(s)).toBe(new TextEncoder().encode(s).length);
  });

  it('truncates messages to 500 characters', () => {
    expect(truncateMessage('x'.repeat(600))).toHaveLength(500);
    expect(truncateMessage('short')).toBe('short');
  });
});
