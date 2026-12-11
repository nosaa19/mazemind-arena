// The Canvas 2D maze renderer (AC-14, AC-35, AC-48, AC-50, AC-71, AC-74, AC-84).
//
// Each frame draws:
//   1. the cached tile layer (redrawn cell by cell when tiles change);
//   2. the overlays: pending queued edits (dashed), the stroke preview, rejected cells, the hover cell and the
//      grid cursor;
//   3. the agents, tweened between render snapshots and snapped on jumps (ui/model/render-snapshot.js).
// Animation frames only paint; the game is never advanced here. Every frame runs inside try/catch: a frame that
// throws is reported through onError (the app logs one System `render_error`) and the next frame draws normally.
// Nothing flashes: every overlay is steady while it is shown.
import { agentDrawPosition, isTweening } from '../../model/render-snapshot.js';
import {
  drawBadge, drawCountdownRing, drawFrozenFrame, drawManualArrows, drawRunner, drawVirus, VIRUS_COLORS,
} from './sprites.js';
import { createTileLayer, TILE_COLORS } from './tiles.js';

const OVERLAY = Object.freeze({
  pending: '#ffcc33',
  rejected: '#ff6b6b',
  hover: '#ffffff',
  cursor: '#ffcc33',
  teleport: '#7cc4ff',
});
const PREVIEW_FILL = Object.freeze({
  WALL: TILE_COLORS.wall,
  PATH: '#2a3140',
  FOOD: TILE_COLORS.food,
  POWER: TILE_COLORS.pellet,
  runner: TILE_COLORS.runner,
  virus: TILE_COLORS.virus,
});

/**
 * @typedef {object} MazeOverlays
 * @property {ReadonlyArray<[number, number]>} pendingCells   queued strokes and fills (AC-84)
 * @property {ReadonlyArray<[number, number]>} previewCells   the stroke being drawn (AC-35)
 * @property {string | null} previewFill                     WALL | PATH | FOOD | POWER | runner | virus
 * @property {ReadonlyArray<[number, number]>} rejectedCells  the latest rejected cells, outlined (AC-35)
 * @property {{ x: number, y: number } | null} hover          the cell under the pointer while a tool is active
 * @property {'edit' | 'teleport' | null} hoverKind
 * @property {{ x: number, y: number } | null} cursor         the grid cursor (shown while the maze has focus)
 */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ onError?: (error: unknown) => void }} [options]
 */
