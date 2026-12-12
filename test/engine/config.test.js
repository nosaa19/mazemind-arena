// Config and settings validation (Reference D; AC-15, AC-16).
import { describe, expect, it } from 'vitest';
import { defaultConfig, SETTINGS_BOUNDS, validateSettings } from '../../engine/index.js';

const VALID_SETTINGS = Object.freeze({ ...defaultConfig(), seed: 12345 });
const NUMERIC_FIELDS = ['initialLives', 'maxTicks', 'foodPoints', 'pelletPoints', 'vulnerableTicks', 'virusCapturePoints',
  'decisionTimeoutMs', 'seed'];

const withField = (field, value) => ({ ...VALID_SETTINGS, [field]: value });

describe('defaultConfig (Reference D)', () => {
  it('has every default, in record key order', () => {
    const config = defaultConfig();
    expect(config).toEqual({
      initialLives: 3,
      maxTicks: 3000,
      virusCount: 4,
      virusSpeedPercent: 75,
      virusReleaseTicks: 8,
      foodPoints: 10,
      powerPelletsEnabled: true,
      pelletPoints: 50,
      vulnerableTicks: 40,
      virusCapturePoints: 200,
      decisionTimeoutMs: 50,
    });
    expect(Object.keys(config)).toEqual(['initialLives', 'maxTicks', 'virusCount', 'virusSpeedPercent', 'virusReleaseTicks',
      'foodPoints', 'powerPelletsEnabled', 'pelletPoints', 'vulnerableTicks', 'virusCapturePoints', 'decisionTimeoutMs']);
  });

  it('matches SETTINGS_BOUNDS defaults and has no seed (the seed is a setting, not config)', () => {
    const config = defaultConfig();
    for (const [field, value] of Object.entries(config)) expect(value).toBe(SETTINGS_BOUNDS[field].default);
    expect(config).not.toHaveProperty('seed');
  });

  it('returns a fresh object each call', () => {
    const a = defaultConfig();
    a.initialLives = 9;
    expect(defaultConfig().initialLives).toBe(3);
  });

  it('is accepted by validateSettings once a seed is added', () => {
    expect(validateSettings({ ...defaultConfig(), seed: 0 })).toEqual({ ok: true });
  });
});

describe('validateSettings (AC-15)', () => {
  it.each(NUMERIC_FIELDS)('%s: min and max are accepted', (field) => {
    const { min, max } = SETTINGS_BOUNDS[field];
    expect(validateSettings(withField(field, min))).toEqual({ ok: true });
    expect(validateSettings(withField(field, max))).toEqual({ ok: true });
  });

  it.each(NUMERIC_FIELDS)('%s: min−1 and max+1 are out_of_range, with the range in the error', (field) => {
    const { min, max } = SETTINGS_BOUNDS[field];
    for (const value of [min - 1, max + 1]) {
      expect(validateSettings(withField(field, value))).toEqual({ ok: false, errors: [{ field, code: 'out_of_range', min, max }] });
    }
  });

  it.each(NUMERIC_FIELDS)('%s: a non-integer is not_integer', (field) => {
    const { min, max } = SETTINGS_BOUNDS[field];
    expect(validateSettings(withField(field, min + 0.5))).toEqual({ ok: false, errors: [{ field, code: 'not_integer', min, max }] });
  });

  it.each(NUMERIC_FIELDS)('%s: a wrong type, NaN or a missing value is invalid_value', (field) => {
    const { min, max } = SETTINGS_BOUNDS[field];
    for (const value of ['10', true, Number.NaN, undefined, [], {}]) {
      expect(validateSettings(withField(field, value))).toEqual({ ok: false, errors: [{ field, code: 'invalid_value', min, max }] });
    }
    const missing = { ...VALID_SETTINGS };
    delete missing[field];
    expect(validateSettings(missing)).toEqual({ ok: false, errors: [{ field, code: 'invalid_value', min, max }] });
  });

  it('±Infinity is out_of_range', () => {
    expect(validateSettings(withField('foodPoints', Infinity)).errors[0].code).toBe('out_of_range');
    expect(validateSettings(withField('foodPoints', -Infinity)).errors[0].code).toBe('out_of_range');
  });

  it('maxTicks: null means unlimited; null is rejected for every other numeric field', () => {
    expect(validateSettings(withField('maxTicks', null))).toEqual({ ok: true });
    for (const field of NUMERIC_FIELDS.filter((f) => f !== 'maxTicks')) {
      expect(validateSettings(withField(field, null)).errors).toEqual([{ field, code: 'invalid_value', min: SETTINGS_BOUNDS[field].min, max: SETTINGS_BOUNDS[field].max }]);
    }
  });

  it('powerPelletsEnabled must be a boolean', () => {
    expect(validateSettings(withField('powerPelletsEnabled', true))).toEqual({ ok: true });
    expect(validateSettings(withField('powerPelletsEnabled', false))).toEqual({ ok: true });
    for (const value of [0, 1, 'true', null, undefined]) {
      expect(validateSettings(withField('powerPelletsEnabled', value)))
        .toEqual({ ok: false, errors: [{ field: 'powerPelletsEnabled', code: 'invalid_value', min: null, max: null }] });
    }
  });

  it('reports every failing field, in SETTINGS_BOUNDS order, and ignores unknown keys', () => {
    const result = validateSettings({ ...VALID_SETTINGS, seed: -5, initialLives: 0, decisionTimeoutMs: 5.5, extra: 'x' });
    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => [e.field, e.code])).toEqual([
      ['initialLives', 'out_of_range'],
      ['decisionTimeoutMs', 'not_integer'],
      ['seed', 'out_of_range'],
    ]);
    expect(validateSettings({ ...VALID_SETTINGS, extra: 'x' })).toEqual({ ok: true });
  });

  it('never throws for a non-object: every field is invalid_value', () => {
    for (const value of [null, undefined, 42, 'settings']) {
      const result = validateSettings(value);
      expect(result.ok).toBe(false);
      expect(result.errors.map((e) => e.field)).toEqual(Object.keys(SETTINGS_BOUNDS));
      expect(new Set(result.errors.map((e) => e.code))).toEqual(new Set(['invalid_value']));
    }
  });
});

describe('seed (AC-16)', () => {
  it.each([0, 1, 20261121, 2147483648, 4294967295])('accepts uint32 seed %i', (seed) => {
    expect(validateSettings(withField('seed', seed))).toEqual({ ok: true });
  });

  it.each([-1, 4294967296, 2 ** 53])('rejects %i as out_of_range', (seed) => {
    expect(validateSettings(withField('seed', seed)))
      .toEqual({ ok: false, errors: [{ field: 'seed', code: 'out_of_range', min: 0, max: 4294967295 }] });
  });

  it('rejects a fractional seed as not_integer', () => {
    expect(validateSettings(withField('seed', 1.5)).errors).toEqual([{ field: 'seed', code: 'not_integer', min: 0, max: 4294967295 }]);
  });
});
