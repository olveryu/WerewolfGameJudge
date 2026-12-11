import './Spinner.css';

/**
 * Indeterminate busy indicator, the app's only one: a native `<progress>` without a value, which
 * assistive technology reads as an indeterminate progress bar named by `label` (not a live
 * region: a transitional state is not announced). `size="sm"` sits inside a button's text line;
 * `tone="inverse"` turns on a filled primary key; `tone="report"` draws in the review document's
 * fixed light palette.
 */
export function Spinner({
  label,
  size = 'md',
  tone = 'default',
}: {
  label: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'default' | 'inverse' | 'report';
}) {
  return <progress className="spinner" data-size={size} data-tone={tone} aria-label={label} />;
}
