/**
 * The class each registered dialog primitive (DIALOG_PRIMITIVES in eslint.config.mjs) and dialog
 * shell gives an Ark dialog or drawer part through AppDialog / AppDrawer (`Content`,
 * `Positioner`, `Backdrop`). The one list read by eslint.config.mjs, which accepts no other
 * class on those parts, and by stylelint.config.mjs, which lets no sheet but AppDialog.css set a
 * z-index on them: overlays stack in AppDialog.css alone (Ark UI's Styling guide, "Z-Index").
 */
export const DIALOG_PART_CLASSES = [
  'assistant-positioner',
  'assistant-window',
  'bottom-sheet',
  'decision-dialog',
  'drawing-color-panel',
  'drawing-toolbar-positioner',
  'identity-reveal',
  'media-viewer',
  'pack-reveal',
];
