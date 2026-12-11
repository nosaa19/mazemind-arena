// The Players panel (AC-30, AC-31, AC-72; Reference E): one comparison table with a Runner and a Virus column.
//
// Status labels come from AGENT_STATUSES; times are shown to 1 decimal place; fallbacks are broken down by reason;
// manual moves are kept apart from every algorithm metric. A Random agent's `none` ticks are its moves, so they are
// labelled "random moves", never "fallbacks" (decision R-5). Metric text refreshes about METRIC_REFRESH_HZ times a
// second (createMetricThrottle); names and statuses are always current.
import { AGENT_STATUSES, FALLBACK_REASONS, METRIC_REFRESH_HZ } from '../../engine/contract/constants.js';
import { agentLabel, formatBytes, formatInteger, formatMs, otherRole, roleLabel } from './format.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/** The visible status for every AGENT_STATUSES value (AC-31, Reference E). */
export const STATUS_LABELS = Object.freeze({
  random: 'Random (default)',
  loading: 'Loading',
  ok: 'OK',
  fallback: 'Fallback',
  error: 'Error',
  disabled: 'Disabled — timeouts',
  frozen: 'Frozen',
  manual: 'Manual',
  sandbox_unavailable: 'Sandbox unavailable',
});

/** A tone for the status dot. It is never the only signal: the label is always shown (AC-71). */
export const STATUS_TONES = Object.freeze({
  random: 'neutral',
  loading: 'busy',
  ok: 'good',
  fallback: 'warn',
  error: 'bad',
  disabled: 'bad',
  frozen: 'info',
  manual: 'info',
  sandbox_unavailable: 'bad',
});

export function statusLabel(status) {
  return typeof status === 'string' && hasOwn(STATUS_LABELS, status) ? STATUS_LABELS[status] : String(status);
}

/** True when every AGENT_STATUSES entry has a label (the tests use it to prove the table is complete). */
export function statusLabelsComplete() {
  return AGENT_STATUSES.every((s) => hasOwn(STATUS_LABELS, s) && hasOwn(STATUS_TONES, s));
}

export const SOURCE_LABELS = Object.freeze({ random: 'Random', example: 'Example', file: 'File' });

/** Per-reason labels for the fallback breakdown. `none` is a Random agent's own move (R-5). */
export const FALLBACK_REASON_LABELS = Object.freeze({
  none: 'Random moves',
  missing_function: 'Missing decideMove',
  load_error: 'Load error',
  init_error: 'init error',
  invalid_return: 'Invalid return',
  exception: 'Exception',
  crashed: 'Crashed',
  timeout: 'Timeout',
  disabled: 'Disabled',
  sandbox_unavailable: 'Sandbox unavailable',
});

/**
 * The non-blocking warning when a file's name contains the other role's name, for example `virus.js` in the
 * Runner slot (AC-30). Null otherwise. Only files are checked: examples come from the catalogue with their role.
 * @param {'runner' | 'virus'} role
 * @param {{ kind: string, name: string }} selection
 */
export function roleNameWarning(role, selection) {
  if (selection === null || selection === undefined || selection.kind !== 'file' || typeof selection.name !== 'string') return null;
  const other = otherRole(role);
  if (!selection.name.toLowerCase().includes(other)) return null;
  return `The file name mentions the ${roleLabel(other)}. Check that it is in the ${roleLabel(role)} slot on purpose.`;
}

/**
 * The fallback count and its breakdown by reason, in Reference E order, with zero reasons left out.
 * @param {import('../../engine/contract/types.js').AgentMetrics} metrics
 * @param {'random' | 'example' | 'file'} selectionKind
 */
export function fallbackSummary(metrics, selectionKind) {
  const byReason = metrics.fallbacksByReason ?? {};
  const breakdown = [];
  for (const reason of FALLBACK_REASONS) {
    const count = hasOwn(byReason, reason) ? byReason[reason] : 0;
    if (count > 0) breakdown.push(Object.freeze({ reason, label: FALLBACK_REASON_LABELS[reason], count, countText: formatInteger(count) }));
  }
  const randomMoves = hasOwn(byReason, 'none') ? byReason.none : 0;
  const total = metrics.fallbacksTotal;
  // Every fallback was a random move: a Random agent, or the metrics of a finished Random game (R-5).
  const onlyRandom = total === randomMoves && (randomMoves > 0 || selectionKind === 'random');
  return Object.freeze({
    label: onlyRandom ? 'Random moves' : 'Fallbacks',
    total,
    totalText: formatInteger(total),
    breakdown: Object.freeze(breakdown),
  });
}

/**
 * One column of the Players table.
 * @param {'runner' | 'virus'} role
 * @param {import('../../engine/contract/types.js').AgentView} agent
 * @param {import('../../engine/contract/types.js').AgentMetrics} [metrics]   the throttled metrics to show
 */
