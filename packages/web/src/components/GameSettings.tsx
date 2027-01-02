/** Shared game-settings controls; callers own the displayed values, editing and validation. */
import './GameSettings.css';

import { type KeyboardEvent, type ReactNode, useId } from 'react';

import { InkIcon, type InkIconName } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';
import { Range } from '@/components/Range';
import { Stepper } from '@/components/Stepper';
import { Switch } from '@/components/Switch';

/** A settings block (a field and its hint/issue lines), divided from the next by a rule. */
export function GameSettingsSection({ children }: { readonly children: ReactNode }) {
  return <div className="game-settings-section">{children}</div>;
}

/** The title of a settings block that has no control of its own. */
export function GameSettingsLabel({ children }: { readonly children: ReactNode }) {
  return <span className="game-settings-label">{children}</span>;
}

/** A secondary explanation line under a setting. */
export function GameSettingsHint({ children }: { readonly children: ReactNode }) {
  return <p className="game-settings-hint">{children}</p>;
}

/** A validation message of a setting, announced when it appears. */
export function GameSettingsIssue({
  testId,
  children,
}: {
  readonly testId: string;
  readonly children: ReactNode;
}) {
  return (
    <p className="game-settings-issue" aria-live="polite" data-testid={testId}>
      {children}
    </p>
  );
}

/** The centered summary line above a settings page's submit button (e.g. 「已选 12 人」). */
export function GameSettingsSummary({ children }: { readonly children: ReactNode }) {
  return <p className="game-settings-summary">{children}</p>;
}

/** A labelled boolean row; callers render any hint below it inside their own section. */
export function GameSettingsSwitch({
  label,
  value,
  onValueChange,
  tone,
  testId,
}: {
  readonly label: string;
  readonly value: boolean;
  readonly onValueChange: (value: boolean) => void;
  readonly tone: 'primary' | 'warning';
  readonly testId: string;
}) {
  return (
    <label className="game-settings-row">
      <span className="game-settings-label">{label}</span>
      <Switch
        checked={value}
        tone={tone}
        data-testid={testId}
        onChange={(event) => onValueChange(event.currentTarget.checked)}
      />
    </label>
  );
}

interface TimeControlProps {
  readonly label: string;
  readonly value: number | null;
  readonly ticks: readonly (number | null)[];
  readonly continuous: boolean;
  readonly nullLabel: string;
  readonly testId: string;
  readonly decrementTestId: string;
  readonly incrementTestId: string;
  readonly onChange: (seconds: number | null) => void;
  readonly optionTestId: (seconds: number | null) => string;
}

