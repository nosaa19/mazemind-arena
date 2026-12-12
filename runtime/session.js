// Session façade (api-contract §E; data-model §5; AC-9, AC-10, AC-15, AC-16, AC-34, AC-41, AC-49–AC-53, AC-84, AC-87).
//
// The UI's only entry to the runtime. Every command is synchronous, returns a Result and never throws for an
// expected failure: arguments are validated here first (decision E-6), so no engine TypeError escapes.
//
// Each entry point — a command, a scheduler callback, an executor callback — runs as one "turn". Events produced in
// a turn are delivered once, in seq order, through `onEvents`, followed by one `onChange` when the view changed
// (§E.6). `getView()` returns an immutable SessionView whose unchanged sub-objects keep their identity.
import {
  ACTIONS, BASE_TICKS_PER_SECOND, MAP_MAX_SIZE, MAP_MIN_SIZE, MAP_NAME_MAX_LENGTH, MAX_VIRUSES, ROLES, SETTINGS_BOUNDS,
  SPEEDS, TILES,
} from '../engine/contract/constants.js';
import {
  countFood, createBlankMap, defaultConfig, editMap, floodFillRegion, parseMapFile, releaseInTicks, validateMap,
  validateSettings, virusMoves,
} from '../engine/index.js';
import { createAgentHost, statusForReason } from './agent-host.js';
import { checkAgentSize, truncateMessage } from './agent-source.js';
import { copyMap, freezeMapCopy } from './authored-map.js';
import { checkCommand } from './lifecycle.js';
import { createEventLog } from './log-events.js';
import { emptyMetrics } from './metrics.js';
import { inverseCells } from './queue.js';
import { RANDOM_AGENT_NAME, RECORD_CONFIG_KEYS } from './record.js';
import { createGameLoop } from './tick-loop.js';

const UI_EVENT_TYPES = Object.freeze({
  map_saved: 'gm', map_exported: 'gm', map_duplicated: 'gm', map_deleted: 'gm', render_error: 'system',
});
const SHA256_HEX = /^[0-9a-f]{64}$/;
const EMPTY_LIST = Object.freeze([]);
const EMPTY_METRICS = emptyMetrics();
const MAX_FLUSH_ROUNDS = 100;

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isRole = (v) => v === 'runner' || v === 'virus';

function fail(code, message, details) {
  const error = { code, message: truncateMessage(message) };
  if (details !== undefined) error.details = details;
  return { ok: false, error };
}

const invalidArgument = (message, details) => fail('invalid_argument', message, details);

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

function configFrom(settings) {
  const config = {};
  for (const key of RECORD_CONFIG_KEYS) config[key] = settings[key];
  return config;
}

/** A trimmed map name of 1–40 characters, or null. */
function cleanName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= MAP_NAME_MAX_LENGTH ? name : null;
}

/** The name for an imported map without one: the file name without its folder and `.json`, at most 40 characters. */
function nameFromFile(fileName) {
  const base = fileName.split(/[\\/]/).pop().replace(/\.json$/i, '').trim();
  const name = base.slice(0, MAP_NAME_MAX_LENGTH).trim();
  return name === '' ? 'Imported map' : name;
}

/** Validates an untrusted MapData through the map-file parser (all §C structural checks). */
function checkMapData(map) {
  if (!isPlainObject(map)) return { ok: false, code: 'not_an_object' };
  let text;
  try {
    text = JSON.stringify({
      formatVersion: 1,
      name: null,
      width: hasOwn(map, 'width') ? map.width : undefined,
      height: hasOwn(map, 'height') ? map.height : undefined,
      rows: hasOwn(map, 'rows') ? map.rows : undefined,
      spawns: hasOwn(map, 'spawns') ? map.spawns : undefined,
    });
  } catch {
    return { ok: false, code: 'invalid_json' };
  }
  const parsed = parseMapFile(text);
  return parsed.ok ? { ok: true, map: parsed.map } : { ok: false, code: parsed.error.code };
}

function assertPorts({ clock, scheduler, executorFactory }) {
  if (clock === null || typeof clock !== 'object' || typeof clock.now !== 'function' || typeof clock.wallTimeIso !== 'function') {
    throw new TypeError('createSession: options.clock must provide now() and wallTimeIso()');
  }
  if (scheduler === null || typeof scheduler !== 'object' || typeof scheduler.setTimeout !== 'function'
    || typeof scheduler.clearTimeout !== 'function' || typeof scheduler.defer !== 'function') {
    throw new TypeError('createSession: options.scheduler must provide setTimeout, clearTimeout and defer');
  }
  if (executorFactory === null || typeof executorFactory !== 'object' || typeof executorFactory.create !== 'function') {
    throw new TypeError('createSession: options.executorFactory must provide create()');
  }
}

