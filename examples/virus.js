// Team chaser: an example Virus for the MazeMind Arena algorithm API v1.1 (docs/algorithm-api.md).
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
// While it is vulnerable (power pellets are on and the Runner ate one), a Virus does the opposite and moves to the
// reachable cell furthest from the Runner. If the Runner cannot be reached at all, it stays.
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

/**
 * The step from `at` that brings a Virus closest to the Runner (or furthest, when fleeing), or null when the Runner
 * cannot be reached from `at`. The step is `{action, x, y}`; STAY when no move helps.
 */
function bestStep(state, at, distance, flee) {
  const here = distance[at.y * state.width + at.x];
  if (here === -1) return null;
  let best = { action: 'STAY', x: at.x, y: at.y };
  let bestDistance = here;
  for (const step of openSteps(state, at)) {
    const x = at.x + step.dx;
    const y = at.y + step.dy;
    const d = distance[y * state.width + x];
    if (d === -1) continue;
    if (flee ? d > bestDistance : d < bestDistance) {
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
  const step = bestStep(state, at, distancesFromRunner(state, blocked), false);
  if (step !== null && step.action !== 'STAY') return step;
  return bestStep(state, at, distancesFromRunner(state, new Set()), false);
}

function decideMove(state) {
  const me = state.viruses[state.selfIndex];
  if (me.vulnerable) {
    const step = bestStep(state, state.self, distancesFromRunner(state, new Set()), true);
    return step === null ? 'STAY' : step.action;
  }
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
