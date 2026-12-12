// Render snapshots (AC-48): one immutable value per drawn state, with jump flags, for the Canvas renderer.
//
// A snapshot says where every agent *is*. How it gets there on screen is ui/model/motion.js: it glides from cell to
// cell, except where a snapshot marks a jump (a capture, a respawn, a teleport, a displacement). The renderer only
// reads snapshots; it never looks at the session.
//
// createRenderSnapshot(view, previous, events) takes the log events delivered since the previous snapshot and
// returns `previous` itself when nothing that is drawn has changed.
import { BASE_TICKS_PER_SECOND } from '../../engine/contract/constants.js';

/** Game events that move an agent without walking (AC-48). */
export const JUMP_EVENT_TYPES = Object.freeze(['capture', 'virus_captured', 'displaced', 'teleported']);

/** Milliseconds from one tick to the next at `speed`. */
export function tickIntervalMs(speed) {
  return 1000 / (BASE_TICKS_PER_SECOND * speed);
}

/** In jump maps: every Virus jumped (a capture sends the whole team back to the spawn). */
export const ALL_VIRUSES = 'virus:*';

/** The key of one agent in jump maps and motion tracks: "runner", or "virus:<index>". */
export function agentKey(role, index = 0) {
  return role === 'virus' ? `virus:${index}` : 'runner';
}

/**
 * @typedef {object} Jump   how an agent got to its new cell without walking there
 * @property {{ x: number, y: number } | null} [meet]   a capture: play the last step onto this cell first, so the
 *   catch is seen (null: just wait for it to be seen). Absent for a teleport or a displacement, which snap at once.
 */

/**
 * The agents that jumped according to the events, as agentKey() → Jump. A capture moves every agent back to its
 * spawn; `ALL_VIRUSES` stands for every Virus that has no entry of its own.
 * @returns {Map<string, Jump>}
 */
export function jumpedAgents(events) {
  const jumps = new Map();
  for (const event of events ?? []) {
    if (event.category !== 'game' || !JUMP_EVENT_TYPES.includes(event.type)) continue;
    const p = event.payload ?? {};
    if (event.type === 'capture') {
      const meet = point(p.at);
      jumps.set('runner', { meet });
      jumps.set(ALL_VIRUSES, { meet: null });
      for (const index of p.by ?? []) jumps.set(agentKey('virus', index), { meet });
      continue;
    }
    const key = p.role === 'runner' ? 'runner' : (Number.isInteger(p.index) ? agentKey('virus', p.index) : ALL_VIRUSES);
    if (event.type === 'virus_captured') jumps.set(key, { meet: point(p.at) });
    // Sent on from an occupied spawn: still the same capture, so it is played like one.
    else if (event.type === 'displaced' && p.cause === 'respawn') jumps.set(key, jumps.get(key) ?? jumps.get(ALL_VIRUSES) ?? { meet: null });
    else jumps.set(key, {});
  }
  return jumps;
}

function point(p) {
  return p === null || p === undefined ? null : Object.freeze({ x: p.x, y: p.y });
}

/**
 * @typedef {object} AgentSnapshot
 * @property {number} x
 * @property {number} y
 * @property {Jump | null} jump   set only in the snapshot in which the agent jumped
 * @property {boolean} frozen
 * @property {boolean} manual
 * @property {string | null} manualDirection
 * @property {boolean} vulnerable   a Virus only; false for the Runner
 * @property {number | null} index   which Virus; null for the Runner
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
 * @property {{ runner: AgentSnapshot, viruses: ReadonlyArray<AgentSnapshot> } | null} agents   null in Ready (no game)
 * @property {{ enabled: boolean, vulnerableTicksRemaining: number, duration: number } | null} power
 * @property {number} tickMs              the time from one tick to the next at the current speed
 * @property {number} virusSpeedPercent   how much of the Runner's speed a Virus has
 * @property {object | null} sourceGame   the GameView this was built from (identity check only)
 * @property {object} sourceMap           the working map this was built from (identity check only)
 */

function agentSnapshot(role, current, jump) {
  return Object.freeze({
    x: current.x,
    y: current.y,
    jump: jump === undefined ? null : Object.freeze(jump),
    frozen: current.frozen === true,
    manual: current.manual === true,
    manualDirection: current.manualDirection ?? null,
    vulnerable: role === 'virus' && current.vulnerable === true,
    index: role === 'virus' ? current.index : null,
  });
}

/**
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {RenderSnapshot | null} [previous]
 * @param {ReadonlyArray<import('../../engine/contract/types.js').LogEvent>} [events]   delivered since `previous`
 * @returns {RenderSnapshot}
 */
export function createRenderSnapshot(view, previous = null, events = []) {
  const game = view.game;
  const map = view.workingMap.map;
  const tickMs = tickIntervalMs(view.speed);
  const jumped = jumpedAgents(events);
  if (previous !== null && jumped.size === 0 && previous.sourceGame === game && previous.sourceMap === map
    && previous.lifecycle === view.lifecycle && previous.gameGen === view.gameGen && previous.tickMs === tickMs) {
    return previous;
  }

  const agents = game === null ? null : Object.freeze({
    runner: agentSnapshot('runner', game.runner, jumped.get('runner')),
    viruses: Object.freeze(game.viruses.map((v, i) => agentSnapshot('virus', v, jumped.get(agentKey('virus', i)) ?? jumped.get(ALL_VIRUSES)))),
  });

  return Object.freeze({
    gameGen: view.gameGen,
    lifecycle: view.lifecycle,
    tick: game === null ? null : game.tick,
    width: game === null ? map.width : game.width,
    height: game === null ? map.height : game.height,
    rows: game === null ? map.rows : game.rows,
    spawns: Object.freeze(game === null
      ? { runner: point(map.spawns.runner), virus: point(map.spawns.virus) }
      : { runner: point(game.runner.spawn), virus: point(game.viruses[0].spawn) }),
    agents,
    power: game === null ? null : game.power,
    tickMs,
    virusSpeedPercent: game === null ? view.settings.virusSpeedPercent : game.virusSpeedPercent,
    sourceGame: game,
    sourceMap: map,
  });
}
