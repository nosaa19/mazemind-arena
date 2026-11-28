// Tick resolution, Reference B steps 4–9 (rule set R-A; AC-5 to AC-9, AC-14, AC-38).
//
// Input is the state after step 1 (interventions) and both resolved actions from step 3. The agents' positions
// in that state are the *step-1 positions* used for swap detection. Moves are simultaneous: both targets are
// computed from the same pre-move state, and the result never depends on the order of the `actions` keys
// (AC-6). Events come in step order; within a step the Runner's event precedes the Virus's (AC-3). Every event
// of this call carries the tick being resolved (the input `state.tick`) and `phase: "tick"`.
import { ACTION_DELTAS, ACTION_SOURCES, ACTIONS } from '../contract/constants.js';
import { nearestFreeCell } from './displacement.js';
import { charAt, countFood, FOOD_CHAR, isOpen, PATH_CHAR, POWER_CHAR, withChar } from './map.js';
import { cloneState } from './state.js';

/**
 * @param {import('../contract/types.js').GameState} state
 * @param {{ runner: import('../contract/types.js').ResolvedAction, virus: import('../contract/types.js').ResolvedAction }} actions
 * @param {import('../contract/types.js').GameConfig} config
 * @returns {{ state: import('../contract/types.js').GameState,
 *             events: import('../contract/types.js').EngineEvent[],
 *             endReason: import('../contract/types.js').EndReason | null }}
 */
export function resolveTick(state, actions, config) {
  const runnerAction = checkedAction(actions, 'runner');
  const virusAction = checkedAction(actions, 'virus');
  const next = cloneState(state);
  const events = [];
  const emit = (type, role, data) => {
    events.push({ tick: state.tick, phase: 'tick', indexInTick: events.length, type, role, data });
  };
  const runner = next.runner;
  const virus = next.virus;
  const runnerStart = { x: runner.x, y: runner.y };
  const virusStart = { x: virus.x, y: virus.y };

  // Step 4 — move both agents at once. A blocked move leaves the agent in place: an invalid_move event for every
  // source, but the counter only for algorithm-sourced moves (AC-5). STAY is never invalid; edges do not wrap.
  const runnerTarget = moveTarget(state, runnerStart, runnerAction);
  const virusTarget = moveTarget(state, virusStart, virusAction);
  if (runnerTarget === null) {
    emit('invalid_move', 'runner', { action: runnerAction.action, source: runnerAction.source, at: { ...runnerStart } });
    if (runnerAction.source === 'algorithm') next.counters.runnerInvalidMoves += 1;
  } else {
    runner.x = runnerTarget.x;
    runner.y = runnerTarget.y;
  }
  if (virusTarget === null) {
    emit('invalid_move', 'virus', { action: virusAction.action, source: virusAction.source, at: { ...virusStart } });
    if (virusAction.source === 'algorithm') next.counters.virusInvalidMoves += 1;
  } else {
    virus.x = virusTarget.x;
    virus.y = virusTarget.y;
  }

  // Step 5 — capture: the same cell after moving, or a swap of step-1 positions (AC-7).
  const sameCell = runner.x === virus.x && runner.y === virus.y;
  const swap = !sameCell && runner.x === virusStart.x && runner.y === virusStart.y
    && virus.x === runnerStart.x && virus.y === runnerStart.y;
  let runnerCaptured = false;
  if (sameCell || swap) {
    const runnerAt = { x: runner.x, y: runner.y };
    const virusAt = { x: virus.x, y: virus.y };
    if (state.powerTicks > 0) {
      // A vulnerable Virus is captured (AC-14): capture points, no life lost, only the Virus returns to its
      // spawn — onto the nearest free cell if the Runner stands on it — and the vulnerability ends.
      next.score += config.virusCapturePoints;
      next.counters.virusCaught += 1;
      const spawn = { x: virus.spawnX, y: virus.spawnY };
      const to = spawnOrNearest(next.map, spawn, runnerAt);
      virus.x = to.x;
      virus.y = to.y;
      emit('virus_captured', 'virus', { at: virusAt, points: config.virusCapturePoints, virusTo: { ...to } });
      if (to.x !== spawn.x || to.y !== spawn.y) emit('displaced', 'virus', { from: spawn, to: { ...to }, cause: 'respawn' });
      next.powerTicks = 0;
      emit('power_end', 'virus', { cause: 'virus_captured' });
    } else {
      // The Runner is captured (AC-7): it loses a life, both agents return to their spawns, food and score stay,
      // and the Runner collects nothing this tick.
      runnerCaptured = true;
      next.lives -= 1;
      next.counters.runnerCaught += 1;
      const runnerSpawn = { x: runner.spawnX, y: runner.spawnY };
      const virusSpawn = { x: virus.spawnX, y: virus.spawnY };
      runner.x = runnerSpawn.x;
      runner.y = runnerSpawn.y;
      // The two spawns are distinct (validation, setSpawn), so this fallback only guards a hand-built state.
      const virusTo = spawnOrNearest(next.map, virusSpawn, runnerSpawn);
      virus.x = virusTo.x;
      virus.y = virusTo.y;
      emit('capture', null, { swap, at: runnerAt, runnerTo: { ...runnerSpawn }, virusTo: { ...virusTo } });
      emit('life_lost', 'runner', { livesLeft: next.lives });
      if (virusTo.x !== virusSpawn.x || virusTo.y !== virusSpawn.y) {
        emit('displaced', 'virus', { from: virusSpawn, to: { ...virusTo }, cause: 'respawn' });
      }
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

  // Step 7 — power timer: count down, then a pellet collected this tick restarts it at the full duration, even
  // when the Virus has just returned to its spawn.
  if (next.powerTicks > 0) {
    next.powerTicks -= 1;
    if (next.powerTicks === 0) emit('power_end', 'virus', { cause: 'expired' });
  }
  if (pelletCollected) {
    next.powerTicks = config.vulnerableTicks;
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

/** The spawn itself, or the nearest free cell (AC-38) when the other agent stands on it. */
function spawnOrNearest(map, spawn, otherAt) {
  if (spawn.x !== otherAt.x || spawn.y !== otherAt.y) return { x: spawn.x, y: spawn.y };
  // Never null on a valid map: the other spawn is a non-Wall cell distinct from this one.
  return nearestFreeCell(map, spawn, otherAt) ?? { x: spawn.x, y: spawn.y };
}

function checkedAction(actions, role) {
  const resolved = actions !== null && typeof actions === 'object' ? actions[role] : undefined;
  if (resolved === null || typeof resolved !== 'object') throw new TypeError(`resolveTick needs actions.${role}`);
  if (!ACTIONS.includes(resolved.action)) throw new TypeError(`Unknown ${role} action: ${String(resolved.action)}`);
  if (!ACTION_SOURCES.includes(resolved.source)) throw new TypeError(`Unknown ${role} action source: ${String(resolved.source)}`);
  return resolved;
}
