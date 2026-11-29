/**
 * Panel dialog sizing: one width rule shared by the centered dialog and the review export page,
 * and the viewport width from which a side panel docks to the edge.
 */

const PANEL_DIALOG_MAX_WIDTH = 440;
const PANEL_DIALOG_WIDTH_FRACTION = 0.94;

/**
 * Material 3's expanded window class starts at 840px: from there a record's detail panel docks
 * to the inline-end edge at full height (`PanelDialog presentation="side"`); below it the panel
 * is the centered dialog.
 */
export const SIDE_PANEL_MIN_VIEWPORT = 840;

/**
 * The centered panel dialog's rendered width for a viewport width: a fraction of the viewport,
 * capped. Surfaces that must match a dialog pixel for pixel (the review export page) size from
 * this. Centered layout only: a docked side panel is sized by `--size-side-panel` (PanelDialog.css).
 */
export function resolvePanelDialogWidth(viewportWidth: number): number {
  return Math.min(viewportWidth * PANEL_DIALOG_WIDTH_FRACTION, PANEL_DIALOG_MAX_WIDTH);
}
