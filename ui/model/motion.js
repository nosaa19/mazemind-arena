// Smooth movement (AC-48): where to draw each agent between ticks.
//
// The game moves agents one whole cell per tick, and a Virus skips some ticks for its speed. Drawn as it happens, that
// is slide, slide, slide, stop. So every move is drawn at the agent's own steady pace instead: it takes
// `tick interval ÷ speed`, and starts when the move before it ends. A 75% Virus takes 1⅓ ticks per cell, so its three
// moves fill four ticks and it never stands still. The price is a small delay: a Virus is drawn up to one tick later
// than it moved. The same delay also absorbs uneven tick times.
//
//  - A capture plays the last step, so the two are seen to meet, and then puts everyone back on their spawns. The
//    catching Virus makes up its delay in that step.
//  - A teleport, a displacement and a Restart snap at once.
//  - When the game is not running (Paused, a Step, Ended), what is left of a move finishes within MOTION_SETTLE_MS.
//
// The renderer asks for positions; nothing here changes the game.
import { MOTION_SETTLE_MS } from '../../engine/contract/constants.js';
import { agentKey } from './render-snapshot.js';

/** How late a move may start, in ticks. Steady play needs less than 1; the rest is slack for uneven tick times. */
const MAX_LATE_TICKS = 1.25;
/** How far into the step onto it the Runner has eaten the food (its shape reaches the middle of the cell). */
const EATEN_AT = 0.65;

const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/**
 * The cells to pass through from `a` to `b`: one step, or two when a tick fell between two frames and only one cell
 * can have been in the middle. Null when the way is not known, and the agent snaps.
 * @param {ReadonlyArray<string>} rows
 */
function route(rows, a, b) {
  const steps = distance(a, b);
  if (steps === 1) return [b];
  if (steps !== 2) return null;
  const middles = a.x === b.x || a.y === b.y
    ? [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }]
    : [{ x: a.x, y: b.y }, { x: b.x, y: a.y }];
  const open = middles.filter((m) => rows[m.y][m.x] !== '#');
  return open.length === 1 ? [open[0], b] : null;
}

/**
 * One agent's queue of moves. A leg glides from `from` to `to` between `start` and `end` (ms); a cut (start = end)
 * puts the agent on `to` at that moment, whatever is still playing.
 */
function createTrack(place) {
  let legs = [];
  let rest = place;
  let facing = null;

  const lastEnd = (now) => (legs.length === 0 ? now : Math.max(now, legs[legs.length - 1].end));
  /** The cell the agent ends up on once everything has played. */
  const goal = () => (legs.length === 0 ? rest : legs[legs.length - 1].to);

  /** Plays what is left so that it ends by `until`, without moving the agent now. */
  function hurry(now, until) {
    const end = lastEnd(now);
    if (end <= until) return;
    const f = (until - now) / (end - now);
    for (const leg of legs) {
      leg.start = now + (leg.start - now) * f;
      leg.end = now + (leg.end - now) * f;
    }
  }

  function at(now) {
    const cut = legs.findLastIndex((leg) => leg.start === leg.end && leg.end <= now);
    if (cut >= 0) {
      rest = legs[cut].to;
      legs = legs.slice(cut + 1);
    }
    while (legs.length > 0 && legs[0].end <= now) {
      const done = legs.shift();
      rest = done.to;
      facing = done.facing ?? facing;
    }
    const leg = legs[0];
    if (leg === undefined || now < leg.start || leg.start === leg.end) return rest;
    facing = leg.facing;
    const t = (now - leg.start) / (leg.end - leg.start);
    return { x: leg.from.x + (leg.to.x - leg.from.x) * t, y: leg.from.y + (leg.to.y - leg.from.y) * t };
  }

  return {
    at,
    goal,
    hurry,
    snap(to) {
      legs = [];
      rest = to;
    },
    /** @returns {{ start: number, end: number }} */
    glide(to, duration, now, latest) {
      hurry(now, now + latest);
      const from = goal();
      const start = lastEnd(now);
      const facingTo = to.x !== from.x ? (to.x > from.x ? 'RIGHT' : 'LEFT') : (to.y > from.y ? 'DOWN' : 'UP');
      const leg = { from, to, start, end: start + duration, facing: facingTo };
      legs.push(leg);
      return leg;
    },
    cut(to, when) {
      legs.push({ from: goal(), to, start: when, end: when, facing: null });
    },
    /** The direction it is drawn moving in, or last moved in; null before its first move. */
    facing: (now) => {
      at(now);
      return facing;
    },
    moving: (now) => legs.some((leg) => leg.end > now),
  };
}

