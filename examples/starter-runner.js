// runner.js: a starting point for your own Runner in MazeMind Arena (algorithm API 1.1).
//
// The Runner collects food and avoids the Viruses. The game calls decideMove(state) once per tick, and you return
// one of "UP", "DOWN", "LEFT", "RIGHT" or "STAY". This starter only makes a random move; replace it with your own
// idea, save the file, and pick it with "Load .js…" in the Players panel. The full reference is the "Algorithm API
// docs" link at the top of the app.
//
// The parts of `state` you will use most (it is a fresh copy every tick; changing it changes nothing):
//   state.self              your position, {x, y}; x is the column, y is the row, (0, 0) is the top left
//   state.availableMoves    the directions not blocked by a Wall, for example ["UP", "LEFT"]
//   state.map[y][x]         "WALL", "PATH", "FOOD" or "POWER" (a Power Pellet)
//   state.viruses           every Virus: {x, y, vulnerable, releaseInTicks, movesThisTick}
//   state.score, state.remainingLives, state.foodRemaining, state.tick
//
// Variables declared at the top level keep their values for the whole game, so you can remember things between
// ticks. Math.random() is seeded by the game, so Restart with the same seed replays the same moves.

function decideMove(state) {
  const moves = state.availableMoves;
  if (moves.length === 0) return 'STAY';
  return moves[Math.floor(Math.random() * moves.length)];
}
