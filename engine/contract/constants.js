// SHARED contract. This file and engine/contract/types.js hold the current shapes and constants; the student-facing
// rules are in docs/algorithm-api.md. The original Phase 2 spec, which comments cite as "api-contract §…", is
// docs/features/algorithm-battle-arena/02-planning/api-contract.md: the note at its top lists what has changed since.
const f = Object.freeze;
export const API_VERSION = '2.0.0';
export const RULES_VERSION = '2.0.0';
export const MAP_FORMAT_VERSION = 1;
export const RECORD_FORMAT_VERSION = '0.2.0';
export const PROTOCOL_VERSION = 1;
export const PRNG_ID = 'mulberry32-ctr/fmix32@1';

export const ROLES = f(['runner', 'virus']);
/** The most Viruses a game can have; they all share the map's one Virus spawn (settings `virusCount`). */
export const MAX_VIRUSES = 4;
export const ACTIONS = f(['UP', 'DOWN', 'LEFT', 'RIGHT', 'STAY']);
export const MOVE_ACTIONS = f(['UP', 'DOWN', 'LEFT', 'RIGHT']);
export const ACTION_DELTAS = f({ UP: f([0, -1]), DOWN: f([0, 1]), LEFT: f([-1, 0]), RIGHT: f([1, 0]), STAY: f([0, 0]) });
export const TILES = f(['WALL', 'PATH', 'FOOD', 'POWER']);
export const TILE_TO_CHAR = f({ WALL: '#', PATH: '_', FOOD: '.', POWER: 'o' });
export const CHAR_TO_TILE = f({ '#': 'WALL', '_': 'PATH', '.': 'FOOD', 'o': 'POWER' });
export const ACTION_SOURCES = f(['algorithm', 'fallback', 'manual', 'frozen', 'resting']);
export const FALLBACK_REASONS = f(['none', 'missing_function', 'load_error', 'init_error', 'invalid_return',
  'exception', 'crashed', 'timeout', 'disabled', 'sandbox_unavailable']);
export const ONSET_ONLY_REASONS = f(['missing_function', 'load_error', 'init_error', 'disabled', 'sandbox_unavailable']);
export const END_REASONS = f(['runner_out_of_lives', 'all_food_collected', 'time_limit', 'stopped_by_gm']);
export const LIFECYCLE_STATES = f(['ready', 'running', 'paused', 'ended']);
export const AGENT_STATUSES = f(['random', 'loading', 'ok', 'fallback', 'error', 'disabled', 'frozen', 'manual', 'sandbox_unavailable']);
// Virus 1 (index 0) keeps the v1 stream ids; Viruses 2 to 4 have their own, so every Virus is independent.
export const STREAMS = f({ 'runner.fallback': 1, 'virus.fallback': 2, 'runner.student': 3, 'virus.student': 4,
  'virus2.fallback': 5, 'virus2.student': 6, 'virus3.fallback': 7, 'virus3.student': 8,
  'virus4.fallback': 9, 'virus4.student': 10 });
export const MAP_ISSUE_CODES = f({
  errors: f(['size_out_of_bounds', 'runner_spawn_missing', 'virus_spawn_missing', 'spawn_on_wall', 'spawns_same_cell', 'no_food', 'no_reachable_food']),
  warnings: f(['unreachable_food', 'runner_unreachable_from_virus']),
});
export const MAP_PARSE_ERROR_CODES = f(['too_large', 'invalid_json', 'not_an_object', 'unsupported_format_version',
  'invalid_dimensions', 'invalid_rows', 'unknown_tile', 'invalid_spawn']);
export const REJECT_REASONS = f(['out_of_bounds', 'spawn_cell', 'no_free_cell', 'all_cells_rejected', 'wall', 'other_spawn',
  'occupied', 'nothing_to_undo', 'not_manual']);
export const LOG_CATEGORIES = f(['gm', 'game', 'runner', 'virus', 'system']);
export const LOG_EVENT_TYPES = f({
  gm: f(['start', 'pause', 'resume', 'step', 'stop', 'restart', 'speed', 'settings', 'algorithm_selected', 'map_new',
    'map_load', 'map_import', 'map_saved', 'map_exported', 'map_duplicated', 'map_deleted', 'edit', 'undo', 'spawn_move',
    'teleport', 'freeze', 'manual', 'manual_direction']),
  game: f(['capture', 'life_lost', 'virus_captured', 'displaced', 'teleported', 'food_collected', 'pellet_collected',
    'power_start', 'power_end', 'game_end']),
  agent: f(['loaded', 'fallback', 'invalid_move', 'terminated', 'recovered', 'protocol_error', 'console', 'console_dropped']),
  system: f(['host_stall', 'intervention_dropped', 'render_error', 'listener_error', 'sandbox_diagnostic']),
});

export const SPEEDS = f([0.25, 0.5, 1, 2, 4]);
export const BASE_TICKS_PER_SECOND = 8;
export const REPLY_ALLOWANCE_MS = 25;
export const HARD_LIMIT_MIN_MS = 1000;
export const HARD_LIMIT_TIMEOUT_MULTIPLIER = 10;
export const MAX_CONSECUTIVE_TERMINATIONS = 3;
export const MAX_CONSECUTIVE_CRASH_RECOVERIES = 3;
export const INIT_TIMEOUT_MS = 2000;
export const HOST_STALL_THRESHOLD_MS = 20;
export const MAX_STUDENT_FILE_BYTES = 262144;
export const MAX_MAP_FILE_BYTES = 1048576;
export const MAP_MIN_SIZE = 5;
export const MAP_MAX_SIZE = 31;
export const MAP_NAME_MAX_LENGTH = 40;
export const EVENT_STORE_LIMIT = 100000;
export const ANNOUNCE_MIN_INTERVAL_MS = 1000;
export const CONSOLE_LINES_PER_TICK = 5;
export const CONSOLE_CHARS_PER_LINE = 200;
export const ERROR_MESSAGE_MAX_LENGTH = 500;
/** Once the game stops running (Paused, a Step, Ended), a move still being drawn finishes within this time. */
export const MOTION_SETTLE_MS = 100;
export const PAUSE_ACK_MAX_MS = 100;
export const PANEL_LATENCY_MAX_MS = 250;
export const METRIC_REFRESH_HZ = 4;
export const TICK_RATE_WINDOW_MS = 5000;
export const DEFAULT_MAP_ID = 'default';
export const SETTINGS_BOUNDS = f({
  initialLives:        f({ min: 1, max: 9, default: 3 }),
  maxTicks:            f({ min: 100, max: 100000, default: 3000, nullable: true }),
  virusCount:          f({ min: 1, max: 4, default: 4 }),
  virusSpeedPercent:   f({ min: 25, max: 100, default: 75 }),
  virusReleaseTicks:   f({ min: 0, max: 400, default: 8 }),
  foodPoints:          f({ min: 0, max: 1000, default: 10 }),
  powerPelletsEnabled: f({ boolean: true, default: true }),
  pelletPoints:        f({ min: 0, max: 1000, default: 50 }),
  vulnerableTicks:     f({ min: 1, max: 500, default: 40 }),
  virusCapturePoints:  f({ min: 0, max: 5000, default: 200 }),
  decisionTimeoutMs:   f({ min: 10, max: 1000, default: 50 }),
  seed:                f({ min: 0, max: 4294967295, default: null }),
});
