// MazeMind Arena sandbox harness (api-contract §H.3, ADR-004).
//
// This file is read as TEXT and is never imported: Vite `?raw` in the browser, `fs` in Node tests.
// composeAgentScript() (compose.js) appends `(self, mulberry32At)(function () { <student script> })`, so the file
// must stay exactly ONE parenthesized function expression with NO trailing semicolon (the shape is lint-enforced,
// ADR-005). It references only its parameters and ECMAScript built-ins, so the identical text runs in a Worker and
// in Node `vm` (AC-82).
//
// Lock down first (api-contract §H.1, owner decision SB-1): the harness is curried. `agentHarness(scope, rngAt)`
// captures, locks down and starts listening, and only then returns the function that receives the student factory.
// The engine evaluates the argument list holding the factory after that call has returned, so student text that
// escapes the factory (for example `}, expr, function () {`) runs after the lockdown. Until boot, Math.random and
// crypto are placeholders that throw, so escaped code cannot draw unseeded values either.
//
// Lines reported here (`booted.line`) are lines of the COMPOSED script; the executors map them to student lines
// (orchestrator decision R-1).
//
// Isolation here is best-effort for practice and is not a security boundary (api-contract §A.5).
(function agentHarness(scope, rngAt) {
  'use strict';

  // -----------------------------------------------------------------------------------------------------------
  // 1. Capture first. These references must survive the lockdown below and any tampering by student code.
  // -----------------------------------------------------------------------------------------------------------
  const post = scope.postMessage.bind(scope);
  const listen = scope.addEventListener.bind(scope);
  const perf = scope.performance;
  const now = perf.now.bind(perf);
  const PromiseCtor = scope.Promise;
  const promiseThen = PromiseCtor && PromiseCtor.prototype ? PromiseCtor.prototype.then : undefined;
  const EventCtor = scope.Event;
  const eventPreventDefault = EventCtor && EventCtor.prototype ? EventCtor.prototype.preventDefault : undefined;
  // Kept only for the ADR-004 S8 fallback (patching its methods when the global cannot be shadowed).
  let nativeCrypto;
  try {
    nativeCrypto = Reflect.get(scope, 'crypto');
  } catch {
    nativeCrypto = undefined;
  }

  const apply = Reflect.apply;
  const defineProperty = Reflect.defineProperty;
  const deleteProperty = Reflect.deleteProperty;
  const getPrototypeOf = Reflect.getPrototypeOf;
  const reflectGet = Reflect.get;
  const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
  const objectToString = Object.prototype.toString;
  const jsonStringify = JSON.stringify;
  const toText = String;
  const stringSlice = String.prototype.slice;
  const isInteger = Number.isInteger;
  const BigIntFn = BigInt;
  const ErrorCtor = Error;
  const TypeErrorCtor = TypeError;
  const Uint8ArrayCtor = Uint8Array;
  const typedArrayPrototype = getPrototypeOf(Uint8Array.prototype);
  const typedArrayTag = getOwnPropertyDescriptor(typedArrayPrototype, Symbol.toStringTag).get;
  const typedArrayByteLength = getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength').get;
  const typedArrayLength = getOwnPropertyDescriptor(typedArrayPrototype, 'length').get;
  const regExpExec = RegExp.prototype.exec;

  const PROTOCOL_VERSION = 1;
  const ACTIONS = ['UP', 'DOWN', 'LEFT', 'RIGHT', 'STAY'];
  const MESSAGE_MAX = 500;
  const UINT32_RANGE = 4294967296;
  const MAX_RANDOM_BYTES = 65536;
  const HEX = '0123456789abcdef';
  const CONSOLE_LEVELS = ['log', 'info', 'warn', 'error', 'debug'];
  // §A.5 "Removed before your code runs" and "Blocked".
  const REMOVED = ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask', 'MessageChannel',
    'MessagePort'];
  const BLOCKED = ['postMessage', 'close', 'importScripts', 'fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream',
    'EventSource', 'WebTransport', 'Worker', 'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches', 'navigator',
    'requestAnimationFrame', 'cancelAnimationFrame', 'onmessage', 'onmessageerror'];
  // A stack frame line: V8 "    at fn (url:L:C)" / "    at url:L:C"; SpiderMonkey and JSC "fn@url:L:C".
  const FRAME_LINE = /^(?:\s*at .*?|.*?@.*?):(\d+):\d+\)?\s*$/m;

  // -----------------------------------------------------------------------------------------------------------
  // 2. Lockdown: delete each name from the global and from every object on its prototype chain. This all happens
  //    before the composed script evaluates the argument list that holds the student factory (SB-1).
  // -----------------------------------------------------------------------------------------------------------
  const lockdownGaps = [];
  const scopeChain = [];
  for (let target = scope; target !== null && target !== undefined; target = getPrototypeOf(target)) {
    scopeChain.push(target);
  }
  const prototypeChain = [];
  for (let i = 1; i < scopeChain.length; i += 1) prototypeChain.push(scopeChain[i]);

  function addGap(name) {
    for (let i = 0; i < lockdownGaps.length; i += 1) {
      if (lockdownGaps[i] === name) return;
    }
    lockdownGaps.push(name);
  }

  // Deletes `name` from each target. Where the engine refuses, neutralizes what it still lets us change.
  // Returns true when a property is left on any target.
  function removeFrom(targets, name) {
    let left = false;
    for (const target of targets) {
      if (getOwnPropertyDescriptor(target, name) === undefined) continue;
      deleteProperty(target, name);
      const rest = getOwnPropertyDescriptor(target, name);
      if (rest === undefined) continue;
      left = true;
      if (rest.configurable) {
        defineProperty(target, name, { value: undefined, writable: false, enumerable: false, configurable: true });
      } else if (rest.writable) {
        defineProperty(target, name, { value: undefined });
      }
    }
    return left;
  }

  function lockDown(name) {
    let gap = removeFrom(scopeChain, name);
    try {
      if (reflectGet(scope, name) !== undefined) gap = true;
    } catch {
      gap = true;
    }
    if (gap) addGap(name);
  }

  for (const name of REMOVED) lockDown(name);
  for (const name of BLOCKED) lockDown(name);
  // Reserved for a future helper library; undefined in API v1 (§A.1). Configurable, so a later version can define it.
  if (!defineProperty(scope, 'Arena', { value: undefined, writable: false, enumerable: false, configurable: true })) {
    addGap('Arena');
  }

  // Until boot installs the seeded stream (§A.7), Math.random and crypto are placeholders that throw, so code that
  // escapes the student factory cannot draw unseeded values (SB-1). installCrypto also removes the native crypto
  // from the prototype chain now, before any student code exists (SB-2), and again after boot.
  function unavailableUntilBoot(name) {
    return function unavailable() {
      throw new ErrorCtor(`${name} is not available until the agent has booted`);
    };
  }
  if (!defineProperty(Math, 'random', {
    value: unavailableUntilBoot('Math.random'), writable: true, enumerable: false, configurable: true,
  })) {
    addGap('Math.random');
  }
  installCrypto({
    getRandomValues: unavailableUntilBoot('crypto.getRandomValues'),
    randomUUID: unavailableUntilBoot('crypto.randomUUID'),
  });

  // -----------------------------------------------------------------------------------------------------------
  // 3. Listen with the captured addEventListener, before any student code can add listeners of its own.
  // -----------------------------------------------------------------------------------------------------------
  listen('message', onMessage);
  listen('unhandledrejection', onUnhandledRejection);

  // Per-context state. The lockdown above is complete before any student code runs; boot may add the names of
  // replacements it could not install (Math.random, crypto, console). postMessage's structured clone reads own
  // properties, so tampered Array.prototype setters cannot change what the host receives.
  let studentFactory;
  let booted = false;
  let gameGen = null;
  let ctxGen = null;
  let decideFn;
  let streamKey = 0;
  let drawIndex = 0;
  let consoleLines = 5;
  let consoleChars = 200;
  let turnReqId = null;
  let turnLines = 0;
  let turnDropped = 0;

  function onUnhandledRejection(event) {
    try {
      if (eventPreventDefault !== undefined) apply(eventPreventDefault, event, []);
      else if (event !== null && typeof event === 'object' && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
    } catch {
      // Nothing useful to do: the rejection stays inside this context either way.
    }
  }

  function onMessage(event) {
    const message = event.data;
    if (message === null || typeof message !== 'object' || message.v !== PROTOCOL_VERSION) return;
    if (message.type === 'boot') onBoot(message);
    else if (message.type === 'decide') onDecide(message);
  }

  // -----------------------------------------------------------------------------------------------------------
  // 4. boot: seed randomness, replace console, evaluate the student script, then init (mode "game" only).
  // -----------------------------------------------------------------------------------------------------------
  function onBoot(message) {
    if (booted) return;
    booted = true;
    gameGen = message.gameGen;
    ctxGen = message.ctxGen;
    const mode = message.mode === 'game' ? 'game' : 'check';
    if (typeof studentFactory !== 'function') {
      // The composed script stopped before handing over the factory (code that escaped it threw).
      failBoot('load_error', 'The agent script did not finish loading.', null);
      return;
    }

    streamKey = message.studentKey >>> 0;
    drawIndex = 0;
    installSeededRandom();
    const rngMismatch = rngAt(streamKey, 0) !== message.rngCheck;
    setConsoleLimits(message.consoleLimits);
    installConsole();
    beginConsoleTurn(null);

    const t0 = now();
    let entries;
    try {
      entries = studentFactory();
    } catch (error) {
      failBoot('load_error', describeError('Top-level code threw', error), lineOf(error));
      return;
    }
    const evalMs = elapsedSince(t0);

    let initFn;
    try {
      if (entries !== null && (typeof entries === 'object' || typeof entries === 'function')) {
        decideFn = entries.decideMove;
        initFn = entries.init;
      }
    } catch (error) {
      decideFn = undefined;
      failBoot('load_error', describeError('Top-level code returned an unreadable value', error), null);
      return;
    }
    const hasDecideMove = typeof decideFn === 'function';
    const hasInit = typeof initFn === 'function';
    if (!hasDecideMove) decideFn = undefined;
    send('evaluated', { hasDecideMove, hasInit, evalMs });

    if (!hasDecideMove) {
      failBoot('missing_function', 'No top-level decideMove function was found. Define function decideMove(state) ' +
        'at the top level of the file.', null);
      return;
    }
    if (mode === 'check') {
      // The load check runs top-level code only; it never calls init or decideMove (AC-30, §A.4).
      decideFn = undefined;
      finishConsoleTurn();
      send('booted', { ok: true, hasInit, evalMs, initMs: null, lockdownGaps, rngMismatch });
      return;
    }

    let initMs = null;
    const initArgument = message.init !== null && typeof message.init === 'object' ? message.init.observation : undefined;
    if (hasInit && initArgument !== undefined) {
      const t1 = now();
      try {
        absorbPromise(initFn(initArgument));
      } catch (error) {
        decideFn = undefined;
        failBoot('init_error', describeError('init threw', error), lineOf(error));
        return;
      }
      initMs = elapsedSince(t1);
    }
    finishConsoleTurn();
    send('booted', { ok: true, hasInit, evalMs, initMs, lockdownGaps, rngMismatch });
  }

  function failBoot(reason, message, line) {
    finishConsoleTurn();
    send('booted', { ok: false, reason, message: truncate(message, MESSAGE_MAX), line });
  }

  // -----------------------------------------------------------------------------------------------------------
  // 5. decide: time decideMove inside the sandbox and reduce its result to a primitive.
  // -----------------------------------------------------------------------------------------------------------
  function onDecide(message) {
    if (decideFn === undefined) return;
    if (message.gameGen !== gameGen || message.ctxGen !== ctxGen) return;
    const reqId = message.reqId;
    beginConsoleTurn(reqId);

    let result;
    let thrown = false;
    let error;
    const t0 = now();
    try {
      result = decideFn(message.observation);
    } catch (caught) {
      thrown = true;
      error = caught;
    }
    const elapsedMs = elapsedSince(t0);

    if (thrown) {
      const text = describeError('decideMove threw', error);
      finishConsoleTurn();
      send('decision', { reqId, ok: false, reason: 'exception', message: text, elapsedMs });
      return;
    }
    if (typeof result === 'string' && isAction(result)) {
      finishConsoleTurn();
      send('decision', { reqId, ok: true, action: result, elapsedMs });
      return;
    }
    const wasPromise = absorbPromise(result);
    const text = describeReturn(result, wasPromise);
    finishConsoleTurn();
    send('decision', { reqId, ok: false, reason: 'invalid_return', message: text, elapsedMs });
  }

  function isAction(value) {
    for (let i = 0; i < ACTIONS.length; i += 1) {
      if (ACTIONS[i] === value) return true;
    }
    return false;
  }

  // Marks a returned Promise as handled, so a rejected one never becomes an unhandled rejection (§H.3 step 5).
  // Returns true when `value` was a real Promise. Reads no property of `value`.
  function absorbPromise(value) {
    if (promiseThen === undefined || value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      return false;
    }
    try {
      apply(promiseThen, value, [undefined, ignoreRejection]);
      return true;
    } catch {
      return false;
    }
  }

  function ignoreRejection() {
    return undefined;
  }

  // Built from typeof only: no property of the returned value is read (it may be a Proxy or have getters).
  function describeReturn(value, wasPromise) {
    let what;
    if (wasPromise) what = 'a Promise (decideMove must return synchronously; async functions are not supported)';
    else if (value === undefined) what = 'undefined (is a return statement missing?)';
    else if (value === null) what = 'null';
    else if (typeof value === 'string') {
      what = `the string ${jsonStringify(truncate(value, 40))}, which is not an action (actions are case-sensitive)`;
    } else what = `a value of type ${typeof value}`;
    return truncate(`decideMove returned ${what}; expected one of "UP", "DOWN", "LEFT", "RIGHT", "STAY"`, MESSAGE_MAX);
  }

  function describeError(prefix, error) {
    let detail;
    try {
      if (error !== null && (typeof error === 'object' || typeof error === 'function')) {
        const name = error.name;
        const message = error.message;
        const label = typeof name === 'string' && name !== '' ? `${name}: ` : '';
        detail = label + (message === undefined ? '' : toText(message));
      } else {
        detail = toText(error);
      }
    } catch {
      detail = 'a value that could not be described';
    }
    return truncate(`${prefix}: ${detail}`, MESSAGE_MAX);
  }

  // Best-effort line in the COMPOSED script; the host subtracts studentLineOffset (§H.1). null when unknown.
  function lineOf(error) {
    try {
      if (error === null || (typeof error !== 'object' && typeof error !== 'function')) return null;
      const lineNumber = error.lineNumber;
      if (isInteger(lineNumber) && lineNumber > 0) return lineNumber;
      const stack = error.stack;
      if (typeof stack !== 'string') return null;
      const match = apply(regExpExec, FRAME_LINE, [stack]);
      if (match === null) return null;
      const line = +match[1];
      return isInteger(line) && line > 0 ? line : null;
    } catch {
      return null;
    }
  }

  // -----------------------------------------------------------------------------------------------------------
  // Seeded randomness (§A.7): one sequential stream per context; value n = rngAt(studentKey, n).
  // -----------------------------------------------------------------------------------------------------------
  function draw() {
    const value = rngAt(streamKey, drawIndex);
    drawIndex += 1;
    return value;
  }

  function random() {
    return draw() / UINT32_RANGE;
  }

  function integerBits(tag) {
    switch (tag) {
      case 'Int8Array':
      case 'Uint8Array':
      case 'Uint8ClampedArray':
        return 8;
      case 'Int16Array':
      case 'Uint16Array':
        return 16;
      case 'Int32Array':
      case 'Uint32Array':
        return 32;
      case 'BigInt64Array':
      case 'BigUint64Array':
        return 64;
      default:
        return 0;
    }
  }

  function getRandomValues(array) {
    const bits = integerBits(apply(typedArrayTag, array, []));
    if (bits === 0) {
      throw new TypeErrorCtor('crypto.getRandomValues: the argument must be an integer TypedArray');
    }
    const byteLength = apply(typedArrayByteLength, array, []);
    if (byteLength > MAX_RANDOM_BYTES) {
      const quota = new ErrorCtor(`crypto.getRandomValues: ${byteLength} bytes requested, the limit is ${MAX_RANDOM_BYTES}`);
      defineProperty(quota, 'name', { value: 'QuotaExceededError', writable: true, enumerable: false, configurable: true });
      throw quota;
    }
    const length = apply(typedArrayLength, array, []);
    for (let i = 0; i < length; i += 1) {
      if (bits === 64) {
        const hi = draw();
        const lo = draw();
        array[i] = (BigIntFn(hi) << 32n) | BigIntFn(lo);
      } else if (bits === 32) {
        array[i] = draw();
      } else if (bits === 16) {
        array[i] = draw() & 0xFFFF;
      } else {
        array[i] = draw() & 0xFF;
      }
    }
    return array;
  }

  function randomUUID() {
    const bytes = new Uint8ArrayCtor(16);
    for (let word = 0; word < 4; word += 1) {
      const value = draw();
      bytes[word * 4] = value >>> 24;
      bytes[word * 4 + 1] = (value >>> 16) & 0xFF;
      bytes[word * 4 + 2] = (value >>> 8) & 0xFF;
      bytes[word * 4 + 3] = value & 0xFF;
    }
    bytes[6] = (bytes[6] & 0x0F) | 0x40;
    bytes[8] = (bytes[8] & 0x3F) | 0x80;
    let text = '';
    for (let i = 0; i < 16; i += 1) {
      if (i === 4 || i === 6 || i === 8 || i === 10) text += '-';
      text += HEX[bytes[i] >>> 4] + HEX[bytes[i] & 0x0F];
    }
    return text;
  }

  function installSeededRandom() {
    if (!defineProperty(Math, 'random', { value: random, writable: true, enumerable: false, configurable: true })) {
      addGap('Math.random');
    }
    installCrypto({ getRandomValues, randomUUID });
  }

  // Shadows the global crypto with `replacement`, then deletes crypto from every object on the prototype chain, so
  // the native getter cannot be recovered through Object.getOwnPropertyDescriptor(prototype, "crypto").get
  // (§H.3 step 2, owner decision SB-2; spike S8 verifies it per browser).
  function installCrypto(replacement) {
    const shadowed = defineProperty(scope, 'crypto', {
      value: replacement, writable: true, enumerable: true, configurable: true,
    });
    if (removeFrom(prototypeChain, 'crypto')) addGap('crypto');
    if (shadowed && reflectGet(scope, 'crypto') === replacement) return;
    // ADR-004 S8 fallback: the global could not be shadowed, so patch the methods on the native object instead.
    addGap('crypto');
    try {
      if (nativeCrypto !== null && typeof nativeCrypto === 'object') {
        defineProperty(nativeCrypto, 'getRandomValues', { value: replacement.getRandomValues, writable: true, configurable: true });
        defineProperty(nativeCrypto, 'randomUUID', { value: replacement.randomUUID, writable: true, configurable: true });
      }
    } catch {
      // Already reported in lockdownGaps.
    }
  }

  // -----------------------------------------------------------------------------------------------------------
  // Console (§A.9): streamed as produced, capped per request ("tick"), dropped lines counted.
  // -----------------------------------------------------------------------------------------------------------
  function setConsoleLimits(limits) {
    if (limits === null || typeof limits !== 'object') return;
    if (isInteger(limits.lines) && limits.lines >= 0) consoleLines = limits.lines;
    if (isInteger(limits.chars) && limits.chars > 0) consoleChars = limits.chars;
  }

  function beginConsoleTurn(reqId) {
    turnReqId = reqId;
    turnLines = 0;
    turnDropped = 0;
  }

  function finishConsoleTurn() {
    if (turnDropped > 0) send('console_dropped', { reqId: turnReqId, count: turnDropped });
    turnDropped = 0;
  }

  function installConsole() {
    const replacement = {};
    for (const level of CONSOLE_LEVELS) {
      replacement[level] = function consoleLine(...args) {
        emitConsole(level, args);
      };
    }
    if (!defineProperty(scope, 'console', { value: replacement, writable: true, enumerable: false, configurable: true })) {
      addGap('console');
    }
  }

  function emitConsole(level, args) {
    if (turnLines >= consoleLines) {
      turnDropped += 1;
      return;
    }
    turnLines += 1;
    let text = '';
    for (let i = 0; i < args.length && text.length <= consoleChars; i += 1) {
      text += (i === 0 ? '' : ' ') + formatConsoleValue(args[i]);
    }
    let truncated = false;
    if (text.length > consoleChars) {
      text = apply(stringSlice, text, [0, consoleChars]);
      truncated = true;
    }
    send('console', { reqId: turnReqId, level, text, truncated });
  }

  function formatConsoleValue(value) {
    const kind = typeof value;
    if (kind === 'string') return value;
    if (kind === 'function') {
      let name = '';
      try {
        const own = value.name;
        if (typeof own === 'string') name = own;
      } catch {
        name = '';
      }
      return name === '' ? '[Function (anonymous)]' : `[Function ${name}]`;
    }
    if (kind !== 'object' || value === null) return toText(value);
    try {
      const json = jsonStringify(value);
      if (typeof json === 'string') return json;
    } catch {
      // Cycles, BigInt values and throwing toJSON fall back to the tag below.
    }
    try {
      return apply(objectToString, value, []);
    } catch {
      return '[object]';
    }
  }

  // -----------------------------------------------------------------------------------------------------------
  // Helpers.
  // -----------------------------------------------------------------------------------------------------------
  function send(type, fields) {
    post({ v: PROTOCOL_VERSION, type, gameGen, ctxGen, ...fields });
  }

  function elapsedSince(t0) {
    const elapsed = now() - t0;
    return elapsed > 0 ? elapsed : 0;
  }

  function truncate(text, max) {
    return text.length > max ? apply(stringSlice, text, [0, max]) : text;
  }

  // -----------------------------------------------------------------------------------------------------------
  // The curried half (§H.1): it receives the student factory only after everything above has run. The factory is
  // kept for boot; nothing else is returned, so code that escapes the factory gets nothing it could call.
  // -----------------------------------------------------------------------------------------------------------
  return function receiveStudentFactory(factory) {
    if (studentFactory === undefined && typeof factory === 'function') studentFactory = factory;
    return undefined;
  };
})
