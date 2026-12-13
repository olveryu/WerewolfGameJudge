import './TextField.css';
import './Select.css';

import { type Ref, type SelectHTMLAttributes, useId } from 'react';

interface SelectProps extends Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'className' | 'style' | 'multiple' | 'size' | 'aria-invalid'
> {
  ref?: Ref<HTMLSelectElement>;
  /** Marks the value as rejected: `aria-invalid` and the error border. */
  invalid?: boolean;
}

/**
 * The app's single choice drop-down: native `<select>` in the `TextField` skin, with the
 * customizable picker where the browser has it. Its look comes only from `invalid`.
 */
export function Select({ invalid = false, ...rest }: SelectProps) {
  return <select {...rest} className="text-field" aria-invalid={invalid || undefined} />;
}

/** One value an `OptionSelect` or `LabeledSelect` offers, and the label it is shown by. */
export interface SelectOption<V extends string> {
  readonly value: V;
  readonly label: string;
}

interface FittedSelectProps<V extends string> {
  readonly options: readonly SelectOption<V>[];
  readonly value: V;
  readonly onChange: (value: V) => void;
  /** The field's form name, also naming it in a fail-fast error. */
  readonly name: string;
  readonly 'data-testid'?: string;
}

/** The option a picked value names; the field only ever offers `options`. */
function optionOf<V extends string>(
  options: readonly SelectOption<V>[],
  value: string,
  name: string,
): SelectOption<V> {
  const option = options.find((candidate) => candidate.value === value);
  if (option === undefined) {
    throw new Error(`[FAIL-FAST] Select「${name}」offers no option ${value}`);
  }
  return option;
}

/**
 * A character drawn one ideograph wide: Han, kana, CJK punctuation and full-width forms. Every
 * other character (digits, Latin, spaces, `·`) is drawn about one digit wide.
 */
const FULL_WIDTH_CHARACTER =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF01-\uFF60\uFFE0-\uFFE6]/u;

/** A label's drawn width: ideographs at `1ic` each, every other character at `1ch`. */
function labelWidth(label: string): string {
  let ideographs = 0;
  let others = 0;
  for (const character of label) {
    if (FULL_WIDTH_CHARACTER.test(character)) ideographs += 1;
    else others += 1;
  }
  return `calc(${ideographs}ic + ${others}ch)`;
}

/** The widest label's width: the field keeps it whichever value is picked. */
function longestLabelWidth(options: readonly SelectOption<string>[]): string {
  if (options.length === 0) throw new Error('[FAIL-FAST] A Select offers at least one option');
  const widths = new Set(options.map((option) => labelWidth(option.label)));
  return `max(${Array.from(widths).join(', ')})`;
}

/**
 * The drop-down of `OptionSelect` and `LabeledSelect`: one width for every value, its longest
 * label (`Select.css`), since the customizable select sizes to the picked option and picking would
 * move the row. It shrinks with its row; a label that no longer fits ends in an ellipsis.
 */
function FittedSelect<V extends string>({
  options,
  value,
  onChange,
  name,
  id,
  'aria-label': ariaLabel,
  'data-testid': testId,
}: FittedSelectProps<V> & { readonly id?: string; readonly 'aria-label'?: string }) {
  return (
    <span className="select-fitted" style={{ '--select-label-width': longestLabelWidth(options) }}>
      <Select
        id={id}
        name={name}
        aria-label={ariaLabel}
        data-testid={testId}
        value={value}
        onChange={(event) => onChange(optionOf(options, event.currentTarget.value, name).value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </span>
  );
}

/**
 * A drop-down at the end of a row whose title already says what it picks (a card heading such as
 * 战绩): named by `label` for assistive technology only.
 */
export function OptionSelect<V extends string>({
  label,
  ...props
}: FittedSelectProps<V> & { readonly label: string }) {
  return <FittedSelect {...props} aria-label={label} />;
}

/** A `LabeledSelect`'s props: the drop-down's and the visible label naming it. */
export type LabeledSelectProps<V extends string> = FittedSelectProps<V> & {
  readonly label: string;
};

/**
 * A row of its own: the visible `label` at the start, the drop-down it names at the end. Picks a
 * filter or which item the content under it shows (a rarity, a faction, the identity being edited).
 */
export function LabeledSelect<V extends string>({ label, ...props }: LabeledSelectProps<V>) {
  const id = useId();
  return (
    <div className="select-row">
      <label className="select-row-label" htmlFor={id}>
        {label}
      </label>
      <FittedSelect {...props} id={id} />
    </div>
  );
}
