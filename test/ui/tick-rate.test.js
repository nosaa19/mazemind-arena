// FE-5: the actual tick rate is shown only when it is more than 10% below the target (AC-72).
import { describe, expect, it } from 'vitest';
import { BASE_TICKS_PER_SECOND, SPEEDS } from '../../engine/contract/constants.js';
import { isBelowTarget, tickRateDisplay, ticksPerSecondText } from '../../ui/model/tick-rate.js';

describe('isBelowTarget', () => {
  it('is false at exactly 10% below, true just beyond it, at every speed', () => {
    for (const speed of SPEEDS) {
      const target = BASE_TICKS_PER_SECOND * speed;
      expect(isBelowTarget({ targetPerSecond: target, actualPerSecond: target }), `${speed}× on target`).toBe(false);
      expect(isBelowTarget({ targetPerSecond: target, actualPerSecond: target * 0.9 }), `${speed}× at -10%`).toBe(false);
      expect(isBelowTarget({ targetPerSecond: target, actualPerSecond: target * 0.899 }), `${speed}× at -10.1%`).toBe(true);
      expect(isBelowTarget({ targetPerSecond: target, actualPerSecond: target * 1.5 }), `${speed}× above`).toBe(false);
    }
  });

  it('is false with no measurement yet', () => {
    expect(isBelowTarget({ targetPerSecond: 8, actualPerSecond: null })).toBe(false);
    expect(isBelowTarget({ targetPerSecond: 8, actualPerSecond: Number.NaN })).toBe(false);
    expect(isBelowTarget(null)).toBe(false);
  });
});

describe('tickRateDisplay', () => {
  it('shows the target always and the actual only when slow', () => {
    expect(tickRateDisplay({ targetPerSecond: 8, actualPerSecond: 7.9 })).toEqual({ target: '8 ticks/s', actual: null, slow: false });
    expect(tickRateDisplay({ targetPerSecond: 32, actualPerSecond: 20.04 })).toEqual({ target: '32 ticks/s', actual: '20.0 ticks/s', slow: true });
    expect(tickRateDisplay({ targetPerSecond: 2, actualPerSecond: 1 })).toEqual({ target: '2 ticks/s', actual: '1 ticks/s', slow: true });
  });

  it('formats fractional targets', () => {
    expect(ticksPerSecondText(BASE_TICKS_PER_SECOND * 0.25)).toBe('2 ticks/s');
    expect(ticksPerSecondText(0.55)).toBe('0.6 ticks/s');
  });
});
