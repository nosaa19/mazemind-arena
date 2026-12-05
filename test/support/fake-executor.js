// Scripted executor for runtime tests (test-strategy §2 "Scripted executor"; api-contract §E.1).
//
// createFakeExecutorFactory({ scheduler, clock, scripts }) implements the ExecutorFactory port. `program.text`
// names a script, `fake:<name>[:<arg>…]`, for example `fake:reply`, `fake:reply-after:10:11` or `fake:never`.
// Tests can add their own scripts by name through `scripts`.
//
// The port obligations hold, so timing tests cannot pass on a broken fake:
//   - every message is passed through structuredClone in BOTH directions (AC-82);
//   - replies are delivered only through the injected scheduler, never inside post() (no re-entrancy);
//   - after terminate() no callback fires, and terminate() is idempotent;
//   - `factory.mode = "null"` makes create() return null and `"throw"` makes it throw (sandbox_unavailable).
//
// A script is `{ boot(sb, message), decide(sb, message) }`. `sb` is the simulated sandbox:
//   sb.send(fields, delayMs)        a protocol message {v: 1, gameGen, ctxGen, ...fields} after delayMs
//   sb.sendRaw(data, delayMs)       any data (forgeries)
//   sb.error(message, line, delayMs) the executor's onError (syntax error before `evaluated`, crash after it)
//   sb.evaluated(fields, delayMs) / sb.booted(fields, delayMs) / sb.bootOk(delayMs)
//   sb.reply(message, action, elapsedMs, arrivalMs) / sb.fail(message, reason, text, elapsedMs, arrivalMs)
//   sb.state (per context), sb.shared (per script, across contexts), sb.record (the context record), sb.args

export const DEFAULT_LATENCY_MS = 1;

function firstMove(observation) {
  const moves = observation !== null && typeof observation === 'object' ? observation.availableMoves : undefined;
  return Array.isArray(moves) && moves.length > 0 ? moves[0] : 'STAY';
}

const num = (value, fallback) => (value === undefined || value === '' ? fallback : Number(value));

/** Boot like the harness: `evaluated`, then `booted ok`. */
function bootOk(sb, message, delay = DEFAULT_LATENCY_MS) {
  sb.evaluated({}, delay);
  sb.booted({}, delay);
  return message;
}

