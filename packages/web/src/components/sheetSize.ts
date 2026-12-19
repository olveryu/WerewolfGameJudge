/**
 * Sheet sizing (docs/DESIGN.md「浮层」): the viewport widths where a sheet changes placement, and
 * the panel width rule shared by `PanelDialog` and the review export page.
 */

import { WINDOW_COMPACT_MAX_WIDTH, WINDOW_EXPANDED_MIN_WIDTH } from '@/theme/windowClass';

const PANEL_CARD_MAX_WIDTH = 440;
const PANEL_CARD_WIDTH_FRACTION = 0.94;

/**
 * The compact window class's end (`theme/windowClass.ts`): below it a sheet docks to the bottom
 * edge and is dragged; from it the sheet is lifted into a card in the screen gutter. Read only
 * through `isSheetDocked`; no stylesheet keeps a copy (`tokens.test.ts`).
 */
export const SHEET_DOCK_MAX_VIEWPORT = WINDOW_COMPACT_MAX_WIDTH;

/**
 * Whether a sheet docks to the bottom edge at `viewportWidth`, the layout viewport width from
 * `useViewportWidth` (the one measure: `documentElement.clientWidth`, without a scrollbar). The
 * sheet shell and the drawing toolbar's colour panel (a docked sheet, else a popover) decide here,
 * so both switch at the same pixel.
 */
export function isSheetDocked(viewportWidth: number): boolean {
  return viewportWidth < SHEET_DOCK_MAX_VIEWPORT;
}

/**
 * The expanded window class's start (`theme/windowClass.ts`): from there a record's detail panel
 * docks to the inline-end edge at full height (`PanelDialog presentation="side"`); below it the
 * panel is the centered card.
 */
export const SIDE_PANEL_MIN_VIEWPORT = WINDOW_EXPANDED_MIN_WIDTH;

/**
 * A panel's rendered width for a viewport width: the full width while it is docked to the bottom
 * edge, else a fraction of the viewport, capped. Surfaces that must match a panel pixel for pixel
 * (the review export page) size from this. A docked side panel is sized by `--size-side-panel`.
 */
export function resolvePanelDialogWidth(viewportWidth: number): number {
  if (isSheetDocked(viewportWidth)) return viewportWidth;
  return Math.min(viewportWidth * PANEL_CARD_WIDTH_FRACTION, PANEL_CARD_MAX_WIDTH);
}

/**
 * Bounds every width `resolvePanelDialogWidth` returns: a docked sheet is narrower than the dock
 * breakpoint (up to 599px wide), a card at most `PANEL_CARD_MAX_WIDTH`. What is sized for the
 * widest panel (the review export's drawings) reads this, never a copied number.
 */
export const PANEL_DIALOG_MAX_WIDTH = Math.max(SHEET_DOCK_MAX_VIEWPORT, PANEL_CARD_MAX_WIDTH);
