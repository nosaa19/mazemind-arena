> **Source input, kept verbatim.** This is the original PRD v1.1 as supplied by the project owner. Decisions made since (see `../state.json` and `../01-grooming/prd.md`) override it, notably: the "Pac-Man" role is called **Runner** throughout the product, and the first squad run is scoped to PRD phases 1–3 (browser-only).

# PRODUCT REQUIREMENTS DOCUMENT
# Pac-Man: Algorithm Battle Arena

**Version:** 1.1  
**Status:** Proposed Baseline  
**Product Type:** Web-Based Educational AI Competition Platform  
**Primary Users:** Game Master and Students  
**Competition Model:** Individual  
**Primary Programming Language:** JavaScript

---

# 1. Product Overview

## 1.1 Background

Pac-Man: Algorithm Battle Arena is a web-based educational platform that allows students to develop autonomous game-playing algorithms and compete against one another.

The game features two autonomous entities:

- **Pac-Man:** Collects food, navigates the maze, and avoids Virus.
- **Virus:** Pursues Pac-Man and attempts to capture it.

Students implement decision-making algorithms using JavaScript. The game engine executes their algorithms automatically during gameplay.

The platform provides two execution environments:

1. Browser-based execution for practice and experimentation.
2. Server-based execution for official tournaments.

The Game Master has administrative control over the entire game environment, including the ability to modify the map, manipulate entities, change game rules, and trigger events during active gameplay.

## 1.2 Product Vision

Create an interactive educational competition platform that makes algorithm design, pathfinding, decision-making, and artificial intelligence more engaging through competitive gameplay.

## 1.3 Product Objectives

1. Allow students to develop independent Pac-Man and Virus algorithms.
2. Provide an interactive environment for testing algorithms.
3. Enable instructors to control gameplay dynamically.
4. Organize individual algorithm competitions.
5. Evaluate algorithm performance objectively.
6. Provide transparent statistics, execution logs, and match replays.
7. Support different algorithm strategies and difficulty levels.

## 1.4 Product Scope

The platform consists of:

- Game Engine
- Game Master Dashboard
- Map Editor
- Algorithm Execution Engine
- Algorithm Development Environment
- Student Management
- Individual Competition System
- Match Analytics
- Leaderboard and Replay System

---

# 2. User Roles

## 2.1 Game Master

The Game Master has full control over the platform.

Capabilities:

- Create and manage game sessions.
- Create and edit maps.
- Modify maps during gameplay and tournaments.
- Control Pac-Man and Virus manually.
- Modify game parameters.
- Configure algorithm execution limits.
- Manage students.
- Review algorithm submissions.
- Create competitions.
- Start and terminate matches.
- View match statistics.
- Review algorithm logs.
- Control special game events.

## 2.2 Student

Each student participates independently.

Capabilities:

- Access their personal account.
- Develop Pac-Man algorithms.
- Develop Virus algorithms.
- Upload JavaScript files.
- Use the built-in code editor.
- Validate algorithm syntax.
- Run practice matches.
- View algorithm execution logs.
- Review match history.
- Participate in tournaments.
- View individual rankings.

## 2.3 Spectator (Optional)

Capabilities:

- Watch active matches.
- View tournament standings.
- View match history.
- View leaderboards.

Spectators have read-only access.

---

# 3. Game Mechanics

## 3.1 Game Environment

The game uses a grid-based maze inspired by classic Pac-Man.

Supported map elements:

| Element | Description |
|---|---|
| Wall | Blocks movement |
| Empty Path | Allows movement |
| Food | Collectible item |
| Pac-Man Spawn | Initial Pac-Man position |
| Virus Spawn | Initial Virus position |
| Power-up | Special gameplay item |
| Special Tile | Configurable gameplay event |

## 3.2 Pac-Man Rules

- Moves automatically according to its algorithm.
- Collects food to earn points.
- Avoids Virus.
- Navigates through accessible paths.
- Can use power-ups when enabled.
- Loses lives when captured, according to the configured game rules.

## 3.3 Virus Rules

- Moves automatically according to its algorithm.
- Attempts to locate and capture Pac-Man.
- Navigates around walls.
- Can use pathfinding and heuristic algorithms.
- Receives points or other rewards according to tournament rules.

