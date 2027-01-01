import './Range.css';

import type { InputHTMLAttributes } from 'react';

/** Controlled native slider with a numeric value for both pointer and keyboard changes. */
export function Range({
  onValueChange,
  ...props
}: Pick<InputHTMLAttributes<HTMLInputElement>, 'aria-valuetext' | 'step'> & {
  readonly 'aria-label': string;
  readonly min: number;
  readonly max: number;
  readonly value: number;
  readonly onValueChange: (value: number) => void;
}) {
  return (
    <input
      {...props}
      type="range"
      className="range"
      onChange={(event) => onValueChange(event.currentTarget.valueAsNumber)}
    />
  );
}
