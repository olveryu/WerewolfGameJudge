import { describe, expect, it } from 'vitest';

import type { GameConfigSchema } from '../configSchema';
import { parseConfig } from '../parseConfig';

interface SampleConfig {
  readonly numberOfPlayers: number;
  readonly hasBlank: boolean;
}

const SAMPLE_SCHEMA: GameConfigSchema<SampleConfig> = {
  fields: {
    numberOfPlayers: { kind: 'count', label: '玩家人数', min: 4, max: 12 },
    hasBlank: { kind: 'toggle', label: '白板' },
  },
  defaults: { numberOfPlayers: 6, hasBlank: false },
  validate: (config) =>
    config.hasBlank && config.numberOfPlayers < 6
      ? { field: 'hasBlank', message: '启用白板至少需要 6 人' }
      : null,
};

describe('parseConfig', () => {
  it('returns a config that matches the schema', () => {
    expect(
      parseConfig(SAMPLE_SCHEMA, { numberOfPlayers: 8, hasBlank: true }, 'State.config'),
    ).toEqual({ numberOfPlayers: 8, hasBlank: true });
  });

  it('rejects a value that is not an object', () => {
    expect(() => parseConfig(SAMPLE_SCHEMA, [], 'State.config')).toThrow(
      'State.config must be an object',
    );
  });

  it('rejects a key the schema does not declare', () => {
    expect(() =>
      parseConfig(SAMPLE_SCHEMA, { ...SAMPLE_SCHEMA.defaults, extra: 1 }, 'State.config'),
    ).toThrow('State.config contains unknown field: extra');
  });

  it('rejects a missing declared key', () => {
    expect(() => parseConfig(SAMPLE_SCHEMA, { numberOfPlayers: 6 }, 'State.config')).toThrow(
      'State.config.hasBlank must be present',
    );
  });

  it('rejects a field value outside its spec', () => {
    expect(() =>
      parseConfig(SAMPLE_SCHEMA, { numberOfPlayers: 13, hasBlank: false }, 'State.config'),
    ).toThrow(
      'State.config.numberOfPlayers must be a supported value (玩家人数需为 4 至 12 的整数)',
    );
  });

  it('rejects a config that breaks a cross-field rule', () => {
    expect(() =>
      parseConfig(SAMPLE_SCHEMA, { numberOfPlayers: 4, hasBlank: true }, 'State.config'),
    ).toThrow('State.config violates a cross-field rule on hasBlank: 启用白板至少需要 6 人');
  });
});
