// Agent host: one per agent (architecture "Control flow" §2 and §4; api-contract §A.4, §A.6, §A.8, §H.2;
// AC-13, AC-19, AC-23, AC-24, AC-26, AC-30, AC-69, AC-80, AC-83). The Runner has one host; each Virus has its own
// (rules 2.0.0), so every Virus runs its own copy of the Virus program with its own variables, time budget and
// PRNG stream. Only Virus 1's host (index 0) runs the load check; the others `adopt` its selection and verdict.
//
// It owns the role's sandbox contexts and enforces every timing rule, using only the injected clock, scheduler and
// executor factory (ADR-008: callbacks, no Promises). It knows nothing about the engine state: it answers
// "which action source and reason for this tick" and the tick loop turns a fallback into a move.
//
// Two kinds of context:
//   - the throwaway load check at selection time (Ready or Ended): top-level code only, never init or decideMove;
//     its console output is discarded (R-7);
//   - game contexts: created at Start and Restart (context index 0) and at recovery (1, 2, …).
//
// Every handler finishes its own state changes before calling back into the tick loop, and every callback is
// checked against the context that issued it (token, ctxGen, gameGen), so a stale timer or reply never acts.
import {
  CONSOLE_LINES_PER_TICK, HARD_LIMIT_MIN_MS, HARD_LIMIT_TIMEOUT_MULTIPLIER, HOST_STALL_THRESHOLD_MS, INIT_TIMEOUT_MS,
  MAX_CONSECUTIVE_CRASH_RECOVERIES, MAX_CONSECUTIVE_TERMINATIONS, ONSET_ONLY_REASONS, REPLY_ALLOWANCE_MS,
} from '../engine/contract/constants.js';
import { deriveStreamKey, mulberry32At, streamNameFor } from '../engine/index.js';
import { describeSyntaxError, truncateMessage } from './agent-source.js';
import { RANDOM_AGENT_NAME } from './record.js';
import { bootMessage, decideMessage, validateSandboxMessage } from './sandbox/protocol.js';

/** The hard limit for decision timeout `timeoutMs`: max(1,000 ms, 10 × T) (§A.6). */
export function hardLimitMs(timeoutMs) {
  return Math.max(HARD_LIMIT_MIN_MS, HARD_LIMIT_TIMEOUT_MULTIPLIER * timeoutMs);
}

/** Status shown for a persistent reason in a game (§A.8, api-contract §E.5). */
export function statusForReason(reason) {
  switch (reason) {
    case 'none': return 'random';
    case 'disabled': return 'disabled';
    case 'sandbox_unavailable': return 'sandbox_unavailable';
    case 'missing_function':
    case 'load_error':
    case 'init_error':
    case 'crashed':
      return 'error';
    default:
      return 'fallback';
  }
}

