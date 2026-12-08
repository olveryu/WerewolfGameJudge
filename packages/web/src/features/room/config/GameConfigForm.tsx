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

import {
  formatDurationOption,
  GameSettingsChoice,
  GameSettingsHint,
  GameSettingsIssue,
  GameSettingsSection,
  GameSettingsSwitch,
} from '@/components/GameSettings';
import { Stepper } from '@/components/Stepper';
import { confirmAction } from '@/features/room/confirm';
import { TESTIDS } from '@/testids';

import { type CountDrafts, readFieldValue } from './gameConfigFormModel';
import type { ConfigFieldRenderer } from './GameConfigScreenDefinition';

type ChoiceValue = string | number | null;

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
  draft,
  issueMessage,
  onChange,
  onDraftChange,
  onStep,
}: {
  readonly gameType: GameType;
  readonly fieldKey: string;
  readonly spec: AnyConfigFieldSpec;
  readonly value: ConfigFieldValue;
  readonly draft: string | undefined;
  readonly issueMessage: string | null;
  readonly onChange: (value: ConfigFieldValue) => void;
  readonly onDraftChange: (text: string) => void;
  readonly onStep: (delta: number) => void;
}) {
  const testId = TESTIDS.gameConfigField(gameType, fieldKey);
  const issue = <IssueText gameType={gameType} fieldKey={fieldKey} message={issueMessage} />;
  switch (spec.kind) {
    case 'fixed':
      return null;
    case 'count': {
      if (typeof value !== 'number') {
        throw new Error(`[FAIL-FAST] ${fieldKey} count field holds a non-number`);
      }
      const range = describeCountRange(spec);
      return (
        <GameSettingsSection>
          <Stepper
            label={spec.label}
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
    case 'catalogChoice':
      // Its options are runtime data (D1 rows), so only a game-supplied renderer can draw it.
      throw new Error(`[FAIL-FAST] ${fieldKey} catalogChoice field needs a game field renderer`);
    case 'duration':
      return (
        <div>
          <GameSettingsChoice
            title={spec.label}
            hint={spec.hint}
            options={spec.values.map((candidate) => {
              const option = toChoiceValue(candidate, fieldKey);
              if (typeof option === 'string') {
                throw new Error(`[FAIL-FAST] ${fieldKey} duration option is not a second count`);
              }
              return { value: option, label: formatDurationOption(option, spec.nullLabel) };
            })}
            value={toChoiceValue(value, fieldKey)}
            onChange={onChange}
            optionTestId={(option) =>
              TESTIDS.gameConfigFieldOption(gameType, fieldKey, optionKey(option))
            }
          />
          {issue}
        </div>
      );
  }
}

export function GameConfigForm<TConfig extends object>({
  gameType,
  schema,
  config,
  countDrafts,
  issue,
  fieldRenderers,
  onFieldChange,
  onCountDraftChange,
  onStepCount,
}: {
  readonly gameType: GameType;
  readonly schema: GameConfigSchema<TConfig>;
  readonly config: TConfig;
  readonly countDrafts: CountDrafts;
  readonly issue: ConfigValidationIssue<TConfig> | null;
  readonly fieldRenderers: { readonly [K in keyof TConfig]?: ConfigFieldRenderer } | undefined;
  readonly onFieldChange: (key: keyof TConfig, value: ConfigFieldValue) => void;
  readonly onCountDraftChange: (key: keyof TConfig, text: string) => void;
  readonly onStepCount: (key: keyof TConfig, delta: number) => void;
}) {
  const keys: (keyof TConfig & string)[] = [];
  for (const key in schema.fields) keys.push(key);
  return (
    <>
      {keys.map((key) => {
        const spec: AnyConfigFieldSpec = schema.fields[key];
        const issueMessage = issue !== null && issue.field === key ? issue.message : null;
        const value = readFieldValue(config, key);
        const Renderer: ConfigFieldRenderer | undefined = fieldRenderers?.[key];
        if (Renderer !== undefined) {
          return (
            <Renderer
              key={key}
              spec={spec}
              value={value}
              onChange={(next) => onFieldChange(key, next)}
              issueMessage={issueMessage}
              testId={TESTIDS.gameConfigField(gameType, key)}
            />
          );
        }
        return (
          <FieldView
            key={key}
            gameType={gameType}
            fieldKey={key}
            spec={spec}
            value={value}
            draft={countDrafts[key]}
            issueMessage={issueMessage}
            onChange={(next) => onFieldChange(key, next)}
            onDraftChange={(text) => onCountDraftChange(key, text)}
            onStep={(delta) => onStepCount(key, delta)}
          />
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
