// SHARED contract. This file and engine/contract/constants.js hold the current shapes and constants; the student-facing
// rules are in docs/algorithm-api.md. The original Phase 2 spec, which comments cite as "api-contract §…", is
// docs/features/algorithm-battle-arena/02-planning/api-contract.md: the note at its top lists what has changed since.
// JSDoc type definitions only. Consumers reference them as
//   /** @typedef {import('../engine/contract/types.js').GameState} GameState */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** @typedef {'runner' | 'virus'} Role */
/** @typedef {'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'STAY'} Action */
/** @typedef {'WALL' | 'PATH' | 'FOOD' | 'POWER'} TileName */
/** @typedef {{ x: number, y: number }} Point */

/**
 * @template T
 * @typedef {({ ok: true } & T) | { ok: false, error: { code: string, message: string, details?: object } }} Result
 */

// ---------------------------------------------------------------------------
// Maps (§C)
// ---------------------------------------------------------------------------

/**
 * @typedef {object} MapData
 * @property {string | null} name
 * @property {number} width
 * @property {number} height
 * @property {string[]} rows  Tile characters, one string per row (see TILE_TO_CHAR).
 * @property {{ runner: Point | null, virus: Point | null }} spawns
 */

/**
 * @typedef {object} MapFileV1
 * @property {1} formatVersion
 * @property {string} name
 * @property {number} width
 * @property {number} height
 * @property {string[]} rows
 * @property {{ runner: Point | null, virus: Point | null }} spawns
 */

/**
 * @typedef {object} MapIssue
 * @property {string} code
 * @property {'error' | 'warning'} severity
 * @property {Role | null} role
 * @property {number | null} count
 * @property {Array<[number, number]> | null} cells
 */

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/**
 * @typedef {object} GameConfig
 * @property {number} initialLives
 * @property {number | null} maxTicks
 * @property {number} virusCount          1 to MAX_VIRUSES
 * @property {number} virusSpeedPercent   the share of ticks on which a Virus moves (the Runner: 100)
 * @property {number} virusReleaseTicks   ticks between one Virus leaving the spawn and the next
 * @property {number} foodPoints
 * @property {boolean} powerPelletsEnabled
 * @property {number} pelletPoints
 * @property {number} vulnerableTicks
 * @property {number} virusCapturePoints
 * @property {number} decisionTimeoutMs
 */

/** @typedef {GameConfig & { seed: number }} Settings */

/**
 * @typedef {object} SettingsFieldError
 * @property {keyof Settings} field
 * @property {'out_of_range' | 'not_integer' | 'invalid_value'} code
 * @property {number | null} min
 * @property {number | null} max
 */

// ---------------------------------------------------------------------------
// Engine state and events (§D)
// ---------------------------------------------------------------------------

/**
 * @typedef {object} AgentState
 * @property {number} x
 * @property {number} y
 * @property {number} spawnX
 * @property {number} spawnY
 * @property {boolean} frozen
 * @property {boolean} manual
 */

/**
 * @typedef {AgentState & { vulnerable: boolean, releaseTick: number }} VirusState
 *   `vulnerable`: since the last Power Pellet, and not captured since; `releaseTick`: the first tick it may move
 */

/**
 * @typedef {object} GameState
 * @property {number} tick
 * @property {{ width: number, height: number, rows: string[] }} map
 * @property {AgentState} runner
 * @property {VirusState[]} viruses   one per Virus, in index order
 * @property {number} score
 * @property {number} lives
 * @property {number} powerTicks
 * @property {{ runnerInvalidMoves: number, virusInvalidMoves: number, runnerCaught: number, virusCaught: number,
 *              foodCollected: number, pelletsCollected: number }} counters
 */

/** @typedef {'algorithm' | 'fallback' | 'manual' | 'frozen' | 'resting'} ActionSource */
/** @typedef {'none' | 'missing_function' | 'load_error' | 'init_error' | 'invalid_return' | 'exception' | 'crashed' | 'timeout' | 'disabled' | 'sandbox_unavailable'} FallbackReason */
/** @typedef {{ action: Action, source: ActionSource, reason: FallbackReason | null }} ResolvedAction */
/** @typedef {{ action: Action, source: ActionSource }} LastAction */
/** @typedef {'runner_out_of_lives' | 'all_food_collected' | 'time_limit' | 'stopped_by_gm'} EndReason */

