/**
 * Game configuration schema — the single declaration of each lobby setting.
 *
 * A game declares one `GameConfigSchema` for its config object: every key of
 * the config gets exactly one field spec (enforced at compile time by the
 * mapped `fields` type) carrying the user-facing label, hint, and the legal
 * value range. `validateConfig` derives field-level validation from those
 * specs; the schema's `validate` hook holds only cross-field invariants.
 *
 * Consumers: engine `isValid<Game>Config` (normalize / createInitialState),
 * the Worker boundary schema, and the client config form. None of them may
 * restate a limit that lives here.
 *
 * Boundary: pure data and pure functions, no IO, no game imports.
 */

/** Integer stepper; the config value must be a `number` (or a numeric literal union). */
export interface CountFieldSpec {
  readonly kind: 'count';
  readonly label: string;
  readonly hint?: string;
  readonly min: number;
  readonly max: number;
  readonly unit?: string;
  readonly isRemembered?: boolean;
}

/** Boolean switch; `confirmOnEnable` asks before turning on. */
export interface ToggleFieldSpec {
  readonly kind: 'toggle';
  readonly label: string;
  readonly hint?: string;
  readonly tone?: 'default' | 'warning';
  readonly confirmOnEnable?: {
    readonly title: string;
    readonly message: string;
    readonly confirmText: string;
  };
  readonly isRemembered?: boolean;
}

export interface ChoiceOption<TValue> {
  readonly value: TValue;
  readonly label: string;
  readonly hint?: string;
}

/** Single select among named string or numeric options. */
export interface ChoiceFieldSpec<TValue> {
  readonly kind: 'choice';
  readonly label: string;
  readonly hint?: string;
  readonly options: readonly ChoiceOption<TValue>[];
  readonly isRemembered?: boolean;
}

/**
 * One or more of the named options. The config holds the chosen values in option order, without
 * repeats, so one choice has exactly one value.
 */
export interface ChoiceSetFieldSpec<TValue extends string> {
  readonly kind: 'choiceSet';
  readonly label: string;
  readonly hint?: string;
  readonly options: readonly ChoiceOption<TValue>[];
  readonly isRemembered?: boolean;
}

/** Single select among second counts; `null` means no limit and renders as `nullLabel`. */
export interface DurationFieldSpec<TValue> {
  readonly kind: 'duration';
  readonly label: string;
  readonly hint?: string;
  readonly values: readonly TValue[];
  readonly nullLabel?: string;
  readonly isRemembered?: boolean;
}

/** The first slider stop is unlimited; numeric values are whole seconds. */
interface StageLimitFieldSpec {
  readonly kind: 'stageLimit';
  readonly label: string;
  readonly hint?: string;
  readonly min: number;
  readonly max: number;
  readonly isRemembered?: boolean;
}

/** Shared timing policy for individually timed submission stages. */
export function stageLimitField(label: string): StageLimitFieldSpec {
  return { kind: 'stageLimit', label, min: 30, max: 180 };
}

/** Not user-editable; must still equal `value` so strict boundaries accept the key. */
export interface FixedFieldSpec<TValue> {
  readonly kind: 'fixed';
  readonly value: TValue;
}

/**
 * Field specs allowed for a value of type `TValue`. Uses non-distributive
 * conditionals so `number | null` stays whole. Only a full nullable
 * number can accept every value emitted by the slider.
 */
export type ConfigFieldSpec<TValue> =
  | ([TValue] extends [boolean] ? ToggleFieldSpec : never)
  | ([TValue] extends [number] ? CountFieldSpec : never)
  | ([TValue] extends [number | null] ? DurationFieldSpec<TValue> : never)
  | ([TValue] extends [number | null]
      ? [number | null] extends [TValue]
        ? StageLimitFieldSpec
        : never
      : never)
  | ([TValue] extends [string | number] ? ChoiceFieldSpec<TValue> : never)
  | ([TValue] extends [readonly string[]] ? ChoiceSetFieldSpec<TValue[number]> : never)
  | FixedFieldSpec<TValue>;

