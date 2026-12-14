import type { ReactNode } from 'react';

import { BottomSheet, type BottomSheetHeader, type SheetHeight } from '@/components/BottomSheet';

/**
 * A look (docs/DESIGN.md「浮层」): something to read and close without deciding anything (an
 * explanation, a roster, a ranking, a profile, a vote tally). On a phone it is a bottom sheet as
 * tall as its content; a long table opens at three quarters of the screen and is dragged up
 * (`expandable`). It has no confirm key; an action that needs confirming inside it asks through
 * `confirmAction`, which opens a decision card.
 */
export function InfoSheet({
  open,
  title,
  onClose,
  onExitComplete,
  height = 'fit',
  header,
  ownTitle,
  isContentFlush = false,
  cornerCloseLabel,
  testId,
  held = false,
  children,
}: {
  readonly open: boolean;
  /** The heading with `header`, else the `aria-label`; with `ownTitle` a name for logs only. */
  readonly title: string;
  readonly onClose: () => void;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  /** `expandable`: a long table, opened at three quarters of the screen. */
  readonly height?: Extract<SheetHeight, 'fit' | 'expandable'>;
  readonly header?: BottomSheetHeader;
  /** Without `header`: the children draw the visible title as `SheetTitle` (`BottomSheet`). */
  readonly ownTitle?: boolean;
  /** Under `header`: children print edge to edge and pad themselves (a panel shared with a dialog). */
  readonly isContentFlush?: boolean;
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
      // Called without BottomSheet's `via`: a caller's function with an optional parameter
      // must not receive it.
      onClose={() => onClose()}
      onExitComplete={onExitComplete}
      height={height}
      header={header}
      ownTitle={ownTitle}
      bodyFlush={isContentFlush}
      cornerCloseLabel={cornerCloseLabel}
      testId={testId}
      held={held}
    >
      {children}
    </BottomSheet>
  );
}
