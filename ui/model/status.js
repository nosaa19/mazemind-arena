// The Game Status panel (AC-12, AC-16, AC-46, AC-72): label–value rows derived from one SessionView.
//
// The state is Ready, Running, "Pausing…", Paused, or Ended with its reason. In Ready there is no game yet, so the
// rows preview the next game from the settings and the working map (tick 0, the initial lives, all food left).
import { countFood } from '../../engine/index.js';
import { formatInteger, speedLabel } from './format.js';
import { tickRateDisplay } from './tick-rate.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/** Every END_REASONS entry. */
export const END_REASON_LABELS = Object.freeze({
  runner_out_of_lives: 'Runner out of lives',
  all_food_collected: 'All food collected',
  time_limit: 'Time limit reached',
  stopped_by_gm: 'Stopped by the GM',
});

export function endReasonLabel(reason) {
  return typeof reason === 'string' && hasOwn(END_REASON_LABELS, reason) ? END_REASON_LABELS[reason] : 'Ended';
}

/**
 * "Ready", "Running", "Pausing…", "Paused", "Ended — Runner out of lives" (AC-46, AC-12).
 * @param {import('../../engine/contract/types.js').SessionView} view
 */
export function lifecycleLabel(view) {
  switch (view.lifecycle) {
    case 'ready': return 'Ready';
    case 'running': return view.pausePending ? 'Pausing…' : 'Running';
    case 'paused': return 'Paused';
    case 'ended': return view.endReason === null ? 'Ended' : `Ended — ${endReasonLabel(view.endReason)}`;
    default: return String(view.lifecycle);
  }
}

/** A secondary line under the state, or null: agents booting before tick 0, or a step resolving. */
export function lifecycleDetail(view) {
  if (view.lifecycle === 'running' && view.starting) return 'Starting the algorithms…';
  if (view.lifecycle === 'paused' && view.stepInProgress) return 'Stepping…';
  return null;
}

function maxTicksText(maxTicks) {
  return maxTicks === null ? 'no limit' : formatInteger(maxTicks);
}

/**
 * @param {import('../../engine/contract/types.js').SessionView} view
 */
export function gameStatus(view) {
  const game = view.game;
  const settings = view.settings;
  let tick;
  let score;
  let lives;
  let food;
  let power;
  let viruses;
  if (game === null) {
    viruses = `${formatInteger(settings.virusCount)} · ${formatInteger(settings.virusSpeedPercent)}% speed`;
    const total = countFood(view.workingMap.map);
    tick = `0 / ${maxTicksText(settings.maxTicks)}`;
    score = '0';
    lives = formatInteger(settings.initialLives);
    food = `${formatInteger(total)} / ${formatInteger(total)}`;
    power = settings.powerPelletsEnabled ? 'On' : 'Off';
  } else {
    tick = `${formatInteger(game.tick)} / ${maxTicksText(game.maxTicks)}`;
    score = formatInteger(game.score);
    lives = formatInteger(game.lives);
    food = `${formatInteger(game.foodRemaining)} / ${formatInteger(game.foodTotal)}`;
    const out = game.viruses.filter((v) => v.releaseInTicks === 0).length;
    viruses = `${formatInteger(out)} of ${formatInteger(game.viruses.length)} out · ${formatInteger(game.virusSpeedPercent)}% speed`;
    if (!game.power.enabled) power = 'Off';
    else if (game.power.vulnerableTicksRemaining > 0) power = `On — Viruses vulnerable, ${formatInteger(game.power.vulnerableTicksRemaining)} ticks left`;
    else power = 'On';
  }
  const rate = tickRateDisplay(view.tickRate);
  return Object.freeze({
    state: lifecycleLabel(view),
    stateDetail: lifecycleDetail(view),
    lifecycle: view.lifecycle,
    pausing: view.lifecycle === 'running' && view.pausePending,
    tick,
    score,
    lives,
    food,
    speed: speedLabel(view.speed),
    // The seed is shown as plain digits so it can be copied into the settings as it is (AC-16).
    seed: String(settings.seed),
    power,
    viruses,
    targetRate: rate.target,
    actualRate: view.lifecycle === 'running' ? rate.actual : null,
  });
}
