// FE-5: the Players panel — status labels, metrics to 1 dp, fallback breakdown, manual moves, role-name warning,
// 4 Hz refresh (AC-30, AC-31; Reference E; decision R-5).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AGENT_STATUSES, METRIC_REFRESH_HZ } from '../../engine/contract/constants.js';
import {
  createMetricThrottle, fallbackSummary, metricsOf, playerColumn, playersTable, roleNameWarning, STATUS_LABELS,
  starterDownloads, statusLabel, statusLabelsComplete,
} from '../../ui/model/players.js';
import { createTestSession } from '../support/fake-time.js';
import { agentView, emptyMetrics, FILE_SELECTION, makeView } from './fixtures.js';

describe('status labels (AC-31, Reference E)', () => {
  it('cover every AGENT_STATUSES value', () => {
    expect(statusLabelsComplete()).toBe(true);
    expect(AGENT_STATUSES.map(statusLabel)).toEqual([
      'Random (default)', 'Loading', 'OK', 'Fallback', 'Error', 'Disabled — timeouts', 'Frozen', 'Manual', 'Sandbox unavailable',
    ]);
    expect(Object.keys(STATUS_LABELS).sort()).toEqual([...AGENT_STATUSES].sort());
  });

  it('each column shows its status label and a tone that is never the only signal', () => {
    for (const status of AGENT_STATUSES) {
      const column = playerColumn('runner', agentView({ status }));
      expect(column.statusLabel).toBe(STATUS_LABELS[status]);
      expect(typeof column.statusTone).toBe('string');
    }
  });
});

describe('metrics (AC-31)', () => {
  it('times are shown to 1 decimal place, and "—" before the first decision', () => {
    const none = playerColumn('runner', agentView());
    expect(none).toMatchObject({ decisions: '0', avgMs: '—', maxMs: '—' });
    const some = playerColumn('runner', agentView({ status: 'ok', selection: FILE_SELECTION, metrics: { decisions: 3, decisionMsTotal: 10, decisionMsMax: 7.25 } }));
    expect(some).toMatchObject({ decisions: '3', avgMs: '3.3 ms', maxMs: '7.3 ms' });
    const zero = playerColumn('virus', agentView({ metrics: { decisions: 1500, decisionMsTotal: 0, decisionMsMax: 0 } }));
    expect(zero).toMatchObject({ decisions: '1,500', avgMs: '0.0 ms', maxMs: '0.0 ms' });
  });

  it('breaks fallbacks down by reason, in Reference E order, leaving out zeros', () => {
    const metrics = emptyMetrics({ fallbacksTotal: 17, timeouts: 12, fallbacksByReason: { timeout: 12, exception: 4, invalid_return: 1 } });
    const summary = fallbackSummary(metrics, 'file');
    expect(summary).toMatchObject({ label: 'Fallbacks', total: 17, totalText: '17' });
    expect(summary.breakdown.map((b) => [b.reason, b.label, b.count])).toEqual([
      ['invalid_return', 'Invalid return', 1], ['exception', 'Exception', 4], ['timeout', 'Timeout', 12],
    ]);
  });

  it('labels a Random agent\'s moves as "random moves", not fallbacks (decision R-5)', () => {
    const random = fallbackSummary(emptyMetrics({ fallbacksTotal: 40, fallbacksByReason: { none: 40 } }), 'random');
    expect(random).toMatchObject({ label: 'Random moves', total: 40 });
    expect(random.breakdown).toEqual([{ reason: 'none', label: 'Random moves', count: 40, countText: '40' }]);
    expect(fallbackSummary(emptyMetrics(), 'random').label).toBe('Random moves');
    // After a Random game ends and a file is picked, the finished game's counts are still random moves.
    expect(fallbackSummary(emptyMetrics({ fallbacksTotal: 40, fallbacksByReason: { none: 40 } }), 'file').label).toBe('Random moves');
    expect(fallbackSummary(emptyMetrics(), 'example').label).toBe('Fallbacks');
  });

  it('keeps GM manual moves apart from every algorithm metric', () => {
    const column = playerColumn('runner', agentView({
      status: 'manual', selection: FILE_SELECTION, metrics: { decisions: 2, decisionMsTotal: 4, decisionMsMax: 3, manualMoves: 25 },
    }));
    expect(column).toMatchObject({ manualMoves: '25', decisions: '2', avgMs: '2.0 ms', maxMs: '3.0 ms', fallbacks: { total: 0 } });
  });

  it('shows invalid moves, timeouts, terminations, and captures for the Virus only', () => {
    const metrics = { invalidMoves: 3, timeouts: 5, terminations: 2, captures: 4 };
    expect(playerColumn('virus', agentView({ metrics }))).toMatchObject({ invalidMoves: '3', timeouts: '5', terminations: '2', captures: '4' });
    expect(playerColumn('runner', agentView({ metrics })).captures).toBeNull();
  });
});

