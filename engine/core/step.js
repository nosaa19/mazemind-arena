// Tick resolution, Reference B steps 4–9 (rule set R-A; AC-5 to AC-9, AC-14, AC-38; rules 2.0.0).
//
// Input is the state after step 1 (interventions) and every resolved action from step 3: `{runner, viruses}`, with
// one Virus action per Virus in index order. The agents' positions in that state are the *step-1 positions* used
// for swap detection. Moves are simultaneous: every target is computed from the same pre-move state, and the
// result never depends on the order of the `actions` keys (AC-6). Events come in step order; within a step the
// Runner's event precedes the Viruses', which come in index order (AC-3). Every event of this call carries the
// tick being resolved (the input `state.tick`) and `phase: "tick"`. Virus events carry `data.index`.
import { ACTION_DELTAS, ACTION_SOURCES, ACTIONS } from '../contract/constants.js';
import { nearestFreeCell } from './displacement.js';
import { charAt, countFood, FOOD_CHAR, isOpen, PATH_CHAR, POWER_CHAR, withChar } from './map.js';
import { cloneState, releaseTickFor } from './state.js';
import { virusMoves } from './viruses.js';

/**
 * @param {import('../contract/types.js').GameState} state
 * @param {{ runner: import('../contract/types.js').ResolvedAction, viruses: import('../contract/types.js').ResolvedAction[] }} actions
 * @param {import('../contract/types.js').GameConfig} config
 * @returns {{ state: import('../contract/types.js').GameState,
 *             events: import('../contract/types.js').EngineEvent[],
 *             endReason: import('../contract/types.js').EndReason | null }}
 */
