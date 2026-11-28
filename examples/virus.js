// Shortest-path chaser: an example Virus for the MazeMind Arena algorithm API v1 (docs/algorithm-api.md).
//
// Every tick it measures, by breadth-first search from the Runner's cell, how many steps every open cell is from the
// Runner. It then takes the open move to the cell closest to the Runner, which is the first step of a shortest
// path. While it is vulnerable (power pellets are on and the Runner ate one), it does the opposite and moves to the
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

/** Steps from the Runner to every open cell (walls block); -1 where the Runner cannot reach. */
function distancesFromRunner(state) {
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
      if (!isOpen(state, x, y) || distance[y * width + x] !== -1) continue;
      distance[y * width + x] = next;
      queue.push({ x, y });
    }
  }
  return distance;
}

function decideMove(state) {
  const distance = distancesFromRunner(state);
  const here = distance[state.self.y * state.width + state.self.x];
  if (here === -1) return 'STAY';
  const vulnerable = state.viruses.length > 0 && state.viruses[0].vulnerable;

  let best = 'STAY';
  let bestDistance = here;
  for (const step of STEPS) {
    if (!state.availableMoves.includes(step.action)) continue;
    const d = distance[(state.self.y + step.dy) * state.width + (state.self.x + step.dx)];
    if (vulnerable ? d > bestDistance : d < bestDistance) {
      best = step.action;
      bestDistance = d;
    }
  }
  return best;
}
