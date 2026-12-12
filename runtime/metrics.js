// Execution metrics (AC-31) and the actual tick rate (AC-72).
//
// Only `algorithm`-sourced actions count toward the student's metrics (decisions, decision time, invalid moves).
// Manual moves are counted separately. Frozen and resting ticks are counted nowhere (PRD Reference E). The Virus
// metrics add up every Virus of the game: they all run the one Virus program.
import { FALLBACK_REASONS, TICK_RATE_WINDOW_MS } from '../engine/contract/constants.js';

/** @returns {import('../engine/contract/types.js').AgentMetrics} a fresh, frozen, all-zero metrics object */
export function emptyMetrics() {
  return freezeMetrics({
    decisions: 0,
    decisionMsTotal: 0,
    decisionMsMax: 0,
    fallbacksTotal: 0,
    fallbacksByReason: zeroByReason(),
    invalidMoves: 0,
    timeouts: 0,
    terminations: 0,
    manualMoves: 0,
    captures: 0,
  });
}

function zeroByReason() {
  const out = {};
  for (const reason of FALLBACK_REASONS) out[reason] = 0;
  return out;
}

function freezeMetrics(m) {
  Object.freeze(m.fallbacksByReason);
  return Object.freeze(m);
}

/**
 * Per-agent aggregation for one game. `snapshot()` returns the same frozen object until something changes, so the
 * session view keeps its identity between changes.
 */
export function createAgentMetrics() {
  let m = mutable(emptyMetrics());
  let snap = null;

  function mutable(source) {
    return { ...source, fallbacksByReason: { ...source.fallbacksByReason } };
  }
  function touch() {
    snap = null;
  }

  return {
    /**
     * One resolved action for this agent's tick.
     * @param {import('../engine/contract/types.js').ResolvedAction} resolved
     * @param {number | null} elapsedMs the sandbox-measured decision time for algorithm-sourced actions
     */
    recordAction(resolved, elapsedMs) {
      if (resolved.source === 'algorithm') {
        m.decisions += 1;
        const ms = typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
        m.decisionMsTotal += ms;
        if (ms > m.decisionMsMax) m.decisionMsMax = ms;
      } else if (resolved.source === 'fallback') {
        m.fallbacksTotal += 1;
        const reason = resolved.reason === null ? 'none' : resolved.reason;
        m.fallbacksByReason[reason] = (m.fallbacksByReason[reason] ?? 0) + 1;
        if (reason === 'timeout') m.timeouts += 1;
      } else if (resolved.source === 'manual') {
        m.manualMoves += 1;
      }
      // frozen, resting: counted nowhere
      touch();
    },
    /** @param {import('../engine/contract/types.js').ActionSource} source the blocked move's source */
    recordInvalidMove(source) {
      if (source !== 'algorithm') return;
      m.invalidMoves += 1;
      touch();
    },
    recordTermination() {
      m.terminations += 1;
      touch();
    },
    recordCapture() {
      m.captures += 1;
      touch();
    },
    reset() {
      m = mutable(emptyMetrics());
      touch();
    },
    /** @returns {import('../engine/contract/types.js').AgentMetrics} */
    snapshot() {
      if (snap === null) snap = freezeMetrics(mutable(m));
      return snap;
    },
  };
}

/**
 * Average decision time in ms, or null before the first algorithm decision.
 * @param {import('../engine/contract/types.js').AgentMetrics} metrics
 */
export function averageDecisionMs(metrics) {
  return metrics.decisions === 0 ? null : metrics.decisionMsTotal / metrics.decisions;
}

/**
 * The actual tick rate over the last `windowMs` of Running (AC-72): tick starts inside the window, measured as
 * (n − 1) intervals over the time from the first to the last. `reset()` is called on Start, Restart and Pause, so
 * paused time is never counted. Null until two ticks are in the window.
 * @param {{ windowMs?: number }} [options]
 */
export function createTickRate({ windowMs = TICK_RATE_WINDOW_MS } = {}) {
  let samples = [];
  let rate = null;

  return {
    /** @param {number} now clock time of a tick start */
    recordTick(now) {
      samples.push(now);
      let drop = 0;
      while (drop < samples.length && samples[drop] < now - windowMs) drop += 1;
      if (drop > 0) samples = samples.slice(drop);
      const span = samples.length >= 2 ? samples[samples.length - 1] - samples[0] : 0;
      rate = span > 0 ? ((samples.length - 1) * 1000) / span : null;
    },
    reset() {
      samples = [];
      rate = null;
    },
    /** @returns {number | null} ticks per second */
    actualPerSecond() {
      return rate;
    },
  };
}