## 3.4 Game Completion Conditions

A game may end when:

- Pac-Man loses all lives.
- The configured game duration expires.
- All collectible food is collected.
- The Game Master manually terminates the match.

## 3.5 Classic Plus Mode

The initial game should preserve classic Pac-Man mechanics while supporting configurable enhancements.

Potential enhancements:

- Power pellets.
- Temporary Virus vulnerability.
- Multiple Viruses.
- Additional food types.
- Speed modifications.
- Dynamic obstacles.
- Special tiles.
- Game Master-triggered events.

These enhancements should be configurable and disabled by default unless explicitly enabled for a game session.

---

# 4. Functional Requirements

## FR-01: Game Engine

The system shall provide a browser-based game engine.

Requirements:

- Render a grid-based maze.
- Render Pac-Man and Virus.
- Handle movement.
- Detect collisions.
- Detect wall interactions.
- Manage food collection.
- Calculate scores.
- Manage lives.
- Handle game states.
- Support configurable simulation speed.
- Support pause, resume, and restart.

## FR-02: Map Editor

The Game Master shall be able to:

- Create new maps.
- Edit existing maps.
- Add and remove walls.
- Add and remove food.
- Place spawn locations.
- Add special tiles.
- Save and load maps.
- Validate map configurations.
- Duplicate existing maps.

## FR-03: Real-Time Map Modification

The Game Master shall be able to modify the environment during gameplay.

Supported operations:

- Add walls.
- Remove walls.
- Add food.
- Remove food.
- Move spawn locations.
- Modify special tiles.
- Modify map dimensions when the simulation is paused or when safe resizing is supported.

The engine must resolve invalid entity positions safely.

All modifications shall be recorded as timestamped game events.

## FR-04: Autonomous Algorithm Engine

The system shall support two independent algorithm implementations:

- Pac-Man algorithm.
- Virus algorithm.

Each algorithm receives a game-state observation and returns a movement decision.

Supported actions:

- UP
- DOWN
- LEFT
- RIGHT
- STAY

The engine shall:

- Load the correct algorithm.
- Execute it on each decision tick.
- Validate its response.
- Reject invalid actions.
- Handle runtime exceptions.
- Enforce execution limits.
- Use fallback behavior when necessary.

## FR-05: Default Random Algorithm

The platform shall provide random movement as the default algorithm.

Fallback conditions:

- No algorithm uploaded.
- Empty algorithm file.
- Invalid algorithm response.
- Runtime exception.
- Execution timeout.

Random movement shall select from valid available actions, including STAY when appropriate.

The fallback algorithm shall use a controlled random seed for reproducibility in official matches.

## FR-06: Algorithm Submission

Students shall have two submission methods.

**Method A: File Upload**

Students upload:
- pacman.js
- virus.js

**Method B: Built-in Code Editor**

Students can write and edit their algorithms directly within the platform.

Requirements:

- JavaScript syntax validation.
- Required interface validation.
- Save drafts.
- Submit algorithm versions.
- Test algorithms.
- View execution errors.
- Maintain version history.
- Associate submissions with individual students.

The system shall allow students to submit only one role or both roles independently.

## FR-07: Hybrid Algorithm Execution

The platform shall support two execution environments.

**Practice Environment**

- Execute algorithms locally in the browser.
- Allow students to test their code.
- Provide immediate feedback.
- Allow experimentation without creating official tournament results.

**Official Tournament Environment**

- Execute algorithms on the server.
- Use an authoritative simulation state.
- Validate all movement decisions.
- Record execution metrics.
- Store match results.
- Prevent students from manipulating official game state.

The game engine shall use consistent game rules in both environments.

## FR-08: Game Master Control Center

The Game Master shall have unrestricted administrative controls.

Gameplay controls:

- Start.
- Pause.
- Resume.
- Stop.
- Restart.
- Change simulation speed.
- Freeze entities.
- Unfreeze entities.
- Teleport entities.
- Move entities manually.
- Spawn additional Viruses.
- Remove entities.
- Modify scores.
- Modify lives.
- Override algorithm-controlled movement.
- Trigger game events.

All administrative interventions shall be recorded.

## FR-09: Game Configuration

The Game Master shall configure:

