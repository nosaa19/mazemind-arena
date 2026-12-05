// Nearest-food seeker: an example Runner for the MazeMind Arena algorithm API v1 (docs/algorithm-api.md).
//
// Every tick it runs a breadth-first search from its own cell to the closest Food or Power Pellet and takes the
// first step of that path. While the Virus is dangerous (not vulnerable), the Virus's cell and the cells next to it
// count as blocked, so the Runner steers around the chaser whenever another path exists. If no food can be reached
// that way, it searches again without avoiding the Virus; if there is still nothing, it steps as far from the Virus
// as it can, or stays.
//
// It uses only the documented API: decideMove(state), the observation fields and the five action strings. It keeps
// no state between ticks, so it needs no top-level variables beyond the constant table below.

const STEPS = [
  { action: 'UP', dx: 0, dy: -1 },
  { action: 'DOWN', dx: 0, dy: 1 },
  { action: 'LEFT', dx: -1, dy: 0 },
  { action: 'RIGHT', dx: 1, dy: 0 },
];

function isOpen(state, x, y) {
  return x >= 0 && y >= 0 && x < state.width && y < state.height && state.map[y][x] !== 'WALL';
}

function isFood(state, x, y) {
  const tile = state.map[y][x];
  return tile === 'FOOD' || tile === 'POWER';
}

/** Cells the Runner should not walk into: each dangerous Virus and its open neighbours. */
function dangerZone(state) {
  const danger = new Set();
  for (const virus of state.viruses) {
    if (virus.vulnerable) continue;
    danger.add(virus.y * state.width + virus.x);
    for (const step of STEPS) danger.add((virus.y + step.dy) * state.width + (virus.x + step.dx));
  }
  return danger;
}

/**
 * Breadth-first search from the Runner's cell. Returns the first move of a shortest path to the nearest food cell,
 * or null when no food can be reached. Cells in `avoid` are never entered.
 */
function firstStepToFood(state, avoid) {
  const width = state.width;
  const start = state.self;
  const visited = new Set([start.y * width + start.x]);
  const queue = [];
  for (const step of STEPS) {
    const x = start.x + step.dx;
    const y = start.y + step.dy;
    const id = y * width + x;
    if (!isOpen(state, x, y) || avoid.has(id) || visited.has(id)) continue;
    visited.add(id);
    queue.push({ x, y, first: step.action });
  }
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head];
    if (isFood(state, cell.x, cell.y)) return cell.first;
    for (const step of STEPS) {
      const x = cell.x + step.dx;
      const y = cell.y + step.dy;
      const id = y * width + x;
      if (!isOpen(state, x, y) || avoid.has(id) || visited.has(id)) continue;
      visited.add(id);
      queue.push({ x, y, first: cell.first });
    }
  }
  return null;
}

/** The open move that ends furthest (Manhattan distance) from the nearest Virus, or STAY. */
function stepAway(state) {
  let best = 'STAY';
  let bestDistance = -1;
  for (const step of STEPS) {
    if (!state.availableMoves.includes(step.action)) continue;
    const x = state.self.x + step.dx;
    const y = state.self.y + step.dy;
    let distance = Infinity;
    for (const virus of state.viruses) distance = Math.min(distance, Math.abs(virus.x - x) + Math.abs(virus.y - y));
    if (distance > bestDistance) {
      best = step.action;
      bestDistance = distance;
    }
  }
  return best;
}

function decideMove(state) {
  return firstStepToFood(state, dangerZone(state)) || firstStepToFood(state, new Set()) || stepAway(state);
}
