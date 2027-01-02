import './scrollEdge.css';

/**
 * Class of a block of a vertical scroller's content (a key row, a line of text, a secondary
 * section's heading with its first key row) that the scroller's bottom edge never cuts at rest:
 * a scroller too short for its content ends under the last unit that fits whole
 * (`fitWholeUnits`), and what follows lies past its edge, under its shadow, until scrolled to.
 * Content between units belongs to the unit after it.
 */
export const WHOLE_UNIT_CLASS = 'whole-unit';

/**
 * Class of a whole unit that comes first when scrollers share a height (`fitWholeUnits`): the
 * block a screen is about (the status sentence, the viewer's own step and its first keys). A
 * scroller's lead units come before its other units.
 */
export const LEAD_UNIT_CLASS = `${WHOLE_UNIT_CLASS} lead-unit`;

/**
 * Class of a region that scrolls vertically between fixed chrome (the split room's information,
 * the action zone): a shadow lies over its top edge once content has scrolled under it, and over
 * its bottom edge while more content lies below (scrollEdge.css). The region lays out its own
 * content and sets no `overflow-y` of its own. A region that lays out its content in a grid or
 * flex flow with a gap names that gap in `--shadow-scroller-gap`: each shadow is an item of the
 * flow, and takes no space only when it cancels the gap beside it. A region with block padding
 * names it in `--shadow-scroller-inset-start` and `--shadow-scroller-inset`, so the shadows lie at
 * the scrollport's edges, not inside the padding. With a pinned end row (pinnedEndRow.css) the
 * row draws the bottom shadow.
 */
export const SHADOW_SCROLLER_CLASS = 'shadow-scroller';

/** A scroller's whole units, measured at rest (scrolled to its top). */
export interface WholeUnitScroller {
  /**
   * The scroller's block size when it ends under each unit, in order: the unit's end, a
   * shadow's reach clear of it, then the scroller's chrome past its content (its pinned end row
   * or bottom padding, and its border). The last entry is the scroller's full size.
   */
  readonly stops: readonly { readonly size: number; readonly isLead: boolean }[];
  /** The scroller's block size with no unit shown. */
  readonly bare: number;
  /** Minimum scrollport plus fixed chrome needed to reveal one priority row. */
  readonly minimum?: number;
}

/**
 * Shares `available` block size between scrollers stacked in one column, each ending under a
 * whole unit. Reserve a usable stop for a priority row before distributing lead units,
 * then the other units,
 * scroller by scroller. A scroller takes its next unit only while the column still holds it, and
 * stops at the first that does not fit. A scroller that holds none of its units takes what the
 * others leave, so it scrolls instead of vanishing. Returns each scroller's block size, or `null`
 * for one that shows its whole content.
 */
export function fitWholeUnits(
  available: number,
  scrollers: readonly WholeUnitScroller[],
): readonly (number | null)[] {
  const shown = scrollers.map(() => 0);
  const stopped = scrollers.map(() => false);
  const sizeOf = (index: number) => {
    const scroller = scrollers[index];
    if (scroller === undefined) throw new Error(`[FAIL-FAST] no scroller ${index}`);
    const count = shown[index] ?? 0;
    return count === 0 ? scroller.bare : (scroller.stops[count - 1]?.size ?? scroller.bare);
  };
  const used = () => scrollers.reduce((sum, _, index) => sum + sizeOf(index), 0);
  scrollers.forEach(({ stops, minimum }, index) => {
    if (minimum === undefined) return;
    const stop = stops.findIndex(({ size }) => size >= minimum);
    if (stop >= 0) shown[index] = stop + 1;
  });
  if (used() > available) shown.fill(0);
  const take = (leadOnly: boolean) => {
    scrollers.forEach((scroller, index) => {
      while (!stopped[index]) {
        const next = scroller.stops[shown[index] ?? 0];
        if (next === undefined || (leadOnly && !next.isLead)) return;
        if (used() - sizeOf(index) + next.size > available) {
          stopped[index] = true;
          return;
        }
        shown[index] = (shown[index] ?? 0) + 1;
      }
    });
  };
  take(true);
  take(false);
  const spare = available - used();
  return scrollers.map((scroller, index) => {
    const count = shown[index] ?? 0;
    if (count === scroller.stops.length) return null;
    return count === 0 ? scroller.bare + Math.max(0, spare) : sizeOf(index);
  });
}

/** A computed length (`getComputedStyle`), in px. */
export function parseComputedPx(value: string) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) throw new Error(`[FAIL-FAST] not a computed length: "${value}"`);
  return parsed;
}

