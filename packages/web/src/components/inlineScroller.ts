import './inlineScroller.css';

/**
 * Class of a row that scrolls sideways (a scrolling tab list, a row of filter chips): it scrolls
 * with no scrollbar and fades the edge that has more content beyond it (inlineScroller.css). The
 * row lays out its own items; it sets no `overflow-x` or `scrollbar-width` of its own (Stylelint:
 * only inlineScroller.css hides a scrollbar, so a hidden scrollbar always comes with the fades).
 */
export const INLINE_SCROLLER_CLASS = 'inline-scroller';
