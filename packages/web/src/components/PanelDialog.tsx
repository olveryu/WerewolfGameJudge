import './PanelDialog.css';

import type { ReactNode } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { IconButton } from '@/components/IconButton';
import { TESTIDS } from '@/testids';
import { useViewportWidth } from '@/utils/useViewportWidth';
import IconClose from '~icons/ion/close';

import { resolvePanelDialogWidth, SIDE_PANEL_MIN_VIEWPORT } from './panelDialogSize';

/**
 * Overlay class 4, the large panel (docs/DESIGN.md「浮层」): long content that scrolls, tabs, a
 * form to fill in or nested settings, between a fixed heading and an optional fixed footer.
 * Does not own visibility, permissions or confirmation state: the caller owns `open`, a close from
 * inside calls `onClose` at once, and the root's presence plays the exit however it closed.
 *
 * `presentation="side"`: a record's detail opened from a list (the admin user, agent and word
 * details). From the expanded window class (`SIDE_PANEL_MIN_VIEWPORT`) it docks to the inline-end
 * edge at full height beside the list; below it, it is the centered panel. Heading, body, footer,
 * focus, Escape and `onClose` are the same in both.
 */
export function PanelDialog({
  open,
  title,
  subtitle,
  titleTestId,
  testId,
  isContentFlush = false,
  dismissOnEscape = false,
  onClose,
  onExitComplete,
  closeLabel = '关闭详情',
  closeTestId = TESTIDS.roomDialogCloseButton,
  presentation = 'centered',
  children,
  footer,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly subtitle?: string;
  readonly titleTestId?: string;
  readonly testId?: string;
  /** Children print edge to edge (a full-bleed page) instead of inside the padded column. */
  readonly isContentFlush?: boolean;
  readonly dismissOnEscape?: boolean;
  /**
   * Called on the close key (and Escape with `dismissOnEscape`). `null`: a required step the room
   * finishes itself (the decrypto team setup): no close key, no dismissal.
   */
  readonly onClose: (() => void) | null;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  /** Accessible name of the close key. */
  readonly closeLabel?: string;
  readonly closeTestId?: string;
  readonly presentation?: 'centered' | 'side';
  readonly children: ReactNode;
  readonly footer: ReactNode;
}) {
  const viewportWidth = useViewportWidth();
  const isDocked = presentation === 'side' && viewportWidth >= SIDE_PANEL_MIN_VIEWPORT;
  return (
    <AppDialog.Root
      open={open}
      onOpenChange={(details) => {
        if (!details.open && onClose !== null) onClose();
      }}
      onExitComplete={onExitComplete}
      closeOnEscape={dismissOnEscape && onClose !== null}
      closeOnInteractOutside={false}
      lazyMount
      unmountOnExit
    >
      <AppDialog.Portal>
        <AppDialog.Backdrop tone="scrim" />
        <AppDialog.Positioner placement="center-sized">
          <AppDialog.Content
            className="panel-dialog"
            motion={isDocked ? 'slide-in-end' : 'pop'}
            data-layout={isDocked ? 'side' : 'centered'}
            style={{ '--panel-dialog-width': `${resolvePanelDialogWidth(viewportWidth)}px` }}
            data-testid={testId}
          >
            <header className="panel-dialog-header">
              <div className="panel-dialog-heading">
                {subtitle !== undefined && (
                  <AppDialog.Description className="panel-dialog-subtitle">
                    {subtitle}
                  </AppDialog.Description>
                )}
                <AppDialog.Title className="panel-dialog-title" data-testid={titleTestId}>
                  {title}
                </AppDialog.Title>
              </div>
              {onClose !== null && (
                <IconButton
                  label={closeLabel}
                  icon={<IconClose aria-hidden />}
                  onClick={onClose}
                  data-testid={closeTestId}
                />
              )}
            </header>
            <div className="panel-dialog-body" data-flush={isContentFlush}>
              {children}
            </div>
            {footer !== null && <footer className="panel-dialog-footer">{footer}</footer>}
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}