/** Integer with comma thousands separators, without locale APIs (they are banned in the runtime, ADR-005). */
function withThousands(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const BUDGET = `${withThousands(INIT_TIMEOUT_MS)} ms`;

const MESSAGES = Object.freeze({
  checkBudget: `Top-level code ran past the ${BUDGET} load budget.`,
  gameLoadBudget: `Top-level code ran past the ${BUDGET} load budget.`,
  initBudget: `Top-level code and init ran past the ${BUDGET} load budget.`,
  unavailable: 'No isolated sandbox context could be created, so this agent uses the fallback.',
  busy: 'decideMove is still working on an earlier request.',
  booting: 'The sandbox is still starting.',
  disabled: `Disabled after ${MAX_CONSECUTIVE_TERMINATIONS} consecutive terminations (timeouts); the fallback is used for the rest of the game.`,
  crashLimit: `The sandbox crashed ${MAX_CONSECUTIVE_CRASH_RECOVERIES} times in a row; the fallback is used for the rest of the game.`,
  recreateFailed: 'A replacement sandbox could not be created; the fallback is used for the rest of the game.',
});

function randomSelection() {
  return Object.freeze({ kind: 'random', name: RANDOM_AGENT_NAME, size: null, exampleId: null, sha256: null, text: null });
}

const RANDOM_VERDICT = Object.freeze({
  status: 'random', reason: 'none', message: null, loadMs: null, hasInit: false, diagnostics: Object.freeze([]),
});

function diagnosticsOf(message) {
  const list = message.lockdownGaps.map((name) => `lockdown gap: ${name}`);
  if (message.rngMismatch) list.push('rng mismatch: the embedded PRNG differs from the engine (rngCheck)');
  return Object.freeze(list);
}

function bootFailureMessage(message) {
  const text = message.message === '' ? message.reason : message.message;
  return truncateMessage(message.line === null ? text : `${text} (line ${message.line})`);
}

/**
 * @param {object} options
 * @param {'runner' | 'virus'} options.role
 * @param {number} [options.index] which Virus this host runs (0 for the Runner); game-time Virus events carry it
 * @param {import('../engine/contract/types.js').Clock} options.clock
 * @param {import('../engine/contract/types.js').Scheduler} options.scheduler
 * @param {import('../engine/contract/types.js').ExecutorFactory} options.executorFactory
 * @param {(category: string, type: string, payload: object, where: { tick: number | null, gameGen: number | null }) => void} options.emit
 * @param {() => void} [options.changed] called after any change to what getSnapshot() returns
 * @param {(fn: Function) => Function} [options.guard] wraps executor callbacks (the session runs each in a turn)
 */
export function createAgentHost({ role, index = 0, clock, scheduler, executorFactory, emit, changed = () => {}, guard = (fn) => fn }) {
  let selection = randomSelection();
  let verdict = RANDOM_VERDICT;
  let check = null;
  let game = null;
  let ctxGenCounter = 0;
  let reqIdCounter = 0;
  let version = 0;
  let snapshot = null;
  let disposed = false;

  function touch() {
    version += 1;
    snapshot = null;
    changed();
  }

  // Game-time events of a Virus name the Virus; the load check belongs to the role, so its events do not.
  const tagged = (payload, gameGen) => (role === 'virus' && gameGen !== null ? { index, ...payload } : payload);
  const emitAgent = (type, payload, tick, gameGen) => emit(role, type, tagged(payload, gameGen), { tick, gameGen });
  const studentStream = streamNameFor(role, index, 'student');
  const gameWhere = () => (game === null ? { tick: null, gameGen: null } : { tick: game.tick, gameGen: game.gameGen });

  function clear(handle) {
    if (handle !== null && handle !== undefined) scheduler.clearTimeout(handle);
  }

  /** Calls executorFactory.create; null when no isolated context can be made (AC-23). */
  function createExecutor(text, onMessage, onError) {
    try {
      const executor = executorFactory.create({
        role,
        program: { text },
        onMessage: guard(onMessage),
        onError: guard(onError),
      });
      return executor !== null && typeof executor === 'object' && typeof executor.post === 'function'
        && typeof executor.terminate === 'function' ? executor : null;
    } catch {
      return null;
    }
  }

  function safeTerminate(executor) {
    try {
      executor.terminate();
    } catch {
      // terminate() is idempotent by contract; a throwing adapter must not break the game.
    }
  }

  /** @returns {boolean} false if post threw (treated as a dead context by the caller) */
  function safePost(executor, message) {
    try {
      executor.post(message);
      return true;
    } catch {
      return false;
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Selection and the throwaway load check (AC-30)
  // -------------------------------------------------------------------------------------------------------------

  function cancelCheck() {
    if (check === null) return;
    clear(check.timer);
    safeTerminate(check.executor);
    check = null;
  }

  /**
   * Selects an algorithm. A program selection starts the load check at once; Start is gated while it runs.
   * @param {{ kind: string, name: string, size: number | null, exampleId: string | null, sha256: string | null, text: string | null }} next
   * @param {{ seed: number }} context the seed used for the check's (unused) student stream
   */
  function select(next, { seed }) {
    if (disposed) return;
    cancelCheck();
    selection = Object.freeze({ ...next });
    if (selection.kind === 'random') {
      verdict = RANDOM_VERDICT;
      touch();
      return;
    }
    verdict = Object.freeze({ status: 'loading', reason: null, message: null, loadMs: null, hasInit: false, diagnostics: Object.freeze([]) });
    const token = {};
    const ctxGen = ++ctxGenCounter;
    const startedAt = clock.now();
    const executor = createExecutor(selection.text, (data) => onCheckMessage(token, data), (err) => onCheckError(token, err));
    if (executor === null) {
      setVerdictError('sandbox_unavailable', MESSAGES.unavailable, 'sandbox_unavailable');
      return;
    }
    check = { token, ctxGen, executor, startedAt, evaluated: false, timer: null, protocolErrorLogged: false };
    const studentKey = deriveStreamKey(seed, studentStream, 0);
    const posted = safePost(executor, bootMessage({
      gameGen: 0, ctxGen, mode: 'check', studentKey, rngCheck: mulberry32At(studentKey, 0), init: null,
    }));
    if (!posted) {
      cancelCheck();
      setVerdictError('sandbox_unavailable', MESSAGES.unavailable, 'sandbox_unavailable');
      return;
    }
    check.timer = scheduler.setTimeout(() => onCheckBudget(token), INIT_TIMEOUT_MS);
    touch();
  }

  /**
   * Takes another host's selection and load-check verdict without a check of its own: Viruses 2 to 4 run the
   * program that Virus 1's host checked. Called before each startGame (Start is gated until that check ends).
   * @param {{ selection: object, verdict: object }} from the other host's getSnapshot()
   */
  function adopt(from) {
    if (disposed) return;
    cancelCheck();
    if (selection === from.selection && verdict === from.verdict) return;
    selection = from.selection;
    verdict = from.verdict;
    touch();
  }

  function setVerdictError(reason, message, status = 'error') {
    verdict = Object.freeze({ status, reason, message, loadMs: null, hasInit: false, diagnostics: Object.freeze([]) });
    emitAgent('fallback', { reason, message }, null, null);
    touch();
  }

  function onCheckMessage(token, data) {
    if (check === null || check.token !== token) return;
    const result = validateSandboxMessage(data, { gameGen: 0, ctxGen: check.ctxGen, pendingReqId: null, lastReqId: 0 });
    if (!result.ok) {
      checkProtocolError(result.detail);
      return;
    }
    const message = result.message;
    if (message.type === 'evaluated') {
      if (check.evaluated) checkProtocolError('evaluated was sent twice');
      else check.evaluated = true;
    } else if (message.type === 'booted') {
      finishCheck(message);
    } else if (message.type === 'console' || message.type === 'console_dropped') {
      // Discarded (orchestrator decision R-7): the game context runs the same top-level code again, so logging the
      // check's output too would show every top-level line twice. Only `loaded` or the load error is logged.
    } else {
      checkProtocolError('decision without a request');
    }
  }

  function checkProtocolError(detail) {
    if (check.protocolErrorLogged) return;
    check.protocolErrorLogged = true;
    emitAgent('protocol_error', { detail }, null, null);
  }

  function finishCheck(message) {
    const { startedAt } = check;
    cancelCheck();
    if (!message.ok) {
      setVerdictError(message.reason, bootFailureMessage(message));
      return;
    }
    const loadMs = clock.now() - startedAt;
    const diagnostics = diagnosticsOf(message);
    verdict = Object.freeze({ status: 'ok', reason: null, message: null, loadMs, hasInit: message.hasInit, diagnostics });
    emitAgent('loaded', { name: selection.name, loadMs, hasInit: message.hasInit }, null, null);
    if (diagnostics.length > 0) {
      emit('system', 'sandbox_diagnostic', { role, gaps: message.lockdownGaps, rngMismatch: message.rngMismatch }, { tick: null, gameGen: null });
    }
    touch();
  }

  function onCheckBudget(token) {
    if (check === null || check.token !== token) return;
    cancelCheck();
    setVerdictError('load_error', MESSAGES.checkBudget);
  }

  function onCheckError(token, err) {
    if (check === null || check.token !== token) return;
    const { evaluated } = check;
    cancelCheck();
    const detail = err !== null && typeof err === 'object' && typeof err.message === 'string' ? err.message : '';
    setVerdictError('load_error', evaluated
      ? truncateMessage(`The sandbox stopped unexpectedly while loading: ${detail}`)
      : describeSyntaxError(err, selection.text));
  }

  // -------------------------------------------------------------------------------------------------------------
  // Game contexts
  // -------------------------------------------------------------------------------------------------------------

  /**
   * Prepares the role for a new game. Returns true when it is ready at once (random, a known error, or no
   * sandbox); otherwise `onReady` is called once the first context has booted or failed (tick 0 waits for it).
   *
   * @param {object} options
   * @param {number} options.gameGen
   * @param {number} options.seed
   * @param {number} options.timeoutMs the decision timeout T for this game
   * @param {object} options.observation the tick-0 observation; `init` gets it plus `reason: "start"`
   * @param {() => void} options.onReady
   * @param {() => void} [options.onTerminated] counts terminations in the game's metrics
   * @returns {boolean}
   */
  function startGame({ gameGen, seed, timeoutMs, observation, onReady, onTerminated = () => {} }) {
    endGame();
    if (disposed) return true;
    game = {
      gameGen,
      seed,
      timeoutMs,
      hardMs: hardLimitMs(timeoutMs),
      onReady,
      onTerminated,
      starting: false,
      tick: 0,
      context: null,
      contextsCreated: 0,
      pending: null,
      persistentReason: null,
      persistentMessage: null,
      onsetLogged: false,
      terminationStreak: 0,
      crashStreak: 0,
      needsRecovery: false,
      uncharged: null,
      last: null,
      protocolErrorTick: null,
      consoleTick: null,
      consoleLines: 0,
      consoleDropped: 0,
    };
    if (selection.kind === 'random') {
      setPersistent('none', null);
      return true;
    }
    if (verdict.status === 'error' || verdict.status === 'sandbox_unavailable') {
      // The load check already found a problem that a fresh evaluation would only repeat.
      setPersistent(verdict.reason, verdict.message);
      return true;
    }
    if (!createContext(observation, 'start')) {
      setPersistent('sandbox_unavailable', MESSAGES.unavailable);
      return true;
    }
    game.starting = true;
    touch();
    return false;
  }

  function setPersistent(reason, message) {
    game.persistentReason = reason;
    game.persistentMessage = message === null ? null : truncateMessage(message);
    game.onsetLogged = false;
    touch();
  }

  /** The latest tick's source and reason, as shown in the view; replaced (and the view bumped) only on change. */
  function setLast(source, reason, message) {
    const last = game.last;
    if (last !== null && last.source === source && last.reason === reason && last.message === message) return;
    game.last = Object.freeze({ source, reason, message });
    touch();
  }

  /** Creates and boots a game context. @returns {boolean} false if no context could be created */
  function createContext(observation, reason) {
    const contextIndex = game.contextsCreated;
    const token = {};
    const ctxGen = ++ctxGenCounter;
    const executor = createExecutor(selection.text, (data) => onGameMessage(token, data), (err) => onGameError(token, err));
    if (executor === null) return false;
    game.contextsCreated += 1;
    const ctx = {
      token, ctxGen, executor, contextIndex, phase: 'booting', evaluated: false, bootTimer: null,
      recovering: reason === 'recovered', lastReqId: 0,
    };
    game.context = ctx;
    const studentKey = deriveStreamKey(game.seed, studentStream, contextIndex);
    const posted = safePost(executor, bootMessage({
      gameGen: game.gameGen, ctxGen, mode: 'game', studentKey, rngCheck: mulberry32At(studentKey, 0),
      init: { observation: { ...observation, reason } },
    }));
    if (!posted) {
      safeTerminate(executor);
      game.context = null;
      return false;
    }
    ctx.bootTimer = scheduler.setTimeout(() => onBootBudget(token), INIT_TIMEOUT_MS);
    return true;
  }

  function dropContext() {
    const ctx = game.context;
    if (ctx === null) return;
    clear(ctx.bootTimer);
    safeTerminate(ctx.executor);
    game.context = null;
  }

  function clearPending() {
    const p = game.pending;
    if (p === null) return null;
    clear(p.deadlineTimer);
    clear(p.hardTimer);
    clear(p.stallTimer);
    game.pending = null;
    return p;
  }

  /** The first context finished booting (or failed): release tick 0. Always the caller's last action. */
  function finishStarting() {
    if (game === null || !game.starting) return;
    game.starting = false;
    touch();
    const { onReady } = game;
    onReady();
  }

  function onBootBudget(token) {
    const ctx = game === null ? null : game.context;
    if (ctx === null || ctx.token !== token || ctx.phase !== 'booting') return;
    const { evaluated } = ctx;
    dropContext();
    // No `evaluated` yet: top-level code was still running (load_error); after it: init was (init_error) (§H.2).
    setPersistent(evaluated ? 'init_error' : 'load_error', evaluated ? MESSAGES.initBudget : MESSAGES.gameLoadBudget);
    finishStarting();
  }

  function onGameMessage(token, data) {
    const ctx = game === null ? null : game.context;
    if (ctx === null || ctx.token !== token) return;
    const result = validateSandboxMessage(data, {
      gameGen: game.gameGen,
      ctxGen: ctx.ctxGen,
      pendingReqId: game.pending === null ? null : game.pending.reqId,
      lastReqId: ctx.lastReqId,
    });
    if (!result.ok) {
      protocolError(result.detail);
      return;
    }
    const message = result.message;
    switch (message.type) {
      case 'evaluated':
        if (ctx.phase !== 'booting' || ctx.evaluated) protocolError('evaluated outside boot');
        else ctx.evaluated = true;
        return;
      case 'booted':
        if (ctx.phase !== 'booting') protocolError('booted outside boot');
        else onBooted(ctx, message);
        return;
      case 'decision':
        onDecision(message);
        return;
      case 'console':
        onConsole(message);
        return;
      default:
        emitAgent('console_dropped', { count: message.count }, game.tick, game.gameGen);
    }
  }

  function onBooted(ctx, message) {
    clear(ctx.bootTimer);
    ctx.bootTimer = null;
    if (!message.ok) {
      dropContext();
      setPersistent(message.reason, bootFailureMessage(message));
      finishStarting();
      return;
    }
    ctx.phase = 'idle';
    if (ctx.recovering) emitAgent('recovered', { contextIndex: ctx.contextIndex }, game.tick, game.gameGen);
    if (message.lockdownGaps.length > 0 || message.rngMismatch) {
      emit('system', 'sandbox_diagnostic', tagged({ role, gaps: message.lockdownGaps, rngMismatch: message.rngMismatch }, game.gameGen), gameWhere());
    }
    finishStarting();
  }

  function onGameError(token, err) {
    const ctx = game === null ? null : game.context;
    if (ctx === null || ctx.token !== token) return;
    const detail = err !== null && typeof err === 'object' && typeof err.message === 'string' ? err.message : '';
    if (ctx.phase === 'booting' && !ctx.evaluated) {
      // An error before top-level code finished is a load failure (a syntax error, in practice).
      dropContext();
      setPersistent('load_error', describeSyntaxError(err, selection.text));
      finishStarting();
      return;
    }
    // After `evaluated`: the context crashed (AC-24 "Failures"; architecture "Context crash").
    const message = truncateMessage(`The sandbox stopped unexpectedly${detail === '' ? '.' : `: ${detail}`}`);
    dropContext();
    game.crashStreak += 1;
    game.needsRecovery = true;
    const p = clearPending();
    let resolution = null;
    if (p !== null && !p.judged) {
      p.judged = true;
      resolution = fallback('crashed', message);
    } else {
      // No tick is waiting on this context: the crash is charged to the next tick that asks for a decision.
      game.uncharged = message;
    }
    finishStarting();
    if (resolution !== null) p.callback(resolution);
  }

  function protocolError(detail) {
    // At most one protocol_error per agent per tick (AC-26).
    if (game.protocolErrorTick === game.tick) return;
    game.protocolErrorTick = game.tick;
    emitAgent('protocol_error', { detail }, game.tick, game.gameGen);
  }

  function onConsole(message) {
    if (game.consoleTick !== game.tick) {
      flushConsoleDrops();
      game.consoleTick = game.tick;
      game.consoleLines = 0;
    }
    if (game.consoleLines >= CONSOLE_LINES_PER_TICK) {
      game.consoleDropped += 1;
      return;
    }
    game.consoleLines += 1;
    emitAgent('console', { level: message.level, text: message.text, truncated: message.truncated }, game.tick, game.gameGen);
  }

  /** Lines past the host's own per-tick cap are reported once, for the tick they belonged to. */
  function flushConsoleDrops() {
    if (game.consoleDropped > 0) {
      emitAgent('console_dropped', { count: game.consoleDropped }, game.consoleTick, game.gameGen);
      game.consoleDropped = 0;
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Per tick
  // -------------------------------------------------------------------------------------------------------------

  /**
   * Boundary N, after interventions (Reference B steps 1–2). Recovery happens here, with this boundary's
   * observation and `reason: "recovered"` (architecture "Recovery timing").
   * @param {number} tick
   * @param {object} observation
   */
  function beginBoundary(tick, observation) {
    if (game === null) return;
    game.tick = tick;
    if (game.consoleTick !== tick) {
      flushConsoleDrops();
      game.consoleTick = tick;
      game.consoleLines = 0;
    }
    if (!game.needsRecovery || game.persistentReason !== null) return;
    game.needsRecovery = false;
    if (game.crashStreak >= MAX_CONSECUTIVE_CRASH_RECOVERIES) {
      // The crash guard: this many crashes with no answered request count as "recreation failed".
      goFinalCrashed(MESSAGES.crashLimit);
    } else if (!createContext(observation, 'recovered')) {
      goFinalCrashed(MESSAGES.recreateFailed);
    }
  }

  /** `crashed` for the rest of the game: the occurrence (if not yet charged), then the event "once more". */
  function goFinalCrashed(message) {
    if (game.uncharged !== null) {
      emitAgent('fallback', { reason: 'crashed', message: game.uncharged }, game.tick, game.gameGen);
      game.uncharged = null;
    }
    setPersistent('crashed', message);
    game.onsetLogged = true;
    emitAgent('fallback', { reason: 'crashed', message: game.persistentMessage }, game.tick, game.gameGen);
  }

  /** A fallback resolution. Per-occurrence reasons log on every occurrence (§A.8). */
  function fallback(reason, message) {
    const text = message === null ? null : truncateMessage(message);
    setLast('fallback', reason, text);
    if (!ONSET_ONLY_REASONS.includes(reason) && reason !== 'none') {
      emitAgent('fallback', { reason, message: text }, game.tick, game.gameGen);
    }
    return Object.freeze({ source: 'fallback', action: null, reason, message: text, elapsedMs: null });
  }

  /**
   * Step 3 for this agent when it is neither frozen nor manual. Returns the resolution at once when it is already
   * known (a persistent reason, the busy rule), or null and later calls `callback(resolution)` exactly once —
   * unless the game is stopped first. A resolution is `{source: "algorithm", action, elapsedMs}` or
   * `{source: "fallback", reason, message}`; the tick loop picks the fallback move.
   *
   * @param {object} observation
   * @param {(resolution: object) => void} callback
   */
  function request(observation, callback) {
    if (game === null) return Object.freeze({ source: 'fallback', action: null, reason: 'none', message: null, elapsedMs: null });
    if (game.persistentReason !== null) {
      const reason = game.persistentReason;
      if (!game.onsetLogged) {
        game.onsetLogged = true;
        if (reason !== 'none') emitAgent('fallback', { reason, message: game.persistentMessage }, game.tick, game.gameGen);
      }
      setLast('fallback', reason, game.persistentMessage);
      return Object.freeze({ source: 'fallback', action: null, reason, message: game.persistentMessage, elapsedMs: null });
    }
    if (game.uncharged !== null) {
      const message = game.uncharged;
      game.uncharged = null;
      return fallback('crashed', message);
    }
    const ctx = game.context;
    if (ctx === null || ctx.phase !== 'idle') {
      // The busy rule: no message is sent, and the tick is `timeout` at once (AC-24).
      return fallback('timeout', ctx !== null && ctx.phase === 'busy' ? MESSAGES.busy : MESSAGES.booting);
    }
    reqIdCounter += 1;
    const reqId = reqIdCounter;
    ctx.lastReqId = reqId;
    ctx.phase = 'busy';
    const sentAt = clock.now();
    const p = {
      reqId, sentAt, callback, judged: false,
      deadlineDue: sentAt + game.timeoutMs + REPLY_ALLOWANCE_MS,
      deadlineTimer: null, hardTimer: null, stallTimer: null,
    };
    game.pending = p;
    if (!safePost(ctx.executor, decideMessage({ gameGen: game.gameGen, ctxGen: ctx.ctxGen, reqId, observation }))) {
      // A context that cannot take a message is dead: treat it as a crash charged to this tick.
      clearPending();
      dropContext();
      game.crashStreak += 1;
      game.needsRecovery = true;
      return fallback('crashed', 'The sandbox stopped accepting messages.');
    }
    p.deadlineTimer = scheduler.setTimeout(() => onDeadline(p), game.timeoutMs + REPLY_ALLOWANCE_MS);
    // The hard limit is wall-clock time and keeps running while Paused (AC-24).
    p.hardTimer = scheduler.setTimeout(() => onHardLimit(p), game.hardMs);
    return null;
  }

  function onDecision(message) {
    const p = clearPending();
    const ctx = game.context;
    ctx.phase = 'idle';
    if (p.judged) {
      // A late reply to a request already judged `timeout`: discarded. It resets neither the termination streak
      // (AC-24) nor the crash streak, so the R-3 crash guard still trips.
      return;
    }
    // An answered request: the context is working again, so the crash guard starts over.
    game.crashStreak = 0;
    p.judged = true;
    let resolution;
    if (message.elapsedMs > game.timeoutMs) {
      resolution = fallback('timeout', `decideMove took ${message.elapsedMs} ms; the decision timeout is ${game.timeoutMs} ms.`);
    } else if (message.ok) {
      game.terminationStreak = 0;
      setLast('algorithm', null, null);
      resolution = Object.freeze({ source: 'algorithm', action: message.action, reason: null, message: null, elapsedMs: message.elapsedMs });
    } else {
      game.terminationStreak = 0;
      resolution = fallback(message.reason, message.message);
    }
    p.callback(resolution);
  }

  function onDeadline(p) {
    if (game === null || game.pending !== p || p.judged) return;
    p.deadlineTimer = null;
    const lateMs = clock.now() - p.deadlineDue;
    if (lateMs > HOST_STALL_THRESHOLD_MS) {
      // The host itself was stalled (AC-83): process replies already waiting first, then judge.
      emit('system', 'host_stall', tagged({ role, lateMs }, game.gameGen), gameWhere());
      p.stallTimer = scheduler.defer(() => judgeTimeout(p));
      return;
    }
    judgeTimeout(p);
  }

  function judgeTimeout(p) {
    if (game === null || game.pending !== p || p.judged) return;
    p.judged = true;
    p.stallTimer = null;
    // The context stays busy until it answers or reaches the hard limit; its top-level variables are kept.
    const resolution = fallback('timeout', `decideMove did not answer within ${game.timeoutMs} ms.`);
    p.callback(resolution);
  }

  function onHardLimit(p) {
    if (game === null || game.pending !== p) return;
    const unjudged = !p.judged;
    p.judged = true;
    clearPending();
    dropContext();
    game.terminationStreak += 1;
    game.onTerminated();
    emitAgent('terminated', { streak: game.terminationStreak }, game.tick, game.gameGen);
    if (game.terminationStreak >= MAX_CONSECUTIVE_TERMINATIONS) setPersistent('disabled', MESSAGES.disabled);
    else game.needsRecovery = true;
    const resolution = unjudged ? fallback('timeout', `decideMove did not answer within ${game.timeoutMs} ms.`) : null;
    if (resolution !== null) p.callback(resolution);
  }

  /** Ends the current game: terminates its context and silences every timer and reply (Stop, Restart, end). */
  function endGame() {
    if (game === null) return;
    clearPending();
    dropContext();
    game = null;
    touch();
  }

  function dispose() {
    if (disposed) return;
    cancelCheck();
    endGame();
    disposed = true;
  }

  /** An immutable summary for the session view; the same object until something changes. */
  function getSnapshot() {
    if (snapshot === null) {
      snapshot = Object.freeze({
        version,
        selection,
        verdict,
        game: game === null ? null : Object.freeze({
          starting: game.starting,
          persistentReason: game.persistentReason,
          persistentMessage: game.persistentMessage,
          last: game.last,
        }),
      });
    }
    return snapshot;
  }

  return {
    role,
    index,
    select,
    adopt,
    startGame,
    beginBoundary,
    request,
    endGame,
    dispose,
    getSnapshot,
    /** Internal counters, for tests and diagnostics only. */
    debug() {
      return game === null ? null : {
        contextPhase: game.context === null ? null : game.context.phase,
        contextIndex: game.context === null ? null : game.context.contextIndex,
        contextsCreated: game.contextsCreated,
        terminationStreak: game.terminationStreak,
        crashStreak: game.crashStreak,
        needsRecovery: game.needsRecovery,
        pendingReqId: game.pending === null ? null : game.pending.reqId,
      };
    },
    /** True while the load check runs (Start is gated: `agent_loading`). */
    isLoading: () => check !== null,
    get version() {
      return version;
    },
  };
}