/** Value-erased spec union for runtime dispatch. */
export type AnyConfigFieldSpec =
  | CountFieldSpec
  | ToggleFieldSpec
  | ChoiceFieldSpec<unknown>
  | ChoiceSetFieldSpec<string>
  | DurationFieldSpec<unknown>
  | StageLimitFieldSpec
  | FixedFieldSpec<unknown>;

/** Every runtime value a schema-driven field widget can emit. */
export type ConfigFieldValue = number | boolean | string | null | readonly string[];

/** Hint text derived from a count range so copy cannot drift from the limit. */
export function describeCountRange(spec: CountFieldSpec): string {
  return `支持 ${spec.min} 至 ${spec.max} ${spec.unit ?? '人'}`;
}

export interface ConfigValidationIssue<TConfig extends object> {
  /** `null` reports a whole-config problem from the cross-field hook. */
  readonly field: keyof TConfig | null;
  /** Chinese, ready to show to the user. */
  readonly message: string;
}

export interface GameConfigSchema<TConfig extends object> {
  /** One spec per config key; declaration order is render order. */
  readonly fields: { readonly [K in keyof TConfig]-?: ConfigFieldSpec<TConfig[K]> };
  readonly defaults: TConfig;
  /** Cross-field invariants only; field ranges come from `fields`. */
  readonly validate: (config: TConfig) => ConfigValidationIssue<TConfig> | null;
}

/** Whether `values` are some of the options, each at most once and in option order. */
function isOptionSubset(options: readonly ChoiceOption<string>[], values: unknown[]): boolean {
  const chosen = options.filter((option) => values.includes(option.value));
  return (
    chosen.length === values.length &&
    chosen.every((option, index) => option.value === values[index])
  );
}

/** Field-level check for one spec; null when the value is acceptable. */
export function validateConfigFieldValue(spec: AnyConfigFieldSpec, value: unknown): string | null {
  switch (spec.kind) {
    case 'count':
    case 'stageLimit':
      if (spec.kind === 'stageLimit' && value === null) return null;
      if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < spec.min ||
        value > spec.max
      ) {
        return `${spec.label}需为 ${spec.min} 至 ${spec.max} 的整数`;
      }
      return null;
    case 'toggle':
      return typeof value === 'boolean' ? null : `${spec.label}设置无效`;
    case 'choice':
      return spec.options.some((option) => option.value === value)
        ? null
        : `${spec.label}不在可选范围内`;
    case 'choiceSet':
      if (!Array.isArray(value) || !isOptionSubset(spec.options, value)) {
        return `${spec.label}不在可选范围内`;
      }
      return value.length > 0 ? null : `至少选择一个${spec.label}`;
    case 'duration':
      return spec.values.some((candidate) => candidate === value)
        ? null
        : `${spec.label}不在可选范围内`;
    case 'fixed':
      return value === spec.value ? null : '该设置不可修改';
  }
}

/** Field-level checks in declaration order, then the cross-field hook; first issue wins. */
export function validateConfig<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  config: TConfig,
): ConfigValidationIssue<TConfig> | null {
  for (const key in schema.fields) {
    const spec: AnyConfigFieldSpec = schema.fields[key];
    const message = validateConfigFieldValue(spec, config[key]);
    if (message !== null) return { field: key, message };
  }
  return schema.validate(config);
}

export function isValidConfig<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  config: TConfig,
): boolean {
  return validateConfig(schema, config) === null;
}