/**
 * @param {import('../engine/contract/types.js').SessionOptions} options
 * @returns {import('../engine/contract/types.js').Session}
 */
export function createSession(options) {
  if (!isPlainObject(options)) throw new TypeError('createSession needs an options object');
  assertPorts(options);
  const { clock, scheduler, executorFactory } = options;

  // ---- settings (Reference D defaults, the page-load seed, optional overrides) -----------------------------------
  const initialSettings = { ...defaultConfig(), seed: options.seed };
  if (options.config !== undefined) {
    if (!isPlainObject(options.config)) throw new TypeError('createSession: options.config must be an object');
    for (const key of Object.keys(options.config)) {
      if (!RECORD_CONFIG_KEYS.includes(key)) throw new TypeError(`createSession: unknown config key ${key}`);
      initialSettings[key] = options.config[key];
    }
  }
  const settingsCheck = validateSettings(initialSettings);
  if (!settingsCheck.ok) {
    throw new TypeError(`createSession: invalid settings (${settingsCheck.errors.map((e) => `${e.field}: ${e.code}`).join(', ')})`);
  }
  let settings = Object.freeze(initialSettings);

  // ---- the working map ----------------------------------------------------------------------------------------------
  const meta = options.initialMapMeta;
  const metaName = isPlainObject(meta) ? cleanName(meta.name) : null;
  if (metaName === null || meta.origin !== 'bundled' || typeof meta.bundledId !== 'string') {
    throw new TypeError('createSession: initialMapMeta must be {name, origin: "bundled", bundledId}');
  }
  const initialCheck = checkMapData(options.initialMap);
  if (!initialCheck.ok) throw new TypeError(`createSession: initialMap is not a valid map (${initialCheck.code})`);
  let working = Object.freeze({
    map: freezeMapCopy({ ...initialCheck.map, name: metaName }),
    name: metaName,
    origin: 'bundled',
    bundledId: meta.bundledId,
    dirty: false,
  });
  let validation = deepFreeze(validateMap(working.map));
  let sessionUndo = { available: false, appliedCells: null };

  let speed = 1;
  let gameGen = 0;
  /** The current game (Running, Paused or Ended) or null in Ready. */
  let game = null;
  /** The most recent game, kept for getRecord() and the metrics after it leaves the view. */
  let lastGame = null;
  let disposed = false;

  // ---- turns, events and listeners --------------------------------------------------------------------------------
  const log = createEventLog({ clock });
  const listeners = new Set();
  let depth = 0;
  let flushing = false;
  let changedInTurn = false;
  let viewCache = null;
  let listenerErrorLogged = false;

  function markChanged() {
    changedInTurn = true;
    viewCache = null;
  }

  function turn(fn) {
    depth += 1;
    try {
      return fn();
    } finally {
      depth -= 1;
      if (depth === 0 && !flushing) flush();
    }
  }

  function safeCall(fn) {
    try {
      fn();
    } catch (error) {
      if (listenerErrorLogged) return;
      listenerErrorLogged = true;
      let message;
      try {
        message = error !== null && typeof error === 'object' && typeof error.message === 'string' ? error.message : String(error);
      } catch {
        message = 'A listener threw a value that could not be described.';
      }
      log.emit('system', 'listener_error', { message: truncateMessage(message) }, where());
      markChanged();
    }
  }

  function flush() {
    flushing = true;
    try {
      for (let round = 0; round < MAX_FLUSH_ROUNDS; round += 1) {
        const events = log.drain();
        const changed = changedInTurn;
        changedInTurn = false;
        if (events.length === 0 && !changed) return;
        const batch = Object.freeze(events);
        for (const listener of Array.from(listeners)) {
          if (batch.length > 0 && typeof listener.onEvents === 'function') safeCall(() => listener.onEvents(batch));
        }
        for (const listener of Array.from(listeners)) {
          if (changed && typeof listener.onChange === 'function') safeCall(() => listener.onChange());
        }
      }
    } finally {
      flushing = false;
    }
  }

  // ---- ports handed to the internals: every callback runs as one turn ----------------------------------------------
  const liveTimers = new Set();
  const managedScheduler = Object.freeze({
    setTimeout(fn, ms) {
      let handle = null;
      handle = scheduler.setTimeout(() => {
        liveTimers.delete(handle);
        if (!disposed) turn(fn);
      }, ms);
      liveTimers.add(handle);
      return handle;
    },
    clearTimeout(handle) {
      if (handle === null || handle === undefined) return;
      liveTimers.delete(handle);
      scheduler.clearTimeout(handle);
    },
    defer(fn) {
      let handle = null;
      handle = scheduler.defer(() => {
        liveTimers.delete(handle);
        if (!disposed) turn(fn);
      });
      liveTimers.add(handle);
      return handle;
    },
  });
  const guard = (fn) => (...args) => {
    if (!disposed) turn(() => fn(...args));
  };

  const lifecycle = () => (game === null ? 'ready' : game.lifecycle);
  const inGame = () => game !== null && game.lifecycle !== 'ended';
  /** Where an event happens: the current boundary during a game; null tick and generation in Ready and Ended. */
  const where = () => (inGame() ? { tick: game.state.tick, gameGen: game.gameGen } : { tick: null, gameGen: null });
  const emit = (category, type, payload, at) => {
    log.emit(category, type, payload, at);
  };
  const gm = (type, payload, at = where()) => emit('gm', type, payload, at);

  // One host for the Runner and one per possible Virus. Virus 1's host (index 0) holds the Virus selection and runs
  // its load check; a game uses the first `virusCount` Virus hosts, and the others adopt Virus 1's program.
  const hostOptions = { clock, scheduler: managedScheduler, executorFactory, emit, changed: markChanged, guard };
  const hosts = {
    runner: createAgentHost({ role: 'runner', ...hostOptions }),
    virus: Array.from({ length: MAX_VIRUSES }, (_, index) => createAgentHost({ role: 'virus', index, ...hostOptions })),
  };
  /** The host that holds a role's selection and load check. */
  const selectionHost = (role) => (role === 'runner' ? hosts.runner : hosts.virus[0]);
  const allHosts = () => [hosts.runner, ...hosts.virus];

  function refreshValidation() {
    validation = deepFreeze(validateMap(currentMap()));
  }

  /** The working map in Ready; the authored map (named like the working map) once a game exists. */
  function currentMap() {
    if (game === null) return working.map;
    const authored = game.authored.get();
    return authored.name === working.name ? authored : freezeMapCopy({ ...authored, name: working.name });
  }

  function onMapEdited() {
    working = Object.freeze({ ...working, dirty: true });
    refreshValidation();
    markChanged();
  }

  /** Ended → Ready: the finished game leaves the view (its record and metrics stay available). */
  function leaveGame() {
    game = null;
  }

  function launch(snapshot) {
    const loop = createGameLoop({
      clock,
      scheduler: managedScheduler,
      hosts,
      emit,
      gameGen,
      seed: settings.seed,
      config: configFrom(settings),
      snapshot,
      agents: { runner: selectionHost('runner').getSnapshot().selection, virus: selectionHost('virus').getSnapshot().selection },
      getSpeed: () => speed,
      changed: markChanged,
      onMapEdited,
    });
    game = loop;
    lastGame = loop;
    refreshValidation();
    markChanged();
    loop.begin();
  }

  /** Runs a Result-returning command as one turn, after the Reference C check. */
  function command(name, fn) {
    if (disposed) return fail('disposed', 'This session has been disposed.');
    return turn(() => {
      const allowed = checkCommand({
        lifecycle: lifecycle(),
        pausePending: game !== null && game.pausePending,
        stepInProgress: game !== null && game.stepInProgress,
      }, name);
      if (!allowed.ok) return allowed;
      return fn();
    });
  }

  // ---- argument normalisation --------------------------------------------------------------------------------------

  function normalizeSelection(selection) {
    if (!isPlainObject(selection)) return invalidArgument('The selection must be an object.');
    if (selection.kind === 'random') {
      return { ok: true, value: { kind: 'random', name: RANDOM_AGENT_NAME, size: null, exampleId: null, sha256: null, text: null } };
    }
    if (selection.kind !== 'example' && selection.kind !== 'file') {
      return invalidArgument('The selection kind must be "random", "example" or "file".');
    }
    const { name, text, sha256 } = selection;
    if (typeof name !== 'string' || name.trim() === '') return invalidArgument('The selection needs a name.');
    if (typeof text !== 'string') return invalidArgument('The selection needs the script text.');
    if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256)) return invalidArgument('sha256 must be 64 lowercase hex digits.');
    let declared = null;
    let exampleId = null;
    if (selection.kind === 'file') {
      if (!Number.isInteger(selection.size) || selection.size < 0) return invalidArgument('size must be the file size in bytes.');
      declared = selection.size;
    } else {
      if (typeof selection.id !== 'string' || selection.id === '') return invalidArgument('An example selection needs its id.');
      exampleId = selection.id;
    }
    const size = checkAgentSize(text, declared);
    if (!size.ok) return size;
    return {
      ok: true,
      value: { kind: selection.kind, name, size: declared === null ? size.bytes : declared, exampleId, sha256, text },
    };
  }

  function normalizeEdit(edit, map) {
    if (!isPlainObject(edit)) return invalidArgument('The edit must be an object.');
    if (edit.kind === 'stroke') {
      if (!TILES.includes(edit.tile)) return invalidArgument('stroke.tile must be WALL, PATH, FOOD or POWER.');
      if (!Array.isArray(edit.cells) || edit.cells.length === 0) return invalidArgument('stroke.cells must be a non-empty array of [x, y].');
      const seen = new Set();
      const cells = [];
      for (const cell of edit.cells) {
        if (!Array.isArray(cell) || cell.length < 2 || !Number.isInteger(cell[0]) || !Number.isInteger(cell[1])) {
          return invalidArgument('Each stroke cell must be [x, y] with integer coordinates.');
        }
        const key = `${cell[0]},${cell[1]}`;
        if (seen.has(key)) continue;
        seen.add(key);
        cells.push([cell[0], cell[1]]);
      }
      return { ok: true, value: { kind: 'stroke', tile: edit.tile, cells } };
    }
    if (edit.kind === 'fill') {
      if (!TILES.includes(edit.tile)) return invalidArgument('fill.tile must be WALL, PATH, FOOD or POWER.');
      const { x, y } = edit;
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= map.width || y >= map.height) {
        return invalidArgument('fill needs an (x, y) cell on the map.', { width: map.width, height: map.height });
      }
      return { ok: true, value: { kind: 'fill', tile: edit.tile, x, y } };
    }
    if (edit.kind === 'spawn') {
      if (!isRole(edit.role)) return invalidArgument('spawn.role must be "runner" or "virus".');
      if (!Number.isInteger(edit.x) || !Number.isInteger(edit.y)) return invalidArgument('spawn needs integer coordinates.');
      return { ok: true, value: { kind: 'spawn', role: edit.role, x: edit.x, y: edit.y } };
    }
    return invalidArgument('The edit kind must be "stroke", "fill" or "spawn".');
  }

  // ---- Ready: session edits on the working map (no seq, no record) -------------------------------------------------

  function applySessionEdit(edit) {
    const map = working.map;
    let prim;
    if (edit.kind === 'stroke') prim = { type: 'setCells', cells: edit.cells.map(([x, y]) => [x, y, edit.tile]) };
    else if (edit.kind === 'fill') prim = { type: 'setCells', cells: floodFillRegion(map, edit.x, edit.y).map(([x, y]) => [x, y, edit.tile]) };
    else prim = { type: 'setSpawn', role: edit.role, x: edit.x, y: edit.y };
    const { map: next, outcome } = editMap(map, prim);
    const applied = outcome.status === 'applied';
    if (applied) {
      working = Object.freeze({ ...working, map: freezeMapCopy({ ...next, name: working.name }), dirty: true });
      refreshValidation();
    }
    if (edit.kind === 'spawn') {
      const from = map.spawns[edit.role];
      gm('spawn_move', {
        seq: null, role: edit.role, from: from === null ? null : { x: from.x, y: from.y }, to: { x: edit.x, y: edit.y },
        outcome: outcome.status, reason: outcome.reason,
      });
    } else {
      sessionUndo = { available: true, appliedCells: applied ? outcome.appliedCells : null };
      gm('edit', {
        seq: null, kind: edit.kind, tile: edit.tile, cells: outcome.appliedCells, rejectedCells: outcome.rejectedCells,
        outcome: outcome.status, reason: outcome.reason,
      });
    }
    markChanged();
    return { ok: true, seq: null, mode: 'session' };
  }

  function applySessionUndo() {
    const source = sessionUndo.appliedCells;
    sessionUndo = { available: false, appliedCells: null };
    if (source === null) {
      gm('undo', { seq: null, cells: [], rejectedCells: [], outcome: 'rejected', reason: 'nothing_to_undo' });
    } else {
      const { map: next, outcome } = editMap(working.map, { type: 'setCells', cells: inverseCells(source) });
      if (outcome.status === 'applied') {
        working = Object.freeze({ ...working, map: freezeMapCopy({ ...next, name: working.name }), dirty: true });
        refreshValidation();
      }
      gm('undo', { seq: null, cells: outcome.appliedCells, rejectedCells: outcome.rejectedCells, outcome: outcome.status, reason: outcome.reason });
    }
    markChanged();
    return { ok: true, seq: null, mode: 'session' };
  }

  function setWorkingMap(map, name, origin, bundledId) {
    leaveGame();
    working = Object.freeze({ map: freezeMapCopy({ ...map, name }), name, origin, bundledId, dirty: false });
    sessionUndo = { available: false, appliedCells: null };
    refreshValidation();
    markChanged();
  }

  // ---- the view ----------------------------------------------------------------------------------------------------

  const memo = new Map();
  function remember(key, deps, build) {
    const prev = memo.get(key);
    if (prev !== undefined && prev.deps.length === deps.length && prev.deps.every((d, i) => d === deps[i])) return prev.value;
    const value = build();
    memo.set(key, { deps, value });
    return value;
  }

  function gameView() {
    if (game === null) return null;
    const s = game.state;
    const config = game.config;
    const rows = remember('rows', [s.map.rows], () => Object.freeze(s.map.rows.slice()));
    const agent = (role, index) => {
      const a = role === 'runner' ? s.runner : s.viruses[index];
      const direction = game.manualDirectionOf(role, index);
      const extra = role === 'virus' ? [releaseInTicks(s, index), virusMoves(s, index, config)] : [null, null];
      return remember(`game.${role}.${index}`, [a, direction, ...extra], () => {
        const view = {
          x: a.x, y: a.y, spawn: Object.freeze({ x: a.spawnX, y: a.spawnY }), frozen: a.frozen, manual: a.manual,
          manualDirection: a.manual ? direction : null,
        };
        if (role === 'virus') {
          view.index = index;
          view.vulnerable = a.vulnerable;
          view.releaseInTicks = extra[0];
          view.movesThisTick = extra[1];
        }
        return Object.freeze(view);
      });
    };
    const runner = agent('runner', 0);
    const virusViews = s.viruses.map((_, index) => agent('virus', index));
    const viruses = remember('game.viruses', virusViews, () => Object.freeze(virusViews));
    const power = remember('game.power', [config.powerPelletsEnabled, s.powerTicks, config.vulnerableTicks], () => Object.freeze({
      enabled: config.powerPelletsEnabled, vulnerableTicksRemaining: s.powerTicks, duration: config.vulnerableTicks,
    }));
    const lastActions = game.lastActions;
    return remember('game', [game, s, rows, runner, viruses, power, lastActions], () => {
      const foodRemaining = countFood(s.map);
      return Object.freeze({
        tick: s.tick,
        maxTicks: config.maxTicks,
        score: s.score,
        lives: s.lives,
        foodRemaining,
        foodTotal: foodRemaining + s.counters.foodCollected + s.counters.pelletsCollected,
        power,
        width: s.map.width,
        height: s.map.height,
        rows,
        runner,
        viruses,
        virusSpeedPercent: config.virusSpeedPercent,
        lastActions,
      });
    });
  }

  /**
   * A role's view. For the Virus it sums up every Virus of the game: Frozen only when all are frozen, Manual when
   * one is under manual control, otherwise the first Virus (by index) that is loading, has a persistent reason or
   * fell back on its latest tick. `virusIndex` names the Virus that the reason and message are about, or, with no
   * message, the one under manual control (null when there is neither, and for the Runner).
   */
  function agentView(role) {
    const h = selectionHost(role).getSnapshot();
    const metrics = lastGame === null ? EMPTY_METRICS : lastGame.metrics[role].snapshot();
    const playing = inGame();
    const members = !playing ? [] : (role === 'runner' ? [game.state.runner] : game.state.viruses);
    const memberHosts = role === 'runner' ? [hosts.runner] : hosts.virus.slice(0, members.length);
    const games = memberHosts.map((host) => host.getSnapshot());
    const frozen = playing && members.every((a) => a.frozen);
    const manualIndex = members.findIndex((a) => a.manual);
    const manual = manualIndex >= 0;
    const selection = remember(`selection.${role}`, [h.selection], () => Object.freeze({
      kind: h.selection.kind,
      name: h.selection.name,
      size: h.selection.size,
      exampleId: h.selection.exampleId,
      sha256: h.selection.sha256,
    }));
    return remember(`agent.${role}`, [h, ...games, metrics, playing, frozen, manualIndex, selection], () => {
      let status;
      let reason = null;
      let message = null;
      let virusIndex = null;
      const live = games.map((snap) => snap.game);
      if (playing && live.every((g) => g !== null)) {
        const occurrence = (g) => g.last !== null && g.last.source === 'fallback' && g.persistentReason === null;
        const starting = live.findIndex((g) => g.starting);
        const persistent = live.findIndex((g) => g.persistentReason !== null);
        const fellBack = live.findIndex(occurrence);
        if (frozen) status = 'frozen';
        else if (manual) status = 'manual';
        else if (starting >= 0) status = 'loading';
        else if (persistent >= 0) status = statusForReason(live[persistent].persistentReason);
        else if (fellBack >= 0) status = 'fallback';
        else status = 'ok';
        if (persistent >= 0) {
          reason = live[persistent].persistentReason;
          message = live[persistent].persistentMessage;
          virusIndex = persistent;
        } else if (fellBack >= 0) {
          reason = live[fellBack].last.reason;
          message = live[fellBack].last.message;
          virusIndex = fellBack;
        }
        // The index belongs to the reason and message: naming the steered Virus here would blame it for another's error.
        if (manual && message === null) virusIndex = manualIndex;
        if (role === 'runner') virusIndex = null;
      } else {
        status = h.verdict.status;
        reason = h.verdict.reason;
        message = h.verdict.message;
      }
      return Object.freeze({
        selection,
        status,
        reason,
        message,
        virusIndex,
        loadMs: h.verdict.loadMs,
        metrics,
        diagnostics: h.verdict.diagnostics,
      });
    });
  }

  function buildView() {
    const mapRef = currentMap();
    const workingMap = remember('workingMap', [mapRef, working.name, working.origin, working.bundledId, working.dirty], () => Object.freeze({
      map: mapRef, name: working.name, origin: working.origin, bundledId: working.bundledId, dirty: working.dirty,
    }));
    const runner = agentView('runner');
    const virus = agentView('virus');
    const agents = remember('agents', [runner, virus], () => Object.freeze({ runner, virus }));
    const actual = game === null ? null : game.actualTickRate();
    const tickRate = remember('tickRate', [speed, actual], () => Object.freeze({ targetPerSecond: BASE_TICKS_PER_SECOND * speed, actualPerSecond: actual }));
    return Object.freeze({
      lifecycle: lifecycle(),
      pausePending: game !== null && game.pausePending,
      stepInProgress: game !== null && game.stepInProgress,
      starting: game !== null && game.starting,
      endReason: game === null ? null : game.endReason,
      gameGen,
      speed,
      settings,
      workingMap,
      validation,
      game: gameView(),
      agents,
      pending: game === null ? EMPTY_LIST : game.pending(),
      undoAvailable: game === null ? sessionUndo.available : game.undoAvailable,
      tickRate,
    });
  }

  // ---- commands ----------------------------------------------------------------------------------------------------

  /** An invalid_argument Result when `index` names no agent of the current game; null when it is fine. */
  function badIndex(role, index) {
    if (role === 'runner') return index === 0 ? null : invalidArgument('The Runner has no index; leave it out or pass 0.');
    const count = game.state.viruses.length;
    if (Number.isInteger(index) && index >= 0 && index < count) return null;
    return invalidArgument(`index must pick a Virus of this game: 0 to ${count - 1}.`, { min: 0, max: count - 1 });
  }

  /** Queue entries carry `index` for a Virus only, so Runner entries keep their v1 shape. */
  const indexField = (role, index) => (role === 'virus' ? { index } : {});

  const session = {
    getView() {
      if (viewCache === null) viewCache = buildView();
      return viewCache;
    },

    subscribe(listener) {
      if (disposed || !isPlainObject(listener)) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    start() {
      return command('start', () => {
        const count = validation.errors.length;
        if (count > 0) return fail('validation_errors', `Fix ${count} map error${count === 1 ? '' : 's'} before starting.`, { count });
        const loading = ROLES.filter((role) => selectionHost(role).isLoading());
        if (loading.length > 0) return fail('agent_loading', 'Wait until the selected algorithm has loaded.', { roles: loading });
        gameGen += 1;
        sessionUndo = { available: false, appliedCells: null };
        const snapshot = freezeMapCopy({ ...working.map, name: working.name });
        gm('start', { seed: settings.seed, config: configFrom(settings) }, { tick: null, gameGen });
        launch(snapshot);
        return { ok: true };
      });
    },

    pause() {
      return command('pause', () => {
        gm('pause', {});
        game.pause();
        markChanged();
        return { ok: true };
      });
    },

    resume() {
      return command('resume', () => {
        gm('resume', {});
        game.resume();
        markChanged();
        return { ok: true };
      });
    },

    step() {
      return command('step', () => {
        gm('step', {});
        game.step();
        markChanged();
        return { ok: true };
      });
    },

    stop() {
      return command('stop', () => {
        gm('stop', {});
        game.stop();
        refreshValidation();
        markChanged();
        return { ok: true };
      });
    },

    restart() {
      return command('restart', () => {
        const old = game;
        const at = inGame() ? { tick: old.state.tick } : { tick: null };
        gameGen += 1;
        gm('restart', { seed: settings.seed, config: configFrom(settings) }, { tick: at.tick, gameGen });
        old.abort('restart');
        launch(old.snapshot);
        return { ok: true };
      });
    },

    setSpeed(multiplier) {
      return command('setSpeed', () => {
        if (!SPEEDS.includes(multiplier)) return invalidArgument('Speed must be 0.25, 0.5, 1, 2 or 4.', { allowed: SPEEDS.slice() });
        const from = speed;
        speed = multiplier;
        gm('speed', { from, to: multiplier });
        if (game !== null) game.speedChanged();
        markChanged();
        return { ok: true };
      });
    },

    updateSettings(patch) {
      return command('updateSettings', () => {
        if (!isPlainObject(patch)) return invalidArgument('Settings must be an object of fields to change.');
        const next = { ...settings };
        for (const key of Object.keys(patch)) {
          if (!hasOwn(SETTINGS_BOUNDS, key)) return invalidArgument(`Unknown setting: ${key}`, { field: key });
          next[key] = patch[key];
        }
        const checked = validateSettings(next);
        if (!checked.ok) return fail('invalid_settings', 'Some settings are not allowed; nothing was changed.', { fields: checked.errors });
        const changes = {};
        for (const key of Object.keys(SETTINGS_BOUNDS)) {
          if (next[key] !== settings[key]) changes[key] = [settings[key], next[key]];
        }
        settings = Object.freeze(next);
        gm('settings', { changes });
        markChanged();
        return { ok: true };
      });
    },

    selectAgent(role, selection) {
      return command('selectAgent', () => {
        if (!isRole(role)) return invalidArgument('role must be "runner" or "virus".');
        const normalized = normalizeSelection(selection);
        if (!normalized.ok) return normalized;
        const value = normalized.value;
        gm('algorithm_selected', { role, kind: value.kind, name: value.name, size: value.size, sha256: value.sha256 });
        selectionHost(role).select(value, { seed: settings.seed });
        markChanged();
        return { ok: true };
      });
    },

    newMap(width, height) {
      return command('newMap', () => {
        const ok = (n) => Number.isInteger(n) && n >= MAP_MIN_SIZE && n <= MAP_MAX_SIZE;
        if (!ok(width) || !ok(height)) {
          return invalidArgument(`Width and height must be whole numbers from ${MAP_MIN_SIZE} to ${MAP_MAX_SIZE}.`, { min: MAP_MIN_SIZE, max: MAP_MAX_SIZE });
        }
        setWorkingMap(createBlankMap(width, height), null, 'new', null);
        gm('map_new', { width, height });
        return { ok: true };
      });
    },

    loadMap(map, mapMeta) {
      return command('loadMap', () => {
        if (!isPlainObject(mapMeta)) return invalidArgument('loadMap needs {name, origin}.');
        const name = cleanName(mapMeta.name);
        if (name === null) return invalidArgument(`The map name must be 1–${MAP_NAME_MAX_LENGTH} characters.`);
        if (mapMeta.origin !== 'bundled' && mapMeta.origin !== 'library') return invalidArgument('origin must be "bundled" or "library".');
        let bundledId = null;
        if (mapMeta.origin === 'bundled') {
          if (typeof mapMeta.bundledId !== 'string' || mapMeta.bundledId === '') return invalidArgument('A bundled map needs its bundledId.');
          bundledId = mapMeta.bundledId;
        }
        const checked = checkMapData(map);
        if (!checked.ok) return invalidArgument('The map is not a valid map.', { code: checked.code });
        setWorkingMap(checked.map, name, mapMeta.origin, bundledId);
        gm('map_load', { name, origin: mapMeta.origin });
        return { ok: true };
      });
    },

    importMap(text, fileName) {
      return command('importMap', () => {
        if (typeof text !== 'string' || typeof fileName !== 'string') return invalidArgument('importMap needs the file text and its name.');
        const parsed = parseMapFile(text);
        if (!parsed.ok) {
          gm('map_import', { name: null, fileName, outcome: 'rejected', reason: parsed.error.code });
          return fail('map_parse_error', parsed.error.message, { code: parsed.error.code, ...(parsed.error.details ?? {}) });
        }
        // Decision E-4/E-5: the file's own name if valid, else the file name; a name is always set after an import.
        const name = parsed.map.name ?? nameFromFile(fileName);
        setWorkingMap(parsed.map, name, 'import', null);
        gm('map_import', { name, fileName, outcome: 'applied', reason: null });
        return { ok: true };
      });
    },

    edit(edit) {
      return command('edit', () => {
        const normalized = normalizeEdit(edit, game === null ? working.map : game.state.map);
        if (!normalized.ok) return normalized;
        if (game === null) return applySessionEdit(normalized.value);
        const issued = game.issue(normalized.value);
        markChanged();
        return { ok: true, seq: issued.seq, mode: issued.mode };
      });
    },

    undo() {
      return command('undo', () => {
        if (game === null) {
          if (!sessionUndo.available) return fail('nothing_to_undo', 'There is no stroke or fill to undo.');
          return applySessionUndo();
        }
        if (!game.undoAvailable) return fail('nothing_to_undo', 'There is no stroke or fill to undo.');
        const issued = game.issue({ kind: 'undo', role: null });
        markChanged();
        return { ok: true, seq: issued.seq, mode: issued.mode };
      });
    },

    teleport(role, x, y, index = 0) {
      return command('teleport', () => {
        if (!isRole(role)) return invalidArgument('role must be "runner" or "virus".');
        if (!Number.isInteger(x) || !Number.isInteger(y)) return invalidArgument('teleport needs integer coordinates.');
        const bad = badIndex(role, index);
        if (bad !== null) return bad;
        const issued = game.issue({ kind: 'teleport', role, ...indexField(role, index), x, y });
        markChanged();
        return { ok: true, seq: issued.seq, mode: issued.mode };
      });
    },

    setFrozen(role, on, index = 0) {
      return command('setFrozen', () => {
        if (!isRole(role) || typeof on !== 'boolean') return invalidArgument('setFrozen needs a role and a boolean.');
        const bad = badIndex(role, index);
        if (bad !== null) return bad;
        const issued = game.issue({ kind: 'freeze', role, ...indexField(role, index), on });
        markChanged();
        return { ok: true, seq: issued.seq, mode: issued.mode };
      });
    },

    setManual(role, on, index = 0) {
      return command('setManual', () => {
        if (!isRole(role) || typeof on !== 'boolean') return invalidArgument('setManual needs a role and a boolean.');
        const bad = badIndex(role, index);
        if (bad !== null) return bad;
        const issued = game.issue({ kind: 'manual', role, ...indexField(role, index), on });
        markChanged();
        return { ok: true, seq: issued.seq, mode: issued.mode };
      });
    },

    setManualDirection(role, action, index = 0) {
      return command('setManualDirection', () => {
        if (!isRole(role)) return invalidArgument('role must be "runner" or "virus".');
        if (typeof action !== 'string' || !ACTIONS.includes(action)) return invalidArgument('action must be UP, DOWN, LEFT, RIGHT or STAY.');
        const bad = badIndex(role, index);
        if (bad !== null) return bad;
        const issued = game.issue({ kind: 'manualDirection', role, ...indexField(role, index), action });
        markChanged();
        return { ok: true, seq: issued.seq, mode: issued.mode };
      });
    },

    getAuthoredMap() {
      return copyMap(currentMap());
    },

    markSaved(name) {
      return command('markSaved', () => {
        const clean = cleanName(name);
        if (clean === null) return invalidArgument(`The map name must be 1–${MAP_NAME_MAX_LENGTH} characters.`);
        working = Object.freeze({
          map: freezeMapCopy({ ...working.map, name: clean }), name: clean, origin: 'library', bundledId: null, dirty: false,
        });
        if (game !== null) refreshValidation();
        markChanged();
        return { ok: true };
      });
    },

    logUiEvent(type, payload) {
      return command('logUiEvent', () => {
        if (typeof type !== 'string' || !hasOwn(UI_EVENT_TYPES, type)) {
          return invalidArgument('type must be map_saved, map_exported, map_duplicated, map_deleted or render_error.');
        }
        if (!isPlainObject(payload)) return invalidArgument('payload must be an object.');
        let copy;
        try {
          copy = JSON.parse(JSON.stringify(payload));
        } catch {
          return invalidArgument('payload must be plain JSON data.');
        }
        if (type === 'render_error') {
          const message = typeof copy.message === 'string' ? copy.message : 'Render error';
          emit('system', 'render_error', { message: truncateMessage(message) }, where());
        } else {
          gm(type, copy);
        }
        return { ok: true };
      });
    },

    getRecord() {
      return lastGame === null ? null : lastGame.record.snapshot();
    },

    dispose() {
      if (disposed) return;
      turn(() => {
        if (game !== null) game.abort(null);
        for (const host of allHosts()) host.dispose();
      });
      disposed = true;
      for (const handle of liveTimers) scheduler.clearTimeout(handle);
      liveTimers.clear();
      listeners.clear();
    },
  };

  return Object.freeze(session);
}