describe('name, source, size and load time (AC-30)', () => {
  it('a file shows its name, size and load time; Random and examples have no size', () => {
    const file = playerColumn('runner', agentView({ status: 'ok', reason: null, selection: FILE_SELECTION, loadMs: 12.34 }));
    expect(file).toMatchObject({ name: 'runner.js', source: 'File', size: '2.1 KB', loadTime: '12.3 ms', warning: null });
    const random = playerColumn('virus', agentView());
    expect(random).toMatchObject({ name: 'Random (default)', source: 'Random', size: null, loadTime: null });
    const example = playerColumn('virus', agentView({ status: 'ok', selection: { kind: 'example', name: 'Team chaser (example)', size: 4000, exampleId: 'virus-shortest-path', sha256: 'b'.repeat(64) } }));
    expect(example).toMatchObject({ source: 'Example', size: null });
  });

  it('names the Virus a team message is about', () => {
    const column = playerColumn('virus', agentView({ status: 'fallback', reason: 'timeout', message: 'decideMove did not answer within 50 ms.', virusIndex: 2 }));
    expect(column.message).toBe('Virus 3: decideMove did not answer within 50 ms.');
    expect(playerColumn('virus', agentView({ status: 'ok', message: null, virusIndex: null })).message).toBeNull();
  });

  it('passes the error message through (with the ES-module hint the runtime adds)', () => {
    const column = playerColumn('runner', agentView({ status: 'error', reason: 'load_error', message: 'Syntax error on line 1. ES modules are not supported', selection: FILE_SELECTION }));
    expect(column).toMatchObject({ statusLabel: 'Error', reason: 'load_error', message: 'Syntax error on line 1. ES modules are not supported' });
  });
});

describe('starter downloads (getting started)', () => {
  it('offers each readable starter once, Runner first, with its file name and what to do next', () => {
    const downloads = starterDownloads([
      { role: 'virus', file: 'virus.js', text: 'function decideMove() { return "STAY"; }' },
      { role: 'runner', file: 'runner.js', text: 'function decideMove() { return "UP"; }' },
      { role: 'runner', file: 'x.js', text: undefined },
    ]);
    expect(downloads.map((d) => [d.role, d.file, d.label])).toEqual([['runner', 'runner.js', 'runner.js'], ['virus', 'virus.js', 'virus.js']]);
    expect(downloads[0].ariaLabel).toBe('Download a starter Runner file, runner.js (random moves)');
    expect(downloads[1].done).toBe('Downloaded virus.js: a Virus that moves at random. Edit decideMove, then use “Load .js…” to play your version.');
    expect(downloads[0].text).toContain('decideMove');
  });

  it('covers the two starters in the catalog, saved as runner.js and virus.js', () => {
    const catalog = JSON.parse(readFileSync(new URL('../../examples/catalog.json', import.meta.url), 'utf8')).starters;
    const starters = catalog.map((s) => ({ role: s.role, file: s.download, text: readFileSync(new URL(`../../examples/${s.file}`, import.meta.url), 'utf8') }));
    expect(starterDownloads(starters).map((d) => d.file)).toEqual(['runner.js', 'virus.js']);
  });
});

describe('role-name warning (AC-30)', () => {
  it('warns, without blocking, when a file names the other role', () => {
    expect(roleNameWarning('runner', { kind: 'file', name: 'virus.js' })).toBe('The file name mentions the Virus. Check that it is in the Runner slot on purpose.');
    expect(roleNameWarning('virus', { kind: 'file', name: 'My-RUNNER-v2.js' })).toContain('mentions the Runner');
    expect(roleNameWarning('runner', { kind: 'file', name: 'runner.js' })).toBeNull();
    expect(roleNameWarning('runner', { kind: 'example', name: 'virus example' })).toBeNull();
    expect(roleNameWarning('runner', { kind: 'random', name: 'Random (default)' })).toBeNull();
    expect(playerColumn('runner', agentView({ selection: { ...FILE_SELECTION, name: 'virus.js' } })).warning).not.toBeNull();
  });
});

describe('metric refresh throttle (about 4 Hz, AC-31)', () => {
  it('shows the first value at once, then at most one refresh per 250 ms', () => {
    expect(METRIC_REFRESH_HZ).toBe(4);
    const throttle = createMetricThrottle();
    const v = (n) => ({ n });
    const a = v(1);
    expect(throttle.select(a, 0)).toBe(a);
    const b = v(2);
    expect(throttle.select(b, 100)).toBe(a);
    expect(throttle.stale).toBe(true);
    const c = v(3);
    expect(throttle.select(c, 249)).toBe(a);
    expect(throttle.select(c, 250)).toBe(c);
    expect(throttle.stale).toBe(false);
    expect(throttle.select(c, 260)).toBe(c);
  });

  it('refreshes about 4 times a second under a steady stream of changes', () => {
    const throttle = createMetricThrottle();
    let shown = null;
    let refreshes = 0;
    for (let now = 0; now < 1000; now += 16) {
      const next = throttle.select({ now }, now);
      if (next !== shown) refreshes += 1;
      shown = next;
    }
    expect(refreshes).toBe(4);
  });

  it('metricsOf keeps its identity while neither agent changed', () => {
    const view = makeView('running');
    const first = metricsOf(view);
    expect(metricsOf(view, first)).toBe(first);
    expect(metricsOf(makeView('running'), first)).not.toBe(first);
  });
});

describe('with a real session', () => {
  it('a Random vs Random game shows random moves for both, and playersTable uses throttled metrics', () => {
    const t = createTestSession();
    t.session.start();
    t.runToTick(10);
    const view = t.view();
    const table = playersTable(view);
    for (const role of ['runner', 'virus']) {
      expect(table[role].statusLabel).toBe('Random (default)');
      expect(table[role].fallbacks.label).toBe('Random moves');
      expect(table[role].fallbacks.breakdown.map((b) => b.reason)).toEqual(['none']);
      expect(table[role].decisions).toBe('0');
    }
    const stale = metricsOf(makeView('running'));
    expect(playersTable(view, stale).runner.fallbacks.total).toBe(0);
  });
});
