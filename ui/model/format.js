// Plain-text formatting shared by the ui/model modules. No locale APIs: the output is identical on every machine,
// so tests compare exact strings and two classrooms see the same numbers.

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export const ROLE_LABELS = Object.freeze({ runner: 'Runner', virus: 'Virus' });

export const TILE_LABELS = Object.freeze({ WALL: 'Wall', PATH: 'Path', FOOD: 'Food', POWER: 'Power Pellet' });

/** "Runner" / "Virus"; anything else is shown as given. */
export function roleLabel(role) {
  return typeof role === 'string' && hasOwn(ROLE_LABELS, role) ? ROLE_LABELS[role] : String(role);
}

/**
 * One agent's name: "Runner", "Virus 2" for the Virus at index 1, or "Virus" when no index is given (a role-level
 * message, such as the load check).
 * @param {string} role
 * @param {number | null} [index]
 */
export function agentLabel(role, index = null) {
  return role === 'virus' && Number.isInteger(index) ? `Virus ${index + 1}` : roleLabel(role);
}

/** The other role. */
export function otherRole(role) {
  return role === 'runner' ? 'virus' : 'runner';
}

/** "Wall", "Power Pellet", …; anything else is shown as given. */
export function tileLabel(tile) {
  return typeof tile === 'string' && hasOwn(TILE_LABELS, tile) ? TILE_LABELS[tile] : String(tile);
}

function groupThousands(digits) {
  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return out;
}

/** 4294967295 → "4,294,967,295". Non-finite values are shown as given. */
export function formatInteger(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return String(n);
  const rounded = Math.round(n);
  const sign = rounded < 0 ? '-' : '';
  return sign + groupThousands(String(Math.abs(rounded)));
}

/** A number with a fixed number of decimals and grouped thousands: 1234.56 → "1,234.6". */
export function formatDecimal(n, digits = 1) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return String(n);
  const fixed = Math.abs(n).toFixed(digits);
  const [whole, fraction] = fixed.split('.');
  const sign = n < 0 && Number(fixed) !== 0 ? '-' : '';
  return sign + groupThousands(whole) + (fraction === undefined ? '' : `.${fraction}`);
}

/** Milliseconds to 1 decimal place (AC-31): 12.345 → "12.3 ms"; null → "—". */
export function formatMs(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  return `${formatDecimal(ms, 1)} ms`;
}

/** A file size: 512 → "512 B", 2150 → "2.1 KB", 3 MB → "3.0 MB"; null → "—". */
export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${formatInteger(bytes)} B`;
  if (bytes < 1024 * 1024) return `${formatDecimal(bytes / 1024, 1)} KB`;
  return `${formatDecimal(bytes / (1024 * 1024), 1)} MB`;
}

/** A cell as "(x, y)", from {x, y} or [x, y]; anything else → "—". */
export function formatCell(cell) {
  if (Array.isArray(cell) && cell.length >= 2) return `(${cell[0]}, ${cell[1]})`;
  if (cell !== null && typeof cell === 'object' && Number.isInteger(cell.x) && Number.isInteger(cell.y)) return `(${cell.x}, ${cell.y})`;
  return '—';
}

/** A tick for display; a null tick (a session action in Ready or Ended) is "—" (AC-53, AC-54). */
export function formatTick(tick) {
  return typeof tick === 'number' && Number.isFinite(tick) ? formatInteger(tick) : '—';
}

/** "1 cell", "3 cells". */
export function plural(n, one, many = `${one}s`) {
  return `${formatInteger(n)} ${n === 1 ? one : many}`;
}

/** A map name in typographic quotes. */
export function quoted(name) {
  return `“${String(name)}”`;
}

/** 0.25 → "0.25×", 1 → "1×". */
export function speedLabel(speed) {
  return `${String(speed)}×`;
}

/** Joins a list as "a, b and c". */
export function joinList(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** First letter upper-cased. */
export function capitalize(text) {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}
