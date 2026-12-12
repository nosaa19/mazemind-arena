// Tick loop: one game, from Start (or Restart) to its end (architecture "Control flow" §3 and §6; PRD Reference B;
// AC-11, AC-12, AC-13, AC-51, AC-52, AC-65, AC-79).
//
// The cycle at boundary N: apply queued interventions (step 1) → build observations (step 2) → actions: frozen
// first, then a resting Virus, then manual, then the agent host (step 3) → once every agent's action is known,
// resolveTick (steps 4–9) → record, metrics and events. The agents are the Runner and `config.virusCount` Viruses,
// each with its own host; a Virus that may not move this tick (not yet released, or resting for its speed) is not
// asked and STAYs with source `resting`. The next boundary is scheduled at max(0, lastStart + 1000/(8×speed) − now), so slow
// decisions delay ticks but never skip them, and a tick is never resolved with an earlier decision (AC-13).
//
// Everything is synchronous and driven by the injected scheduler and the hosts' callbacks (ADR-008). Stop and
// Restart are plain synchronous state changes; `alive` and per-boundary tokens make every stale callback a no-op.
import { BASE_TICKS_PER_SECOND } from '../engine/contract/constants.js';
import {
  availableMoves, buildObservation, countFood, createGameState, fallbackAction, resolveTick, virusMoves,
} from '../engine/index.js';
import { createAuthoredMap } from './authored-map.js';
import { engineEventToLog } from './log-events.js';
import { createAgentMetrics, createTickRate } from './metrics.js';
import { applyQueuedIntervention, createInterventionQueue } from './queue.js';
import { createMatchRecord } from './record.js';
import { steer } from './steering.js';

/** Milliseconds between tick starts at `speed` (AC-11). */
export function tickIntervalMs(speed) {
  return 1000 / (BASE_TICKS_PER_SECOND * speed);
}

/**
 * @param {object} options
 * @param {import('../engine/contract/types.js').Clock} options.clock
 * @param {import('../engine/contract/types.js').Scheduler} options.scheduler
 * @param {{ runner: ReturnType<typeof import('./agent-host.js').createAgentHost>, virus: Array<ReturnType<typeof import('./agent-host.js').createAgentHost>> }} options.hosts
 *   one Virus host per possible Virus (index order); the game uses the first `config.virusCount`, and Viruses 2 on
 *   adopt Virus 1's program at Start
 * @param {(category: string, type: string, payload: object, where: { tick: number | null, gameGen: number | null }) => void} options.emit
 * @param {number} options.gameGen
 * @param {number} options.seed
 * @param {import('../engine/contract/types.js').GameConfig} options.config
 * @param {import('../engine/contract/types.js').MapData} options.snapshot the frozen Start snapshot
 * @param {{ runner: object, virus: object }} options.agents the selections, for the record's identities
 * @param {() => number} options.getSpeed
 * @param {() => void} [options.changed] the view changed
 * @param {() => void} [options.onMapEdited] an in-game edit was applied (the session marks the map dirty)
 */
