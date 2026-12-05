import './BottomSheet.css';

import type { ReactNode } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { IconButton } from '@/components/IconButton';
import IconClose from '~icons/ion/close';

/**
 * The sheet's own visible heading row: the title, an optional line under it, and a close key
 * (`closeLabel: null` when a confirm row below is the sheet's way out).
 */
export interface BottomSheetHeader {
  readonly description: string | null;
  readonly closeLabel: string | null;
}

/**
 * The sheet shell under `PickerSheet` and `InfoSheet` (pages use those, never this): docked to the
 * bottom edge on a phone, lifted off it into a centred card from 600px (`AppDialog.css`,
 * Material 3 large-screen guidance). Dismissible by the backdrop, Escape or the close key, except
 * while `held`: an action pressed inside the sheet is in flight and the sheet stays until it
 * settles (the profile card's seat actions); the close key is then disabled. Controlled: the caller owns `open`, a close from inside calls
 * `onClose` at once, and the root's presence plays the exit however it closed. With `header` the
 * sheet draws the title row itself and pads and scrolls the children under it (and `footer`, a
 * row that stays put below them); without it the title is only the accessible name and the
 * children lay out the whole sheet.
 */
export function BottomSheet({
  open,
  title,
  onClose,
  onExitComplete,
  testId,
  size = 'auto',
  header,
  cornerCloseLabel,
  footer,
  held = false,
  children,
}: {
  readonly open: boolean;
  /** Accessible name; also the visible heading when `header` is set. */
  readonly title: string;
  readonly onClose: () => void;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  readonly testId?: string;
  /** `tall`: a fixed tall sheet for a long table, so it does not jump while it fills. */
  readonly size?: 'auto' | 'tall';
  readonly header?: BottomSheetHeader;
  /**
   * Without `header`: accessible name of a close key drawn in the sheet's top corner, over
   * content that draws to the sheet's edges itself (a profile card's banner).
   */
  readonly cornerCloseLabel?: string;
  readonly footer?: ReactNode;
  /** An action pressed inside the sheet is in flight: no backdrop, Escape or close key until it settles. */
  readonly held?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <AppDialog.Root
      open={open}
      onOpenChange={(details) => {
        if (!details.open) onClose();
      }}
      onExitComplete={onExitComplete}
      closeOnEscape={!held}
      closeOnInteractOutside={!held}
      lazyMount
      unmountOnExit
    >
      <AppDialog.Portal>
        <AppDialog.Backdrop tone="scrim" />
        <AppDialog.Positioner placement="bottom">
          <AppDialog.Content
            className="bottom-sheet"
            motion="slide-up"
            aria-label={header === undefined ? title : undefined}
            data-size={size}
            data-testid={testId}
          >
            <span className="bottom-sheet-handle" aria-hidden />
            {header === undefined && cornerCloseLabel !== undefined && (
              <span className="bottom-sheet-corner-close">
                <IconButton
                  label={cornerCloseLabel}
                  icon={<IconClose aria-hidden />}
                  disabled={held}
                  onClick={onClose}
                />
              </span>
            )}
            {header !== undefined && (
              <header className="bottom-sheet-header">
                <div className="bottom-sheet-heading">
                  <AppDialog.Title className="bottom-sheet-title">{title}</AppDialog.Title>
                  {header.description !== null && (
                    <AppDialog.Description className="bottom-sheet-description">
                      {header.description}
                    </AppDialog.Description>
                  )}
                </div>
                {header.closeLabel !== null && (
                  <IconButton
                    label={header.closeLabel}
                    icon={<IconClose aria-hidden />}
                    disabled={held}
                    onClick={onClose}
                  />
                )}
              </header>
            )}
            {header === undefined ? (
              children
            ) : (
              <div className="bottom-sheet-body" data-has-footer={footer !== undefined}>
                {children}
              </div>
            )}
            {footer}
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}