/** @typedef {{ type: 'setCells', cells: Array<[number, number, TileName]> }} SetCellsPrimitive */
/** @typedef {{ type: 'setSpawn', role: Role, x: number, y: number }} SetSpawnPrimitive */
/** @typedef {{ type: 'teleport', role: Role, index?: number, x: number, y: number }} TeleportPrimitive */
/** @typedef {{ type: 'freeze', role: Role, index?: number, on: boolean }} FreezePrimitive */
/** @typedef {{ type: 'manual', role: Role, index?: number, on: boolean }} ManualPrimitive */
/** @typedef {SetCellsPrimitive | SetSpawnPrimitive | TeleportPrimitive | FreezePrimitive | ManualPrimitive} EnginePrimitive */

/**
 * @typedef {(EnginePrimitive | { type: 'manualDirection', role: Role, index?: number, action: Action } | { type: 'stop' }) & {
 *   seq: number, boundary: number, origin?: 'stroke' | 'fill' | 'undo', outcome: 'applied' | 'rejected',
 *   reason: string | null, rejectedCells?: Array<[number, number, string]> }} RecordedIntervention
 */

/**
 * @typedef {object} InterventionOutcome
 * @property {'applied' | 'rejected'} status
 * @property {string | null} reason
 * @property {Array<[number, number, TileName, TileName]>} appliedCells  [x, y, before, after]
 * @property {Array<[number, number, string]>} rejectedCells             [x, y, reason]
 */

/**
 * @typedef {object} EngineEvent
 * @property {number} tick
 * @property {'boundary' | 'tick'} phase
 * @property {number} indexInTick
 * @property {string} type
 * @property {Role | null} role
 * @property {object} data
 */

// ---------------------------------------------------------------------------
// Student observation v2 (§A.3) — keys in this order
// ---------------------------------------------------------------------------

/**
 * @typedef {object} ObservationV2
 * @property {string} apiVersion
 * @property {Role} role
 * @property {number} tick
 * @property {number | null} maxTicks
 * @property {number} width
 * @property {number} height
 * @property {TileName[][]} map                 map[y][x]; terrain only
 * @property {Point} self
 * @property {number | null} selfIndex          the deciding Virus's index in `viruses`; null for the Runner
 * @property {Point} runner
 * @property {Array<Point & { vulnerable: boolean, releaseInTicks: number, movesThisTick: boolean }>} viruses
 * @property {{ runner: Point, viruses: Point[] }} spawns   one Virus spawn entry per Virus (they share the cell)
 * @property {Array<'UP' | 'DOWN' | 'LEFT' | 'RIGHT'>} availableMoves  always in UP, DOWN, LEFT, RIGHT order
 * @property {number} score
 * @property {number} remainingLives
 * @property {number} foodRemaining
 * @property {{ enabled: boolean, vulnerableTicksRemaining: number }} power
 * @property {{ runnerPercent: number, virusPercent: number, virusReleaseTicks: number }} speed
 * @property {{ decisionTimeoutMs: number, initTimeoutMs: number }} limits
 * @property {LastAction | null} lastAction
 * @property {'start' | 'recovered'} [reason]   only in the object passed to init
 */

// ---------------------------------------------------------------------------
// Match record 0.2.0 (§G, experimental)
// ---------------------------------------------------------------------------

/**
 * @typedef {object} RecordAgent
 * @property {'random' | 'example' | 'file'} source
 * @property {string} name
 * @property {string | null} sha256
 */

/**
 * @typedef {object} MatchRecord
 * @property {string} recordFormatVersion
 * @property {true} experimental
 * @property {{ api: string, rules: string, mapFormat: number, prng: string }} versions
 * @property {number} seed
 * @property {GameConfig} config
 * @property {MapFileV1} initialMap
 * @property {{ runner: RecordAgent, virus: RecordAgent }} agents
 * @property {Array<Array<Action | ActionSource | FallbackReason | null>>} ticks   per tick, a flat list of
 *   [action, source, reason] triples: the Runner's, then one per Virus in index order
 * @property {RecordedIntervention[]} interventions
 * @property {{ boundary: number, reason: EndReason } | null} end
 */

// ---------------------------------------------------------------------------
// Runtime ports (§E.1)
// ---------------------------------------------------------------------------

/** @typedef {unknown} TimerHandle */

/**
 * @typedef {object} Clock
 * @property {() => number} now           monotonic ms, may be fractional
 * @property {() => string} wallTimeIso   ISO 8601 UTC
 */

/**
 * @typedef {object} Scheduler
 * @property {(fn: () => void, ms: number) => TimerHandle} setTimeout
 * @property {(h: TimerHandle) => void} clearTimeout
 * @property {(fn: () => void) => TimerHandle} defer   runs after already-queued tasks
 */

/**
 * @typedef {object} AgentExecutor
 * @property {(message: HostMessage) => void} post
 * @property {() => void} terminate
 */

/**
 * @typedef {object} ExecutorSpec
 * @property {Role} role
 * @property {{ text: string }} program
 * @property {(data: unknown) => void} onMessage
 * @property {(err: { message: string, line: number | null }) => void} onError
 */