/** Movement for one canvas. Call `update` with every new snapshot, then ask for positions at any later `now`. */
export function createMotion() {
  let seen = null;
  let tracks = new Map();
  /** The food the Runner is gliding onto: already eaten in the game, still drawn until it gets there. */
  let meal = null;
  /** Captured Viruses that are still being drawn where they were caught: key → when they leave. */
  let caught = new Map();

  function agentsOf(snapshot) {
    return [{ key: agentKey('runner'), agent: snapshot.agents.runner, percent: 100 }]
      .concat(snapshot.agents.viruses.map((agent, i) => ({ key: agentKey('virus', i), agent, percent: snapshot.virusSpeedPercent })));
  }

  return {
    /**
     * @param {import('./render-snapshot.js').RenderSnapshot} snapshot
     * @param {number} now ms, on the animation-frame clock
     */
    update(snapshot, now) {
      if (snapshot === seen) return;
      const previous = seen;
      seen = snapshot;
      if (snapshot.agents === null || previous === null || previous.agents === null || previous.gameGen !== snapshot.gameGen) {
        tracks = new Map();
        meal = null;
        caught = new Map();
      }
      if (snapshot.agents === null) return;

      const running = snapshot.lifecycle === 'running';
      const tick = running ? snapshot.tickMs : Math.min(snapshot.tickMs, MOTION_SETTLE_MS);
      for (const { key, agent, percent } of agentsOf(snapshot)) {
        const to = { x: agent.x, y: agent.y };
        const track = tracks.get(key);
        if (track === undefined) {
          tracks.set(key, createTrack(to));
          continue;
        }
        // Not running: a move takes one settle time whatever the speed, so a Step looks the same for every agent.
        const pace = running ? (tick * 100) / percent : tick;
        if (agent.jump !== null) {
          if (agent.jump.meet === undefined) {
            track.snap(to);
            continue;
          }
          const leaves = now + tick;
          const { meet } = agent.jump;
          if (meet !== null && distance(track.goal(), meet) === 1) track.glide(meet, pace, now, tick);
          track.hurry(now, leaves);
          track.cut(to, leaves);
          if (previous.agents.viruses[agent.index]?.vulnerable === true && !agent.vulnerable) caught.set(key, leaves);
          continue;
        }
        const from = track.goal();
        const steps = distance(from, to) === 0 ? [] : route(snapshot.rows, from, to);
        if (steps === null) {
          track.snap(to);
          continue;
        }
        for (const step of steps) {
          const leg = track.glide(step, pace, now, tick * MAX_LATE_TICKS);
          if (key !== agentKey('runner')) continue;
          const tile = previous.rows === snapshot.rows ? '_' : previous.rows[step.y]?.[step.x];
          if ((tile === '.' || tile === 'o') && snapshot.rows[step.y][step.x] === '_') {
            meal = { x: step.x, y: step.y, tile, until: leg.start + (leg.end - leg.start) * EATEN_AT };
          }
        }
        if (!running) track.hurry(now, now + MOTION_SETTLE_MS);
      }
      if (!running && meal !== null) meal.until = Math.min(meal.until, now + MOTION_SETTLE_MS);
    },

    /** Where to draw an agent, in fractional cells; null when there is no such agent. */
    position(role, now, index = 0) {
      return tracks.get(agentKey(role, index))?.at(now) ?? null;
    },

    /** The direction an agent is drawn moving in ("UP", …), or null before it first moves. */
    facing(role, now, index = 0) {
      return tracks.get(agentKey(role, index))?.facing(now) ?? null;
    },

    /** True while a Virus that was just captured is still drawn being caught (it keeps its vulnerable look). */
    beingCaught: (index, now) => now < (caught.get(agentKey('virus', index)) ?? -Infinity),

    /** Food that is eaten in the game but not yet reached on screen: `{x, y, tile}`, or null. */
    uneaten: (now) => (meal !== null && now < meal.until ? meal : null),

    /** True while anything still moves, so the view keeps asking for frames. */
    moving: (now) => [...tracks.values()].some((track) => track.moving(now)) || (meal !== null && now < meal.until),
  };
}
