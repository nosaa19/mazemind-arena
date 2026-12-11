// virus.js: a starting point for your own Virus team in MazeMind Arena (algorithm API 1.1).
//
// The Viruses chase the Runner. A game has up to four Viruses, and every Virus runs its own copy of this file:
// state.selfIndex tells you which one is deciding (0 for Virus 1, 1 for Virus 2, …), so you can give each Virus a
// different job. The game calls decideMove(state) once per tick for each Virus that can move, and you return one
// of "UP", "DOWN", "LEFT", "RIGHT" or "STAY". This starter only makes a random move; replace it with your own idea,
// save the file, and pick it with "Load .js…" in the Players panel. The full reference is the "Algorithm API docs"
// link at the top of the app.
//
// The parts of `state` you will use most (it is a fresh copy every tick; changing it changes nothing):
//   state.self              this Virus's position, {x, y}; x is the column, y is the row, (0, 0) is the top left
//   state.selfIndex         which Virus this is; state.viruses[state.selfIndex] is this Virus
//   state.runner            the Runner's position, {x, y}
//   state.availableMoves    the directions not blocked by a Wall, for example ["UP", "LEFT"]
//   state.map[y][x]         "WALL", "PATH", "FOOD" or "POWER" (a Power Pellet)
//   state.viruses           every Virus: {x, y, vulnerable, releaseInTicks, movesThisTick}
//   state.speed             {runnerPercent, virusPercent, virusReleaseTicks}: the Viruses are slower than the Runner
//
// While a Virus is vulnerable (the Runner ate a Power Pellet), the Runner can catch it, so run away instead.
// Variables declared at the top level keep their values for the whole game, separately for each Virus.
// Math.random() is seeded by the game, so Restart with the same seed replays the same moves.

function decideMove(state) {
  const moves = state.availableMoves;
  if (moves.length === 0) return 'STAY';
  return moves[Math.floor(Math.random() * moves.length)];
}
