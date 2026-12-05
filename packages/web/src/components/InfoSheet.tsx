import type { ReactNode } from 'react';

import { BottomSheet, type BottomSheetHeader } from '@/components/BottomSheet';

/**
 * Overlay class 3, a look (docs/DESIGN.md「浮层」): something to read and close without deciding
 * anything (an explanation, a roster, a ranking, a profile). It has no confirm key; an action that
 * needs confirming inside it asks through `confirmAction`, which opens a decision card.
 */
export function InfoSheet({
  open,
  title,
  onClose,
  onExitComplete,
  size = 'auto',
  header,
  cornerCloseLabel,
  testId,
  held = false,
  children,
}: {
  readonly open: boolean;
  /** Accessible name; also the visible heading when `header` is set. */
  readonly title: string;
  readonly onClose: () => void;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  /** `tall`: a fixed tall sheet for a long table. */
  readonly size?: 'auto' | 'tall';
  readonly header?: BottomSheetHeader;
  /** Without `header`: a corner close key over content that draws to the sheet's edges. */
  readonly cornerCloseLabel?: string;
  readonly testId?: string;
  /** An action pressed inside the sheet is in flight: it stays open until it settles (`BottomSheet`). */
  readonly held?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <BottomSheet
      open={open}
      title={title}
      onClose={onClose}
      onExitComplete={onExitComplete}
      size={size}
      header={header}
      cornerCloseLabel={cornerCloseLabel}
      testId={testId}
      held={held}
    >
      {children}
    </BottomSheet>
  );
}
