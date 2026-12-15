/**
 * Overlays (docs/DESIGN.md「浮层」): pages pick one of the purpose components — `DecisionDialog`
 * (a decision that must be answered or cannot be undone, a public announcement: a centered card),
 * `PickerSheet` (pick / filter), `InfoSheet` (look and close), `PanelDialog` (long content, tabs, a
 * form) — or the alert queue (`showAlert` / `confirmAction`, drawn by `AlertDialog`). The three
 * sheets share one shell, `BottomSheet` (Ark's drawer). `AppDialog`'s parts are imported only by
 * the shells and by the exceptions registered here, each a surface no component draws.
 *
 * Each entry also lists the classes the file gives an Ark dialog or drawer part through AppDialog /
 * AppDrawer (`Content`, `Positioner`, `Backdrop`). eslint.config.mjs accepts no other class on
 * those parts, and stylelint.config.mjs lets no sheet but AppDialog.css set a z-index on them:
 * overlays stack in AppDialog.css alone (Ark UI's Styling guide, "Z-Index"). pressLock.test.ts
 * checks each listed class against the parts the file renders, so no entry keeps a stale class.
 */
export const DIALOG_PRIMITIVES = {
  'packages/web/src/components/BottomSheet.tsx': {
    reason: 'shell: the one sheet (Ark drawer) under PickerSheet, InfoSheet and PanelDialog',
    partClasses: ['bottom-sheet'],
  },
  'packages/web/src/components/DecisionDialog.tsx': {
    reason: 'shell: class 1 decision card (AlertDialog builds on it)',
    partClasses: ['decision-dialog'],
  },
  'packages/web/src/components/MediaViewer.tsx': {
    reason: 'class 5: fullscreen media viewer',
    partClasses: ['media-viewer'],
  },
  'packages/web/src/features/drawing/components/DrawingToolbar.tsx': {
    reason: 'class 5: the colour panel anchors to its toolbar button; no class anchors (V6-16)',
    partClasses: ['drawing-toolbar-positioner', 'drawing-color-panel'],
  },
  'packages/web/src/features/room/components/identityReveal/IdentityRevealDialog.tsx': {
    reason:
      "class 5: identity reveal, first and review in one component, ends only on the player's own confirm",
    partClasses: ['identity-reveal'],
  },
  'packages/web/src/features/assistant/components/AssistantWindow.tsx': {
    reason:
      'class 5: assistant window docked above the bubble, follows the on-screen keyboard (V6-10)',
    partClasses: ['assistant-positioner', 'assistant-window'],
  },
  'packages/web/src/features/gacha/pack/PackReveal.tsx': {
    reason:
      'class 5: gacha card pack artwork, the full-screen tear and deal stage over its own palette',
    partClasses: ['pack-reveal'],
  },
  'packages/web/src/features/gacha/pack/PackSummary.tsx': {
    reason: "class 5: a run of card packs' full-screen summary over the pack stage's own palette",
    partClasses: ['pack-reveal'],
  },
};

/** Every class a registered file gives a dialog part (DIALOG_PRIMITIVES), each once. */
export const DIALOG_PART_CLASSES = [
  ...new Set(Object.values(DIALOG_PRIMITIVES).flatMap(({ partClasses }) => partClasses)),
].sort();