/**
 * @typedef {object} ExecutorFactory
 * @property {(spec: ExecutorSpec) => AgentExecutor | null} create
 */

// ---------------------------------------------------------------------------
// Sandbox protocol (§H.2). Every message carries v: 1, gameGen and ctxGen.
// ---------------------------------------------------------------------------

/**
 * @typedef {{ v: 1, gameGen: number, ctxGen: number }} ProtocolEnvelope
 */

/**
 * @typedef {ProtocolEnvelope & ({
 *   type: 'boot', mode: 'check' | 'game', studentKey: number, rngCheck: number,
 *   consoleLimits: { lines: number, chars: number },
 *   init: null | { observation: ObservationV2 & { reason: 'start' | 'recovered' } }
 * } | {
 *   type: 'decide', reqId: number, observation: ObservationV2
 * })} HostMessage
 */

/**
 * @typedef {ProtocolEnvelope & ({
 *   type: 'evaluated', hasDecideMove: boolean, hasInit: boolean, evalMs: number
 * } | {
 *   type: 'booted', ok: true, hasInit: boolean, evalMs: number, initMs: number | null, lockdownGaps: string[], rngMismatch: boolean
 * } | {
 *   type: 'booted', ok: false, reason: 'load_error' | 'missing_function' | 'init_error', message: string, line: number | null
 * } | {
 *   type: 'decision', reqId: number, ok: true, action: Action, elapsedMs: number
 * } | {
 *   type: 'decision', reqId: number, ok: false, reason: 'invalid_return' | 'exception', message: string, elapsedMs: number
 * } | {
 *   type: 'console', reqId: number | null, level: 'log' | 'info' | 'warn' | 'error' | 'debug', text: string, truncated: boolean
 * } | {
 *   type: 'console_dropped', reqId: number | null, count: number
 * })} SandboxMessage
 */

// ---------------------------------------------------------------------------
// Session (§E.2–§E.5)
// ---------------------------------------------------------------------------

/**
 * @typedef {object} SessionOptions
 * @property {Clock} clock
 * @property {Scheduler} scheduler
 * @property {ExecutorFactory} executorFactory
 * @property {MapData} initialMap
 * @property {{ name: string, origin: 'bundled', bundledId: string }} initialMapMeta
 * @property {number} seed   uint32, generated by ui/dom at page load (AC-16)
 * @property {Partial<GameConfig>} [config]
 */

/**
 * @typedef {{ kind: 'stroke', tile: TileName, cells: Array<[number, number]> }
 *   | { kind: 'fill', tile: TileName, x: number, y: number }
 *   | { kind: 'spawn', role: Role, x: number, y: number }} MapEdit
 */

/**
 * @typedef {{ kind: 'random' }
 *   | { kind: 'example', id: string, name: string, text: string, sha256: string }
 *   | { kind: 'file', name: string, size: number, text: string, sha256: string }} AgentSelection
 */

/**
 * @typedef {object} AgentMetrics
 * @property {number} decisions
 * @property {number} decisionMsTotal
 * @property {number} decisionMsMax
 * @property {number} fallbacksTotal
 * @property {Record<string, number>} fallbacksByReason
 * @property {number} invalidMoves
 * @property {number} timeouts
 * @property {number} terminations
 * @property {number} manualMoves
 * @property {number} captures   Virus: Runner captures; Runner: Virus captures
 */

/**
 * @typedef {object} AgentView   a role's view; for the Virus, a summary of every Virus of the game
 * @property {{ kind: 'random' | 'example' | 'file', name: string, size: number | null, exampleId: string | null, sha256: string | null }} selection
 * @property {'random' | 'loading' | 'ok' | 'fallback' | 'error' | 'disabled' | 'frozen' | 'manual' | 'sandbox_unavailable'} status
 * @property {FallbackReason | null} reason
 * @property {string | null} message   at most 500 characters
 * @property {number | null} virusIndex   the Virus that the reason and message are about; with no message, the one under
 *   manual control; null for the Runner
 * @property {number | null} loadMs
 * @property {AgentMetrics} metrics   reset on Start and Restart
 * @property {string[]} diagnostics
 */

/**
 * @typedef {object} GameViewAgent
 * @property {number} x
 * @property {number} y
 * @property {Point} spawn
 * @property {boolean} frozen
 * @property {boolean} manual
 * @property {Action | null} manualDirection
 */