/** Built-in scripts. Arguments come from the program text after the name. */
export const BUILTIN_SCRIPTS = Object.freeze({
  /** fake:reply[:ACTION] — answers every request after 1 ms with elapsedMs 1 (the first open move by default). */
  reply: {
    boot: bootOk,
    decide(sb, m) {
      sb.reply(m, sb.args[0] ?? firstMove(m.observation), 1, DEFAULT_LATENCY_MS);
    },
  },
  /** fake:reply-after:ELAPSED[:ARRIVAL[:ACTION]] — measured time ELAPSED; arrives at ARRIVAL (default ELAPSED + 1). */
  'reply-after': {
    boot: bootOk,
    decide(sb, m) {
      const elapsed = num(sb.args[0], 1);
      const arrival = num(sb.args[1], elapsed + 1);
      sb.reply(m, sb.args[2] ?? firstMove(m.observation), elapsed, arrival);
    },
  },
  /** fake:never — boots, then never answers a decision (an infinite loop in decideMove). */
  never: {
    boot: bootOk,
    decide() {},
  },
  /**
   * fake:crash-after-evaluated — the load check passes; every game context finishes top-level code, then dies
   * (onError) before `booted`.
   */
  'crash-after-evaluated': {
    boot(sb, m) {
      if (m.mode === 'check') {
        bootOk(sb, m);
        return;
      }
      sb.evaluated({}, DEFAULT_LATENCY_MS);
      sb.error('The worker was terminated by the browser', null, DEFAULT_LATENCY_MS + 1);
    },
    decide() {},
  },
  /** fake:crash-on-decide — boots, then dies (onError) on every decision request. */
  'crash-on-decide': {
    boot: bootOk,
    decide(sb) {
      sb.error('The worker was terminated by the browser', null, DEFAULT_LATENCY_MS);
    },
  },
  /** fake:forge-duplicate — answers each request twice (the second is a duplicate). */
  'forge-duplicate': {
    boot: bootOk,
    decide(sb, m) {
      sb.reply(m, firstMove(m.observation), 1, 1);
      sb.reply(m, 'STAY', 1, 2);
    },
  },
  /** fake:wrong-reqid — answers with reqId + 1, which never matches the pending request. */
  'wrong-reqid': {
    boot: bootOk,
    decide(sb, m) {
      sb.send({ type: 'decision', reqId: m.reqId + 1, ok: true, action: 'STAY', elapsedMs: 1 }, 1);
    },
  },
  /** fake:wrong-gen — answers with gameGen + 1. */
  'wrong-gen': {
    boot: bootOk,
    decide(sb, m) {
      sb.sendRaw({ v: 1, type: 'decision', gameGen: m.gameGen + 1, ctxGen: m.ctxGen, reqId: m.reqId, ok: true, action: 'STAY', elapsedMs: 1 }, 1);
    },
  },
  /** fake:malformed — answers with an action that is not one of the five strings. */
  malformed: {
    boot: bootOk,
    decide(sb, m) {
      sb.send({ type: 'decision', reqId: m.reqId, ok: true, action: 'up', elapsedMs: 1 }, 1);
    },
  },
  /** fake:init-loop — top-level code finishes; init never returns in game mode. The load check passes. */
  'init-loop': {
    boot(sb, m) {
      sb.evaluated({ hasInit: true }, DEFAULT_LATENCY_MS);
      if (m.mode === 'check') sb.booted({ hasInit: true }, DEFAULT_LATENCY_MS);
    },
    decide() {},
  },
  /** fake:init-throws — init throws in game mode; the load check passes. */
  'init-throws': {
    boot(sb, m) {
      sb.evaluated({ hasInit: true }, DEFAULT_LATENCY_MS);
      if (m.mode === 'check') sb.booted({ hasInit: true }, DEFAULT_LATENCY_MS);
      else sb.send({ type: 'booted', ok: false, reason: 'init_error', message: 'init threw: Error: boom', line: 3 }, DEFAULT_LATENCY_MS);
    },
    decide() {},
  },
  /** fake:top-level-loop — top-level code never finishes, in every mode. */
  'top-level-loop': {
    boot() {},
    decide() {},
  },
  /** fake:game-top-level-loop — the load check passes, but top-level code loops in a game context. */
  'game-top-level-loop': {
    boot(sb, m) {
      if (m.mode === 'check') bootOk(sb, m);
    },
    decide() {},
  },
  /** fake:top-level-throw — top-level code throws (booted load_error, no `evaluated`). */
  'top-level-throw': {
    boot(sb) {
      sb.send({ type: 'booted', ok: false, reason: 'load_error', message: 'Top-level code threw: ReferenceError: require is not defined', line: 1 }, DEFAULT_LATENCY_MS);
    },
    decide() {},
  },
  /** fake:missing-function — no top-level decideMove. */
  'missing-function': {
    boot(sb) {
      sb.evaluated({ hasDecideMove: false }, DEFAULT_LATENCY_MS);
      sb.send({ type: 'booted', ok: false, reason: 'missing_function', message: 'No top-level decideMove function was found.', line: null }, DEFAULT_LATENCY_MS);
    },
    decide() {},
  },
  /** fake:syntax-error[:LINE] — the executor reports a compile error before `evaluated`. */
  'syntax-error': {
    boot(sb) {
      sb.error('Unexpected token', sb.args[0] === undefined ? 3 : num(sb.args[0], null), DEFAULT_LATENCY_MS);
    },
    decide() {},
  },
  /** fake:invalid-return — decideMove returns something that is not an action. */
  'invalid-return': {
    boot: bootOk,
    decide(sb, m) {
      sb.fail(m, 'invalid_return', 'decideMove returned undefined (is a return statement missing?)', 1, 1);
    },
  },
  /** fake:exception — decideMove throws. */
  exception: {
    boot: bootOk,
    decide(sb, m) {
      sb.fail(m, 'exception', 'decideMove threw: Error: boom', 1, 1);
    },
  },
  /** fake:console-flood[:LINES] — LINES console lines (default 8) during each decision, then a reply. */
  'console-flood': {
    boot: bootOk,
    decide(sb, m) {
      const lines = num(sb.args[0], 8);
      for (let i = 0; i < lines; i += 1) {
        sb.send({ type: 'console', reqId: m.reqId, level: 'log', text: `line ${i + 1}`, truncated: false }, 1);
      }
      sb.reply(m, 'STAY', 1, 1);
    },
  },
  /** fake:diagnostics — boots with a lockdown gap and an rng mismatch, then replies like fake:reply. */
  diagnostics: {
    boot(sb) {
      sb.evaluated({}, DEFAULT_LATENCY_MS);
      sb.booted({ lockdownGaps: ['caches'], rngMismatch: true }, DEFAULT_LATENCY_MS);
    },
    decide(sb, m) {
      sb.reply(m, firstMove(m.observation), 1, 1);
    },
  },
});

/**
 * @param {{ scheduler: import('../../engine/contract/types.js').Scheduler,
 *           clock?: import('../../engine/contract/types.js').Clock,
 *           scripts?: Record<string, { boot?: Function, decide?: Function }> }} options
 */