/** A chosen set is compared by its values, every other field by identity. */
function isSameFieldValue(left: unknown, right: unknown): boolean {
  if (!Array.isArray(left) || !Array.isArray(right)) return left === right;
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** Field-wise equality over the schema's declared keys: true when an update restates the current config. */
export function isSameConfig<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  left: TConfig,
  right: TConfig,
): boolean {
  for (const key in schema.fields) {
    if (!isSameFieldValue(left[key], right[key])) return false;
  }
  return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every declared field passes its spec; combined with an exact key set this is the `TConfig` shape. */
function hasValidFields<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  record: Record<string, unknown>,
): record is Record<string, unknown> & TConfig {
  for (const key in schema.fields) {
    const spec: AnyConfigFieldSpec = schema.fields[key];
    if (validateConfigFieldValue(spec, record[key]) !== null) return false;
  }
  return true;
}

/** First failing field of a record that `hasValidFields` rejected; calling it on a valid record is a contract breach. */
function describeInvalidField<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  record: Record<string, unknown>,
): ConfigShapeIssue {
  for (const key in schema.fields) {
    const spec: AnyConfigFieldSpec = schema.fields[key];
    const message = validateConfigFieldValue(spec, record[key]);
    if (message !== null) return { kind: 'invalidField', key, message };
  }
  throw new Error('[FAIL-FAST] describeInvalidField called on a config whose fields all pass');
}

/** Why an untrusted value is not a `TConfig`; the first problem found, in a fixed check order. */
export type ConfigShapeIssue =
  | { readonly kind: 'notObject' }
  | { readonly kind: 'unknownKey'; readonly key: string }
  | { readonly kind: 'missingKey'; readonly key: string }
  | { readonly kind: 'invalidField'; readonly key: string; readonly message: string }
  | { readonly kind: 'invalidConfig'; readonly field: string | null; readonly message: string };

export type ConfigShapeResult<TConfig extends object> =
  | { readonly ok: true; readonly config: TConfig }
  | { readonly ok: false; readonly issue: ConfigShapeIssue };

/**
 * Narrows an untrusted value to `TConfig`: a plain object with exactly the
 * schema's keys whose fields and cross-field invariants all pass. This is the
 * single point where unknown input becomes a typed config; `isConfig` (Worker
 * zod boundary) and `parseConfig` (state codecs) are views of this one check
 * and never restate field rules.
 */
export function checkConfigShape<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  value: unknown,
): ConfigShapeResult<TConfig> {
  if (!isRecord(value)) return { ok: false, issue: { kind: 'notObject' } };
  const expectedKeys = Object.keys(schema.fields);
  const unknownKey = Object.keys(value).find((key) => !expectedKeys.includes(key));
  if (unknownKey !== undefined)
    return { ok: false, issue: { kind: 'unknownKey', key: unknownKey } };
  const missingKey = expectedKeys.find((key) => !Object.hasOwn(value, key));
  if (missingKey !== undefined)
    return { ok: false, issue: { kind: 'missingKey', key: missingKey } };
  if (!hasValidFields(schema, value))
    return { ok: false, issue: describeInvalidField(schema, value) };
  const crossField = schema.validate(value);
  if (crossField !== null) {
    return {
      ok: false,
      issue: {
        kind: 'invalidConfig',
        field: crossField.field === null ? null : String(crossField.field),
        message: crossField.message,
      },
    };
  }
  return { ok: true, config: value };
}

/** Boolean view of `checkConfigShape` for guards such as the Worker zod boundary. */
export function isConfig<TConfig extends object>(
  schema: GameConfigSchema<TConfig>,
  value: unknown,
): value is TConfig {
  return checkConfigShape(schema, value).ok;
}

/**
 * Room setting shared by every word-library game: whether the draw may include words from
 * categories the admin marked adult. One spec object for all of them, so label and
 * remembering cannot drift between games.
 */
export const ADULT_WORDS_FIELD: ToggleFieldSpec = {
  kind: 'toggle',
  label: '成人内容',
  hint: '开启后，系统抽题可能包含性暗示、暴力、黑帮犯罪等成人题材。',
  isRemembered: true,
};

/** Adult words stay out unless the host turns them on. */
export const DEFAULT_INCLUDES_ADULT_WORDS = false;
