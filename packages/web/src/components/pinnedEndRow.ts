import './pinnedEndRow.css';

/**
 * Class of a scroller's last row that stays in view (pinnedEndRow.css). The row takes
 * `trackPinnedEndRow` as its ref; its parent is the scroller, carries `data-pinned-end-scroller`
 * and sets `--pinned-end-inset` to its own bottom padding.
 */
export const PINNED_END_ROW_CLASS = 'pinned-end-row';

/**
 * Writes the pinned row's height on its scroller as `--pinned-end-row-size`, the scroller's
 * bottom scroll padding: a control focused in a scroller taller than its box scrolls clear of the
 * row. A layout box (`offsetHeight`), so a transform on the scroller (a dialog's pop) does not
 * scale it. It returns its cleanup, so React never calls it with `null` (React 19 callback refs).
 */
export function trackPinnedEndRow(row: HTMLElement | null): () => void {
  if (row === null) throw new Error('[FAIL-FAST] pinned end row ref called without its element');
  const scroller = row.parentElement;
  if (scroller === null) throw new Error('[FAIL-FAST] pinned end row rendered without a scroller');
  if (!scroller.hasAttribute('data-pinned-end-scroller')) {
    throw new Error(
      `[FAIL-FAST] pinned end row's parent lacks data-pinned-end-scroller: ${scroller.className}`,
    );
  }
  const observer = new ResizeObserver(() => {
    scroller.style.setProperty('--pinned-end-row-size', `${row.offsetHeight}px`);
  });
  observer.observe(row);
  return () => observer.disconnect();
}
