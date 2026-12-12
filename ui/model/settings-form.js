// The Settings dialog (AC-15, AC-16; Reference D). Ranges come from SETTINGS_BOUNDS and the final check is the
// engine's validateSettings, so the form, the runtime and the record share one rule set.
//
// The form is editable only in Ready and Ended (controls.settings.editable); otherwise it is shown read-only. An
// invalid value is never applied: readSettingsForm returns an inline message per field that names the allowed
// range, and no patch.
import { SETTINGS_BOUNDS } from '../../engine/contract/constants.js';
import { validateSettings } from '../../engine/index.js';
import { formatInteger } from './format.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export const SETTINGS_FIELD_LABELS = Object.freeze({
  initialLives: 'Initial lives',
  maxTicks: 'Maximum ticks',
  virusCount: 'Number of Viruses',
  virusSpeedPercent: 'Virus speed (% of the Runner)',
  virusReleaseTicks: 'Virus release interval (ticks)',
  foodPoints: 'Food points',
  powerPelletsEnabled: 'Power pellets',
  pelletPoints: 'Pellet points',
  vulnerableTicks: 'Vulnerable ticks',
  virusCapturePoints: 'Virus capture points',
  decisionTimeoutMs: 'Decision timeout (ms)',
  seed: 'Seed',
});

/** Fields in SETTINGS_BOUNDS order. */
export const SETTINGS_FIELDS = Object.freeze(Object.keys(SETTINGS_BOUNDS));

/** 'boolean', 'integer', or 'integer_or_unlimited' (maxTicks: null means unlimited). */
export function fieldKind(field) {
  const bounds = SETTINGS_BOUNDS[field];
  if (bounds.boolean === true) return 'boolean';
  return bounds.nullable === true ? 'integer_or_unlimited' : 'integer';
}

/** The allowed range as text: "1–9", "100–100,000, or unlimited", "0–4,294,967,295". Null for a boolean. */
export function rangeText(field) {
  const bounds = SETTINGS_BOUNDS[field];
  if (bounds.boolean === true) return null;
  const range = `${formatInteger(bounds.min)}–${formatInteger(bounds.max)}`;
  return bounds.nullable === true ? `${range}, or unlimited` : range;
}

/**
 * The inline message for a field error (AC-15). It always names the allowed range.
 * @param {{ field: string, code?: string }} error   a SettingsFieldError or just a field
 */
export function fieldErrorMessage(error) {
  const field = error.field;
  if (!hasOwn(SETTINGS_BOUNDS, field)) return `${String(field)} is not a setting.`;
  const label = SETTINGS_FIELD_LABELS[field];
  const bounds = SETTINGS_BOUNDS[field];
  if (bounds.boolean === true) return `${label} must be on or off.`;
  const range = `from ${formatInteger(bounds.min)} to ${formatInteger(bounds.max)}`;
  return `${label} must be a whole number ${range}${bounds.nullable === true ? ', or unlimited' : ''}.`;
}

/** A setting value for display: maxTicks null → "unlimited", booleans → "on"/"off". */
export function settingValueText(field, value) {
  if (value === null && field === 'maxTicks') return 'unlimited';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'number') return field === 'seed' ? String(value) : formatInteger(value);
  return String(value);
}

/**
 * The fields to render, with their current values as form values: strings for numbers, booleans for checkboxes,
 * and for maxTicks a string plus `unlimited`.
 * @param {import('../../engine/contract/types.js').Settings} settings
 * @param {{ editable: boolean, lockedReason?: string | null }} access   from controlStates(view).settings
 */
export function settingsFormModel(settings, { editable, lockedReason = null }) {
  return SETTINGS_FIELDS.map((field) => {
    const kind = fieldKind(field);
    const bounds = SETTINGS_BOUNDS[field];
    const value = settings[field];
    return Object.freeze({
      field,
      label: SETTINGS_FIELD_LABELS[field],
      kind,
      min: bounds.boolean === true ? null : bounds.min,
      max: bounds.boolean === true ? null : bounds.max,
      range: rangeText(field),
      value: kind === 'boolean' ? value === true : (value === null ? '' : String(value)),
      unlimited: kind === 'integer_or_unlimited' ? value === null : null,
      readOnly: !editable,
      reason: editable ? null : lockedReason,
    });
  });
}

const NUMBER_TEXT = /^[+-]?\d+(\.\d+)?$/;

/** One form value → a Settings value, or undefined when it is not a number at all (reported as invalid). */
function parseValue(field, raw, unlimited) {
  const kind = fieldKind(field);
  if (kind === 'boolean') return typeof raw === 'boolean' ? raw : undefined;
  if (kind === 'integer_or_unlimited' && (unlimited === true || raw === null)) return null;
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return undefined;
  const text = raw.trim();
  return NUMBER_TEXT.test(text) ? Number(text) : undefined;
}

/**
 * Reads the submitted form against the current settings.
 * @param {Record<string, string | boolean | null>} values   form values by field; a missing field keeps its value.
 *   `maxTicksUnlimited: true` (or `maxTicks: null`) means unlimited.
 * @param {import('../../engine/contract/types.js').Settings} current
 * @returns {{ ok: true, patch: Partial<import('../../engine/contract/types.js').Settings> }
 *   | { ok: false, errors: Array<{ field: string, message: string }> }}
 *   The patch holds only the fields that change; an empty patch means nothing changed.
 */
export function readSettingsForm(values, current) {
  const next = { ...current };
  const unparsable = [];
  for (const field of SETTINGS_FIELDS) {
    const unlimited = field === 'maxTicks' ? values.maxTicksUnlimited : undefined;
    if (!hasOwn(values, field) && unlimited !== true) continue;
    const parsed = parseValue(field, hasOwn(values, field) ? values[field] : null, unlimited);
    if (parsed === undefined) unparsable.push(field);
    else next[field] = parsed;
  }
  const errors = new Map();
  for (const field of unparsable) errors.set(field, fieldErrorMessage({ field, code: 'invalid_value' }));
  const checked = validateSettings(next);
  if (!checked.ok) {
    for (const error of checked.errors) if (!errors.has(error.field)) errors.set(error.field, fieldErrorMessage(error));
  }
  if (errors.size > 0) {
    return { ok: false, errors: SETTINGS_FIELDS.filter((f) => errors.has(f)).map((field) => ({ field, message: errors.get(field) })) };
  }
  const patch = {};
  for (const field of SETTINGS_FIELDS) if (next[field] !== current[field]) patch[field] = next[field];
  return { ok: true, patch };
}

/**
 * Inline messages for a rejected `updateSettings` result (`invalid_settings {fields}`), so a value the runtime
 * refuses is explained the same way.
 * @param {{ code: string, details?: { fields?: Array<{ field: string, code: string }> } }} error
 */
export function settingsErrorMessages(error) {
  const fields = error?.details?.fields;
  if (!Array.isArray(fields)) return [];
  return fields.map((e) => ({ field: e.field, message: fieldErrorMessage(e) }));
}
