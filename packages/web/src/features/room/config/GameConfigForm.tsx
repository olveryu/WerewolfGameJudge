/**
 * Renders a GameConfigSchema with the shared settings controls. Presentation only: each field
 * kind maps to one widget, the inline issue shows under its field, and a game-supplied renderer
 * replaces the default widget when the schema kind cannot express the control.
 */
import {
  type AnyConfigFieldSpec,
  type ConfigFieldValue,
  type ConfigValidationIssue,
  describeCountRange,
  type GameConfigSchema,
} from '@game-judge/game-engine/platform/config/configSchema';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { ReactNode } from 'react';

import {
  GameSettingsChoice,
  GameSettingsDuration,
  GameSettingsHint,
  GameSettingsIssue,
  GameSettingsLabel,
  GameSettingsSection,
  GameSettingsStageLimit,
  GameSettingsSwitch,
} from '@/components/GameSettings';
import { OptionTiles } from '@/components/OptionTiles';
import { Stepper } from '@/components/Stepper';
import { confirmAction } from '@/features/room/confirm';
import { TESTIDS } from '@/testids';

import { type CountDrafts, isChosenSet, readFieldValue } from './gameConfigFormModel';

type ChoiceValue = string | number | null;

/** The pictures of one `choiceSet` field's tiles, by option value. */
export type OptionPictures = Readonly<Record<string, ReactNode>>;

function optionKey(value: ChoiceValue): string {
  return value === null ? 'unlimited' : String(value);
}

/** Schema option values are primitives by construction; anything else is a schema bug. */
function toChoiceValue(value: unknown, fieldKey: string): ChoiceValue {
  if (typeof value === 'number' || typeof value === 'string' || value === null) return value;
  throw new Error(`[FAIL-FAST] ${fieldKey} holds a value that is not a choice`);
}

function IssueText({
  gameType,
  fieldKey,
  message,
}: {
  readonly gameType: GameType;
  readonly fieldKey: string;
  readonly message: string | null;
}) {
  if (message === null) return null;
  return (
    <GameSettingsIssue testId={TESTIDS.gameConfigFieldIssue(gameType, fieldKey)}>
      {message}
    </GameSettingsIssue>
  );
}

function FieldView({
  gameType,
  fieldKey,
  spec,
  value,
  defaultValue,
  draft,
  issueMessage,
  optionPictures,
  onChange,
  onDraftChange,
  onStep,
}: {
  readonly gameType: GameType;
  readonly fieldKey: string;
  readonly spec: AnyConfigFieldSpec;
  readonly value: ConfigFieldValue;
  readonly defaultValue: ConfigFieldValue;
  readonly draft: string | undefined;
  readonly issueMessage: string | null;
  readonly optionPictures: OptionPictures | undefined;
  readonly onChange: (value: ConfigFieldValue) => void;
  readonly onDraftChange: (text: string) => void;
  readonly onStep: (delta: number) => void;
}) {
  const testId = TESTIDS.gameConfigField(gameType, fieldKey);
  const timeOptionId = (seconds: number | null) =>
    TESTIDS.gameConfigFieldOption(gameType, fieldKey, optionKey(seconds));
  const issue = <IssueText gameType={gameType} fieldKey={fieldKey} message={issueMessage} />;
  switch (spec.kind) {
    case 'fixed':
      return null;
    case 'count': {
      if (typeof value !== 'number') {
        throw new Error(`[FAIL-FAST] ${fieldKey} count field holds a non-number`);
      }
      const range = describeCountRange(spec);
      const stepLabels =
        fieldKey === 'numberOfPlayers'
          ? {}
          : { decrementLabel: `减少${spec.label}`, incrementLabel: `增加${spec.label}` };
      return (
        <GameSettingsSection>
          <Stepper
            label={spec.label}
            {...stepLabels}
            entry={{
              kind: 'text',
              value: draft ?? String(value),
              onChangeText: onDraftChange,
              readOnly: false,
            }}
            decrementKey={{
              disabled: value <= spec.min,
              onClick: () => onStep(-1),
            }}
            incrementKey={{ disabled: value >= spec.max, onClick: () => onStep(1) }}
            testId={testId}
            decrementTestId={TESTIDS.gameConfigFieldDecrement(gameType, fieldKey)}
            incrementTestId={TESTIDS.gameConfigFieldIncrement(gameType, fieldKey)}
          />
          <GameSettingsHint>
            {spec.hint === undefined ? range : `${range}，${spec.hint}`}
          </GameSettingsHint>
          {issue}
        </GameSettingsSection>
      );
    }
    case 'toggle': {
      if (typeof value !== 'boolean') {
        throw new Error(`[FAIL-FAST] ${fieldKey} toggle field holds a non-boolean`);
      }
      const apply = (next: boolean) => {
        const confirm = spec.confirmOnEnable;
        if (next && confirm !== undefined) {
          confirmAction({
            label: confirm.title,
            body: confirm.message,
            confirmText: confirm.confirmText,
            onConfirm: () => onChange(true),
          });
          return;
        }
        onChange(next);
      };
      return (
        <GameSettingsSection>
          <GameSettingsSwitch
            label={spec.label}
            value={value}
            onValueChange={apply}
            tone={spec.tone === 'warning' ? 'warning' : 'primary'}
            testId={testId}
          />
          {spec.hint !== undefined && <GameSettingsHint>{spec.hint}</GameSettingsHint>}
          {issue}
        </GameSettingsSection>
      );
    }
    case 'choice':
      return (
        <div>
          <GameSettingsChoice
            title={spec.label}
            hint={spec.hint}
            options={spec.options.map((option) => ({
              value: toChoiceValue(option.value, fieldKey),
              label: option.label,
            }))}
            value={toChoiceValue(value, fieldKey)}
            onChange={onChange}
            optionTestId={(option) =>
              TESTIDS.gameConfigFieldOption(gameType, fieldKey, optionKey(option))
            }
          />
          {issue}
        </div>
      );
    case 'choiceSet':
      if (!isChosenSet(value)) {
        throw new Error(`[FAIL-FAST] ${fieldKey} holds a value that is not a chosen set`);
      }
      return (
        <GameSettingsSection>
          <GameSettingsLabel>{spec.label}</GameSettingsLabel>
          {spec.hint !== undefined && <GameSettingsHint>{spec.hint}</GameSettingsHint>}
          <OptionTiles
            label={spec.label}
            options={spec.options.map((option) => ({
              value: option.value,
              label: option.label,
              hint: option.hint,
              picture: optionPictures?.[option.value],
            }))}
            value={value}
            onChange={onChange}
            tileTestId={(option) => TESTIDS.gameConfigFieldOption(gameType, fieldKey, option)}
          />
          {issue}
        </GameSettingsSection>
      );
    case 'stageLimit':
      if (value !== null && typeof value !== 'number') {
        throw new Error(`[FAIL-FAST] ${fieldKey} holds an invalid stage limit`);
      }
      return (
        <GameSettingsSection>
          <GameSettingsStageLimit
            label={spec.label}
            min={spec.min}
            max={spec.max}
            initialSeconds={spec.initialSeconds}
            optionTestId={timeOptionId}
            value={value}
            testId={testId}
            onChange={onChange}
          />
          {issue}
        </GameSettingsSection>
      );
    case 'duration': {
      if ((value !== null && typeof value !== 'number') || typeof defaultValue !== 'number') {
        throw new Error(`[FAIL-FAST] ${fieldKey} holds an invalid duration`);
      }
      const ticks = spec.values
        .filter((item) => item !== null)
        .map((item) => {
          if (typeof item !== 'number') {
            throw new Error(`[FAIL-FAST] ${fieldKey} duration option is not a second count`);
          }
          return item;
        });
      return (
        <GameSettingsSection>
          <GameSettingsDuration
            label={spec.label}
            ticks={ticks}
            manualLabel={spec.values.includes(null) ? (spec.nullLabel ?? '不限时') : undefined}
            initialSeconds={defaultValue}
            value={value}
            onChange={onChange}
            optionTestId={timeOptionId}
          />
          {spec.hint !== undefined && <GameSettingsHint>{spec.hint}</GameSettingsHint>}
          {issue}
        </GameSettingsSection>
      );
    }
  }
}

