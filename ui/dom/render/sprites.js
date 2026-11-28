// Agent sprites, original to MazeMind Arena (AC-14, AC-48, AC-56; CREDITS.md).
// - The Runner is a teal rhombus with a dark chevron pointing where it last moved.
// - The Virus is a magenta core with eight knobbed spikes.
// Neither is a round mouth or a ghost shape.
//
// States never rely on colour alone (AC-48, AC-71): each has a badge and a change of shape.
// - Frozen: an ice-blue square frame around the sprite, plus a snowflake badge at the top right.
// - Manual: four steering arrows around the sprite (the current heading filled), plus a direction-pad badge at
//   the top left.
// - Vulnerable (Virus): the core turns hollow and the spikes retract into short stubs, plus a crack badge at the
//   bottom right and a countdown ring that shrinks with the ticks left.
// Nothing blinks or pulses (WCAG 2.3.1: never more than 3 flashes a second).

export const SPRITE_COLORS = Object.freeze({
  runner: '#4fd1c5',
  runnerInk: '#0d2b29',
  virus: '#f06292',
  virusPale: '#f6b3c8',
  ice: '#a8dcff',
  badge: '#0d0f13',
  manual: '#ffcc33',
  ring: '#ffcc33',
  crack: '#ffffff',
});

const HEADING_ANGLE = Object.freeze({ RIGHT: 0, DOWN: Math.PI / 2, LEFT: Math.PI, UP: -Math.PI / 2 });

function rhombus(g, cx, cy, r) {
  g.beginPath();
  g.moveTo(cx, cy - r);
  g.lineTo(cx + r, cy);
  g.lineTo(cx, cy + r);
  g.lineTo(cx - r, cy);
  g.closePath();
}

/** The Runner at fractional cell coordinates (x, y). */
export function drawRunner(g, x, y, s, { heading = 'RIGHT' } = {}) {
  const cx = (x + 0.5) * s;
  const cy = (y + 0.5) * s;
  const r = s * 0.42;
  rhombus(g, cx, cy, r);
  g.fillStyle = SPRITE_COLORS.runner;
  g.fill();
  if (s < 8) return;
  // The chevron: where the Runner is heading.
  const a = HEADING_ANGLE[heading] ?? 0;
  const k = r * 0.38;
  g.save();
  g.translate(cx, cy);
  g.rotate(a);
  g.strokeStyle = SPRITE_COLORS.runnerInk;
  g.lineWidth = Math.max(1, s * 0.09);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(-k * 0.6, -k);
  g.lineTo(k * 0.6, 0);
  g.lineTo(-k * 0.6, k);
  g.stroke();
  g.restore();
}

