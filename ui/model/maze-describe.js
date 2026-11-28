// Words for the maze (AC-52, AC-71, AC-86): what the grid cursor is on, where both agents are ("Describe
// positions"), and the steering banner while one agent is under manual control. Read by a polite live region, so
// sighted and screen-reader users get the same facts. Built from a render snapshot (ui/model/render-snapshot.js)
// and the SessionView; no DOM.
import { CHAR_TO_TILE } from '../../engine/contract/constants.js';
import { formatInteger, roleLabel, tileLabel } from './format.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function where(x, y) {
  return `column ${x}, row ${y}`;
}

/** The tile name at (x, y), or null off the grid. */
function tileAt(snapshot, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= snapshot.width || y >= snapshot.height) return null;
  const char = snapshot.rows[y][x];
  return hasOwn(CHAR_TO_TILE, char) ? CHAR_TO_TILE[char] : null;
}

function agentStates(snapshot, role) {
  const agent = snapshot.agents === null ? null : snapshot.agents[role];
  if (agent === null) return [];
  const states = [];
  if (agent.frozen) states.push('frozen');
  if (agent.manual) states.push('under manual control');
  if (agent.vulnerable) {
    const left = snapshot.power === null ? null : snapshot.power.vulnerableTicksRemaining;
    states.push(left === null ? 'vulnerable' : `vulnerable, ${formatInteger(left)} ticks left`);
  }
  return states;
}

/**
 * One sentence about a cell, for the grid cursor's live region.
 * @param {import('./render-snapshot.js').RenderSnapshot} snapshot
 * @param {number} x
 * @param {number} y
 */
export function describeCell(snapshot, x, y) {
  const tile = tileAt(snapshot, x, y);
  if (tile === null) return 'Outside the maze.';
  const parts = [`${capitalizeFirst(where(x, y))}: ${tileLabel(tile)}.`];
  for (const role of ['runner', 'virus']) {
    const spawn = snapshot.spawns[role];
    if (spawn !== null && spawn.x === x && spawn.y === y) parts.push(`${roleLabel(role)} spawn.`);
  }
  if (snapshot.agents !== null) {
    for (const role of ['runner', 'virus']) {
      const a = snapshot.agents[role];
      if (a.x === x && a.y === y) {
        const states = agentStates(snapshot, role);
        parts.push(`The ${roleLabel(role)} is here${states.length > 0 ? ` (${states.join(', ')})` : ''}.`);
      }
    }
  }
  return parts.join(' ');
}

function capitalizeFirst(text) {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}

/**
 * "Describe positions" (AC-71): both agents during a game, both spawns before one.
 * @param {import('./render-snapshot.js').RenderSnapshot} snapshot
 * @param {{ x: number, y: number } | null} [cursor]
 */
export function describePositions(snapshot, cursor = null) {
  const parts = [];
  if (snapshot.agents === null) {
    parts.push('No game is running.');
    for (const role of ['runner', 'virus']) {
      const spawn = snapshot.spawns[role];
      parts.push(spawn === null ? `There is no ${roleLabel(role)} spawn.` : `${roleLabel(role)} spawn at ${where(spawn.x, spawn.y)}.`);
    }
  } else {
    for (const role of ['runner', 'virus']) {
      const a = snapshot.agents[role];
      const states = agentStates(snapshot, role);
      parts.push(`${roleLabel(role)} at ${where(a.x, a.y)}${states.length > 0 ? `, ${states.join(', ')}` : ''}.`);
    }
  }
  if (cursor !== null) parts.push(`Cursor at ${where(cursor.x, cursor.y)}.`);
  return parts.join(' ');
}

/**
 * The steering banner while an agent is under manual control (AC-52), or null.
 * @param {import('../../engine/contract/types.js').SessionView} view
 * @param {boolean} mazeFocused
 * @returns {{ role: 'runner' | 'virus', text: string } | null}
 */
export function steeringBanner(view, mazeFocused) {
  if (view.game === null || view.lifecycle === 'ended') return null;
  const role = view.game.runner.manual ? 'runner' : (view.game.virus.manual ? 'virus' : null);
  if (role === null) return null;
  const agent = view.game[role];
  const direction = agent.manualDirection ?? 'STAY';
  const frozen = agent.frozen ? ' Frozen: it stays put until unfrozen.' : '';
  const keys = mazeFocused ? 'Arrows or W A S D steer, Space stays.' : 'Click the maze (or Tab to it) to steer.';
  return { role, text: `Steering the ${roleLabel(role)} · ${direction}. ${keys}${frozen}` };
}

/** The first cell for the grid cursor when the maze first gets focus: the Runner, its spawn, or the centre. */
export function initialCursor(snapshot) {
  if (snapshot.agents !== null) return { x: snapshot.agents.runner.x, y: snapshot.agents.runner.y };
  const spawn = snapshot.spawns.runner;
  if (spawn !== null) return { x: spawn.x, y: spawn.y };
  return { x: Math.floor(snapshot.width / 2), y: Math.floor(snapshot.height / 2) };
}

/** Keeps a cursor on the grid after the map size changes (New map, Load). */
export function clampCursor(cursor, snapshot) {
  if (cursor === null) return null;
  const x = Math.min(Math.max(cursor.x, 0), snapshot.width - 1);
  const y = Math.min(Math.max(cursor.y, 0), snapshot.height - 1);
  return x === cursor.x && y === cursor.y ? cursor : { x, y };
}
