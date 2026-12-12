// Reference examples (AC-33): each example runs on the vm executor against the seeded random fallback, under the
// standard test config, for 500 ticks or until the game ends, with zero fallbacks and zero invalid moves. They are
// classic student scripts that lint under the student-script block (only the guaranteed globals), and their ids,
// roles and names match examples/catalog.json, so the UI can offer them as built-in examples.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { buildObservation, END_REASONS } from '../../engine/index.js';
import { ONE_VIRUS, STANDARD_TEST_CONFIG } from '../support/configs.js';
import { makeState } from '../support/engine-game.js';
import { createVmTestSession } from '../support/vm-executor.js';

const REPO_ROOT = new URL('../../', import.meta.url);
const CATALOG = JSON.parse(readFileSync(new URL('examples/catalog.json', REPO_ROOT), 'utf8')).examples;
const STARTERS = JSON.parse(readFileSync(new URL('examples/catalog.json', REPO_ROOT), 'utf8')).starters;
const TICKS = 500;

/** The AgentSelection the UI builds for a catalog entry (api-contract §E.4). */
function exampleSelection(entry) {
  const text = readFileSync(new URL(`examples/${entry.file}`, REPO_ROOT), 'utf8');
  return { kind: 'example', id: entry.id, name: entry.name, text, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

/** Plays one example in its role against Random (the seeded fallback), under the standard test config. */
function playAgainstFallback(entry) {
  const t = createVmTestSession({ map: STANDARD_TEST_CONFIG.map, config: STANDARD_TEST_CONFIG.config, seed: STANDARD_TEST_CONFIG.seed });
  expect(t.session.selectAgent(entry.role, exampleSelection(entry))).toEqual({ ok: true });
  t.time.runAll();
  expect(t.view().agents[entry.role]).toMatchObject({ status: 'ok', reason: null });
  expect(t.session.start()).toEqual({ ok: true });
  t.time.runUntil(() => t.view().lifecycle === 'ended' || t.view().game.tick >= TICKS);
  return t;
}

describe('examples/catalog.json', () => {
  it('lists one Runner and one Virus example whose files exist', () => {
    expect(CATALOG.map((e) => e.role).sort()).toEqual(['runner', 'virus']);
    for (const entry of CATALOG) expect(existsSync(new URL(`examples/${entry.file}`, REPO_ROOT))).toBe(true);
  });

  it.each(CATALOG.map((e) => [e.id, e]))('%s is accepted as an example selection, with its id and name', (_id, entry) => {
    const t = createVmTestSession();
    t.session.selectAgent(entry.role, exampleSelection(entry));
    t.time.runAll();
    expect(t.view().agents[entry.role].selection).toMatchObject({ kind: 'example', name: entry.name, exampleId: entry.id });
    expect(t.view().agents[entry.role]).toMatchObject({ status: 'ok', reason: null });
    expect(t.eventsOf(entry.role, 'loaded').map((e) => e.payload)).toEqual([expect.objectContaining({ name: entry.name, hasInit: false })]);
  });
});

describe('each example against the fallback, standard test config (AC-33)', () => {
  it.each(CATALOG.map((e) => [e.id, e]))('%s: zero fallbacks and zero invalid moves', (_id, entry) => {
    const t = playAgainstFallback(entry);
    const view = t.view();
    const ticks = view.game.tick;
    expect(ticks === TICKS || view.lifecycle === 'ended').toBe(true);
    if (view.lifecycle === 'ended') expect(END_REASONS).toContain(view.endReason);
    expect(ticks).toBeGreaterThan(0);

    // The sources of this role's actions: the Runner's, or every Virus's (each Virus runs its own copy).
    const rows = t.session.getRecord().ticks.slice(0, ticks);
    const sources = rows.flatMap((row) => (entry.role === 'runner' ? [row[1]] : row.filter((_, i) => i >= 3 && i % 3 === 1)));
    // A Virus is not asked on the ticks it rests (not released yet, or resting for its speed).
    expect(sources.every((source) => source === 'algorithm' || (entry.role === 'virus' && source === 'resting'))).toBe(true);
    const decisions = sources.filter((source) => source === 'algorithm').length;
    if (entry.role === 'runner') expect(decisions).toBe(ticks);
    const metrics = view.agents[entry.role].metrics;
    expect(metrics).toMatchObject({ fallbacksTotal: 0, invalidMoves: 0, timeouts: 0, terminations: 0, decisions });
    expect(t.fallbacks(entry.role)).toEqual([]);
    expect(t.eventsOf(entry.role, 'invalid_move')).toEqual([]);
    expect(t.eventsOf(entry.role, 'protocol_error')).toEqual([]);
  });

  it('the Runner example collects food, and the Virus example catches the random Runner', () => {
    const runner = playAgainstFallback(CATALOG.find((e) => e.role === 'runner')).view();
    expect(runner.game.score).toBeGreaterThan(0);
    const virus = playAgainstFallback(CATALOG.find((e) => e.role === 'virus')).view();
    expect(virus.agents.virus.metrics.captures).toBeGreaterThan(0);
  });
});

describe('the example Virus runs away while it is vulnerable', () => {
  const load = () => new Function(`${readFileSync(new URL('examples/virus.js', REPO_ROOT), 'utf8')}\nreturn decideMove;`)();
  const config = { ...STANDARD_TEST_CONFIG.config, ...ONE_VIRUS };
  const STEP = { UP: [0, -1], DOWN: [0, 1], LEFT: [-1, 0], RIGHT: [1, 0], STAY: [0, 0] };
  const { rows } = STANDARD_TEST_CONFIG.map;

  it('keeps moving on the far side, without turning back at every step or parking in a corner', () => {
    const decide = load();
    let virus = [19, 1];
    const cells = [virus];
    for (let tick = 0; tick < 60; tick += 1) {
      const move = decide(buildObservation(makeState({ rows, runner: [1, 19], virus, powerTicks: 40, tick }), 'virus', config));
      expect(move).not.toBe('STAY');
      virus = [virus[0] + STEP[move][0], virus[1] + STEP[move][1]];
      cells.push(virus);
    }
    const turnsBack = cells.filter((c, i) => i >= 2 && c.join() === cells[i - 2].join()).length;
    expect(turnsBack).toBeLessThan(6); // only at dead ends
    expect(new Set(cells.map((c) => c.join())).size).toBeGreaterThan(10);
  });

  it('runs straight away from a Runner that is close, and stays when it is cornered', () => {
    const corridor = ['#########', '#_______#', '#########'];
    const at = (runner, virus) => load()(buildObservation(makeState({ rows: corridor, runner: [runner, 1], virus: [virus, 1], powerTicks: 40 }), 'virus', config));
    expect(at(2, 4)).toBe('RIGHT');
    expect(at(6, 4)).toBe('LEFT');
    expect(at(5, 7)).toBe('STAY');
  });
});

describe('the examples are student scripts (AC-33, AC-81)', () => {
  it('lint clean under the student-script block, where only the guaranteed globals exist', async () => {
    // fileURLToPath, not URL#pathname: on Windows the pathname is "/D:/a/…", which is not a usable cwd.
    const eslint = new ESLint({ cwd: fileURLToPath(REPO_ROOT) });
    const results = await eslint.lintFiles(CATALOG.map((e) => `examples/${e.file}`));
    expect(results.map((r) => r.messages)).toEqual(CATALOG.map(() => []));
    const probe = await eslint.lintText('fetch("x");\nfunction decideMove() { return "UP"; }\n', { filePath: 'examples/__probe__.js' });
    expect(probe[0].messages.map((m) => m.ruleId)).toContain('no-undef');
  });

  it('the starters lint clean too', async () => {
    const eslint = new ESLint({ cwd: fileURLToPath(REPO_ROOT) });
    const results = await eslint.lintFiles(STARTERS.map((s) => `examples/${s.file}`));
    expect(results.map((r) => r.messages)).toEqual(STARTERS.map(() => []));
  });

  it('define decideMove at the top level and nothing outside the documented API', () => {
    for (const entry of CATALOG) {
      const text = readFileSync(new URL(`examples/${entry.file}`, REPO_ROOT), 'utf8');
      expect(text).toMatch(/^function decideMove\(state\) \{$/m);
      // Code only (comments removed); `state.self` is an observation field, not the global.
      const code = text.replace(/\/\/.*$/gm, '');
      expect(code).not.toMatch(/(?<![.\w])(import|export|require|self|globalThis|Date|performance|crypto|console)\b|Math\.random/);
    }
  });
});

describe('the starter files (downloadable from the Players panel)', () => {
  it('lists one starter per role, saved as runner.js and virus.js, and each file exists', () => {
    expect(STARTERS.map((s) => [s.role, s.download])).toEqual([['runner', 'runner.js'], ['virus', 'virus.js']]);
    for (const starter of STARTERS) expect(existsSync(new URL(`examples/${starter.file}`, REPO_ROOT))).toBe(true);
  });

  it('make a random open move with the seeded Math.random, and explain decideMove and state', () => {
    for (const starter of STARTERS) {
      const text = readFileSync(new URL(`examples/${starter.file}`, REPO_ROOT), 'utf8');
      expect(text).toMatch(/^function decideMove\(state\) \{$/m);
      expect(text).toContain('state.availableMoves');
      expect(text).toContain('Math.random()');
      for (const word of ['"UP"', '"STAY"', 'Load .js…', 'state.self', 'state.map[y][x]']) expect(text).toContain(word);
      if (starter.role === 'virus') expect(text).toContain('state.selfIndex');
      const code = text.replace(/\/\/.*$/gm, '');
      expect(code).not.toMatch(/(?<![.\w])(import|export|require|self|globalThis|Date|performance|crypto|console)\b/);
    }
  });

  it.each(STARTERS.map((s) => [s.download, s]))('%s plays a game as a student file: no fallbacks, no invalid moves', (_file, starter) => {
    const text = readFileSync(new URL(`examples/${starter.file}`, REPO_ROOT), 'utf8');
    const t = createVmTestSession({ map: STANDARD_TEST_CONFIG.map, config: STANDARD_TEST_CONFIG.config, seed: STANDARD_TEST_CONFIG.seed });
    const selection = { kind: 'file', name: starter.download, size: text.length, text, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
    expect(t.session.selectAgent(starter.role, selection)).toEqual({ ok: true });
    t.time.runAll();
    expect(t.view().agents[starter.role]).toMatchObject({ status: 'ok', reason: null });
    expect(t.session.start()).toEqual({ ok: true });
    t.time.runUntil(() => t.view().lifecycle === 'ended' || t.view().game.tick >= 200);
    expect(t.view().agents[starter.role].metrics).toMatchObject({ fallbacksTotal: 0, invalidMoves: 0 });
    expect(t.view().agents[starter.role].metrics.decisions).toBeGreaterThan(0);
    expect(t.fallbacks(starter.role)).toEqual([]);
  });
});
