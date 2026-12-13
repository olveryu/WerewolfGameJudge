import './blockScroller.css';

/**
 * Class of a region that scrolls vertically with its scrollbar shown (a fixed-height text box, a
 * record board under pinned heads): its bottom edge fades while more content lies below
 * (blockScroller.css). The region lays out its own content and sets no `overflow-y` of its own.
 * The band comes from a pair of custom properties, `--block-scroller-fade-size` and the scroll
 * range it hides over, `--block-scroller-fade-range`; they default to `--size-scroll-fade` and
 * `--range-scroll-fade-end`, and a user overrides them on its own class, always with a pair
 * defined together in tokens.css (`--size-*-fade` with its `--range-*-end`), never one alone.
 */
export const BLOCK_SCROLLER_CLASS = 'block-scroller';
