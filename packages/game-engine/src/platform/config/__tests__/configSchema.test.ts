import { describe, expect, it } from 'vitest';

import {
  type ConfigValidationIssue,
  describeCountRange,
  type GameConfigSchema,
  isConfig,
  isSameConfig,
  isValidConfig,
  stageLimitField,
  validateConfig,
  validateConfigFieldValue,
} from '../configSchema';

it('accepts unlimited or whole seconds in the stage limit range only', () => {
  const field = stageLimitField('阶段限时');
  for (const value of [null, 30, 61, 180]) {
    expect(validateConfigFieldValue(field, value)).toBeNull();
  }
  for (const value of [undefined, 0, 29, 30.5, 181, '60', false]) {
    expect(validateConfigFieldValue(field, value)).not.toBeNull();
  }
});

interface SampleConfig {
  readonly numberOfPlayers: number;
  readonly hasBlank: boolean;
  readonly mode: 'public' | 'secret';
  readonly timerSeconds: 30 | 60 | null;
  readonly rounds: 2;
  readonly packs: readonly ('short' | 'long' | 'odd')[];
}

const SAMPLE_SCHEMA: GameConfigSchema<SampleConfig> = {
  fields: {
    numberOfPlayers: { kind: 'count', label: '玩家人数', min: 4, max: 12 },
    hasBlank: { kind: 'toggle', label: '白板' },
    mode: {
      kind: 'choice',
      label: '投票模式',
      options: [
        { value: 'public', label: '公投' },
        { value: 'secret', label: '暗投' },
      ],
    },
    timerSeconds: { kind: 'duration', label: '计时', values: [30, 60, null], nullLabel: '不限' },
    rounds: { kind: 'fixed', value: 2 },
    packs: {
      kind: 'choiceSet',
      label: '词库',
      options: [
        { value: 'short', label: '短词' },
        { value: 'long', label: '长词' },
        { value: 'odd', label: '怪词' },
      ],
    },
  },
  defaults: {
    numberOfPlayers: 6,
    hasBlank: false,
    mode: 'public',
    timerSeconds: 60,
    rounds: 2,
    packs: ['short'],
  },
  validate: (config) =>
    config.hasBlank && config.numberOfPlayers < 6
      ? { field: 'hasBlank', message: '启用白板至少需要 6 人' }
      : null,
};

/** Builds an invalid runtime value while keeping the compile-time config shape. */
function withField<K extends keyof SampleConfig>(key: K, value: unknown): SampleConfig {
  const patch: Record<string, unknown> = { [key]: value };
  return { ...SAMPLE_SCHEMA.defaults, ...patch };
}

