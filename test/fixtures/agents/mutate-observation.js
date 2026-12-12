// mutate-observation (AC-22): mutates every part of the observation it receives, in init and in decideMove, and
// checks that the next observation is a fresh, unchanged copy. Expected: plays its first available move every tick
// with no fallbacks, exactly as an agent that never mutates anything. On a leak, decideMove throws (exception).
var previous = null;
var problems = [];

function vandalize(state) {
  state.map[0][0] = 'MUTATED';
  state.map.length = 0;
  state.self.x = -999;
  state.runner.y = -999;
  state.viruses[0].vulnerable = true;
  state.viruses.push({ x: 0, y: 0, vulnerable: true });
  state.availableMoves.length = 0;
  state.width = 0;
  state.score = 1000000000;
  state.tick = -1;
  state.limits.decisionTimeoutMs = 1;
  state.power.enabled = true;
  state.lastAction = { action: 'UP', source: 'manual' };
  delete state.spawns;
  Object.freeze(state);
}

function init(state) {
  vandalize(state);
}

function decideMove(state) {
  var move = state.availableMoves.length > 0 ? state.availableMoves[0] : 'STAY';
  if (previous !== null) {
    if (state === previous) problems.push('received the same object twice');
    if (state.map.length !== state.height || state.map[0][0] === 'MUTATED') problems.push('a map mutation leaked');
    if (state.self.x === -999 || state.runner.y === -999) problems.push('a position mutation leaked');
    // One entry per Virus in both lists, however many Viruses the game has; the vandal pushes an extra one.
    if (state.spawns !== undefined && state.viruses.length !== state.spawns.viruses.length) problems.push('a viruses mutation leaked');
    if (state.width === 0 || state.score === 1000000000 || state.tick === -1) problems.push('a field mutation leaked');
    if (state.limits.decisionTimeoutMs === 1 || state.spawns === undefined) problems.push('a nested mutation leaked');
  }
  vandalize(state);
  previous = state;
  if (problems.length > 0) throw new Error(problems.join('; '));
  return move;
}