export function createFakeExecutorFactory({ scheduler, clock = null, scripts = {} }) {
  if (scheduler === null || typeof scheduler !== 'object') throw new TypeError('createFakeExecutorFactory needs { scheduler }');
  const table = { ...BUILTIN_SCRIPTS, ...scripts };
  const shared = new Map();
  /** @type {Array<object>} */
  const contexts = [];

  const factory = {
    /** "ok" (default), "null" (create returns null) or "throw" (create throws). */
    mode: 'ok',
    /** Every context created so far, in order. */
    contexts,
    /** Contexts created for one role. */
    contextsFor(role) {
      return contexts.filter((c) => c.role === role);
    },
    /** Contexts that are not terminated. */
    live() {
      return contexts.filter((c) => !c.terminated);
    },
    create(spec) {
      if (factory.mode === 'null') return null;
      if (factory.mode === 'throw') throw new Error('fake executor: no isolated context available');
      const text = spec.program.text;
      const parsed = /^fake:([\w-]+)((?::[^:]*)*)$/.exec(text);
      if (parsed === null) throw new Error(`fake executor: program text must name a script, got ${JSON.stringify(text.slice(0, 40))}`);
      const name = parsed[1];
      const script = table[name];
      if (script === undefined) throw new Error(`fake executor: unknown script ${name}`);
      const args = parsed[2] === '' ? [] : parsed[2].slice(1).split(':');
      if (!shared.has(name)) shared.set(name, {});

      const record = {
        index: contexts.length,
        role: spec.role,
        script: name,
        args,
        posted: [],
        delivered: [],
        terminated: false,
        terminatedAt: null,
        createdAt: clock === null ? null : clock.now(),
        gameGen: null,
        ctxGen: null,
        mode: null,
      };
      contexts.push(record);

      const deliver = (fn, delayMs) => {
        scheduler.setTimeout(() => {
          if (record.terminated) return;
          fn();
        }, delayMs);
      };

      const sb = {
        record,
        args,
        state: {},
        shared: shared.get(name),
        now: () => (clock === null ? null : clock.now()),
        sendRaw(data, delayMs = DEFAULT_LATENCY_MS) {
          const copy = structuredClone(data);
          deliver(() => {
            record.delivered.push(copy);
            spec.onMessage(structuredClone(copy));
          }, delayMs);
        },
        send(fields, delayMs = DEFAULT_LATENCY_MS) {
          sb.sendRaw({ v: 1, gameGen: record.gameGen, ctxGen: record.ctxGen, ...fields }, delayMs);
        },
        error(message, line = null, delayMs = DEFAULT_LATENCY_MS) {
          deliver(() => spec.onError(structuredClone({ message, line })), delayMs);
        },
        evaluated(fields = {}, delayMs = DEFAULT_LATENCY_MS) {
          sb.send({ type: 'evaluated', hasDecideMove: true, hasInit: false, evalMs: 0.5, ...fields }, delayMs);
        },
        booted(fields = {}, delayMs = DEFAULT_LATENCY_MS) {
          sb.send({ type: 'booted', ok: true, hasInit: false, evalMs: 0.5, initMs: null, lockdownGaps: [], rngMismatch: false, ...fields }, delayMs);
        },
        bootOk(delayMs = DEFAULT_LATENCY_MS) {
          bootOk(sb, null, delayMs);
        },
        reply(message, action, elapsedMs, arrivalMs) {
          sb.send({ type: 'decision', reqId: message.reqId, ok: true, action, elapsedMs }, arrivalMs);
        },
        fail(message, reason, text, elapsedMs, arrivalMs) {
          sb.send({ type: 'decision', reqId: message.reqId, ok: false, reason, message: text, elapsedMs }, arrivalMs);
        },
      };

      return {
        post(message) {
          if (record.terminated) return;
          const copy = structuredClone(message);
          record.posted.push({ at: clock === null ? null : clock.now(), message: copy });
          if (copy.type === 'boot') {
            record.gameGen = copy.gameGen;
            record.ctxGen = copy.ctxGen;
            record.mode = copy.mode;
            if (typeof script.boot === 'function') script.boot(sb, copy);
          } else if (copy.type === 'decide') {
            if (typeof script.decide === 'function') script.decide(sb, copy);
          }
        },
        terminate() {
          if (record.terminated) return;
          record.terminated = true;
          record.terminatedAt = clock === null ? null : clock.now();
        },
      };
    },
  };
  return factory;
}

/** Decide messages a context received, in order. */
export function decideMessages(record) {
  return record.posted.filter((p) => p.message.type === 'decide');
}

/** The boot message a context received (or undefined). */
export function bootMessageOf(record) {
  const entry = record.posted.find((p) => p.message.type === 'boot');
  return entry === undefined ? undefined : entry.message;
}