- Initial lives.
- Initial scores.
- Number of Viruses.
- Game duration.
- Movement speed.
- Simulation tick rate.
- Food collection points.
- Collision rules.
- Victory conditions.
- Power-up availability.
- Algorithm execution limits.
- Random seed.

## FR-10: Individual Competition

Each student shall participate independently.

Every participant may submit:

1. A Pac-Man algorithm.
2. A Virus algorithm.

A standard match between Student A and Student B consists of two rounds.

**Round 1**

- Student A controls Pac-Man.
- Student B controls Virus.

**Round 2**

- Student B controls Pac-Man.
- Student A controls Virus.

The tournament system shall evaluate both rounds to determine the overall match result.

The system shall support:

- Individual registration.
- Match scheduling.
- Automatic match execution.
- Manual match execution.
- Role reversal.
- Result calculation.
- Match history.
- Ranking calculation.

## FR-11: Tournament Management

The Game Master shall be able to create tournaments.

Supported formats:

- Round Robin.
- Single Elimination.
- Double Elimination.
- League.

Tournament configurations:

- Tournament name.
- Description.
- Participants.
- Map configuration.
- Game rules.
- Match duration.
- Scoring rules.
- Algorithm submission deadline.
- Algorithm locking deadline.
- Match execution schedule.

## FR-12: Tournament Map Intervention

The Game Master shall be allowed to modify maps during official tournaments.

Requirements:

- Apply map modifications during an active match.
- Record all modifications.
- Record the responsible Game Master.
- Record the simulation tick.
- Record the previous and updated map state.
- Make interventions visible in match replay.

For competitive fairness, the tournament shall support two intervention policies:

**Mirrored Intervention**

The same sequence of Game Master modifications is replayed in both role-reversal rounds.

**Live Challenge Intervention**

The Game Master can make independent modifications during each round. The match is identified as a live challenge and its results are distinguished from strictly mirrored competitive results.

## FR-13: Statistics and Analytics

Record:

- Total score.
- Food collected.
- Survival duration.
- Captures.
- Lives remaining.
- Invalid movements.
- Algorithm errors.
- Average execution time.
- Maximum execution time.
- Fallback movement count.
- Number of explored tiles, when reported by the algorithm.
- Match outcome.

## FR-14: Leaderboard

Display:

- Student ranking.
- Match wins.
- Match losses.
- Draws.
- Total tournament points.
- Pac-Man performance.
- Virus performance.
- Average survival time.
- Successful captures.

Provide filtering by tournament and historical season.

## FR-15: Match Replay

The system shall support match replay.

Requirements:

- Store match events.
- Store algorithm versions.
- Store map versions.
- Store random seed.
- Replay simulation events.
- Display movement history.
- Display Game Master interventions.
- Allow replay speed adjustment.
- Allow stepping through individual simulation ticks.

---

# 5. Algorithm Interface Specification

Students must follow a standardized JavaScript interface.

## 5.1 Pac-Man

    function decideMove(state) {
        // Student implementation

        return "RIGHT";
    }

## 5.2 Virus

    function decideMove(state) {
        // Student implementation

        return "LEFT";
    }

## 5.3 Supported Actions

    UP
    DOWN
    LEFT
    RIGHT
    STAY

## 5.4 Algorithm Observation

The system shall provide a read-only observation.

Example:

    {
        tick: 100,

        self: {
            x: 5,
            y: 5
        },

        pacman: {
            x: 5,
            y: 5
        },

        viruses: [
            { x: 8, y: 5 }
        ],

        map: [],

        availableMoves: [
            "UP",
            "DOWN",
            "LEFT",
            "RIGHT"
        ],

        score: 100,

        remainingLives: 3
    }

The exact schema shall be versioned and documented.

The engine shall not expose unrestricted references to its internal state.

## 5.5 Algorithm Constraints

- No direct access to game-engine internals.
- No direct modification of the game state.
- No unrestricted filesystem access.
- No unrestricted network access.
- Configurable execution time limits.
- Configurable memory limits.
- Invalid output must be rejected.
- Execution failures must not terminate the match.

Students shall be informed of the applicable execution limits and observation rules.

---

# 6. Tournament Scoring

The initial tournament scoring system should evaluate Pac-Man and Virus separately.

