import './IndeterminateProgressBar.css';

/**
 * Looping progress track with no completion percentage; it fills its container's width and the
 * container places it. With `labelledBy` it is the loading state's progress bar (ARIA
 * `progressbar` without a value: indeterminate), named by the visible text it points at; without
 * it the track is decoration beside a status that says the same in words, hidden from assistive
 * technology. `tone="error"` is the quiet bar along a failing connection's edge.
 */
export function IndeterminateProgressBar({
  tone = 'primary',
  labelledBy,
}: {
  readonly tone?: 'primary' | 'error';
  /** The id of the visible text naming what is loading. */
  readonly labelledBy?: string;
}) {
  return (
    <span
      className="indeterminate-progress"
      data-tone={tone}
      role={labelledBy === undefined ? undefined : 'progressbar'}
      aria-labelledby={labelledBy}
      aria-hidden={labelledBy === undefined ? true : undefined}
    >
      <span className="indeterminate-progress-bar" />
    </span>
  );
}