/** Read the natural stops once, without counting units inside a movable footer. */
export function readWholeUnits(scroller: HTMLElement, footer?: HTMLElement | null) {
  const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
  return [...scroller.querySelectorAll<HTMLElement>(`.${WHOLE_UNIT_CLASS}`)]
    .filter((unit) => !footer?.contains(unit) && unit.getClientRects().length > 0)
    .map((unit) => {
      const box = unit.getBoundingClientRect();
      return {
        top: box.top - origin,
        bottom: box.bottom - origin,
        isLead: unit.classList.contains('lead-unit'),
        name: unit.className,
      };
    });
}

/**
 * Measures a scroller's whole units (`WholeUnitScroller`). Positions are read relative to the
 * scroller's content at scroll position 0 and its chrome from its own box, so they do not depend
 * on the block size `applyWholeUnitFit` gives it. `shadowSize` is the reach of the shadow over
 * its edge (`--size-scroll-shadow`), kept clear of the last unit shown.
 */
export function measureWholeUnits(
  scroller: HTMLElement,
  shadowSize: number,
  priorityRow: HTMLElement | null = null,
  layout?: {
    readonly full: number;
    readonly pinnedHeight: number;
    readonly units: ReturnType<typeof readWholeUnits>;
  },
): WholeUnitScroller {
  const style = getComputedStyle(scroller);
  const borderStart = parseComputedPx(style.borderBlockStartWidth);
  const borderEnd = parseComputedPx(style.borderBlockEndWidth);
  // What covers content at the scroller's end: the border, and the pinned row over its padding.
  // Snap the pinned surface to painted pixels, not whole CSS pixels (offsetHeight).
  // At 3x a fractional gap can expose a physical pixel that isn't visible at 1x.
  const ratio = window.devicePixelRatio;
  const rowHeight =
    layout?.pinnedHeight ??
    scroller.querySelector<HTMLElement>('.pinned-end-row')?.getBoundingClientRect().height ??
    0;
  const cover = borderEnd + Math.round(rowHeight * ratio) / ratio;
  // Past the last unit shown: the shadow's reach, then the pinned row (its height spans the
  // scroller's bottom padding, pinnedEndRow.css) or the bottom padding, then the border.
  const tail = shadowSize + (rowHeight === 0 ? parseComputedPx(style.paddingBlockEnd) : 0) + cover;
  const full = layout?.full ?? scroller.scrollHeight + borderStart + borderEnd;
  const units = layout?.units ?? readWholeUnits(scroller);
  const stops: { size: number; isLead: boolean }[] = [];
  let reach = 0;
  let isPastLead = false;
  for (const [index, unit] of units.entries()) {
    if (unit.isLead && isPastLead) {
      throw new Error(`[FAIL-FAST] lead unit after another unit: ${unit.name}`);
    }
    isPastLead ||= !unit.isLead;
    reach = Math.max(reach, unit.bottom);
    // The edge stops short of the next unit's top, so not a sliver of it shows under the shadow.
    const next = units.at(index + 1);
    const size = Math.min(
      full,
      Math.ceil(reach + tail),
      next === undefined ? Number.POSITIVE_INFINITY : Math.floor(next.top + cover),
    );
    const previous = stops.at(-1);
    if (previous !== undefined && previous.size >= size) continue;
    stops.push({ size, isLead: unit.isLead });
  }
  // What follows the last unit (a configuration card under the status) ends the scroller.
  if ((stops.at(-1)?.size ?? 0) < full) stops.push({ size: full, isLead: false });
  return {
    stops,
    bare: Math.min(full, Math.ceil(borderStart + parseComputedPx(style.paddingBlockStart) + tail)),
    ...(priorityRow && {
      minimum: Math.ceil(borderStart + priorityRow.getBoundingClientRect().height + cover),
    }),
  };
}

/**
 * Ends the scroller at `size` (`--whole-unit-fit`, its stylesheet's block size), or lets it take
 * its content's size (`null`).
 */
export function applyWholeUnitFit(scroller: HTMLElement, size: number | null) {
  if (scroller.style.getPropertyValue('--whole-unit-fit') === (size === null ? '' : `${size}px`))
    return;
  if (size === null) scroller.style.removeProperty('--whole-unit-fit');
  else scroller.style.setProperty('--whole-unit-fit', `${size}px`);
}

/** The reach of a scroll shadow (`--size-scroll-shadow`, tokens.css), read where it applies. */
export function readScrollShadowSize(element: HTMLElement) {
  return parseComputedPx(getComputedStyle(element).getPropertyValue('--size-scroll-shadow'));
}