export function playerColumn(role, agent, metrics = agent.metrics) {
  const sel = agent.selection;
  const decisions = metrics.decisions;
  const avg = decisions === 0 ? null : metrics.decisionMsTotal / decisions;
  const max = decisions === 0 ? null : metrics.decisionMsMax;
  const isFile = sel.kind === 'file';
  return Object.freeze({
    role,
    roleLabel: roleLabel(role),
    name: sel.name,
    source: hasOwn(SOURCE_LABELS, sel.kind) ? SOURCE_LABELS[sel.kind] : String(sel.kind),
    // AC-30: after a load, the file name, size and load time.
    size: isFile ? formatBytes(sel.size) : null,
    loadTime: agent.loadMs === null ? null : formatMs(agent.loadMs),
    status: agent.status,
    statusLabel: statusLabel(agent.status),
    statusTone: hasOwn(STATUS_TONES, agent.status) ? STATUS_TONES[agent.status] : 'neutral',
    reason: agent.reason,
    // The Virus column sums up every Virus; a message about one of them says which.
    message: agent.message !== null && Number.isInteger(agent.virusIndex) ? `${agentLabel('virus', agent.virusIndex)}: ${agent.message}` : agent.message,
    warning: roleNameWarning(role, sel),
    diagnostics: agent.diagnostics,
    decisions: formatInteger(decisions),
    avgMs: formatMs(avg),
    maxMs: formatMs(max),
    fallbacks: fallbackSummary(metrics, sel.kind),
    invalidMoves: formatInteger(metrics.invalidMoves),
    timeouts: formatInteger(metrics.timeouts),
    terminations: formatInteger(metrics.terminations),
    // GM moves: counted separately and left out of every algorithm metric (AC-31, AC-52).
    manualMoves: formatInteger(metrics.manualMoves),
    // The captures row is the Virus's (AC-31): how many times it caught the Runner.
    captures: role === 'virus' ? formatInteger(metrics.captures) : null,
  });
}

/**
 * The starter files a visitor can download (a commented file that makes random moves), one per role in Runner,
 * Virus order: the file name to save, the button text and its accessible name, and the status message after a
 * download. Starters whose source could not be read are left out.
 * @param {ReadonlyArray<{ role: string, file: string, text: string | null | undefined }>} starters
 * @returns {ReadonlyArray<{ role: string, file: string, text: string, label: string, ariaLabel: string, done: string }>}
 */
export function starterDownloads(starters) {
  const order = ['runner', 'virus'];
  return Object.freeze(starters
    .filter((s) => typeof s.text === 'string' && s.text.length > 0 && order.includes(s.role))
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))
    .map((s) => Object.freeze({
      role: s.role,
      file: s.file,
      text: s.text,
      label: s.file,
      ariaLabel: `Download a starter ${roleLabel(s.role)} file, ${s.file} (random moves)`,
      done: `Downloaded ${s.file}: a ${roleLabel(s.role)} that moves at random. Edit decideMove, then use “Load .js…” to play your version.`,
    })));
}

/**
 * Both columns, with metrics from an optional throttle.
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {{ runner: import('../../engine/contract/types.js').AgentMetrics, virus: import('../../engine/contract/types.js').AgentMetrics }} [metrics]
 */
export function playersTable(view, metrics) {
  return Object.freeze({
    runner: playerColumn('runner', view.agents.runner, metrics?.runner ?? view.agents.runner.metrics),
    virus: playerColumn('virus', view.agents.virus, metrics?.virus ?? view.agents.virus.metrics),
  });
}

/**
 * Throttles metric text to about METRIC_REFRESH_HZ refreshes a second (AC-31). The first value shows at once; a
 * new value shows when at least the interval has passed since the last refresh. While a newer value is waiting,
 * `stale` is true and the view keeps requesting frames until it shows (within one interval, so within 250 ms).
 * @param {{ intervalMs?: number }} [options]
 */
export function createMetricThrottle({ intervalMs = 1000 / METRIC_REFRESH_HZ } = {}) {
  let shown;
  let shownAt = null;
  let latest;
  return {
    /**
     * @template T
     * @param {T} value   compared by identity (SessionView sub-objects keep their identity when unchanged)
     * @param {number} now
     * @returns {T}
     */
    select(value, now) {
      latest = value;
      if (shownAt === null || value === shown) {
        if (shownAt === null) {
          shown = value;
          shownAt = now;
        }
        return shown;
      }
      if (now - shownAt >= intervalMs) {
        shown = value;
        shownAt = now;
      }
      return shown;
    },
    get stale() {
      return shownAt !== null && latest !== shown;
    },
  };
}

/** The metrics of both agents as one value, for a single throttle (identity changes when either changes). */
export function metricsOf(view, previous = null) {
  const runner = view.agents.runner.metrics;
  const virus = view.agents.virus.metrics;
  if (previous !== null && previous.runner === runner && previous.virus === virus) return previous;
  return Object.freeze({ runner, virus });
}
