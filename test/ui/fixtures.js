// SessionView and LogEvent fixtures for the ui/model tests (api-contract §E.5, §F). Built by hand to the contract
// shape and deep-frozen, so a model function that mutates its input fails loudly. A few tests also drive a real
// session (test/support/fake-time.js) to prove the model reads real views the same way.
import { FALLBACK_REASONS } from '../../engine/contract/constants.js';
import { countFood, defaultConfig, validateMap } from '../../engine/index.js';
import { DEFAULT_MAP, deepFreeze, TEST_SEED } from '../support/configs.js';
import { decideMessages } from '../support/fake-executor.js';
import { createTestSession } from '../support/fake-time.js';

export function emptyMetrics(overrides = {}) {
  const zero = {};
  for (const reason of FALLBACK_REASONS) zero[reason] = 0;
  const { fallbacksByReason = {}, ...rest } = overrides;
  return {
    decisions: 0,
    decisionMsTotal: 0,
    decisionMsMax: 0,
    fallbacksTotal: 0,
    invalidMoves: 0,
    timeouts: 0,
    terminations: 0,
    manualMoves: 0,
    captures: 0,
    ...rest,
    fallbacksByReason: { ...zero, ...fallbacksByReason },
  };
}

export function agentView(overrides = {}) {
  const { selection = {}, metrics = {}, ...rest } = overrides;
  return {
    status: 'random',
    reason: 'none',
    message: null,
    virusIndex: null,
    loadMs: null,
    diagnostics: [],
    ...rest,
    selection: { kind: 'random', name: 'Random (default)', size: null, exampleId: null, sha256: null, ...selection },
    metrics: emptyMetrics(metrics),
  };
}

export const FILE_SELECTION = Object.freeze({ kind: 'file', name: 'runner.js', size: 2150, exampleId: null, sha256: 'a'.repeat(64) });

/**
 * A GameView. One Virus by default: `overrides.virus` changes Virus 1, and `overrides.viruses` (an array of
 * overrides) builds a team on the shared Virus spawn.
 */
export function gameView(overrides = {}, map = DEFAULT_MAP) {
  const food = countFood(map);
  const virusBase = (index) => ({
    x: map.spawns.virus.x, y: map.spawns.virus.y, spawn: { ...map.spawns.virus }, frozen: false, manual: false,
    manualDirection: null, index, vulnerable: false, releaseInTicks: 0, movesThisTick: true,
  });
  const team = overrides.viruses ?? [overrides.virus ?? {}];
  const base = {
    tick: 0,
    maxTicks: 3000,
    score: 0,
    lives: 3,
    foodRemaining: food,
    foodTotal: food,
    power: { enabled: false, vulnerableTicksRemaining: 0, duration: 40 },
    width: map.width,
    height: map.height,
    rows: map.rows,
    runner: { x: map.spawns.runner.x, y: map.spawns.runner.y, spawn: { ...map.spawns.runner }, frozen: false, manual: false, manualDirection: null },
    virusSpeedPercent: 75,
    lastActions: { runner: null, viruses: team.map(() => null) },
  };
  const rest = { ...overrides };
  delete rest.virus;
  delete rest.viruses;
  return {
    ...base,
    ...rest,
    power: { ...base.power, ...(overrides.power ?? {}) },
    runner: { ...base.runner, ...(overrides.runner ?? {}) },
    viruses: team.map((v, index) => ({ ...virusBase(index), ...v })),
  };
}

/**
 * A SessionView in a lifecycle state. `overrides.game` may be an object of GameView overrides (or null);
 * `overrides.agents` may override either agent.
 */
export function makeView(lifecycle = 'ready', overrides = {}) {
  const map = overrides.map ?? DEFAULT_MAP;
  const settings = { ...defaultConfig(), seed: TEST_SEED, ...(overrides.settings ?? {}) };
  const workingMap = {
    map,
    name: map.name ?? null,
    origin: 'bundled',
    bundledId: 'default',
    dirty: false,
    ...(overrides.workingMap ?? {}),
  };
  let game = null;
  if (lifecycle !== 'ready') game = overrides.game === null ? null : gameView(overrides.game ?? {}, map);
  const view = {
    lifecycle,
    pausePending: false,
    stepInProgress: false,
    starting: false,
    endReason: lifecycle === 'ended' ? 'stopped_by_gm' : null,
    gameGen: lifecycle === 'ready' ? 0 : 1,
    speed: 1,
    settings,
    validation: overrides.validation ?? validateMap(map),
    pending: [],
    undoAvailable: false,
    tickRate: { targetPerSecond: 8, actualPerSecond: null },
    ...overrides,
    workingMap,
    game,
    agents: {
      runner: agentView(overrides.agents?.runner ?? {}),
      virus: agentView(overrides.agents?.virus ?? {}),
    },
  };
  delete view.map;
  return deepFreeze(view);
}

let nextSeq = 1;

/** A LogEvent (§F). */
export function logEvent(category, type, payload = {}, extras = {}) {
  const seq = extras.seq ?? nextSeq++;
  return deepFreeze({
    seq,
    tick: extras.tick === undefined ? 0 : extras.tick,
    at: extras.at ?? '2026-11-22T10:00:00.000Z',
    category,
    type,
    actor: category === 'gm' ? 'gm' : null,
    gameGen: extras.gameGen === undefined ? 1 : extras.gameGen,
    payload,
  });
}

/** A pending intervention (§E.5). */
export function pendingEntry(seq, kind, { role = null, cells = null, on = null } = {}) {
  return { seq, kind, role, cells, on };
}

/** A real session (fake time, scripted executor) whose Runner takes 40 ms per decision, already started. */
export function slowGame(options = {}) {
  const t = createTestSession({ config: { maxTicks: null, initialLives: 9 }, ...options });
  t.session.selectAgent('runner', { kind: 'file', name: 'slow.js', size: 9, text: 'fake:reply-after:40', sha256: 'b'.repeat(64) });
  t.time.runAll();
  t.session.start();
  const ctx = () => t.factory.contextsFor('runner').find((c) => c.mode === 'game');
  return {
    ...t,
    /** Runs until the n-th decision request is out, then 5 ms more: a tick is in progress. */
    midTick(n = 3) {
      t.time.runUntil(() => ctx() !== undefined && decideMessages(ctx()).length >= n);
      t.time.advance(5);
    },
  };
}
