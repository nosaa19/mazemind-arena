// docs/algorithm-api.md, the student-facing rendering of api-contract §A (AC-32; also AC-25, AC-28, AC-31, AC-38,
// AC-78, AC-81). The documented version must equal the engine's API_VERSION, the required sections must exist, and
// the observation table and example must match what the engine actually builds, so the page cannot drift.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ACTION_SOURCES, ACTIONS, API_VERSION, buildObservation, CONSOLE_CHARS_PER_LINE, CONSOLE_LINES_PER_TICK, createGameState, defaultConfig,
  FALLBACK_REASONS, MAX_STUDENT_FILE_BYTES, parseMapFile, PRNG_ID, RULES_VERSION, STREAMS,
} from '../../engine/index.js';
import { BLOCKED_GLOBALS, REMOVED_GLOBALS } from '../support/vm-executor.js';

const DOC = readFileSync(new URL('../../docs/algorithm-api.md', import.meta.url), 'utf8');
const headings = [...DOC.matchAll(/^(#{2,3}) (.+)$/gm)].map((m) => m[2]);

/** The body of the section under `## title`, up to the next `## ` heading. */
function section(title) {
  const start = DOC.indexOf(`\n## ${title}\n`);
  expect(start, `section "${title}"`).toBeGreaterThanOrEqual(0);
  const rest = DOC.slice(start + title.length + 5);
  const end = rest.search(/^## /m);
  return end === -1 ? rest : rest.slice(0, end);
}

describe('docs/algorithm-api.md (AC-32)', () => {
  it('states the API version exactly once, equal to the engine constant', () => {
    const lines = DOC.split('\n').filter((line) => line.startsWith('**API version:**'));
    expect(lines).toEqual([`**API version:** ${API_VERSION}`]);
  });

  it('has every required section', () => {
    expect(headings).toEqual(expect.arrayContaining([
      'Practice only: isolation is best-effort',
      'The file contract',
      'init(state)',
      'Actions',
      'The observation',
      'Coordinates',
      'How a tick is resolved',
      'Power pellets',
      'Action sources and fallback reasons',
      'Timing: timeouts, termination and recovery',
      'Top-level variables',
      'Randomness',
      'Time and performance.now()',
      'Console output',
      'Globals',
      'What the sandbox blocks',
      'Known per-browser gaps',
      'Limits and roadmap',
      'Error messages',
      'Versioning',
      'Changelog',
    ]));
  });

  it('starts the changelog with the current version and ends it with the initial version', () => {
    const entries = section('Changelog').split('\n').filter((line) => line.startsWith('- '));
    expect(entries[0].startsWith(`- ${API_VERSION} — `)).toBe(true);
    expect(entries.at(-1)).toBe('- 1.0.0 — initial version');
  });

  it('lists the observation fields in the order the engine builds them, plus init\'s reason', () => {
    const fields = [...section('The observation').matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
    const map = parseMapFile(JSON.stringify({ formatVersion: 1, name: 'Example', width: 7, height: 5,
      rows: ['#######', '#..o..#', '#_###_#', '#.._..#', '#######'], spawns: { runner: { x: 1, y: 1 }, virus: { x: 5, y: 3 } } })).map;
    const config = defaultConfig();
    const observation = buildObservation(createGameState(map, config), 'runner', config, { lastAction: null });
    expect(fields).toEqual([...Object.keys(observation), 'reason']);
    const example = /```json\n([\s\S]*?)```/.exec(section('The observation'));
    expect(JSON.parse(example[1])).toEqual(observation);
  });

  it('lists every action source where a student meets one: in lastAction and in the sources section', () => {
    const row = section('The observation').split('\n').find((line) => line.startsWith('| `lastAction` |'));
    const sources = section('Action sources and fallback reasons');
    for (const source of ACTION_SOURCES) {
      expect(row, source).toContain(`"${source}"`);
      expect(sources, source).toContain(`\`${source}\``);
    }
  });

  it('names every action, every fallback reason, and every removed and blocked global', () => {
    for (const action of ACTIONS) expect(section('Actions')).toContain(`| \`"${action}"\` |`);
    const reasons = [...section('Action sources and fallback reasons').matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
    expect(reasons).toEqual([...FALLBACK_REASONS]);
    for (const name of REMOVED_GLOBALS) expect(section('Globals')).toContain(`\`${name}\``);
    for (const name of BLOCKED_GLOBALS) expect(section('What the sandbox blocks')).toContain(`\`${name}\``);
  });

  it('covers the AC-32 topics with the right terms and numbers', () => {
    expect(section('Randomness')).toContain(`\`${PRNG_ID}\``);
    expect(section('Randomness')).toContain(`rules version ${RULES_VERSION}`);
    for (const stream of Object.keys(STREAMS)) expect(section('Randomness')).toContain(`\`${stream}\``);
    expect(section('Top-level variables')).toContain('**top-level variables**');
    expect(section('How a tick is resolved')).toMatch(/ignores walls\*\*, so an agent can land in a sealed pocket/);
    expect(section('Time and performance.now()')).toContain('1 ms or coarser outside Chrome');
    expect(section('Timing: timeouts, termination and recovery')).toMatch(/50 ms by default[\s\S]*25 ms[\s\S]*max\(1,000 ms, 10 × `T`\)[\s\S]*3 consecutive terminations[\s\S]*no memory limit/);
    expect(section('The file contract')).toContain(`${MAX_STUDENT_FILE_BYTES.toLocaleString('en-US')} bytes`);
    expect(section('The file contract')).toContain('ES modules are not supported');
    expect(section('Console output')).toContain(`${CONSOLE_LINES_PER_TICK} lines per agent per tick, and ${CONSOLE_CHARS_PER_LINE} characters per line`);
    expect(section('Limits and roadmap')).toMatch(/\*\*one to four Viruses\*\*[\s\S]*Multiple Runners would be a new major version/);
    expect(section('How a tick is resolved')).toMatch(/### The Virus team[\s\S]*`speed\.virusReleaseTicks`[\s\S]*`speed\.virusPercent`/);
    expect(section('Versioning')).toMatch(/\*\*Major:\*\*[\s\S]*\*\*Minor:\*\* adding a field/);
  });

  it('says the sandbox is for practice only and is not a security boundary (AC-25)', () => {
    expect(section('Practice only: isolation is best-effort')).toContain('**best-effort, for practice, and is not a security boundary**');
  });

  it('documents the spike gaps and the sandbox decisions (BE-20, F-S10, R-8, SB-1, SB-3)', () => {
    const gaps = section('Known per-browser gaps');
    expect(gaps).toContain('"Syntax error (line unknown)"');
    expect(gaps).toMatch(/Worker script that fails to load[\s\S]*looks the same as the Firefox case/);
    expect(section('The file contract')).toMatch(/Top-level `return` \| Allowed/);
    expect(section('The file contract')).toContain('Assigning a new function to `decideMove` later has no effect.');
    const blocks = section('What the sandbox blocks');
    expect(blocks).toMatch(/`addEventListener` stays available[\s\S]*You cannot reply/);
    expect(blocks).toMatch(/can only break your own agent's context[\s\S]*"Syntax error on line N: Uncaught …"/);
    expect(section('Randomness')).toContain('"… is not available until the agent has booted"');
  });
});
