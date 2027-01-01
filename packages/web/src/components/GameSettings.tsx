/** Shared game-settings controls; callers own the displayed values, editing and validation. */
import './GameSettings.css';

import { type KeyboardEvent, type ReactNode, useId, useState } from 'react';

import { IconButton } from '@/components/IconButton';
import { InkIcon, type InkIconName } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';
import { Range } from '@/components/Range';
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
  readonly onChange: (seconds: number | null) => void;
  readonly optionTestId: (seconds: number | null) => string;
}

/** Discrete durations use indices, so irregular intervals have equally reachable stops. */
function TimeScale({
  label,
  ticks,
  seconds,
  continuous = false,
  onChange,
  optionTestId,
}: Omit<TimeControlProps, 'value'> & {
  readonly ticks: readonly number[];
  readonly seconds: number;
  readonly continuous?: boolean;
}) {
  const first = ticks[0];
  const last = ticks.at(-1);
  if (first === undefined || last === undefined || (!continuous && !ticks.includes(seconds))) {
    throw new Error(`[FAIL-FAST] Invalid time scale for ${label}`);
  }
  const snap = (next: number) => {
    const near = ticks.find((tick) => Math.abs(tick - next) <= 2);
    if (near !== undefined && near !== next) onChange(near);
  };
  return (
    <div className="game-time-scale">
      <div className="game-time-track">
        <Range
          aria-label={`${label}秒数`}
          aria-valuetext={`${seconds} 秒`}
          min={continuous ? first : 0}
          max={continuous ? last : ticks.length - 1}
          step={1}
          value={continuous ? seconds : ticks.indexOf(seconds)}
          onRelease={continuous ? snap : undefined}
          onValueChange={(next) => {
            const selected = continuous ? next : ticks[next];
            if (selected === undefined) throw new Error(`[FAIL-FAST] Invalid stop for ${label}`);
            onChange(selected);
          }}
        />
      </div>
      <div className="game-time-ticks">
        {ticks.map((tick) => (
          <Pressable
            key={tick}
            aria-label={`${label} ${tick} 秒`}
            aria-pressed={tick === seconds}
            data-testid={optionTestId(tick)}
            onClick={() => onChange(tick)}
          >
            <span className="game-time-tick" data-selected={tick === seconds || undefined}>
              {tick}
            </span>
          </Pressable>
        ))}
      </div>
    </div>
  );
}

/** The manual gallery mode is separate from the selectable numeric stops. */
export function GameSettingsDuration({
  label,
  value,
  ticks,
  manualLabel,
  initialSeconds,
  optionTestId,
  onChange,
}: TimeControlProps & {
  readonly ticks: readonly number[];
  readonly manualLabel: string | undefined;
  readonly initialSeconds: number;
}) {
  const [previous, setPrevious] = useState(initialSeconds);
  return (
    <>
      <div className="game-settings-row">
        <GameSettingsLabel>{label}</GameSettingsLabel>
        {value !== null && <strong className="game-time-value">{value} 秒</strong>}
      </div>
      {value !== null && (
        <TimeScale
          label={label}
          seconds={value}
          ticks={ticks}
          onChange={onChange}
          optionTestId={optionTestId}
        />
      )}
      {manualLabel !== undefined && (
        <GameSettingsSwitch
          label={manualLabel}
          tone="primary"
          value={value === null}
          testId={optionTestId(null)}
          onValueChange={(manual) => {
            if (value !== null) setPrevious(value);
            onChange(manual ? null : previous);
          }}
        />
      )}
    </>
  );
}

/** Optional stage timer; switching off removes the limit from the submitted config. */
export function GameSettingsStageLimit({
  label,
  min,
  max,
  initialSeconds,
  value,
  onChange,
  testId,
  optionTestId,
}: TimeControlProps & {
  readonly min: number;
  readonly max: number;
  readonly initialSeconds: number;
  readonly testId: string;
}) {
  const ticks = Array.from({ length: (max - min) / 30 + 1 }, (_, index) => min + index * 30);
  return (
    <>
      <GameSettingsSwitch
        label={label}
        value={value !== null}
        onValueChange={(enabled) => onChange(enabled ? initialSeconds : null)}
        tone="primary"
        testId={testId}
      />
      {value === null ? (
        <GameSettingsHint>不限时</GameSettingsHint>
      ) : (
        <>
          <div className="game-settings-limit">
            <IconButton
              label={`减少${label} 1 秒`}
              framed
              variant="plain"
              icon={<InkIcon name="minus" />}
              disabled={value === min}
              onClick={() => onChange(value - 1)}
            />
            <strong className="game-time-value">{value} 秒</strong>
            <IconButton
              label={`增加${label} 1 秒`}
              framed
              variant="plain"
              icon={<InkIcon name="plus" />}
              disabled={value === max}
              onClick={() => onChange(value + 1)}
            />
          </div>
          <TimeScale
            continuous
            label={label}
            ticks={ticks}
            seconds={value}
            onChange={onChange}
            optionTestId={optionTestId}
          />
          <GameSettingsHint>
            {min}–{max} 秒，到时按最后一次提交结算，未提交则跳过。
          </GameSettingsHint>
        </>
      )}
    </>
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