## 6.1 Pac-Man Performance

Suggested metrics:

- Food collection.
- Survival duration.
- Successful escape.
- Remaining lives.

## 6.2 Virus Performance

Suggested metrics:

- Successful captures.
- Time required to capture Pac-Man.
- Successful interception.
- Movement efficiency.

## 6.3 Match Result

Each role should receive an independent result.

Example:

- Round 1: Student A wins as Pac-Man.
- Round 2: Student B wins as Pac-Man.

Overall results can be calculated using accumulated role-based points.

The exact scoring formula shall be configurable by the Game Master and fixed before the tournament begins.

---

# 7. Non-Functional Requirements

## 7.1 Performance

- Maintain responsive gameplay.
- Avoid blocking the user interface during algorithm execution.
- Support configurable tick rates.
- Support multiple official match sessions.

## 7.2 Security

- Execute official algorithms in isolated server-side environments.
- Restrict network access.
- Restrict filesystem access.
- Apply CPU and memory limits.
- Apply execution timeouts.
- Validate all agent actions.
- Prevent direct modification of authoritative match state.

## 7.3 Reliability

- Recover from algorithm errors.
- Use fallback algorithms.
- Persist official match results.
- Preserve tournament history.
- Support deterministic match replay where possible.

## 7.4 Maintainability

- Separate rendering from simulation logic.
- Separate simulation logic from agent algorithms.
- Version the algorithm API.
- Version map configurations.
- Version game rules.
- Maintain structured logs.

## 7.5 Usability

- Provide intuitive map editing.
- Provide a built-in code editor.
- Provide clear error messages.
- Provide accessible algorithm documentation.
- Provide an understandable leaderboard.

---

# 8. MVP Scope

## Phase 1: Core Game Engine

- Grid-based maze.
- Pac-Man.
- Virus.
- Food.
- Wall collision.
- Movement.
- Scoring.
- Random movement.
- Game lifecycle.

## Phase 2: Algorithm Integration

- Standardized JavaScript interface.
- Pac-Man algorithm.
- Virus algorithm.
- Browser practice execution.
- Server tournament execution.
- Fallback handling.
- Execution metrics.

## Phase 3: Game Master Dashboard

- Interactive map editor.
- Live map modification.
- Manual entity controls.
- Game configuration.
- Game event log.

## Phase 4: Student Platform

- Student accounts.
- Built-in code editor.
- JavaScript file upload.
- Algorithm versioning.
- Practice mode.
- Submission management.

## Phase 5: Individual Tournament

- Individual registration.
- Round Robin.
- Role reversal.
- Match scheduling.
- Server execution.
- Leaderboard.
- Match history.

## Phase 6: Analytics and Replay

- Performance statistics.
- Match replay.
- Algorithm decision logs.
- Tournament reports.

---

# 9. Success Criteria

The MVP is successful when:

1. The game can operate without student algorithms.
2. Students can independently implement both agent algorithms.
3. Both agents execute autonomously.
4. The Game Master can modify maps during gameplay.
5. The browser practice environment works.
6. Official tournaments execute algorithms server-side.
7. Two students can compete with role reversal.
8. Match statistics are recorded.
9. Algorithm failures do not crash the game.
10. Completed matches can be reviewed.

---

# 10. Future Enhancements

- Multiple Pac-Man agents.
- Multiple Virus agents.
- Advanced power-ups.
- Fog of war.
- Hidden information.
- Genetic algorithms.
- Machine learning agents.
- Advanced pathfinding visualization.
- Algorithm-versus-algorithm challenges.
- Classroom live competitions.
- Spectator mode.
- Automated tournament scheduling.

---

# 11. Product Decisions

The following decisions are established for version 1.1:

| Decision | Value |
|---|---|
| Execution architecture | Hybrid |
| Practice execution | Browser |
| Official execution | Server |
| Submission methods | Upload + Code Editor |
| Tournament map editing | Enabled |
| Intervention tracking | Required |
| Game style | Classic Plus |
| Competition model | Individual |
| Programming language | JavaScript |
| Default algorithm | Random movement |
| Competition roles | Pac-Man + Virus |
| Standard match | Two rounds with role reversal |

**End of PRD v1.1**