// QA-3: the Virus sprite, whole and vulnerable (AC-14, AC-48, AC-56). The vulnerable Virus must read as the same
// Virus, broken: never a ring of even, uniform teeth (the "pink cog"), and never relying on colour alone.
// Canvas calls are recorded by a minimal fake 2D context; there is no DOM or canvas package in the test run.
import { describe, expect, it, vi } from 'vitest';
import { drawVirus, SPRITE_COLORS } from '../../ui/dom/render/sprites.js';

/** A fake CanvasRenderingContext2D that records each stroke, fill and clip with its path and style. */
function recorder() {
  const ops = [];
  const state = { strokeStyle: '#000000', fillStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter' };
  const stack = [];
  let path = [];
  const g = {
    ops,
    depth: () => stack.length,
    save() { stack.push({ ...state }); },
    restore() { Object.assign(state, stack.pop()); },
    beginPath() { path = []; },
    moveTo(x, y) { path.push({ k: 'M', x, y }); },
    lineTo(x, y) { path.push({ k: 'L', x, y }); },
    arc(x, y, r) { path.push({ k: 'A', x, y, r }); },
    stroke() { ops.push({ op: 'stroke', path, style: state.strokeStyle, width: state.lineWidth, cap: state.lineCap }); },
    fill() { ops.push({ op: 'fill', path, style: state.fillStyle }); },
    clip() { ops.push({ op: 'clip', path }); },
  };
  for (const key of Object.keys(state)) {
    Object.defineProperty(g, key, { get: () => state[key], set: (v) => { state[key] = v; } });
  }
  return g;
}

/** Draws the Virus in cell (0, 0) at s device px and returns the recorded operations plus its geometry. */
function draw(s, vulnerable) {
  const g = recorder();
  drawVirus(g, 0, 0, s, { vulnerable });
  expect(g.depth()).toBe(0);
  const r = s * 0.42;
  const core = r * 0.55;
  return { ops: g.ops, c: s / 2, r, core, spikeFrom: core * 0.95 };
}

const SPIKE_ANGLES = Array.from({ length: 8 }, (_, i) => (Math.PI / 4) * i + Math.PI / 8);
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

/** Radial spikes: a stroked segment that starts on the core at one of the eight angles and runs straight out. */
function radialSpikes({ ops, c, spikeFrom }) {
  const out = [];
  for (const o of ops) {
    if (o.op !== 'stroke' || o.path.length !== 2) continue;
    const [m, l] = o.path;
    const a0 = Math.atan2(m.y - c, m.x - c);
    const i = SPIKE_ANGLES.findIndex((a) => near(Math.cos(a), Math.cos(a0)) && near(Math.sin(a), Math.sin(a0)));
    const d0 = Math.hypot(m.x - c, m.y - c);
    const d1 = Math.hypot(l.x - c, l.y - c);
    const a1 = Math.atan2(l.y - c, l.x - c);
    if (i >= 0 && near(d0, spikeFrom) && near(Math.cos(a1), Math.cos(a0)) && near(Math.sin(a1), Math.sin(a0))) out.push({ i, to: d1 });
  }
  return out;
}

const SIZES = [9, 11, 13, 14, 18, 22, 27, 28, 35, 44, 56];

describe('the whole Virus (unchanged by QA-3)', () => {
  it('has eight knobbed spikes around a filled magenta core', () => {
    const v = draw(22, false);
    const spikes = radialSpikes(v);
    expect(spikes.map((sp) => sp.i)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const sp of spikes) expect(sp.to).toBeCloseTo(v.r, 9);
    const fills = v.ops.filter((o) => o.op === 'fill');
    expect(fills).toHaveLength(9); // eight knobs and the core
    expect(fills.at(-1).path).toEqual([{ k: 'A', x: v.c, y: v.c, r: v.core }]);
    for (const knob of fills.slice(0, 8)) expect(knob.path[0].r).toBeCloseTo(Math.max(1, v.r * 0.13), 9);
    expect(new Set(v.ops.map((o) => o.style))).toEqual(new Set([SPRITE_COLORS.virus]));
    expect(v.ops.some((o) => o.op === 'clip')).toBe(false);
  });

  it('drops the knobs below 10 px cells', () => {
    expect(draw(9, false).ops.filter((o) => o.op === 'fill')).toHaveLength(1);
  });
});

describe('the vulnerable Virus (QA-3: broken, not a cog)', () => {
  it('is pale, with a filled core split by an ink crack clipped to the core', () => {
    for (const s of SIZES) {
      const v = draw(s, true);
      const coreArc = [{ k: 'A', x: v.c, y: v.c, r: v.core }];
      const fills = v.ops.filter((o) => o.op === 'fill');
      expect(fills, `${s} px: only the core is filled, so no knob is left`).toEqual([{ op: 'fill', path: coreArc, style: SPRITE_COLORS.virusPale }]);
      const clip = v.ops.findIndex((o) => o.op === 'clip');
      expect(v.ops[clip].path).toEqual(coreArc);
      const crack = v.ops.slice(clip + 1);
      expect(crack).toHaveLength(1);
      expect(crack[0]).toMatchObject({ op: 'stroke', style: SPRITE_COLORS.virusInk });
      expect(crack[0].path.length, 'a zig-zag, not a straight cut').toBeGreaterThanOrEqual(4);
      for (const o of v.ops.slice(0, clip)) expect(o.style).toBe(SPRITE_COLORS.virusPale);
      expect(v.ops.some((o) => o.style === SPRITE_COLORS.virus)).toBe(false);
    }
  });

  it('keeps the spike angles but breaks them unevenly, so the outline is never a ring of uniform teeth', () => {
    for (const s of SIZES) {
      const v = draw(s, true);
      const spikes = radialSpikes(v);
      const present = new Set(spikes.map((sp) => sp.i));
      expect(8 - present.size, `${s} px: some spikes are missing`).toBeGreaterThanOrEqual(2);
      const lengths = new Set(spikes.map((sp) => Math.round(((sp.to - v.spikeFrom) / (v.r - v.spikeFrom)) * 100)));
      expect(lengths.size, `${s} px: spike lengths vary`).toBeGreaterThanOrEqual(3);
      expect(spikes.filter((sp) => near(sp.to, v.r)).length, `${s} px: some spikes are still whole, so it is still the Virus`).toBeGreaterThanOrEqual(2);
      const shortest = Math.min(...spikes.map((sp) => sp.to - v.spikeFrom));
      expect(shortest / (v.r - v.spikeFrom)).toBeLessThanOrEqual(0.6);
      for (const o of v.ops.filter((x) => x.op === 'stroke' && x.style === SPRITE_COLORS.virusPale)) {
        expect(o.width, `${s} px: no stroke is thicker than the whole Virus's spikes`).toBeLessThanOrEqual(Math.max(1, s * 0.08));
      }
    }
  });

  it('shows two loose broken tips from 14 device px, and none below', () => {
    const loose = (s) => {
      const v = draw(s, true);
      const radial = radialSpikes(v).length;
      const strokes = v.ops.filter((o) => o.op === 'stroke' && o.style === SPRITE_COLORS.virusPale).length;
      return strokes - radial;
    };
    for (const s of [9, 11, 13]) expect(loose(s), `${s} px`).toBe(0);
    for (const s of [14, 22, 28, 44, 56]) expect(loose(s), `${s} px`).toBe(2);
  });

  it('stays inside the countdown ring at every size, so the ring is never touched', () => {
    /** The farthest corner of a butt-capped stroke from the centre. */
    const reach = (o, c) => {
      let far = 0;
      for (let k = 1; k < o.path.length; k += 1) {
        const [a, b] = [o.path[k - 1], o.path[k]];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const nx = (-(b.y - a.y) / len) * (o.width / 2);
        const ny = ((b.x - a.x) / len) * (o.width / 2);
        for (const p of [a, b]) for (const k2 of [1, -1]) far = Math.max(far, Math.hypot(p.x + k2 * nx - c, p.y + k2 * ny - c));
      }
      return far;
    };
    for (const s of SIZES) {
      const v = draw(s, true);
      const ringInner = s * 0.48 - Math.max(1, s * 0.07) / 2;
      // The crack is clipped to the core, so only the spikes and the loose tips can reach outwards.
      for (const o of v.ops.filter((x) => x.op === 'stroke' && x.style === SPRITE_COLORS.virusPale)) {
        expect(o.cap).toBe('butt');
        expect(reach(o, v.c), `${s} px`).toBeLessThan(ringInner);
      }
    }
  });

  it('differs from the whole Virus by shape, not only colour (AC-48)', () => {
    const shape = (ops) => ops.map(({ op, path }) => ({ op, path }));
    for (const s of SIZES) expect(shape(draw(s, true).ops)).not.toEqual(shape(draw(s, false).ops));
  });

  it('is drawn the same way every time and never reads the clock (nothing blinks or pulses)', () => {
    const now = vi.spyOn(Date, 'now');
    const perf = vi.spyOn(performance, 'now');
    const first = draw(28, true).ops;
    const again = draw(28, true).ops;
    expect(again).toEqual(first);
    expect(now).not.toHaveBeenCalled();
    expect(perf).not.toHaveBeenCalled();
  });
});
