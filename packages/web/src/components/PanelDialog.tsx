import './PanelDialog.css';

import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';

import { AppDialog } from '@/components/AppDialog';
import { IconButton } from '@/components/IconButton';
import { TabList } from '@/components/Tabs';
import { TESTIDS } from '@/testids';
import { useViewportWidth } from '@/utils/useViewportWidth';
import IconClose from '~icons/ion/close';

import { resolvePanelDialogWidth, SIDE_PANEL_MIN_VIEWPORT } from './panelDialogSize';

/**
 * The panel's tab row element, for `PanelDialogTabBar`'s portal. A store rather than state: the
 * row mounting re-renders only the tab bar (in the same commit, before the first paint), never the
 * panel and its dialog root.
 */
interface TabRow {
  readonly attach: (element: HTMLDivElement | null) => void;
  readonly subscribe: (onChange: () => void) => () => void;
  readonly getElement: () => HTMLDivElement | null;
}

function createTabRow(): TabRow {
  let element: HTMLDivElement | null = null;
  const listeners = new Set<() => void>();
  return {
    attach: (next) => {
      element = next;
      for (const listener of listeners) listener();
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    getElement: () => element,
  };
}

/** Inside a PanelDialog body: its tab row; outside: `null`. */
const PanelTabRowContext = createContext<TabRow | null>(null);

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
 * it (`docs/DESIGN.md`「浮层」).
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
              {onClose !== null && (
                <IconButton
                  label={closeLabel}
                  icon={<IconClose aria-hidden />}
                  onClick={onClose}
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

/**
 * The tab bar of a panel's own tabs (the tabs that split the panel's content: the update log and
 * feedback, the rounds of a record, the identities being edited). Same props as `TabList`; it
 * renders inside the caller's `Tabs` (state stays with the content that owns it) and is placed in
 * the panel's fixed tab row under the heading. Tabs that are content of their own (categories
 * inside a card) stay a `TabList` in place. Throws outside a `PanelDialog`.
 */
export function PanelDialogTabBar(props: ComponentProps<typeof TabList>) {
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
  readonly tabList: ComponentProps<typeof TabList>;
}) {
  const element = useSyncExternalStore(row.subscribe, row.getElement, noTabRowOnServer);
  if (element === null) return null;
  return createPortal(
    <div className="panel-dialog-tab-bar" data-variant={tabList.variant}>
      <TabList {...tabList} />
    </div>,
    element,
  );
}
