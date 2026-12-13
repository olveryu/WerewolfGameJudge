/** The one element of a sheet that scrolls: only `BottomSheetBody` writes it, only `sheetScrollerOf` reads it. */
const SHEET_SCROLLER_SELECTOR = '[data-sheet-scroller]';

/**
 * The scrolling body around `element` (a row of a list in the sheet). Looked up from the element
 * itself rather than through a ref: a child's layout effect runs before its ancestors' refs attach.
 */
export function sheetScrollerOf(element: Element): HTMLElement {
  const scroller = element.closest<HTMLElement>(SHEET_SCROLLER_SELECTOR);
  if (scroller === null) {
    throw new Error('[FAIL-FAST] sheetScrollerOf: element is not inside a sheet body');
  }
  return scroller;
}

/**
 * Scrolls `scroller` (a sheet's scrolling body, `sheetScrollerOf`) so `row` sits centred
 * (`center`, a list opening on its picked row) or just inside its edges (`nearest`, the keyboard
 * moving the highlight). Only the scroller moves: `scrollIntoView` would also scroll every
 * ancestor, the page behind a fixed sheet included. The rects are read once and the jump is
 * immediate; the browser clamps `scrollTop`, so a last row ends at the bottom, fully visible.
 */
export function scrollRowIntoSheet(
  scroller: HTMLElement,
  row: HTMLElement,
  block: 'center' | 'nearest',
): void {
  const view = scroller.getBoundingClientRect();
  const target = row.getBoundingClientRect();
  if (block === 'center') {
    scroller.scrollTop += target.top - view.top - (view.height - target.height) / 2;
    return;
  }
  if (target.top < view.top) scroller.scrollTop += target.top - view.top;
  else if (target.bottom > view.bottom) scroller.scrollTop += target.bottom - view.bottom;
}
