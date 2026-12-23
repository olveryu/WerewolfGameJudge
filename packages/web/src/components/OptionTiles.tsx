/**
 * One or several options as a grid of tiles: a check box in the corner, a picture, the option's
 * words. The whole tile is the label of its native check box, so a press anywhere on it, the
 * keyboard and a disabled fieldset around it all work as they do on a check box.
 */
import './OptionTiles.css';

import { type ReactNode, useId } from 'react';

import { Checkbox } from '@/components/Checkbox';

export interface OptionTile<TValue extends string> {
  readonly value: TValue;
  readonly label: string;
  /** A short fact under the label (「36 张」). */
  readonly hint?: string;
  /** Decorative: the label names the tile. */
  readonly picture?: ReactNode;
}

/** @param onChange Receives the ticked values in option order, possibly none: the caller says so. */
export function OptionTiles<TValue extends string>({
  label,
  options,
  value,
  onChange,
  tileTestId,
}: {
  /** What is being chosen, for assistive technology; a visible title is the caller's. */
  readonly label: string;
  readonly options: readonly OptionTile<TValue>[];
  readonly value: readonly TValue[];
  readonly onChange: (value: readonly TValue[]) => void;
  readonly tileTestId: (value: TValue) => string;
}) {
  const hintId = useId();
  const toggle = (changed: TValue, isTicked: boolean) =>
    onChange(
      options
        .map((option) => option.value)
        .filter((entry) => (entry === changed ? isTicked : value.includes(entry))),
    );
  return (
    <div className="option-tiles" role="group" aria-label={label}>
      {options.map((option) => (
        <label key={option.value} className="option-tile">
          <span className="option-tile-check">
            <Checkbox
              checked={value.includes(option.value)}
              aria-label={option.label}
              aria-describedby={option.hint === undefined ? undefined : `${hintId}-${option.value}`}
              data-testid={tileTestId(option.value)}
              onChange={(event) => toggle(option.value, event.currentTarget.checked)}
            />
          </span>
          {option.picture !== undefined && (
            <span className="option-tile-picture" aria-hidden="true">
              {option.picture}
            </span>
          )}
          <span className="option-tile-label">{option.label}</span>
          {option.hint !== undefined && (
            <span id={`${hintId}-${option.value}`} className="option-tile-hint">
              {option.hint}
            </span>
          )}
        </label>
      ))}
    </div>
  );
}
