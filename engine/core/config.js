// Game configuration and settings validation (Reference D; AC-15, AC-16). Ranges come from SETTINGS_BOUNDS,
// so the runtime and the UI settings form share one source of truth.
import { SETTINGS_BOUNDS } from '../contract/constants.js';

/** GameConfig keys in record order (api-contract §G). `seed` is a setting, not part of GameConfig. */
const CONFIG_FIELDS = Object.freeze(['initialLives', 'maxTicks', 'virusCount', 'virusSpeedPercent', 'virusReleaseTicks',
  'foodPoints', 'powerPelletsEnabled', 'pelletPoints', 'vulnerableTicks', 'virusCapturePoints', 'decisionTimeoutMs']);

/** Settings keys in SETTINGS_BOUNDS order; errors are reported in this order. */
const SETTINGS_FIELDS = Object.freeze(Object.keys(SETTINGS_BOUNDS));

/**
 * Reference D defaults.
 * @returns {import('../contract/types.js').GameConfig}
 */
export function defaultConfig() {
  const config = {};
  for (const field of CONFIG_FIELDS) config[field] = SETTINGS_BOUNDS[field].default;
  return /** @type {import('../contract/types.js').GameConfig} */ (config);
}

/**
 * Checks every Settings field against SETTINGS_BOUNDS. Unknown keys are ignored; a missing field is invalid.
 * Codes: `invalid_value` (wrong type, NaN, missing), `not_integer` (fractional), `out_of_range` (outside
 * [min, max], including ±Infinity). `maxTicks: null` means unlimited; `seed` is a uint32.
 *
 * @param {import('../contract/types.js').Settings} settings
 * @returns {{ ok: true } | { ok: false, errors: import('../contract/types.js').SettingsFieldError[] }}
 */
export function validateSettings(settings) {
  const source = settings !== null && typeof settings === 'object' ? settings : {};
  const errors = [];
  for (const field of SETTINGS_FIELDS) {
    const bounds = SETTINGS_BOUNDS[field];
    const value = Object.prototype.hasOwnProperty.call(source, field) ? source[field] : undefined;
    const code = fieldErrorCode(bounds, value);
    if (code !== null) {
      const numeric = bounds.boolean !== true;
      errors.push({ field, code, min: numeric ? bounds.min : null, max: numeric ? bounds.max : null });
    }
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

function fieldErrorCode(bounds, value) {
  if (bounds.boolean === true) return typeof value === 'boolean' ? null : 'invalid_value';
  if (bounds.nullable === true && value === null) return null;
  if (typeof value !== 'number' || Number.isNaN(value)) return 'invalid_value';
  if (value === Infinity || value === -Infinity) return 'out_of_range';
  if (!Number.isInteger(value)) return 'not_integer';
  return value < bounds.min || value > bounds.max ? 'out_of_range' : null;
}