export function resolveTick(state, actions, config) {
  const runnerAction = checkedAction(actions, 'runner');
  if (runnerAction.source === 'resting') throw new TypeError('The Runner never rests: its action cannot come from "resting"');
  const virusActions = checkedVirusActions(state, actions, config);
  const next = cloneState(state);
  const events = [];
  const emit = (type, role, data) => {
    events.push({ tick: state.tick, phase: 'tick', indexInTick: events.length, type, role, data });
  };
  const runner = next.runner;
  const viruses = next.viruses;
  const runnerStart = { x: runner.x, y: runner.y };
  const virusStarts = state.viruses.map((v) => ({ x: v.x, y: v.y }));

  // Step 4 — move every agent at once. A blocked move leaves the agent in place: an invalid_move event for every
  // source, but the counter only for algorithm-sourced moves (AC-5). STAY is never invalid; edges do not wrap.
  const runnerTarget = moveTarget(state, runnerStart, runnerAction);
  const virusTargets = virusActions.map((a, i) => moveTarget(state, virusStarts[i], a));
  if (runnerTarget === null) {
    emit('invalid_move', 'runner', { action: runnerAction.action, source: runnerAction.source, at: { ...runnerStart } });
    if (runnerAction.source === 'algorithm') next.counters.runnerInvalidMoves += 1;
  } else {
    runner.x = runnerTarget.x;
    runner.y = runnerTarget.y;
  }
  virusTargets.forEach((target, index) => {
    const a = virusActions[index];
    if (target === null) {
      emit('invalid_move', 'virus', { index, action: a.action, source: a.source, at: { ...virusStarts[index] } });
      if (a.source === 'algorithm') next.counters.virusInvalidMoves += 1;
    } else {
      viruses[index].x = target.x;
      viruses[index].y = target.y;
    }
  });

  // Step 5 — capture: a Virus and the Runner on the same cell after moving, or a swap of step-1 positions (AC-7).
  // Viruses never block or capture each other.
  const hits = [];
  viruses.forEach((v, index) => {
    const sameCell = runner.x === v.x && runner.y === v.y;
    const swap = !sameCell && runner.x === virusStarts[index].x && runner.y === virusStarts[index].y
      && v.x === runnerStart.x && v.y === runnerStart.y;
    if (sameCell || swap) hits.push({ index, swap });
  });
  // A Virus is vulnerable only while the power timer runs; one that was captured since the pellet is not.
  const dangerous = hits.filter((h) => !(state.powerTicks > 0 && state.viruses[h.index].vulnerable));
  let runnerCaptured = false;
  if (dangerous.length > 0) {
    // The Runner is captured (AC-7): it loses a life, every agent returns to its spawn, food and score stay, the
    // Runner collects nothing this tick, and the Viruses are released one at a time again. Vulnerable Viruses on
    // the same cell are not captured: a dangerous Virus wins.
    runnerCaptured = true;
    const runnerAt = { x: runner.x, y: runner.y };
    next.lives -= 1;
    next.counters.runnerCaught += 1;
    const runnerSpawn = { x: runner.spawnX, y: runner.spawnY };
    runner.x = runnerSpawn.x;
    runner.y = runnerSpawn.y;
    // The Viruses share one spawn, distinct from the Runner's (validation, setSpawn), so this fallback only guards
    // a hand-built state.
    const virusSpawn = { x: viruses[0].spawnX, y: viruses[0].spawnY };
    const virusTo = spawnOrNearest(next.map, virusSpawn, runnerSpawn);
    viruses.forEach((v, index) => {
      v.x = virusTo.x;
      v.y = virusTo.y;
      v.vulnerable = false;
      v.releaseTick = releaseTickFor(state.tick + 1, index, config);
    });
    emit('capture', null, {
      swap: dangerous.every((h) => h.swap), by: dangerous.map((h) => h.index), at: runnerAt,
      runnerTo: { ...runnerSpawn }, virusTo: { ...virusTo },
    });
    emit('life_lost', 'runner', { livesLeft: next.lives });
    if (virusTo.x !== virusSpawn.x || virusTo.y !== virusSpawn.y) {
      viruses.forEach((_, index) => emit('displaced', 'virus', { index, from: virusSpawn, to: { ...virusTo }, cause: 'respawn' }));
    }
    if (next.powerTicks > 0) {
      next.powerTicks = 0;
      emit('power_end', 'virus', { cause: 'runner_captured' });
    }
  } else if (hits.length > 0) {
    // Every Virus on the Runner is vulnerable, so each is captured (AC-14): capture points each, no life lost,
    // only those Viruses return to the spawn — onto the nearest free cell if the Runner stands on it — and they
    // stop being vulnerable. The power ends once no Virus is vulnerable any more.
    const runnerAt = { x: runner.x, y: runner.y };
    for (const { index } of hits) {
      const v = viruses[index];
      const virusAt = { x: v.x, y: v.y };
      next.score += config.virusCapturePoints;
      next.counters.virusCaught += 1;
      const spawn = { x: v.spawnX, y: v.spawnY };
      const to = spawnOrNearest(next.map, spawn, runnerAt);
      v.x = to.x;
      v.y = to.y;
      v.vulnerable = false;
      emit('virus_captured', 'virus', { index, at: virusAt, points: config.virusCapturePoints, virusTo: { ...to } });
      if (to.x !== spawn.x || to.y !== spawn.y) emit('displaced', 'virus', { index, from: spawn, to: { ...to }, cause: 'respawn' });
    }
    if (!viruses.some((v) => v.vulnerable)) {
      next.powerTicks = 0;
      emit('power_end', 'virus', { cause: 'virus_captured' });
    }
  }

  // Step 6 — collect food. With power pellets off, a pellet is Food and scores food points (AC-14).
  let collected = false;
  let pelletCollected = false;
  if (!runnerCaptured) {
    const c = charAt(next.map, runner.x, runner.y);
    if (c === FOOD_CHAR || c === POWER_CHAR) {
      collected = true;
      next.map.rows = withChar(next.map.rows, runner.x, runner.y, PATH_CHAR);
      const at = { x: runner.x, y: runner.y };
      if (c === POWER_CHAR && config.powerPelletsEnabled) {
        pelletCollected = true;
        next.score += config.pelletPoints;
        next.counters.pelletsCollected += 1;
        emit('pellet_collected', 'runner', { at, points: config.pelletPoints });
      } else {
        next.score += config.foodPoints;
        next.counters.foodCollected += 1;
        emit('food_collected', 'runner', { at, points: config.foodPoints });
      }
    }
  }

  // Step 7 — power timer: count down, then a pellet collected this tick restarts it at the full duration and makes
  // every Virus vulnerable, even one that has just returned to the spawn.
  if (next.powerTicks > 0) {
    next.powerTicks -= 1;
    if (next.powerTicks === 0) {
      for (const v of viruses) v.vulnerable = false;
      emit('power_end', 'virus', { cause: 'expired' });
    }
  }
  if (pelletCollected) {
    next.powerTicks = config.vulnerableTicks;
    for (const v of viruses) v.vulnerable = true;
    emit('power_start', 'virus', { ticks: config.vulnerableTicks });
  }

  // Step 8 — advance the tick.
  next.tick += 1;

  // Step 9 — end conditions in AC-9 order. Erasing the last food by an edit does not end the game: only the
  // Runner collecting it does.
  let endReason = null;
  if (next.lives <= 0) endReason = 'runner_out_of_lives';
  else if (collected && countFood(next.map) === 0) endReason = 'all_food_collected';
  else if (config.maxTicks !== null && next.tick >= config.maxTicks) endReason = 'time_limit';
  if (endReason !== null) emit('game_end', null, { reason: endReason, score: next.score, lives: next.lives });

  return { state: next, events, endReason };
}

