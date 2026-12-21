import './scrollEdge.css';

/**
 * Class of a block of a vertical scroller's content (a key row, a line of text, a secondary
 * section) that shows whole or not at all at the scroller's bottom edge (scrollEdge.css): while
 * any of it lies past the edge, or under a pinned row (pinnedEndRow.css), it is invisible and
 * takes no taps. Mark blocks a cut would leave as half a line or an empty key frame; never a
 * block taller than its scroller.
 */
export const WHOLE_UNIT_CLASS = 'whole-unit';

/**
 * Class of a region that scrolls vertically between fixed chrome (the split room's information
 * above its action zone): a shadow lies over its bottom edge while more content lies below
 * (scrollEdge.css). The region lays out its own content and sets no `overflow-y` of its own. A
 * region that lays out its content in a grid or flex flow with a gap names that gap in
 * `--shadow-scroller-gap`: the shadow is the last item of the flow, and takes no space only when
 * it cancels the gap before it. A region with bottom padding names it in `--shadow-scroller-inset`,
 * so the shadow lies at the scrollport's edge, where a tucked unit ends, not above the padding.
 */
export const SHADOW_SCROLLER_CLASS = 'shadow-scroller';
