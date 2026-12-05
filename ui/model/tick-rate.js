// The actual tick rate (AC-72): Game Status shows the actual ticks per second only when it is more than 10% below
// the target, for example when algorithms are slow or the tab is in the background.
import { formatDecimal } from './format.js';

/** "More than 10% below": actual < 90% of target. Compared as actual × 10 < target × 9 to avoid float edges. */
export function isBelowTarget(tickRate) {
  if (tickRate === null || typeof tickRate !== 'object') return false;
  const { targetPerSecond: target, actualPerSecond: actual } = tickRate;
  if (typeof actual !== 'number' || !Number.isFinite(actual) || typeof target !== 'number' || target <= 0) return false;
  return actual * 10 < target * 9;
}

/** "8 ticks/s", "0.5 ticks/s" (whole numbers without a decimal). */
export function ticksPerSecondText(rate) {
  const text = Number.isInteger(rate) ? String(rate) : formatDecimal(rate, 1);
  return `${text} ticks/s`;
}

/**
 * @param {{ targetPerSecond: number, actualPerSecond: number | null }} tickRate   SessionView.tickRate
 * @returns {{ target: string, actual: string | null, slow: boolean }}
 */
export function tickRateDisplay(tickRate) {
  const slow = isBelowTarget(tickRate);
  return Object.freeze({
    target: ticksPerSecondText(tickRate.targetPerSecond),
    actual: slow ? ticksPerSecondText(tickRate.actualPerSecond) : null,
    slow,
  });
}
