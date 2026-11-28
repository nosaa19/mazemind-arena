// Maze tiles, original to MazeMind Arena (AC-48, AC-56; CREDITS.md). Walls are solid bevelled stone blocks on a
// dark floor: no neon outlines, no double lines. Food is a small amber diamond and a power pellet a faceted
// hexagonal crystal; neither glows or blinks. Spawns are drawn so the two can be told apart with no agent on them:
// corner brackets for the Runner, a dashed ring for the Virus.
//
// Colours meet 3:1 against the floor for every non-text element (AC-71): wall #66729a, food #e8c872,
// pellet #ffcc33, Runner #4fd1c5, Virus #f06292, all on floor #12151c.
//
// Everything is drawn in whole device pixels: the canvas is sized so one cell is `s` device pixels.

export const TILE_COLORS = Object.freeze({
  floor: '#12151c',
  floorLine: '#181c25',
  wall: '#66729a',
  wallLight: '#8592bb',
  wallShade: '#4b5575',
  food: '#e8c872',
  pellet: '#ffcc33',
  pelletCore: '#9a6d00',
  runner: '#4fd1c5',
  virus: '#f06292',
});

/** Draws one cell's terrain (floor, wall, food or pellet) at cell (x, y) of size s. */
export function drawTile(g, char, x, y, s) {
  const px = x * s;
  const py = y * s;
  g.fillStyle = TILE_COLORS.floor;
  g.fillRect(px, py, s, s);
  if (s >= 8) {
    // A faint floor seam on the right and bottom edges, so long corridors still read as cells.
    g.fillStyle = TILE_COLORS.floorLine;
    g.fillRect(px + s - 1, py, 1, s);
    g.fillRect(px, py + s - 1, s, 1);
  }
  if (char === '#') {
    g.fillStyle = TILE_COLORS.wall;
    g.fillRect(px, py, s, s);
    if (s >= 6) {
      const b = Math.max(1, Math.floor(s / 10));
      g.fillStyle = TILE_COLORS.wallLight;
      g.fillRect(px, py, s, b);
      g.fillRect(px, py, b, s);
      g.fillStyle = TILE_COLORS.wallShade;
      g.fillRect(px, py + s - b, s, b);
      g.fillRect(px + s - b, py, b, s);
    }
    return;
  }
  const cx = px + s / 2;
  const cy = py + s / 2;
  if (char === '.') {
    const r = Math.max(1, Math.round(s * 0.14));
    g.fillStyle = TILE_COLORS.food;
    g.beginPath();
    g.moveTo(cx, cy - r);
    g.lineTo(cx + r, cy);
    g.lineTo(cx, cy + r);
    g.lineTo(cx - r, cy);
    g.closePath();
    g.fill();
  } else if (char === 'o') {
    const r = Math.max(2, s * 0.3);
    hexagon(g, cx, cy, r);
    g.fillStyle = TILE_COLORS.pellet;
    g.fill();
    if (s >= 10) {
      hexagon(g, cx, cy, r * 0.45);
      g.fillStyle = TILE_COLORS.pelletCore;
      g.fill();
    }
  }
}

function hexagon(g, cx, cy, r) {
  g.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
}

/** The Runner spawn: four cyan corner brackets. */
export function drawRunnerSpawn(g, x, y, s) {
  const px = x * s;
  const py = y * s;
  const w = Math.max(1, Math.floor(s / 9));
  const len = Math.max(2, Math.floor(s * 0.32));
  const i = Math.max(1, Math.floor(s * 0.08));
  g.fillStyle = TILE_COLORS.runner;
  for (const [ox, oy, dx, dy] of [[i, i, 1, 1], [s - i, i, -1, 1], [i, s - i, 1, -1], [s - i, s - i, -1, -1]]) {
    g.fillRect(px + ox + (dx < 0 ? -len : 0), py + oy + (dy < 0 ? -w : 0), len, w);
    g.fillRect(px + ox + (dx < 0 ? -w : 0), py + oy + (dy < 0 ? -len : 0), w, len);
  }
}

/** The Virus spawn: a magenta dashed ring. */
export function drawVirusSpawn(g, x, y, s) {
  const cx = x * s + s / 2;
  const cy = y * s + s / 2;
  g.save();
  g.strokeStyle = TILE_COLORS.virus;
  g.lineWidth = Math.max(1, Math.floor(s / 9));
  const r = s * 0.38;
  const dash = Math.max(1, (2 * Math.PI * r) / 12);
  g.setLineDash([dash, dash]);
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

/**
 * A cached tile layer (AC-48: "the static tile layer is cached"). It redraws only cells whose character changed,
 * and everything when the size or the spawns change.
 */
export function createTileLayer(documentRef = document) {
  const canvas = documentRef.createElement('canvas');
  const g = canvas.getContext('2d');
  let key = null;
  let rows = null;

  function drawSpawns(spawns, s) {
    if (spawns.runner !== null) drawRunnerSpawn(g, spawns.runner.x, spawns.runner.y, s);
    if (spawns.virus !== null) drawVirusSpawn(g, spawns.virus.x, spawns.virus.y, s);
  }

  return {
    canvas,
    /**
     * @param {import('../../model/render-snapshot.js').RenderSnapshot} snapshot
     * @param {number} s   device pixels per cell
     */
    update(snapshot, s) {
      const spawnKey = JSON.stringify(snapshot.spawns);
      const nextKey = `${snapshot.width}x${snapshot.height}@${s}|${spawnKey}`;
      if (nextKey !== key) {
        key = nextKey;
        canvas.width = snapshot.width * s;
        canvas.height = snapshot.height * s;
        for (let y = 0; y < snapshot.height; y += 1) {
          for (let x = 0; x < snapshot.width; x += 1) drawTile(g, snapshot.rows[y][x], x, y, s);
        }
        drawSpawns(snapshot.spawns, s);
        rows = snapshot.rows;
        return;
      }
      if (rows === snapshot.rows) return;
      let spawnTouched = false;
      for (let y = 0; y < snapshot.height; y += 1) {
        const before = rows[y];
        const after = snapshot.rows[y];
        if (before === after) continue;
        for (let x = 0; x < snapshot.width; x += 1) {
          if (before[x] === after[x]) continue;
          drawTile(g, after[x], x, y, s);
          for (const role of ['runner', 'virus']) {
            const p = snapshot.spawns[role];
            if (p !== null && p.x === x && p.y === y) spawnTouched = true;
          }
        }
      }
      if (spawnTouched) drawSpawns(snapshot.spawns, s);
      rows = snapshot.rows;
    },
  };
}
