// Render snapshots (AC-48): one immutable value per drawn state, with jump flags, for the Canvas renderer.
//
// Movement is tweened over min(TWEEN_MAX_MS, tick interval) and then held. A capture, a respawn, a teleport, a
// displacement and a Restart snap with no tween, and so does any move of more than one cell between snapshots
// (two ticks resolved between frames). The renderer only reads snapshots; it never looks at the session.
//
// createRenderSnapshot(view, previous, events) takes the log events delivered since the previous snapshot and
// returns `previous` itself when nothing that is drawn has changed, so a tween in progress is never restarted.
import { BASE_TICKS_PER_SECOND, TWEEN_MAX_MS } from '../../engine/contract/constants.js';

/** Game events that move an agent without walking: always snap (AC-48). */
export const JUMP_EVENT_TYPES = Object.freeze(['capture', 'virus_captured', 'displaced', 'teleported']);

/** The tween length: the shorter of 100 ms and the tick interval at this speed. */
export function tweenDurationMs(speed) {
  const interval = 1000 / (BASE_TICKS_PER_SECOND * speed);
  return Math.min(TWEEN_MAX_MS, interval);
}

/** Roles that jumped according to the events: a capture moves both agents back to their spawns. */
export function jumpedRoles(events) {
  const roles = new Set();
  for (const event of events ?? []) {
    if (event.category !== 'game' || !JUMP_EVENT_TYPES.includes(event.type)) continue;
    if (event.type === 'capture') {
      roles.add('runner');
      roles.add('virus');
    } else if (event.type === 'virus_captured') {
      roles.add('virus');
    } else if (event.payload?.role === 'runner' || event.payload?.role === 'virus') {
      roles.add(event.payload.role);
    }
  }
  return roles;
}

function point(p) {
  return p === null || p === undefined ? null : Object.freeze({ x: p.x, y: p.y });
}

/**
 * @typedef {object} AgentSnapshot
 * @property {number} x
 * @property {number} y
 * @property {number} fromX   where the tween starts (equal to x, y when it jumps or does not move)
 * @property {number} fromY
 * @property {boolean} jump
 * @property {boolean} frozen
 * @property {boolean} manual
 * @property {string | null} manualDirection
 * @property {boolean} vulnerable   the Virus only; false for the Runner
 */

/**
 * @typedef {object} RenderSnapshot
 * @property {number} gameGen
 * @property {string} lifecycle
 * @property {number | null} tick
 * @property {number} width
 * @property {number} height
 * @property {ReadonlyArray<string>} rows   tile characters; the identity changes only when a tile changes
 * @property {{ runner: {x: number, y: number} | null, virus: {x: number, y: number} | null }} spawns
 * @property {{ runner: AgentSnapshot, virus: AgentSnapshot } | null} agents   null in Ready (no game)
 * @property {{ enabled: boolean, vulnerableTicksRemaining: number, duration: number } | null} power
 * @property {number} tweenMs
 * @property {number} motionSerial   increases exactly when agents move or snap; the view restarts its tween clock then
 * @property {object | null} sourceGame   the GameView this was built from (identity check only)
 * @property {object} sourceMap           the working map this was built from (identity check only)
 */

/** Builds one agent's snapshot. `motion` is false when neither agent moved since `previous` (same tween). */
function agentSnapshot(role, current, prevAgent, motion, forceJump) {
  let jump;
  let fromX;
  let fromY;
  if (!motion && prevAgent !== null) {
    // Nothing moved: keep the tween that is already running.
    ({ jump, fromX, fromY } = prevAgent);
  } else {
    jump = prevAgent === null || forceJump
      || Math.abs(current.x - prevAgent.x) + Math.abs(current.y - prevAgent.y) > 1;
    fromX = jump ? current.x : prevAgent.x;
    fromY = jump ? current.y : prevAgent.y;
  }
  return Object.freeze({
    x: current.x,
    y: current.y,
    fromX,
    fromY,
    jump,
    frozen: current.frozen === true,
    manual: current.manual === true,
    manualDirection: current.manualDirection ?? null,
    vulnerable: role === 'virus' && current.vulnerable === true,
  });
}

const samePlace = (a, b) => a.x === b.x && a.y === b.y;

/**
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {RenderSnapshot | null} [previous]
 * @param {ReadonlyArray<import('../../engine/contract/types.js').LogEvent>} [events]   delivered since `previous`
 * @returns {RenderSnapshot}
 */
export function createRenderSnapshot(view, previous = null, events = []) {
  const game = view.game;
  const map = view.workingMap.map;
  const tweenMs = tweenDurationMs(view.speed);
  const jumped = jumpedRoles(events);
  if (previous !== null && jumped.size === 0 && previous.sourceGame === game && previous.sourceMap === map
    && previous.lifecycle === view.lifecycle && previous.gameGen === view.gameGen && previous.tweenMs === tweenMs) {
    return previous;
  }

  const restarted = previous !== null && previous.gameGen !== view.gameGen;
  const prevAgents = previous === null || restarted ? null : previous.agents;
  let agents = null;
  let motion = false;
  if (game !== null) {
    motion = prevAgents === null || jumped.size > 0
      || !samePlace(prevAgents.runner, game.runner) || !samePlace(prevAgents.virus, game.virus);
    agents = Object.freeze({
      runner: agentSnapshot('runner', game.runner, prevAgents === null ? null : prevAgents.runner, motion, jumped.has('runner')),
      virus: agentSnapshot('virus', game.virus, prevAgents === null ? null : prevAgents.virus, motion, jumped.has('virus')),
    });
  }
  let motionSerial = previous === null ? 0 : previous.motionSerial;
  if (previous !== null && (motion || restarted)) motionSerial += 1;

  return Object.freeze({
    gameGen: view.gameGen,
    lifecycle: view.lifecycle,
    tick: game === null ? null : game.tick,
    width: game === null ? map.width : game.width,
    height: game === null ? map.height : game.height,
    rows: game === null ? map.rows : game.rows,
    spawns: Object.freeze(game === null
      ? { runner: point(map.spawns.runner), virus: point(map.spawns.virus) }
      : { runner: point(game.runner.spawn), virus: point(game.virus.spawn) }),
    agents,
    power: game === null ? null : game.power,
    tweenMs,
    motionSerial,
    sourceGame: game,
    sourceMap: map,
  });
}

function clamp01(t) {
  return t <= 0 ? 0 : (t >= 1 ? 1 : t);
}

/**
 * Where to draw an agent, in fractional cells, `elapsedMs` after the snapshot's motion started.
 * @param {RenderSnapshot} snapshot
 * @param {'runner' | 'virus'} role
 * @param {number} elapsedMs
 * @returns {{ x: number, y: number } | null}
 */
export function agentDrawPosition(snapshot, role, elapsedMs) {
  if (snapshot.agents === null) return null;
  const a = snapshot.agents[role];
  if (a.jump || snapshot.tweenMs <= 0) return { x: a.x, y: a.y };
  const t = clamp01(elapsedMs / snapshot.tweenMs);
  return { x: a.fromX + (a.x - a.fromX) * t, y: a.fromY + (a.y - a.fromY) * t };
}

/** True while a tween is still moving (the view keeps requesting frames until it ends). */
export function isTweening(snapshot, elapsedMs) {
  if (snapshot.agents === null || elapsedMs >= snapshot.tweenMs) return false;
  const moving = (a) => !a.jump && (a.fromX !== a.x || a.fromY !== a.y);
  return moving(snapshot.agents.runner) || moving(snapshot.agents.virus);
}