/**
 * @typedef {object} GameView
 * @property {number} tick
 * @property {number | null} maxTicks
 * @property {number} score
 * @property {number} lives
 * @property {number} foodRemaining
 * @property {number} foodTotal
 * @property {{ enabled: boolean, vulnerableTicksRemaining: number, duration: number }} power
 * @property {number} width
 * @property {number} height
 * @property {string[]} rows   live map, tile characters
 * @property {GameViewAgent} runner
 * @property {Array<GameViewAgent & { index: number, vulnerable: boolean, releaseInTicks: number, movesThisTick: boolean }>} viruses
 * @property {number} virusSpeedPercent
 * @property {{ runner: ResolvedAction | null, viruses: Array<ResolvedAction | null> }} lastActions
 */

/**
 * @typedef {object} PendingIntervention
 * @property {number} seq
 * @property {'stroke' | 'fill' | 'undo' | 'spawn' | 'teleport' | 'freeze' | 'manual' | 'manualDirection'} kind
 * @property {Role | null} role
 * @property {number | null} index   the Virus, for a Virus teleport, freeze, manual or manualDirection
 * @property {Array<[number, number]> | null} cells
 * @property {boolean | null} on
 */

/**
 * @typedef {object} SessionView
 * @property {'ready' | 'running' | 'paused' | 'ended'} lifecycle
 * @property {boolean} pausePending
 * @property {boolean} stepInProgress
 * @property {boolean} starting
 * @property {EndReason | null} endReason
 * @property {number} gameGen
 * @property {0.25 | 0.5 | 1 | 2 | 4} speed
 * @property {Settings} settings
 * @property {{ map: MapData, name: string | null, origin: 'bundled' | 'library' | 'import' | 'new' | null,
 *              bundledId: string | null, dirty: boolean }} workingMap
 * @property {{ errors: MapIssue[], warnings: MapIssue[] }} validation
 * @property {GameView | null} game
 * @property {{ runner: AgentView, virus: AgentView }} agents
 * @property {PendingIntervention[]} pending
 * @property {boolean} undoAvailable
 * @property {{ targetPerSecond: number, actualPerSecond: number | null }} tickRate
 */

/**
 * @typedef {object} LogEvent
 * @property {number} seq        session-wide, from 1
 * @property {number | null} tick
 * @property {string} at         clock.wallTimeIso()
 * @property {'gm' | 'game' | 'runner' | 'virus' | 'system'} category
 * @property {string} type       one of LOG_EVENT_TYPES
 * @property {'gm' | null} actor
 * @property {number | null} gameGen
 * @property {object} payload
 */

/**
 * @typedef {object} SessionListener
 * @property {() => void} [onChange]
 * @property {(events: LogEvent[]) => void} [onEvents]
 */

/**
 * The Session command surface (§E.3). Every command returns a Result.
 * @typedef {object} Session
 * @property {() => SessionView} getView
 * @property {(listener: SessionListener) => () => void} subscribe
 * @property {() => Result<{}>} start
 * @property {() => Result<{}>} pause
 * @property {() => Result<{}>} resume
 * @property {() => Result<{}>} step
 * @property {() => Result<{}>} stop
 * @property {() => Result<{}>} restart
 * @property {(multiplier: number) => Result<{}>} setSpeed
 * @property {(patch: Partial<Settings>) => Result<{}>} updateSettings
 * @property {(role: Role, selection: AgentSelection) => Result<{}>} selectAgent
 * @property {(width: number, height: number) => Result<{}>} newMap
 * @property {(map: MapData, meta: { name: string, origin: 'bundled' | 'library', bundledId?: string }) => Result<{}>} loadMap
 * @property {(text: string, fileName: string) => Result<{}>} importMap
 * @property {(edit: MapEdit) => Result<{ seq: number | null, mode: 'session' | 'immediate' | 'queued' }>} edit   seq is null in Ready (no record)
 * @property {() => Result<{ seq: number | null, mode: 'session' | 'immediate' | 'queued' }>} undo   seq is null in Ready (no record)
 * @property {(role: Role, x: number, y: number, index?: number) => Result<{ seq: number, mode: 'immediate' | 'queued' }>} teleport
 * @property {(role: Role, on: boolean, index?: number) => Result<{ seq: number, mode: 'immediate' | 'queued' }>} setFrozen
 * @property {(role: Role, on: boolean, index?: number) => Result<{ seq: number, mode: 'immediate' | 'queued' }>} setManual
 * @property {(role: Role, action: Action, index?: number) => Result<{ seq: number, mode: 'immediate' | 'queued' }>} setManualDirection
 *   `index` picks the Virus (0 when omitted; the Runner has only 0)
 * @property {() => MapData} getAuthoredMap
 * @property {(name: string) => Result<{}>} markSaved
 * @property {(type: string, payload: object) => Result<{}>} logUiEvent
 * @property {() => MatchRecord | null} getRecord
 * @property {() => void} dispose
 */

export {};
