// Agent sprites, original to MazeMind Arena (AC-14, AC-48, AC-56; CREDITS.md).
// - The Runner is a teal rhombus with a dark chevron pointing where it last moved.
// - A Virus is a core with eight knobbed spikes, its number on the core. Each Virus of a team has its own colour
//   (VIRUS_COLORS), and the number tells them apart without relying on colour.
// Neither is a round mouth or a ghost shape.
//
// States never rely on colour alone (AC-48, AC-71): each has a badge and a change of shape.
// - Frozen: an ice-blue square frame around the sprite, plus a snowflake badge at the top right.
// - Manual: four steering arrows around the sprite (the current heading filled), plus a direction-pad badge at
//   the top left.
// - Vulnerable (Virus): the Virus breaks up. It turns pale, a zig-zag crack splits its core, its knobs are gone, and
//   its spikes are snapped off at uneven lengths or missing, with two broken tips drifting loose (cells of 14 device
//   px and up). Plus a crack badge at the bottom right and a countdown ring that shrinks with the ticks left.
// Nothing blinks or pulses (WCAG 2.3.1: never more than 3 flashes a second).

export const SPRITE_COLORS = Object.freeze({
  runner: '#4fd1c5',
  runnerInk: '#0d2b29',
  virus: '#f06292',
  virusPale: '#f6b3c8',
  virusInk: '#3b1022',
  ice: '#a8dcff',
  badge: '#0d0f13',
  manual: '#ffcc33',
  ring: '#ffcc33',
  crack: '#ffffff',
});

/** One colour per Virus, by index: magenta, violet, coral, lime. */
export const VIRUS_COLORS = Object.freeze(['#f06292', '#9575cd', '#ff7043', '#9ccc65']);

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

const VIRUS_SPIKE_ANGLES = Object.freeze(Array.from({ length: 8 }, (_, i) => (Math.PI / 4) * i + Math.PI / 8));

// The broken Virus, spike by spike (the same eight angles as the whole Virus, clockwise from just below the right):
// how much of the spike is left (1 = whole but without its knob, 0 = snapped off at the core), and how far its
// broken tip has drifted sideways, in radians (0 = no loose tip). Deliberately uneven and lopsided, so the outline
// never reads as a ring of teeth, and no two whole spikes mirror each other.
const BROKEN_SPIKES = Object.freeze([
  { left: 0.55, drift: 0 }, // right, beside the crack badge
  { left: 0, drift: 0 }, // under the crack badge
  { left: 1, drift: 0 },
  { left: 0.45, drift: 0.28 },
  { left: 0, drift: 0 },
  { left: 1, drift: 0 },
  { left: 0.5, drift: -0.28 },
  { left: 1, drift: 0 },
]);

// The crack across the broken Virus's core, in core radii: the crack badge's zig-zag, top to bottom.
const CORE_CRACK = Object.freeze([[-0.15, -1.1], [0.3, -0.3], [-0.3, 0.2], [0.2, 1.1]]);

/**
 * A Virus at fractional cell coordinates (x, y); `vulnerable` changes its shape. `color` is its team colour and
 * `label` (for example "2") is drawn on its core when the cell is big enough.
 */
export function drawVirus(g, x, y, s, { vulnerable = false, color = SPRITE_COLORS.virus, label = null } = {}) {
  const cx = (x + 0.5) * s;
  const cy = (y + 0.5) * s;
  const r = s * 0.42;
  const core = r * 0.55;
  const spikeFrom = core * 0.95;
  if (vulnerable) {
    drawBrokenVirus(g, cx, cy, s, r, core, spikeFrom);
    drawCoreLabel(g, cx, cy, s, core, label);
    return;
  }
  const knob = Math.max(1, r * 0.13);
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = Math.max(1, s * 0.08);
  g.lineCap = 'round';
  for (const a of VIRUS_SPIKE_ANGLES) {
    const ox = Math.cos(a);
    const oy = Math.sin(a);
    g.beginPath();
    g.moveTo(cx + ox * spikeFrom, cy + oy * spikeFrom);
    g.lineTo(cx + ox * r, cy + oy * r);
    g.stroke();
    if (s >= 10) {
      g.beginPath();
      g.arc(cx + ox * r, cy + oy * r, knob, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.beginPath();
  g.arc(cx, cy, core, 0, Math.PI * 2);
  g.fill();
  g.restore();
  drawCoreLabel(g, cx, cy, s, core, label);
}

/** The Virus's number on its core, in dark ink; only from 14 device px cells up, where it stays legible. */
function drawCoreLabel(g, cx, cy, s, core, label) {
  if (label === null || label === undefined || s < 14) return;
  g.save();
  g.fillStyle = SPRITE_COLORS.virusInk;
  g.font = `bold ${Math.round(core * 1.5)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(label), cx, cy + core * 0.08);
  g.restore();
}

/**
 * The vulnerable Virus: the same core and spike angles, broken up. It is paler; a zig-zag crack splits the core;
 * the knobs are gone; spikes are snapped off at uneven lengths or missing, and two broken tips drift loose.
 */
function drawBrokenVirus(g, cx, cy, s, r, core, spikeFrom) {
  const reach = r - spikeFrom;
  const at = (a, d) => [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
  g.save();
  g.strokeStyle = SPRITE_COLORS.virusPale;
  g.fillStyle = SPRITE_COLORS.virusPale;
  g.lineWidth = Math.max(1, s * 0.065);
  g.lineCap = 'butt';
  BROKEN_SPIKES.forEach(({ left, drift }, i) => {
    const a = VIRUS_SPIKE_ANGLES[i];
    const snap = spikeFrom + reach * left;
    if (left > 0) {
      g.beginPath();
      g.moveTo(...at(a, spikeFrom));
      g.lineTo(...at(a, snap));
      g.stroke();
    }
    if (drift !== 0 && s >= 14) {
      // The broken-off tip: drifted sideways and tumbled, so it reads as a loose fragment, not a spike. It stays
      // where the tip was radially, so it never touches the countdown ring.
      const half = (r - snap) / 2;
      const [mx, my] = at(a + drift, snap + half);
      const tilt = a + drift + 0.8;
      g.beginPath();
      g.moveTo(mx - Math.cos(tilt) * half, my - Math.sin(tilt) * half);
      g.lineTo(mx + Math.cos(tilt) * half, my + Math.sin(tilt) * half);
      g.stroke();
    }
  });
  g.beginPath();
  g.arc(cx, cy, core, 0, Math.PI * 2);
  g.fill();
  g.clip();
  g.strokeStyle = SPRITE_COLORS.virusInk;
  g.lineWidth = Math.max(1, s * 0.06);
  g.lineJoin = 'miter';
  g.beginPath();
  CORE_CRACK.forEach(([u, v], k) => {
    if (k === 0) g.moveTo(cx + u * core, cy + v * core);
    else g.lineTo(cx + u * core, cy + v * core);
  });
  g.stroke();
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
