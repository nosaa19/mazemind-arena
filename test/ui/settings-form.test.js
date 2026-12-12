// FE-5: the settings form — inline messages that name the allowed range, nothing applied when invalid (AC-15, AC-16).
import { describe, expect, it } from 'vitest';
import { SETTINGS_BOUNDS } from '../../engine/contract/constants.js';
import { defaultConfig } from '../../engine/index.js';
import {
  fieldErrorMessage, fieldKind, rangeText, readSettingsForm, SETTINGS_FIELD_LABELS, SETTINGS_FIELDS, settingsErrorMessages,
  settingsFormModel, settingValueText,
} from '../../ui/model/settings-form.js';
import { createTestSession } from '../support/fake-time.js';

const CURRENT = Object.freeze({ ...defaultConfig(), seed: 20261121 });

describe('fields', () => {
  it('cover every SETTINGS_BOUNDS entry, in order, with a label and kind', () => {
    expect(SETTINGS_FIELDS).toEqual(Object.keys(SETTINGS_BOUNDS));
    for (const field of SETTINGS_FIELDS) expect(typeof SETTINGS_FIELD_LABELS[field]).toBe('string');
    expect(fieldKind('powerPelletsEnabled')).toBe('boolean');
    expect(fieldKind('maxTicks')).toBe('integer_or_unlimited');
    expect(fieldKind('seed')).toBe('integer');
  });

  it('state the allowed ranges', () => {
    expect(rangeText('initialLives')).toBe('1–9');
    expect(rangeText('maxTicks')).toBe('100–100,000, or unlimited');
    expect(rangeText('decisionTimeoutMs')).toBe('10–1,000');
    expect(rangeText('seed')).toBe('0–4,294,967,295');
    expect(rangeText('powerPelletsEnabled')).toBeNull();
  });

  it('render the current values, read-only outside Ready and Ended', () => {
    const model = settingsFormModel({ ...CURRENT, maxTicks: null }, { editable: false, lockedReason: 'Settings can be changed in Ready or Ended' });
    const byField = Object.fromEntries(model.map((f) => [f.field, f]));
    expect(byField.initialLives).toMatchObject({ value: '3', min: 1, max: 9, range: '1–9', readOnly: true });
    expect(byField.maxTicks).toMatchObject({ value: '', unlimited: true });
    expect(byField.powerPelletsEnabled).toMatchObject({ value: true, min: null, unlimited: null });
    expect(byField.seed.value).toBe('20261121');
    expect(model.every((f) => f.reason === 'Settings can be changed in Ready or Ended')).toBe(true);
    expect(settingsFormModel(CURRENT, { editable: true }).every((f) => !f.readOnly && f.reason === null)).toBe(true);
  });
});

describe('inline messages name the allowed range (AC-15)', () => {
  it('for every numeric field and code', () => {
    for (const field of SETTINGS_FIELDS) {
      if (fieldKind(field) === 'boolean') continue;
      const { min, max } = SETTINGS_BOUNDS[field];
      for (const code of ['out_of_range', 'not_integer', 'invalid_value']) {
        const message = fieldErrorMessage({ field, code, min, max });
        expect(message).toContain(SETTINGS_FIELD_LABELS[field]);
        expect(message.replace(/,/g, '')).toContain(`from ${min} to ${max}`);
      }
    }
    expect(fieldErrorMessage({ field: 'maxTicks', code: 'out_of_range' })).toBe('Maximum ticks must be a whole number from 100 to 100,000, or unlimited.');
    expect(fieldErrorMessage({ field: 'seed', code: 'out_of_range' })).toBe('Seed must be a whole number from 0 to 4,294,967,295.');
    expect(fieldErrorMessage({ field: 'powerPelletsEnabled', code: 'invalid_value' })).toBe('Power pellets must be on or off.');
  });
});

describe('readSettingsForm', () => {
  it('rejects out-of-range, fractional and non-numeric values, and applies nothing', () => {
    const result = readSettingsForm({ initialLives: '10', foodPoints: '2.5', pelletPoints: 'lots', decisionTimeoutMs: '' }, CURRENT);
    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.field)).toEqual(['initialLives', 'foodPoints', 'pelletPoints', 'decisionTimeoutMs']);
    expect(result.errors[0].message).toBe('Initial lives must be a whole number from 1 to 9.');
    expect(result).not.toHaveProperty('patch');
  });

  it('returns only the fields that change', () => {
    expect(readSettingsForm({ initialLives: '5', foodPoints: '10' }, CURRENT)).toEqual({ ok: true, patch: { initialLives: 5 } });
    expect(readSettingsForm({}, CURRENT)).toEqual({ ok: true, patch: {} });
    expect(readSettingsForm({ initialLives: ' 3 ' }, CURRENT)).toEqual({ ok: true, patch: {} });
  });

  it('reads unlimited maximum ticks and booleans', () => {
    expect(readSettingsForm({ maxTicks: '3000', maxTicksUnlimited: true }, CURRENT).patch).toEqual({ maxTicks: null });
    expect(readSettingsForm({ maxTicks: null }, CURRENT).patch).toEqual({ maxTicks: null });
    expect(readSettingsForm({ maxTicks: '100000', maxTicksUnlimited: false }, { ...CURRENT, maxTicks: null }).patch).toEqual({ maxTicks: 100000 });
    expect(readSettingsForm({ maxTicks: '99' }, CURRENT).errors[0].field).toBe('maxTicks');
    expect(readSettingsForm({ powerPelletsEnabled: false }, CURRENT).patch).toEqual({ powerPelletsEnabled: false });
    expect(readSettingsForm({ powerPelletsEnabled: 'yes' }, CURRENT).ok).toBe(false);
  });

  it('accepts seeds 0 and 4294967295 and rejects one past the end (AC-16)', () => {
    expect(readSettingsForm({ seed: '0' }, CURRENT).patch).toEqual({ seed: 0 });
    expect(readSettingsForm({ seed: '4294967295' }, CURRENT).patch).toEqual({ seed: 4294967295 });
    expect(readSettingsForm({ seed: '4294967296' }, CURRENT).errors).toEqual([{ field: 'seed', message: 'Seed must be a whole number from 0 to 4,294,967,295.' }]);
    expect(readSettingsForm({ seed: '-1' }, CURRENT).ok).toBe(false);
  });
});

describe('with a real session', () => {
  it('a valid patch applies; the runtime refusal of an invalid one maps to the same inline messages', () => {
    const t = createTestSession();
    const current = t.view().settings;
    const form = readSettingsForm({ initialLives: '7', seed: '0' }, current);
    expect(t.session.updateSettings(form.patch)).toEqual({ ok: true });
    expect(t.view().settings).toMatchObject({ initialLives: 7, seed: 0 });

    const refused = t.session.updateSettings({ vulnerableTicks: 0 });
    expect(refused.error.code).toBe('invalid_settings');
    expect(settingsErrorMessages(refused.error)).toEqual([{ field: 'vulnerableTicks', message: 'Vulnerable ticks must be a whole number from 1 to 500.' }]);
    expect(t.view().settings.vulnerableTicks).toBe(40);
    expect(settingsErrorMessages({ code: 'invalid_state' })).toEqual([]);
  });
});

describe('settingValueText', () => {
  it('formats values for the log', () => {
    expect(settingValueText('maxTicks', null)).toBe('unlimited');
    expect(settingValueText('maxTicks', 3000)).toBe('3,000');
    expect(settingValueText('seed', 4294967295)).toBe('4294967295');
    expect(settingValueText('powerPelletsEnabled', true)).toBe('on');
  });
});
