import './PanelDialog.css';

import { type ComponentProps, type ReactNode, use, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { AppDialog } from '@/components/AppDialog';
import { IconButton } from '@/components/IconButton';
import { type GroupHold, useGroupHold } from '@/components/keyGroup';
import { TabList } from '@/components/Tabs';
import { TESTIDS } from '@/testids';
import { useViewportWidth } from '@/utils/useViewportWidth';
import IconClose from '~icons/ion/close';

import { resolvePanelDialogWidth, SIDE_PANEL_MIN_VIEWPORT } from './panelDialogSize';
import { createTabRow, PanelTabRowContext, type TabRow } from './panelTabRow';

const noTabRowOnServer = () => null;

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
 *
 * A panel's own tabs draw their bar with `PanelDialogTabBar`: it lands in the panel's tab row
 * under the heading, outside the scrolling body, so the bar never scrolls and nothing passes above
 * it (`docs/DESIGN.md`「浮层」). A plain `TabList` in the body fails fast unless it declares
 * `scope="section"` (tabs that switch one section of the content).
 */
export function PanelDialog({
  open,
  title,
  subtitle,
  titleTestId,
  testId,
  isContentFlush = false,
  dismissOnEscape = false,
  onClose: onCloseProp,
  heldBy,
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
  /**
   * Work of the enclosing key group whose outcome the panel shows (its save): while it holds
   * (`KeyGroup.holds`), leaving would drop that outcome, so the close key stays visible but draws
   * held (the look table's held: dimmed, natively disabled) and Escape does nothing. Omitted: the
   * panel's close never waits. A way-out key in `footer` sits in the draft's `DraftFieldset`.
   */
  readonly heldBy?: GroupHold;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  /** Accessible name of the close key. */
  readonly closeLabel?: string;
  readonly closeTestId?: string;
  readonly presentation?: 'centered' | 'side';
  readonly children: ReactNode;
  readonly footer: ReactNode;
}) {
  const isHeld = useGroupHold('PanelDialog', heldBy);
  /** The close the user can act on now: none while held, none for a required step. */
  const onClose = isHeld ? null : onCloseProp;
  const viewportWidth = useViewportWidth();
  const isDocked = presentation === 'side' && viewportWidth >= SIDE_PANEL_MIN_VIEWPORT;
  const [tabRow] = useState(createTabRow);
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
              {onCloseProp !== null && (
                <IconButton
                  label={closeLabel}
                  icon={<IconClose aria-hidden />}
                  onClick={onCloseProp}
                  disabled={isHeld}
                  data-testid={closeTestId}
                />
              )}
            </header>
            <div ref={(element) => tabRow.attach(element)} className="panel-dialog-tabs" />
            <PanelTabRowContext value={tabRow}>
              <div className="panel-dialog-body" data-flush={isContentFlush}>
                {children}
              </div>
            </PanelTabRowContext>
            {footer !== null && <footer className="panel-dialog-footer">{footer}</footer>}
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}

type PanelTabBarProps = Omit<ComponentProps<typeof TabList>, 'scope'>;

/**
 * The tab bar of a panel's own tabs (the tabs that split the whole panel content: the update log
 * and feedback, the rounds of a record, the identities being edited). Same props as `TabList`; it
 * renders inside the caller's `Tabs` (state stays with the content that owns it) and is placed in
 * the panel's fixed tab row under the heading. Tabs that switch one section of the content (a
 * card's categories, a titled section's views) stay a `TabList scope="section"` in place. Throws
 * outside a PanelDialog body, including inside a dialog opened from one.
 */
export function PanelDialogTabBar(props: PanelTabBarProps) {
  const row = use(PanelTabRowContext);
  if (row === null) {
    throw new Error('[FAIL-FAST] PanelDialogTabBar renders only inside a PanelDialog');
  }
  return <PlacedTabBar row={row} tabList={props} />;
}

function PlacedTabBar({
  row,
  tabList,
}: {
  readonly row: TabRow;
  readonly tabList: PanelTabBarProps;
}) {
  const element = useSyncExternalStore(row.subscribe, row.getElement, noTabRowOnServer);
  if (element === null) return null;
  return createPortal(
    <div className="panel-dialog-tab-bar" data-variant={tabList.variant}>
      <PanelTabRowContext value={null}>
        <TabList {...tabList} />
      </PanelTabRowContext>
    </div>,
    element,
  );
}
