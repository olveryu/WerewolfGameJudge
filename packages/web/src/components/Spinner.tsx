import './Spinner.css';

/**
 * How a spinner is named. A standalone spinner is a progress bar named by `label`. A spinner
 * inside a key in flight is `inKey`: hidden from assistive technology, since a progress bar's
 * name would join the key's own name (Chromium reads「提交中 规则」) and the key itself states
 * the wait (`aria-busy`, docs/DESIGN.md「按键」).
 */
type SpinnerNaming =
  | { readonly label: string; readonly inKey?: never }
  | { readonly inKey: true; readonly label?: never };

/**
 * Indeterminate busy indicator, the app's only one: a native `<progress>` without a value, which
 * assistive technology reads as an indeterminate progress bar (not a live region: a transitional
 * state is not announced). `size="sm"` sits inside a button's text line; `tone="inverse"` turns
 * on a filled primary key; `tone="report"` draws in the review document's fixed light palette.
 */
export function Spinner({
  label,
  inKey,
  size = 'md',
  tone = 'default',
}: SpinnerNaming & {
  readonly size?: 'sm' | 'md' | 'lg';
  readonly tone?: 'default' | 'inverse' | 'report';
}) {
  return (
    <progress
      className="spinner"
      data-size={size}
      data-tone={tone}
      aria-label={label}
      aria-hidden={inKey}
    />
  );
}