/** All timer settings share the same header, step keys, slider and selectable stops. */
export function GameSettingsDuration({
  label,
  ticks,
  value,
  continuous,
  nullLabel,
  testId,
  decrementTestId,
  incrementTestId,
  onChange,
  optionTestId,
}: TimeControlProps) {
  const firstTimed = ticks[1];
  const last = ticks.at(-1);
  const position = continuous ? (value ?? 0) : ticks.indexOf(value);
  if (ticks.length < 2 || position < 0 || (continuous && (firstTimed == null || last == null))) {
    throw new Error(`[FAIL-FAST] Invalid time scale for ${label}`);
  }
  const max = continuous && last != null ? last : ticks.length - 1;
  const shown = value === null ? nullLabel : `${value} 秒`;
  const select = (next: number) => {
    if (continuous && firstTimed != null) {
      // The first interval represents just two choices: unlimited or the minimum.
      onChange(next < firstTimed / 2 ? null : Math.max(firstTimed, next));
      return;
    }
    const selected = ticks[next];
    if (selected === undefined) throw new Error(`[FAIL-FAST] Invalid stop for ${label}`);
    onChange(selected);
  };
  const step = (delta: number) => {
    if (continuous && firstTimed != null) {
      if (position === 0 && delta > 0) return onChange(firstTimed);
      if (position === firstTimed && delta < 0) return onChange(null);
    }
    select(Math.max(0, Math.min(max, position + delta)));
  };
  const snap = (next: number) => {
    const near = ticks.find((tick) => tick !== null && Math.abs(tick - next) <= 2);
    if (near !== undefined && near !== next) onChange(near);
  };
  return (
    <div className="game-time-scale">
      <Stepper
        label={label}
        entry={{ kind: 'readonly', value: shown }}
        testId={testId}
        decrementTestId={decrementTestId}
        incrementTestId={incrementTestId}
        decrementLabel={`减少${label}`}
        incrementLabel={`增加${label}`}
        decrementKey={{ disabled: position === 0, onClick: () => step(-1) }}
        incrementKey={{ disabled: position === max, onClick: () => step(1) }}
      />
      <div className="game-time-track">
        <Range
          aria-label={`${label}秒数`}
          aria-valuetext={shown}
          min={0}
          max={max}
          step={1}
          value={position}
          onRelease={continuous ? snap : undefined}
          onValueChange={select}
          onKeyDown={(event) => {
            if (!continuous) return;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') step(-1);
            else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') step(1);
            else return;
            event.preventDefault();
          }}
        />
      </div>
      <div className="game-time-ticks">
        {ticks.map((tick) => (
          <Pressable
            key={tick ?? 'unlimited'}
            aria-label={`${label} ${tick === null ? nullLabel : `${tick} 秒`}`}
            aria-pressed={tick === value}
            data-testid={optionTestId(tick)}
            onClick={() => onChange(tick)}
          >
            <span className="game-time-tick" data-selected={tick === value || undefined}>
              {tick ?? nullLabel}
            </span>
          </Pressable>
        ))}
      </div>
    </div>
  );
}

/**
 * A titled radio-pill group (WAI-ARIA radio group: arrow keys move the selection, only the
 * checked pill is in the tab order). Options carry caller-owned values and labels; each is
 * announced by its own label because the group carries the title.
 */
export function GameSettingsChoice<TValue extends string | number | null>({
  title,
  icon,
  hint,
  options,
  value,
  onChange,
  optionTestId,
  disabled,
}: {
  readonly title: string;
  readonly icon?: InkIconName;
  readonly hint: string | undefined;
  readonly options: readonly { readonly value: TValue; readonly label: string }[];
  readonly value: TValue;
  readonly onChange: (value: TValue) => void;
  readonly optionTestId: (value: TValue, index: number) => string;
  readonly disabled?: boolean;
}) {
  const titleId = useId();
  const selectedIndex = options.findIndex((option) => option.value === value);
  const focusIndex = selectedIndex === -1 ? 0 : selectedIndex;
  const moveSelection = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const nextIndex = (focusIndex + step + options.length) % options.length;
    const next = options[nextIndex];
    if (next === undefined) return;
    onChange(next.value);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons[nextIndex]?.focus();
  };
  return (
    <div className="game-settings-choice">
      <span id={titleId} className="game-settings-label">
        {icon && <InkIcon name={icon} />}
        {title}
      </span>
      {hint !== undefined && <p className="game-settings-hint">{hint}</p>}
      <div
        className="game-settings-options"
        role="radiogroup"
        aria-labelledby={titleId}
        onKeyDown={moveSelection}
      >
        {options.map((option, index) => {
          const isChecked = option.value === value;
          return (
            <button
              key={option.value === null ? 'null' : String(option.value)}
              type="button"
              role="radio"
              aria-checked={isChecked}
              tabIndex={index === focusIndex ? 0 : -1}
              className="game-settings-option"
              data-press
              data-testid={optionTestId(option.value, index)}
              disabled={disabled}
              onClick={() => onChange(option.value)}
            >
              <span className="game-settings-mark" aria-hidden>
                {isChecked && <InkIcon name="check" />}
              </span>
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
