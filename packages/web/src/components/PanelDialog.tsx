import './PanelDialog.css';

import {
  type ComponentProps,
  type ReactNode,
  use,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';

import { BottomSheet, type SheetLayout } from '@/components/BottomSheet';
import { IconButton } from '@/components/IconButton';
import { TabList } from '@/components/Tabs';
import { TESTIDS } from '@/testids';
import { CANCEL_KEY, showAlert } from '@/utils/alert';
import { log } from '@/utils/logger';
import { useViewportWidth } from '@/utils/useViewportWidth';
import IconArrowBack from '~icons/ion/arrow-back';

import {
  type ActiveSubpage,
  createElementSlot,
  createPanelSubpageHost,
  type ElementSlot,
  PanelSubpageContext,
  type PanelSubpageHost,
  PanelTabRowContext,
} from './panelSlots';
import { resolvePanelDialogWidth } from './sheetSize';

const panelLog = log.extend('PanelDialog');

const noElementOnServer = () => null;

/** A form's save state: what decides whether closing it first asks to discard the edits. */
export interface UnsavedChanges {
  readonly isDirty: boolean;
  /** A save is in flight: the panel does not close until it settles. */
  readonly isSubmitting: boolean;
}

/**
 * How tall the panel is docked to the bottom edge (`SheetHeight`, docs/DESIGN.md「浮层」).
 * `full` is a form or an editor: `unsavedChanges` is the form's save state, or `null` when every
 * edit is kept as it is made (notes, user settings) and closing never asks.
 */
export type PanelHeight =
  | { readonly kind: 'fit' }
  | { readonly kind: 'expandable' }
  | { readonly kind: 'full'; readonly unsavedChanges: UnsavedChanges | null };

/**
 * Closes a form unless its edits would be lost: with unsaved edits it asks「放弃修改？」first
 * (a decision card, docs/DESIGN.md「浮层」), and while a save is in flight it stays. The panel's
 * close key, backdrop, Escape and drag use it; a form's own cancel key calls it too.
 */
export function closeUnlessUnsaved(unsavedChanges: UnsavedChanges | null, close: () => void) {
  if (unsavedChanges === null) {
    close();
    return;
  }
  if (unsavedChanges.isSubmitting) {
    panelLog.debug('Kept a form open while its save is in flight');
    return;
  }
  if (!unsavedChanges.isDirty) {
    close();
    return;
  }
  showAlert('放弃修改？', '还没有保存此次修改。', {
    kind: 'confirm',
    danger: false,
    confirm: { label: '确定', onPress: close },
    dismiss: CANCEL_KEY,
  });
}

/**
 * A panel (docs/DESIGN.md「浮层」): long content that scrolls, tabs, or a form, between a fixed
 * heading and an optional fixed footer, on the one sheet shell (`BottomSheet`). Docked to the
 * bottom edge on a phone it is as tall as `height` says; from 600px it is a card. Does not own
 * visibility or permissions: the caller owns `open`, a close from inside calls `onClose` (through
 * `closeUnlessUnsaved` for a form), and the presence plays the exit however it closed.
 *
 * `presentation="centered"`: a required step at every width (`onClose: null`, the decrypto team
 * setup). `presentation="side"`: a record's detail opened from a list (the admin user, agent and
 * word details): from 840px it docks to the inline-end edge at full height beside the list, below
 * it it is the card. Neither is dragged, and neither closes from the backdrop.
 *
 * A panel's own tabs draw their bar with `PanelDialogTabBar`: it lands in the panel's tab row
 * under the heading, outside the scrolling body, so the bar never scrolls and nothing passes above
 * it. A plain `TabList` in the body fails fast unless it declares `scope="section"`. A step of the
 * panel pushed over its content (a board to pick, the rules after the board) is a `PanelSubpage`.
 */
export function PanelDialog({
  open,
  title,
  subtitle,
  titleTestId,
  testId,
  isContentFlush = false,
  height,
  onClose,
  onExitComplete,
  closeLabel = '关闭详情',
  closeTestId = TESTIDS.roomDialogCloseButton,
  presentation = 'sheet',
  children,
  footer,
}: {
  readonly open: boolean;
  readonly title: string;
  /** One line under the title, the panel's accessible description. */
  readonly subtitle?: string;
  readonly titleTestId?: string;
  readonly testId?: string;
  /** Children print edge to edge (a full-bleed page) instead of inside the padded column. */
  readonly isContentFlush?: boolean;
  readonly height: PanelHeight;
  /**
   * Called on the close key, Escape, the backdrop and a drag down (a form asks first, see
   * `closeUnlessUnsaved`). `null`: no close key and no dismissal, for a required step the room
   * finishes itself (the decrypto team setup) or while an admin save is in flight.
   */
  readonly onClose: (() => void) | null;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  /** Accessible name of the close key. */
  readonly closeLabel?: string;
  readonly closeTestId?: string;
  readonly presentation?: SheetLayout;
  readonly children: ReactNode;
  readonly footer: ReactNode;
}) {
  const viewportWidth = useViewportWidth();
  const [tabRow] = useState(createElementSlot);
  const [subpages] = useState(createPanelSubpageHost);
  const activeSubpage = useSyncExternalStore(
    subpages.subscribe,
    subpages.getActive,
    noElementOnServer,
  );
  useSubpageFocusReturn(activeSubpage);
  const unsavedChanges = height.kind === 'full' ? height.unsavedChanges : null;
  const requestClose = onClose === null ? null : () => closeUnlessUnsaved(unsavedChanges, onClose);
  return (
    <BottomSheet
      open={open}
      title={title}
      onClose={requestClose}
      onExitComplete={onExitComplete}
      onEscapeKeyDown={(event) => {
        const subpage = subpages.getActive();
        if (subpage === null) return;
        event.preventDefault();
        subpage.back();
      }}
      testId={testId}
      height={height.kind}
      layout={presentation}
      widthPx={resolvePanelDialogWidth(viewportWidth)}
      header={{
        description: subtitle ?? null,
        closeLabel: onClose === null ? null : closeLabel,
        closeTestId,
        titleTestId,
      }}
      belowHeader={<div ref={(element) => tabRow.attach(element)} className="panel-dialog-tabs" />}
      subpageSlotRef={(element) => subpages.slot.attach(element)}
      bodyFlush={isContentFlush}
      footer={footer === null ? null : <footer className="panel-dialog-footer">{footer}</footer>}
      guarded={unsavedChanges !== null && (unsavedChanges.isDirty || unsavedChanges.isSubmitting)}
    >
      <PanelTabRowContext value={tabRow}>
        <PanelSubpageContext value={subpages}>{children}</PanelSubpageContext>
      </PanelTabRowContext>
    </BottomSheet>
  );
}

/** Back from a subpage, focus returns to the control in the panel that opened it. */
function useSubpageFocusReturn(activeSubpage: ActiveSubpage | null) {
  const lastSubpage = useRef<ActiveSubpage | null>(null);
  useLayoutEffect(() => {
    const closed = lastSubpage.current;
    lastSubpage.current = activeSubpage;
    if (activeSubpage !== null || closed === null || closed.returnFocusTo === null) return;
    // Back from the subpage the opener is visible again; it may have left (a pick that closed the step).
    if (closed.returnFocusTo.isConnected) closed.returnFocusTo.focus();
  }, [activeSubpage]);
}

type PanelTabBarProps = Omit<ComponentProps<typeof TabList>, 'scope'>;

/**
 * The tab bar of a panel's own tabs (the tabs that split the whole panel content: the update log
 * and feedback, the rounds of a record, the identities being edited). Same props as `TabList`; it
 * renders inside the caller's `Tabs` (state stays with the content that owns it) and is placed in
 * the panel's fixed tab row under the heading. Tabs that switch one section of the content (a
 * card's categories, a titled section's views) stay a `TabList scope="section"` in place. Throws
 * outside a PanelDialog body, including inside an overlay opened from one.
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
  readonly row: ElementSlot;
  readonly tabList: PanelTabBarProps;
}) {
  const element = useSyncExternalStore(row.subscribe, row.getElement, noElementOnServer);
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

/**
 * A step pushed over a panel's own content, in the same sheet (docs/DESIGN.md「浮层」: a panel
 * never opens a second panel over itself): the board picker from the room settings, the rules
 * after the board. Mount it anywhere in the panel's body to push it; unmount it to go back. It
 * replaces the panel's heading, tabs, body and footer with its own back key, title, body and
 * footer while the content stays mounted underneath (its draft is kept). Back and Escape call
 * `onBack`; the backdrop, a drag down and the panel's close still close the whole panel. Throws
 * outside a PanelDialog body.
 */
export function PanelSubpage({
  title,
  onBack,
  footer,
  children,
}: {
  readonly title: string;
  readonly onBack: () => void;
  readonly footer: ReactNode;
  readonly children: ReactNode;
}) {
  const host = use(PanelSubpageContext);
  if (host === null) {
    throw new Error('[FAIL-FAST] PanelSubpage renders only inside a PanelDialog');
  }
  return (
    <PlacedSubpage host={host} title={title} onBack={onBack} footer={footer}>
      {children}
    </PlacedSubpage>
  );
}

function PlacedSubpage({
  host,
  title,
  onBack,
  footer,
  children,
}: {
  readonly host: PanelSubpageHost;
  readonly title: string;
  readonly onBack: () => void;
  readonly footer: ReactNode;
  readonly children: ReactNode;
}) {
  const titleId = useId();
  const backRef = useRef<HTMLButtonElement>(null);
  const onBackRef = useRef(onBack);
  useLayoutEffect(() => {
    onBackRef.current = onBack;
  });
  useLayoutEffect(() => {
    const opener = document.activeElement;
    return host.open({
      back: () => onBackRef.current(),
      returnFocusTo: opener instanceof HTMLElement ? opener : null,
    });
  }, [host]);
  const element = useSyncExternalStore(
    host.slot.subscribe,
    host.slot.getElement,
    noElementOnServer,
  );
  useLayoutEffect(() => {
    if (element === null) return;
    const back = backRef.current;
    if (back === null) throw new Error('[FAIL-FAST] The subpage back key is not mounted');
    back.focus();
  }, [element]);
  if (element === null) return null;
  return createPortal(
    <section className="panel-subpage" aria-labelledby={titleId}>
      <header className="panel-subpage-header">
        <IconButton
          ref={backRef}
          label="返回"
          icon={<IconArrowBack aria-hidden />}
          onClick={onBack}
          data-testid={TESTIDS.panelSubpageBack}
        />
        <h2 id={titleId} className="panel-subpage-title">
          {title}
        </h2>
      </header>
      <PanelTabRowContext value={null}>
        <PanelSubpageContext value={null}>
          <div className="panel-subpage-body">{children}</div>
        </PanelSubpageContext>
      </PanelTabRowContext>
      {footer !== null && <footer className="panel-dialog-footer">{footer}</footer>}
    </section>,
    element,
  );
}