/** The destination of a move, or null when it is blocked (a Wall or off the grid). STAY returns its own cell. */
function moveTarget(state, from, resolved) {
  const [dx, dy] = ACTION_DELTAS[resolved.action];
  if (dx === 0 && dy === 0) return from;
  const x = from.x + dx;
  const y = from.y + dy;
  return isOpen(state.map, x, y) ? { x, y } : null;
}

/** The spawn itself, or the nearest free cell (AC-38) when the Runner stands on it. */
function spawnOrNearest(map, spawn, runnerAt) {
  if (spawn.x !== runnerAt.x || spawn.y !== runnerAt.y) return { x: spawn.x, y: spawn.y };
  // Never null on a valid map: the Runner's spawn is a non-Wall cell distinct from this one.
  return nearestFreeCell(map, spawn, [runnerAt]) ?? { x: spawn.x, y: spawn.y };
}

function checkedAction(actions, role) {
  const resolved = actions !== null && typeof actions === 'object' ? actions[role] : undefined;
  return checkedResolved(resolved, role);
}

function checkedResolved(resolved, label) {
  if (resolved === null || typeof resolved !== 'object') throw new TypeError(`resolveTick needs actions.${label}`);
  if (!ACTIONS.includes(resolved.action)) throw new TypeError(`Unknown ${label} action: ${String(resolved.action)}`);
  if (!ACTION_SOURCES.includes(resolved.source)) throw new TypeError(`Unknown ${label} action source: ${String(resolved.source)}`);
  return resolved;
}

/**
 * One action per Virus. A Virus that may not move this tick (not yet released, or resting for its speed) must STAY
 * with source `resting` (or `frozen`, which comes first); `resting` on a Virus that may move is a programming error.
 */
function checkedVirusActions(state, actions, config) {
  const list = actions !== null && typeof actions === 'object' ? actions.viruses : undefined;
  if (!Array.isArray(list) || list.length !== state.viruses.length) {
    throw new TypeError(`resolveTick needs actions.viruses with one action per Virus (${state.viruses.length})`);
  }
  return list.map((resolved, index) => {
    const label = `viruses[${index}]`;
    checkedResolved(resolved, label);
    const moves = virusMoves(state, index, config);
    if (!moves && resolved.source !== 'resting' && resolved.source !== 'frozen') {
      throw new TypeError(`Virus ${index} rests on tick ${state.tick}: its action must be STAY from source "resting"`);
    }
    if (resolved.source === 'resting' && (moves || resolved.action !== 'STAY')) {
      throw new TypeError(`Virus ${index} may move on tick ${state.tick}, so its action cannot come from "resting"`);
    }
    return resolved;
  });
}