describe('validateConfig', () => {
  it('uses the count unit when describing a non-player setting', () => {
    expect(describeCountRange({ kind: 'count', label: '轮数', min: 1, max: 3, unit: '轮' })).toBe(
      '支持 1 至 3 轮',
    );
    expect(describeCountRange({ kind: 'count', label: '人数', min: 4, max: 12 })).toBe(
      '支持 4 至 12 人',
    );
  });

  it('accepts the declared defaults', () => {
    expect(validateConfig(SAMPLE_SCHEMA, SAMPLE_SCHEMA.defaults)).toBeNull();
    expect(isValidConfig(SAMPLE_SCHEMA, SAMPLE_SCHEMA.defaults)).toBe(true);
  });

  it('accepts count values on both inclusive bounds', () => {
    expect(validateConfig(SAMPLE_SCHEMA, withField('numberOfPlayers', 4))).toBeNull();
    expect(validateConfig(SAMPLE_SCHEMA, withField('numberOfPlayers', 12))).toBeNull();
  });

  it.each([3, 13, 6.5, Number.NaN, Number.POSITIVE_INFINITY, '6'])(
    'rejects count value %p with the field name',
    (value) => {
      const issue: ConfigValidationIssue<SampleConfig> | null = validateConfig(
        SAMPLE_SCHEMA,
        withField('numberOfPlayers', value),
      );
      expect(issue).toEqual({ field: 'numberOfPlayers', message: '玩家人数需为 4 至 12 的整数' });
    },
  );

  it('rejects a non-boolean toggle', () => {
    expect(validateConfig(SAMPLE_SCHEMA, withField('hasBlank', 'yes'))).toEqual({
      field: 'hasBlank',
      message: '白板设置无效',
    });
  });

  it('rejects a choice outside the declared options', () => {
    expect(validateConfig(SAMPLE_SCHEMA, withField('mode', 'hidden'))).toEqual({
      field: 'mode',
      message: '投票模式不在可选范围内',
    });
  });

  it('accepts null as a duration only when declared', () => {
    expect(validateConfig(SAMPLE_SCHEMA, withField('timerSeconds', null))).toBeNull();
    expect(validateConfig(SAMPLE_SCHEMA, withField('timerSeconds', 45))).toEqual({
      field: 'timerSeconds',
      message: '计时不在可选范围内',
    });
  });

  it.each([[['short']], [['short', 'odd']], [['short', 'long', 'odd']]])(
    'accepts one or several options in option order: %j',
    (packs) => {
      expect(validateConfig(SAMPLE_SCHEMA, withField('packs', packs))).toBeNull();
    },
  );

  it('asks for at least one option when none is chosen', () => {
    expect(validateConfig(SAMPLE_SCHEMA, withField('packs', []))).toEqual({
      field: 'packs',
      message: '至少选择一个词库',
    });
  });

  it.each([
    ['an unknown option', ['short', 'secret']],
    ['a repeated option', ['short', 'short']],
    ['options out of order', ['long', 'short']],
    ['a nested value', [['short']]],
    ['a bare option', 'short'],
    ['a list-like object', { 0: 'short', length: 1 }],
    ['nothing', null],
  ])('rejects %s as a set of options', (_name, packs) => {
    expect(validateConfig(SAMPLE_SCHEMA, withField('packs', packs))).toEqual({
      field: 'packs',
      message: '词库不在可选范围内',
    });
  });

  it('rejects a fixed field that drifts from its declared value', () => {
    expect(validateConfig(SAMPLE_SCHEMA, withField('rounds', 3))).toEqual({
      field: 'rounds',
      message: '该设置不可修改',
    });
  });

  it('runs the cross-field hook only after every field passes', () => {
    expect(
      validateConfig(SAMPLE_SCHEMA, {
        ...SAMPLE_SCHEMA.defaults,
        hasBlank: true,
        numberOfPlayers: 5,
      }),
    ).toEqual({ field: 'hasBlank', message: '启用白板至少需要 6 人' });
    expect(
      validateConfig(SAMPLE_SCHEMA, {
        ...SAMPLE_SCHEMA.defaults,
        hasBlank: true,
        numberOfPlayers: 6,
      }),
    ).toBeNull();
    // Field-level failure wins over the hook even when the hook would also fail.
    expect(
      validateConfig(SAMPLE_SCHEMA, {
        ...SAMPLE_SCHEMA.defaults,
        hasBlank: true,
        numberOfPlayers: 3,
      }),
    ).toEqual({ field: 'numberOfPlayers', message: '玩家人数需为 4 至 12 的整数' });
  });
});

describe('isConfig', () => {
  it('accepts an object with exactly the schema keys and valid values', () => {
    expect(isConfig(SAMPLE_SCHEMA, { ...SAMPLE_SCHEMA.defaults })).toBe(true);
  });

  it.each([null, undefined, 6, 'config', [], [6]])('rejects non-object input %p', (value) => {
    expect(isConfig(SAMPLE_SCHEMA, value)).toBe(false);
  });

  it('rejects missing, extra and invalid fields', () => {
    const { rounds: _rounds, ...missing } = SAMPLE_SCHEMA.defaults;
    expect(isConfig(SAMPLE_SCHEMA, missing)).toBe(false);
    expect(isConfig(SAMPLE_SCHEMA, { ...SAMPLE_SCHEMA.defaults, extra: true })).toBe(false);
    expect(isConfig(SAMPLE_SCHEMA, { ...SAMPLE_SCHEMA.defaults, numberOfPlayers: '6' })).toBe(
      false,
    );
    expect(
      isConfig(SAMPLE_SCHEMA, { ...SAMPLE_SCHEMA.defaults, hasBlank: true, numberOfPlayers: 5 }),
    ).toBe(false);
  });
});

describe('isSameConfig', () => {
  it('is true only when every declared field is equal', () => {
    const defaults = SAMPLE_SCHEMA.defaults;
    expect(isSameConfig(SAMPLE_SCHEMA, defaults, { ...defaults })).toBe(true);
    expect(isSameConfig(SAMPLE_SCHEMA, defaults, { ...defaults, hasBlank: true })).toBe(false);
    expect(isSameConfig(SAMPLE_SCHEMA, defaults, { ...defaults, timerSeconds: null })).toBe(false);
  });

  it('compares a set of options by its values', () => {
    const left = withField('packs', ['short', 'long']);
    expect(isSameConfig(SAMPLE_SCHEMA, left, withField('packs', ['short', 'long']))).toBe(true);
    for (const packs of [['short'], ['short', 'odd'], ['short', 'long', 'odd']]) {
      expect(isSameConfig(SAMPLE_SCHEMA, left, withField('packs', packs))).toBe(false);
    }
  });
});