/** The Virus at fractional cell coordinates (x, y); `vulnerable` changes its shape. */
export function drawVirus(g, x, y, s, { vulnerable = false } = {}) {
  const cx = (x + 0.5) * s;
  const cy = (y + 0.5) * s;
  const r = s * 0.42;
  const core = r * 0.55;
  const spikeFrom = core * 0.95;
  const spikeTo = vulnerable ? r * 0.72 : r;
  const knob = Math.max(1, vulnerable ? 0 : r * 0.13);
  g.save();
  g.strokeStyle = vulnerable ? SPRITE_COLORS.virusPale : SPRITE_COLORS.virus;
  g.fillStyle = g.strokeStyle;
  g.lineWidth = Math.max(1, s * (vulnerable ? 0.12 : 0.08));
  g.lineCap = 'round';
  for (let i = 0; i < 8; i += 1) {
    const a = (Math.PI / 4) * i + Math.PI / 8;
    const ox = Math.cos(a);
    const oy = Math.sin(a);
    g.beginPath();
    g.moveTo(cx + ox * spikeFrom, cy + oy * spikeFrom);
    g.lineTo(cx + ox * spikeTo, cy + oy * spikeTo);
    g.stroke();
    if (!vulnerable && s >= 10) {
      g.beginPath();
      g.arc(cx + ox * spikeTo, cy + oy * spikeTo, knob, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.beginPath();
  g.arc(cx, cy, core, 0, Math.PI * 2);
  if (vulnerable) {
    // Hollow: the core is an outline, so the change does not depend on colour.
    g.lineWidth = Math.max(1, s * 0.1);
    g.stroke();
  } else {
    g.fill();
  }
  g.restore();
}

/** The frozen shape change: an ice frame around the sprite. */
export function drawFrozenFrame(g, x, y, s) {
  const px = x * s;
  const py = y * s;
  const w = Math.max(1, Math.round(s * 0.08));
  g.save();
  g.strokeStyle = SPRITE_COLORS.ice;
  g.lineWidth = w;
  g.strokeRect(px + w / 2 + 0.5, py + w / 2 + 0.5, s - w - 1, s - w - 1);
  g.restore();
}

/** The manual shape change: four small steering arrows, the current heading filled. */
export function drawManualArrows(g, x, y, s, heading) {
  if (s < 9) return;
  const cx = (x + 0.5) * s;
  const cy = (y + 0.5) * s;
  const d = s * 0.47;
  const t = Math.max(1.5, s * 0.08);
  g.save();
  g.strokeStyle = SPRITE_COLORS.manual;
  g.fillStyle = SPRITE_COLORS.manual;
  g.lineWidth = Math.max(1, s * 0.04);
  for (const [name, angle] of Object.entries(HEADING_ANGLE)) {
    g.save();
    g.translate(cx, cy);
    g.rotate(angle);
    g.beginPath();
    g.moveTo(d, 0);
    g.lineTo(d - t, -t);
    g.lineTo(d - t, t);
    g.closePath();
    if (name === heading) g.fill();
    else g.stroke();
    g.restore();
  }
  g.restore();
}

/** The Vulnerable countdown ring: a steady arc for the share of vulnerable ticks left. */
export function drawCountdownRing(g, x, y, s, fraction) {
  const f = Math.min(1, Math.max(0, fraction));
  if (f <= 0) return;
  const cx = (x + 0.5) * s;
  const cy = (y + 0.5) * s;
  g.save();
  g.strokeStyle = SPRITE_COLORS.ring;
  g.lineWidth = Math.max(1, s * 0.07);
  g.beginPath();
  g.arc(cx, cy, s * 0.48, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f);
  g.stroke();
  g.restore();
}

function badgeCircle(g, bx, by, r, fill) {
  g.beginPath();
  g.arc(bx, by, r, 0, Math.PI * 2);
  g.fillStyle = SPRITE_COLORS.badge;
  g.fill();
  g.lineWidth = Math.max(1, r * 0.3);
  g.strokeStyle = fill;
  g.stroke();
}

/**
 * A state badge in one corner of the cell. Glyphs: 'frozen' (snowflake), 'manual' (direction pad),
 * 'vulnerable' (crack). Drawn down to 9 px cells, below the smallest size the layout allows a 31×31 map at
 * 1280×600 (11 px, risk R7), so every state always has its badge as well as its shape change (AC-48).
 */
export function drawBadge(g, x, y, s, kind) {
  if (s < 9) return;
  const r = Math.max(3, s * 0.2);
  const corner = { frozen: [1, -1], manual: [-1, -1], vulnerable: [1, 1] }[kind];
  if (corner === undefined) return;
  const bx = (x + 0.5) * s + corner[0] * (s * 0.5 - r * 0.6);
  const by = (y + 0.5) * s + corner[1] * (s * 0.5 - r * 0.6);
  const color = kind === 'frozen' ? SPRITE_COLORS.ice : (kind === 'manual' ? SPRITE_COLORS.manual : SPRITE_COLORS.crack);
  g.save();
  badgeCircle(g, bx, by, r, color);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = Math.max(1, r * 0.22);
  g.lineCap = 'round';
  const k = r * 0.55;
  g.beginPath();
  if (kind === 'frozen') {
    for (let i = 0; i < 3; i += 1) {
      const a = (Math.PI / 3) * i + Math.PI / 2;
      g.moveTo(bx - Math.cos(a) * k, by - Math.sin(a) * k);
      g.lineTo(bx + Math.cos(a) * k, by + Math.sin(a) * k);
    }
    g.stroke();
  } else if (kind === 'manual') {
    g.fillRect(bx - k, by - k * 0.3, 2 * k, k * 0.6);
    g.fillRect(bx - k * 0.3, by - k, k * 0.6, 2 * k);
  } else {
    g.moveTo(bx - k * 0.2, by - k);
    g.lineTo(bx + k * 0.3, by - k * 0.2);
    g.lineTo(bx - k * 0.3, by + k * 0.2);
    g.lineTo(bx + k * 0.2, by + k);
    g.stroke();
  }
  g.restore();
}