export function GameConfigForm<TConfig extends object>({
  gameType,
  schema,
  isFieldVisible,
  config,
  countDrafts,
  issue,
  optionPictures,
  fieldArt,
  onFieldChange,
  onCountDraftChange,
  onStepCount,
}: {
  readonly gameType: GameType;
  readonly schema: GameConfigSchema<TConfig>;
  readonly isFieldVisible?: (key: keyof TConfig, config: TConfig) => boolean;
  readonly config: TConfig;
  readonly countDrafts: CountDrafts;
  readonly issue: ConfigValidationIssue<TConfig> | null;
  /** Pictures for the tiles of `choiceSet` fields; a field without any shows its words alone. */
  readonly optionPictures?: Partial<Readonly<Record<keyof TConfig, OptionPictures>>>;
  /** Decorative only; the schema and controls own every label and consequence. */
  readonly fieldArt?: Partial<Readonly<Record<keyof TConfig, ReactNode>>>;
  readonly onFieldChange: (key: keyof TConfig, value: ConfigFieldValue) => void;
  readonly onCountDraftChange: (key: keyof TConfig, text: string) => void;
  readonly onStepCount: (key: keyof TConfig, delta: number) => void;
}) {
  const keys: (keyof TConfig & string)[] = [];
  for (const key in schema.fields) keys.push(key);
  return (
    <>
      {keys.map((key) => {
        if (isFieldVisible?.(key, config) === false) return null;
        const spec: AnyConfigFieldSpec = schema.fields[key];
        const issueMessage = issue !== null && issue.field === key ? issue.message : null;
        const value = readFieldValue(config, key);
        const field = (
          <FieldView
            key={key}
            gameType={gameType}
            fieldKey={key}
            spec={spec}
            value={value}
            defaultValue={readFieldValue(schema.defaults, key)}
            draft={countDrafts[key]}
            issueMessage={issueMessage}
            optionPictures={optionPictures?.[key]}
            onChange={(next) => onFieldChange(key, next)}
            onDraftChange={(text) => onCountDraftChange(key, text)}
            onStep={(delta) => onStepCount(key, delta)}
          />
        );
        const art = fieldArt?.[key];
        return art === undefined || spec.kind === 'fixed' ? (
          field
        ) : (
          <div className="game-settings-illustrated" key={key}>
            {art}
            {field}
          </div>
        );
      })}
      {issue !== null && issue.field === null && (
        <GameSettingsIssue testId={TESTIDS.gameConfigFieldIssue(gameType, 'config')}>
          {issue.message}
        </GameSettingsIssue>
      )}
    </>
  );
}
