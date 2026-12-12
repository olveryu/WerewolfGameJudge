/**
 * Strict config decoding for persisted and transported game state.
 *
 * Game state codecs call this instead of restating config keys and value
 * ranges: the schema is the only declaration, and `checkConfigShape` is the
 * only check. Failures throw with the offending path so a rejected state
 * names exactly which config key was wrong.
 */

import { failDecode } from '../protocol/runtimeDecoder';
import { checkConfigShape, type GameConfigSchema } from './configSchema';

/** Parses untrusted persisted/transport config against its schema; throws with the offending path. */
export function parseConfig<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  value: unknown,
  path: string,
): TConfig {
  const result = checkConfigShape(schema, value);
  if (result.ok) return result.config;
  const { issue } = result;
  switch (issue.kind) {
    case 'notObject':
      return failDecode(path, 'an object');
    case 'unknownKey':
      throw new Error(`${path} contains unknown field: ${issue.key}`);
    case 'missingKey':
      return failDecode(`${path}.${issue.key}`, 'present');
    case 'invalidField':
      return failDecode(`${path}.${issue.key}`, `a supported value (${issue.message})`);
    case 'invalidConfig':
      throw new Error(
        `${path} violates a cross-field rule${issue.field === null ? '' : ` on ${issue.field}`}: ${issue.message}`,
      );
  }
}
