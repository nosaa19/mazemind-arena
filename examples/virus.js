// Team chaser: an example Virus for the MazeMind Arena algorithm API v2 (docs/algorithm-api.md).
//
// Every Virus of the team runs its own copy of this file; `state.selfIndex` says which Virus is deciding. The copies
// cannot talk to each other, but they all run the same code on the same observation, so each Virus can work out what
// the Viruses numbered before it will do. That is how the team spreads out:
//
//   1. Virus 1 takes the first step of a shortest path to the Runner, by breadth-first search from the Runner's cell,
//      never stepping through a cell where another Virus stands.
//   2. Virus 2 works out Virus 1's step, then plans its own path the same way, also avoiding the cell Virus 1 is about
//      to enter; Virus 3 avoids the cells of Viruses 1 and 2, and so on.
//
// So Viruses that start on the same cell (they all leave the same spawn) split up at the first junction and come at
// the Runner from different sides, instead of queueing up behind each other. When its teammates block every path, a
// Virus chases by the plain shortest path.
//
// While it is vulnerable (power pellets are on and the Runner ate one), a Virus runs away: straight away from a Runner
// that is close, and otherwise it keeps roaming the far side of the maze, without turning back, so it is a moving
// target. If the Runner cannot be reached at all, it stays.
//
// It uses only the documented API: decideMove(state), the observation fields and the five action strings.

const STEPS = [
  { action: 'UP', dx: 0, dy: -1 },
  { action: 'DOWN', dx: 0, dy: 1 },
  { action: 'LEFT', dx: -1, dy: 0 },
  { action: 'RIGHT', dx: 1, dy: 0 },
];

function isOpen(state, x, y) {
  return x >= 0 && y >= 0 && x < state.width && y < state.height && state.map[y][x] !== 'WALL';
}

/** The open moves from a cell, in UP, DOWN, LEFT, RIGHT order. */
function openSteps(state, at) {
  return STEPS.filter((step) => isOpen(state, at.x + step.dx, at.y + step.dy));
}

/** Steps from the Runner to every open cell, never through `blocked`; -1 where the Runner cannot reach. */
function distancesFromRunner(state, blocked) {
  const width = state.width;
  const distance = new Array(width * state.height).fill(-1);
  const start = state.runner;
  distance[start.y * width + start.x] = 0;
  const queue = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head];
    const next = distance[cell.y * width + cell.x] + 1;
    for (const step of STEPS) {
      const x = cell.x + step.dx;
      const y = cell.y + step.dy;
      const id = y * width + x;
      if (!isOpen(state, x, y) || distance[id] !== -1 || blocked.has(id)) continue;
      distance[id] = next;
      queue.push({ x, y });
    }
  }
  return distance;
}

/** A Runner this many steps away, or fewer, is close. */
const CLOSE = 5;

/** The cell this Virus was on at its last decision, so that it does not turn back while it roams. */
let cameFrom = null;

/**
 * The step from `at` that brings a Virus closest to the Runner, or null when the Runner cannot be reached from `at`.
 * The step is `{action, x, y}`; STAY when no move helps.
 */
function bestStep(state, at, distance) {
  const here = distance[at.y * state.width + at.x];
  if (here === -1) return null;
  let best = { action: 'STAY', x: at.x, y: at.y };
  let bestDistance = here;
  for (const step of openSteps(state, at)) {
    const x = at.x + step.dx;
    const y = at.y + step.dy;
    const d = distance[y * state.width + x];
    if (d === -1) continue;
    if (d < bestDistance) {
      best = { action: step.action, x, y };
      bestDistance = d;
    }
  }
  return best;
}

/**
 * The chasing step of the Virus at `index`: a shortest path that avoids the other Viruses' cells and the cells in
 * `claimed`; the plain shortest path when those block every way.
 */
function chaseStep(state, index, claimed) {
  const at = state.viruses[index];
  const blocked = new Set(claimed);
  state.viruses.forEach((virus, other) => {
    if (other !== index && (virus.x !== at.x || virus.y !== at.y)) blocked.add(virus.y * state.width + virus.x);
  });
  const step = bestStep(state, at, distancesFromRunner(state, blocked));
  if (step !== null && step.action !== 'STAY') return step;
  return bestStep(state, at, distancesFromRunner(state, new Set()));
}

/** The fleeing move: to the neighbour furthest from the Runner; while the Runner is not close, never back. */
function fleeAction(state) {
  const distance = distancesFromRunner(state, new Set());
  const distanceAt = (x, y) => distance[y * state.width + x];
  const here = distanceAt(state.self.x, state.self.y);
  if (here === -1) return 'STAY';
  const steps = openSteps(state, state.self).map((step) => ({ action: step.action, x: state.self.x + step.dx, y: state.self.y + step.dy }));
  const onward = steps.filter((step) => cameFrom === null || step.x !== cameFrom.x || step.y !== cameFrom.y);
  // Close: any way out will do, and a cornered Virus stays. Not close, or a dead end behind it: keep moving.
  const choices = here > CLOSE && onward.length > 0 ? onward : steps;
  let best = null;
  for (const step of choices) if (best === null || distanceAt(step.x, step.y) > distanceAt(best.x, best.y)) best = step;
  if (best === null || (here <= CLOSE && distanceAt(best.x, best.y) < here)) return 'STAY';
  return best.action;
}

function chaseAction(state) {
  // Work out the steps of the Viruses before this one (the same code would choose them), and keep off their cells.
  const claimed = new Set();
  for (let index = 0; index < state.selfIndex; index += 1) {
    const virus = state.viruses[index];
    if (!virus.movesThisTick || virus.vulnerable) continue;
    const step = chaseStep(state, index, claimed);
    if (step !== null) claimed.add(step.y * state.width + step.x);
  }
  const step = chaseStep(state, state.selfIndex, claimed);
  return step === null ? 'STAY' : step.action;
}

function decideMove(state) {
  const action = state.viruses[state.selfIndex].vulnerable ? fleeAction(state) : chaseAction(state);
  cameFrom = state.self;
  return action;
}