export function createGameLoop({
  clock, scheduler, hosts, emit, gameGen, seed, config, snapshot, agents, getSpeed,
  changed = () => {}, onMapEdited = () => {},
}) {
  let state = createGameState(snapshot, config);
  const record = createMatchRecord({ seed, config, initialMap: snapshot, agents });
  const authored = createAuthoredMap(snapshot);
  const queue = createInterventionQueue();
  // The agents in a fixed order: the Runner, then each Virus by index. Metrics are per role (one program each).
  const slots = Object.freeze([{ role: 'runner', index: 0 }]
    .concat(Array.from({ length: config.virusCount }, (_, index) => ({ role: 'virus', index })))
    .map((slot) => Object.freeze({ ...slot, host: slot.role === 'runner' ? hosts.runner : hosts.virus[slot.index] })));
  const metrics = { runner: createAgentMetrics(), virus: createAgentMetrics() };
  const tickRate = createTickRate();
  /** seq → appliedCells of each applied stroke or fill (the undo source). */
  const appliedStrokes = new Map();
  /** Per slot: the direction the GM wants, and the last manual move, which the agent keeps up until it can turn. */
  const manualDirection = slots.map(() => 'STAY');
  const manualHeading = slots.map(() => 'STAY');
  const slotOf = (role, index = 0) => (role === 'runner' ? 0 : 1 + index);

  let lifecycle = 'running';
  let pausePending = false;
  let stepInProgress = false;
  let starting = false;
  let endReason = null;
  /** 'idle' (not begun) | 'starting' | 'waiting' (for the tick timer) | 'deciding' | 'paused' | 'ended' */
  let phase = 'idle';
  let alive = true;
  let interventionSeq = 0;
  let undo = { available: false, targetSeq: null };
  let tickTimer = null;
  let lastTickStart = null;
  let boundaryToken = null;
  let decisions = null;
  let elapsed = null;
  let waitingForHosts = 0;
  let lastActions = Object.freeze({ runner: null, viruses: Object.freeze(slots.slice(1).map(() => null)) });
  let version = 0;

  const where = () => ({ tick: state.tick, gameGen });

  function bump() {
    version += 1;
    changed();
  }

  function clearTickTimer() {
    if (tickTimer !== null) {
      scheduler.clearTimeout(tickTimer);
      tickTimer = null;
    }
  }

  function lastActionOf(slot) {
    return slot.role === 'runner' ? lastActions.runner : lastActions.viruses[slot.index];
  }

  function observationFor(slot) {
    const last = lastActionOf(slot);
    return buildObservation(state, slot.role, config, {
      index: slot.index,
      lastAction: last === null ? null : { action: last.action, source: last.source },
    });
  }

  function agentState(slot) {
    return slot.role === 'runner' ? state.runner : state.viruses[slot.index];
  }

  function emitEngineEvents(events) {
    for (const event of events) {
      if (event.type === 'invalid_move') metrics[event.role].recordInvalidMove(event.data.source);
      else if (event.type === 'capture') metrics.virus.recordCapture();
      else if (event.type === 'virus_captured') metrics.runner.recordCapture();
      const mapped = engineEventToLog(event);
      if (mapped !== null) emit(mapped.category, mapped.type, mapped.payload, { tick: event.tick, gameGen });
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Interventions (Reference B step 1)
  // -------------------------------------------------------------------------------------------------------------

  function applyEntry(entry) {
    const result = applyQueuedIntervention(state, entry, { config, boundary: state.tick, appliedStrokes });
    state = result.state;
    record.addIntervention(result.recorded);
    if (result.strokeCells !== null) appliedStrokes.set(entry.seq, result.strokeCells);
    if (result.mapCells !== null) authored.applyCells(result.mapCells);
    if (result.spawnMove !== null) authored.applySpawn(result.spawnMove.role, result.spawnMove.x, result.spawnMove.y);
    if (result.manualDirection !== null) {
      const i = slotOf(result.manualDirection.role, result.manualDirection.index);
      manualDirection[i] = result.manualDirection.action;
      // STAY is a stop (Space, or control just taken), so there is no heading to keep up after it.
      if (manualDirection[i] === 'STAY') manualHeading[i] = 'STAY';
    }
    emit('gm', result.gm.type, result.gm.payload, where());
    emitEngineEvents(result.engineEvents);
    if (result.mapCells !== null || result.spawnMove !== null) onMapEdited();
    bump();
  }

  function applyQueued() {
    const { ready, stale } = queue.takeAll(gameGen);
    for (const entry of stale) emit('system', 'intervention_dropped', { seq: entry.seq, kind: entry.kind, cause: 'restart' }, where());
    for (const entry of ready) applyEntry(entry);
  }

  function dropQueue(cause) {
    const dropped = queue.dropAll();
    for (const entry of dropped) emit('system', 'intervention_dropped', { seq: entry.seq, kind: entry.kind, cause }, where());
    if (dropped.length > 0) bump();
  }

  // -------------------------------------------------------------------------------------------------------------
  // The cycle
  // -------------------------------------------------------------------------------------------------------------

  /** Boots every agent with the tick-0 observation; tick 0 waits until all are ready ("starting"). */
  function begin() {
    phase = 'starting';
    starting = true;
    waitingForHosts = 0;
    const virusProgram = hosts.virus[0].getSnapshot();
    for (const slot of slots) {
      if (slot.role === 'virus' && slot.index > 0) slot.host.adopt(virusProgram);
      const ready = slot.host.startGame({
        gameGen,
        seed,
        timeoutMs: config.decisionTimeoutMs,
        observation: observationFor(slot),
        onReady: () => onHostReady(),
        onTerminated: () => metrics[slot.role].recordTermination(),
      });
      if (!ready) waitingForHosts += 1;
    }
    bump();
    if (waitingForHosts === 0) finishStarting();
  }

  function onHostReady() {
    if (!alive || phase !== 'starting') return;
    waitingForHosts -= 1;
    if (waitingForHosts === 0) finishStarting();
  }

  function finishStarting() {
    starting = false;
    if (pausePending) {
      enterPaused();
      return;
    }
    runBoundary();
  }

  function enterPaused() {
    pausePending = false;
    lifecycle = 'paused';
    phase = 'paused';
    tickRate.reset();
    bump();
    // Interventions queued for the next boundary apply as soon as the game is Paused (AC-12).
    applyQueued();
  }

  function runBoundary() {
    if (!alive) return;
    tickTimer = null;
    phase = 'deciding';
    lastTickStart = clock.now();
    if (lifecycle === 'running') tickRate.recordTick(lastTickStart);
    applyQueued();
    const tick = state.tick;
    const token = {};
    boundaryToken = token;
    decisions = slots.map(() => undefined);
    elapsed = slots.map(() => null);
    for (const slot of slots) slot.host.beginBoundary(tick, observationFor(slot));
    slots.forEach((slot, i) => {
      if (agentState(slot).frozen) {
        decisions[i] = Object.freeze({ action: 'STAY', source: 'frozen', reason: null });
      } else if (slot.role === 'virus' && !virusMoves(state, slot.index, config)) {
        decisions[i] = Object.freeze({ action: 'STAY', source: 'resting', reason: null });
      } else if (agentState(slot).manual) {
        manualHeading[i] = steer(availableMoves(state, slot.role, slot.index), manualDirection[i], manualHeading[i]);
        decisions[i] = Object.freeze({ action: manualHeading[i], source: 'manual', reason: null });
      } else {
        const resolution = slot.host.request(observationFor(slot), (r) => onResolved(token, i, r));
        if (resolution !== null) setDecision(i, resolution);
      }
    });
    bump();
    if (decisions.every((d) => d !== undefined)) resolveCurrentTick();
  }

  function setDecision(i, resolution) {
    const slot = slots[i];
    if (resolution.source === 'algorithm') {
      decisions[i] = Object.freeze({ action: resolution.action, source: 'algorithm', reason: null });
      elapsed[i] = resolution.elapsedMs;
    } else {
      const action = fallbackAction(state, slot.role, seed, slot.index);
      decisions[i] = Object.freeze({ action, source: 'fallback', reason: resolution.reason });
    }
  }

  function onResolved(token, i, resolution) {
    if (!alive || token !== boundaryToken || decisions === null || decisions[i] !== undefined) return;
    setDecision(i, resolution);
    if (decisions.every((d) => d !== undefined)) resolveCurrentTick();
  }

  function resolveCurrentTick() {
    const actions = { runner: decisions[0], viruses: Object.freeze(decisions.slice(1)) };
    const times = elapsed;
    decisions = null;
    elapsed = null;
    boundaryToken = null;
    const result = resolveTick(state, actions, config);
    state = result.state;
    record.addTick(actions);
    slots.forEach((slot, i) => metrics[slot.role].recordAction(i === 0 ? actions.runner : actions.viruses[i - 1], times[i]));
    lastActions = Object.freeze({ runner: actions.runner, viruses: actions.viruses });
    emitEngineEvents(result.events);
    bump();
    if (result.endReason !== null) {
      finishEnded(result.endReason);
      return;
    }
    if (stepInProgress) {
      stepInProgress = false;
      if (lifecycle === 'paused') {
        // A step leaves the game Paused; interventions issued during it apply now (AC-65).
        phase = 'paused';
        bump();
        applyQueued();
        return;
      }
    }
    if (pausePending) {
      enterPaused();
      return;
    }
    scheduleNext();
  }

  function scheduleNext() {
    phase = 'waiting';
    const start = lastTickStart === null ? clock.now() : lastTickStart;
    const delay = Math.max(0, start + tickIntervalMs(getSpeed()) - clock.now());
    tickTimer = scheduler.setTimeout(onTickTimer, delay);
  }

  function onTickTimer() {
    tickTimer = null;
    if (!alive || phase !== 'waiting') return;
    runBoundary();
  }

  function finishEnded(reason) {
    clearTickTimer();
    lifecycle = 'ended';
    endReason = reason;
    pausePending = false;
    stepInProgress = false;
    starting = false;
    phase = 'ended';
    undo = { available: false, targetSeq: null };
    for (const slot of slots) slot.host.endGame();
    dropQueue('game_end');
    record.setEnd(state.tick, reason);
    bump();
  }

  /** Silences the game: no timer, reply or queued item from it acts again. */
  function halt() {
    clearTickTimer();
    boundaryToken = null;
    decisions = null;
    elapsed = null;
    for (const slot of slots) slot.host.endGame();
  }

  // -------------------------------------------------------------------------------------------------------------
  // Commands (the session has already checked the lifecycle)
  // -------------------------------------------------------------------------------------------------------------

  /** Running → "Pausing…" (or Paused at once when no tick is in progress). */
  function pause() {
    if (phase === 'waiting') {
      clearTickTimer();
      enterPaused();
      return;
    }
    // A tick is in progress (or tick 0 is waiting for the agents to boot): no new tick starts; Paused once it resolves.
    pausePending = true;
    bump();
  }

  function resume() {
    lifecycle = 'running';
    bump();
    if (phase === 'paused') scheduleNext();
  }

  /** Paused: exactly one boundary and tick, then Paused again (AC-65). */
  function step() {
    stepInProgress = true;
    bump();
    runBoundary();
  }

  /** The speed changed: it applies from the next tick (AC-11). */
  function speedChanged() {
    if (phase === 'waiting') {
      clearTickTimer();
      scheduleNext();
    }
  }

  /** Stop (Running or Paused): the tick in progress is discarded at once (AC-10, AC-23). */
  function stop() {
    halt();
    dropQueue('stop');
    interventionSeq += 1;
    record.addIntervention({ seq: interventionSeq, boundary: state.tick, type: 'stop', outcome: 'applied', reason: null });
    record.setEnd(state.tick, 'stopped_by_gm');
    lifecycle = 'ended';
    endReason = 'stopped_by_gm';
    pausePending = false;
    stepInProgress = false;
    starting = false;
    phase = 'ended';
    undo = { available: false, targetSeq: null };
    emit('game', 'game_end', { reason: 'stopped_by_gm', score: state.score, lives: state.lives, role: null }, where());
    bump();
  }

  /**
   * Ends this game without an end reason (Restart, dispose). Queued items are dropped, each with one
   * `intervention_dropped` event when `cause` is given.
   * @param {'restart' | null} cause
   */
  function abort(cause) {
    if (!alive) return;
    halt();
    if (cause === null) queue.dropAll();
    else dropQueue(cause);
    alive = false;
    phase = 'ended';
  }

  /**
   * Issues an in-game intervention (Running or Paused). Paused applies it now (`immediate`); otherwise it waits
   * for the next boundary (`queued`), including while "Pausing…" and while a step resolves.
   * @param {object} fields a QueueEntry without seq and gameGen
   * @returns {{ seq: number, mode: 'immediate' | 'queued' }}
   */
  function issue(fields) {
    interventionSeq += 1;
    const entry = { ...fields, seq: interventionSeq, gameGen };
    if (entry.kind === 'stroke' || entry.kind === 'fill') undo = { available: true, targetSeq: entry.seq };
    if (entry.kind === 'undo') {
      entry.undoOf = undo.targetSeq;
      undo = { available: false, targetSeq: null };
    }
    if (lifecycle === 'paused' && phase === 'paused') {
      applyEntry(entry);
      return { seq: entry.seq, mode: 'immediate' };
    }
    queue.push(entry);
    bump();
    return { seq: entry.seq, mode: 'queued' };
  }

  return {
    gameGen,
    seed,
    config,
    snapshot,
    record,
    authored,
    metrics,
    begin,
    pause,
    resume,
    step,
    stop,
    abort,
    issue,
    speedChanged,
    get state() {
      return state;
    },
    get lifecycle() {
      return lifecycle;
    },
    get pausePending() {
      return pausePending;
    },
    get stepInProgress() {
      return stepInProgress;
    },
    get starting() {
      return starting;
    },
    get endReason() {
      return endReason;
    },
    get phase() {
      return phase;
    },
    get undoAvailable() {
      return undo.available && lifecycle !== 'ended';
    },
    get lastActions() {
      return lastActions;
    },
    /** @param {'runner' | 'virus'} role @param {number} [index] which Virus */
    manualDirectionOf(role, index = 0) {
      return manualDirection[slotOf(role, index)];
    },
    /** The hosts this game uses: the Runner's, then one per Virus. */
    get hosts() {
      return slots.map((slot) => slot.host);
    },
    pending() {
      return queue.pending();
    },
    get queueVersion() {
      return queue.version;
    },
    get version() {
      return version;
    },
    actualTickRate() {
      return lifecycle === 'running' ? tickRate.actualPerSecond() : null;
    },
    foodTotal() {
      return countFood(state.map) + state.counters.foodCollected + state.counters.pelletsCollected;
    },
  };
}