export function createMazeRenderer(canvas, { onError = () => {} } = {}) {
  const g = canvas.getContext('2d', { alpha: false });
  const tiles = createTileLayer(canvas.ownerDocument);
  let lastSerial = null;
  let tweenStart = 0;
  const heading = { runner: 'RIGHT' };

  function outline(x, y, s, color, width, dash = null) {
    g.save();
    g.strokeStyle = color;
    g.lineWidth = width;
    if (dash !== null) g.setLineDash(dash);
    g.strokeRect(x * s + width / 2, y * s + width / 2, s - width, s - width);
    g.restore();
  }

  function drawOverlays(s, overlays) {
    const thin = Math.max(1, Math.round(s / 12));
    const thick = Math.max(2, Math.round(s / 7));
    for (const [x, y] of overlays.pendingCells) outline(x, y, s, OVERLAY.pending, thin, [Math.max(2, s / 5), Math.max(2, s / 7)]);
    if (overlays.previewCells.length > 0) {
      g.save();
      g.globalAlpha = 0.6;
      g.fillStyle = PREVIEW_FILL[overlays.previewFill] ?? OVERLAY.hover;
      for (const [x, y] of overlays.previewCells) g.fillRect(x * s, y * s, s, s);
      g.restore();
      for (const [x, y] of overlays.previewCells) outline(x, y, s, OVERLAY.hover, thin);
    }
    for (const [x, y] of overlays.rejectedCells) {
      outline(x, y, s, OVERLAY.rejected, thick);
      if (s >= 10) {
        // A diagonal cross as well, so a rejection is not shown by colour alone.
        g.save();
        g.strokeStyle = OVERLAY.rejected;
        g.lineWidth = thin;
        g.beginPath();
        g.moveTo(x * s + thick, y * s + thick);
        g.lineTo((x + 1) * s - thick, (y + 1) * s - thick);
        g.stroke();
        g.restore();
      }
    }
    if (overlays.hover !== null) {
      const { x, y } = overlays.hover;
      if (overlays.hoverKind === 'teleport') {
        outline(x, y, s, OVERLAY.teleport, thick);
        g.save();
        g.strokeStyle = OVERLAY.teleport;
        g.lineWidth = thin;
        g.beginPath();
        g.moveTo((x + 0.5) * s, y * s + thick);
        g.lineTo((x + 0.5) * s, (y + 1) * s - thick);
        g.moveTo(x * s + thick, (y + 0.5) * s);
        g.lineTo((x + 1) * s - thick, (y + 0.5) * s);
        g.stroke();
        g.restore();
      } else {
        outline(x, y, s, OVERLAY.hover, thick);
      }
    }
  }

  function drawAgents(snapshot, s, elapsed) {
    if (snapshot.agents === null) return;
    const power = snapshot.power;
    const { runner, viruses } = snapshot.agents;
    // Viruses first, the highest index at the bottom, so Virus 1 and then the Runner are on top.
    const order = viruses.map((agent, index) => ({ role: 'virus', agent, index })).reverse()
      .concat([{ role: 'runner', agent: runner, index: 0 }]);
    const labelled = viruses.length > 1;
    for (const { role, agent, index } of order) {
      const at = agentDrawPosition(snapshot, role, elapsed, index);
      if (role === 'runner' && agent.manual && agent.manualDirection !== null && agent.manualDirection !== 'STAY') {
        heading.runner = agent.manualDirection;
      }
      if (agent.frozen) drawFrozenFrame(g, at.x, at.y, s);
      if (role === 'runner') {
        drawRunner(g, at.x, at.y, s, { heading: heading.runner });
      } else {
        drawVirus(g, at.x, at.y, s, {
          vulnerable: agent.vulnerable, color: VIRUS_COLORS[index % VIRUS_COLORS.length], label: labelled ? index + 1 : null,
        });
      }
      if (agent.manual) drawManualArrows(g, at.x, at.y, s, agent.manualDirection ?? 'STAY');
      if (role === 'virus' && agent.vulnerable && power !== null && power.duration > 0) {
        drawCountdownRing(g, at.x, at.y, s, power.vulnerableTicksRemaining / power.duration);
        drawBadge(g, at.x, at.y, s, 'vulnerable');
      }
      if (agent.frozen) drawBadge(g, at.x, at.y, s, 'frozen');
      if (agent.manual) drawBadge(g, at.x, at.y, s, 'manual');
    }
  }

  /** The Runner's chevron points where it last moved (a Virus has no heading). */
  function updateHeadings(snapshot) {
    if (snapshot.agents === null) return;
    const a = snapshot.agents.runner;
    const dx = a.x - a.fromX;
    const dy = a.y - a.fromY;
    if (a.jump || (dx === 0 && dy === 0)) return;
    if (Math.abs(dx) >= Math.abs(dy)) heading.runner = dx > 0 ? 'RIGHT' : 'LEFT';
    else heading.runner = dy > 0 ? 'DOWN' : 'UP';
  }

  return {
    /**
     * Paints one frame. Returns true while a tween is still moving (the view asks for another frame).
     * @param {{ snapshot: import('../../model/render-snapshot.js').RenderSnapshot,
     *           layout: import('../../model/layout.js').MazeLayout, now: number, overlays: MazeOverlays }} frame
     */
    draw({ snapshot, layout, now, overlays }) {
      try {
        if (canvas.width !== layout.canvasWidth) canvas.width = layout.canvasWidth;
        if (canvas.height !== layout.canvasHeight) canvas.height = layout.canvasHeight;
        const s = layout.cellDevicePx;
        tiles.update(snapshot, s);
        g.imageSmoothingEnabled = false;
        g.drawImage(tiles.canvas, 0, 0);
        drawOverlays(s, overlays);
        if (snapshot.motionSerial !== lastSerial) {
          lastSerial = snapshot.motionSerial;
          tweenStart = now;
          updateHeadings(snapshot);
        }
        const elapsed = now - tweenStart;
        drawAgents(snapshot, s, elapsed);
        if (overlays.cursor !== null) {
          outline(overlays.cursor.x, overlays.cursor.y, s, OVERLAY.cursor, Math.max(2, Math.round(s / 6)), [Math.max(2, s / 4), Math.max(2, s / 8)]);
        }
        return isTweening(snapshot, elapsed);
      } catch (error) {
        onError(error);
        return false;
      }
    },
  };
}
