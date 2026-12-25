import './PanelDialog.css';

import {
  type ReactNode,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';

import { ActionArt, type ActionDrawing } from '@/components/ActionArt';
import {
  BottomSheet,
  type SheetCloseVia,
  type SheetHeight,
  type SheetLayout,
} from '@/components/BottomSheet';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { HeadingsInSurface, HeadingsUnderTitle, PlacedHeading } from '@/components/SectionHeading';
import { LabeledSelect, type LabeledSelectProps } from '@/components/Select';
import { TabList, type TabListContent, type TabListLook } from '@/components/Tabs';
import { TESTIDS } from '@/testids';
import { CANCEL_KEY, showAlert } from '@/utils/alert';
import { log } from '@/utils/logger';

import {
  type ActiveSubpage,
  createPanelHost,
  createPanelPageSlots,
  type DeclaredUnsavedChanges,
  type ElementSlot,
  holdsClose,
  type PanelHost,
  PanelHostContext,
  PanelPageSlotsContext,
  PanelSubpageParentContext,
  type StackedSubpage,
} from './panelSlots';
import { PANEL_CARD_MAX_WIDTH } from './sheetSize';

const panelLog = log.extend('PanelDialog');

/** The panel's own form (`unsavedChanges`) in `heldBy`, before the labels declared in its body. */
const OWN_FORM = '面板表单';

const noElementOnServer = () => null;

/**
 * A form's save state: what decides whether closing it first asks to discard the edits. Any panel
 * page can carry one, whatever its height (docs/DESIGN.md「浮层」): a form in a panel that opens at
 * three quarters of the screen (the feedback in「公告与反馈」) asks the same way as a full-height one.
 */
export interface UnsavedChanges {
  readonly isDirty: boolean;
  /**
   * A save is in flight: the page does not close until it settles. It is the work of the page's
   * own key group (`keys.holds(...)` of the group whose submit key saves the form), so the hold
   * and the save key's busy look come from one flight.
   */
  readonly isSubmitting: boolean;
}

/**
 * Closes a page with a form unless its edits would be lost: with unsaved edits it asks
 * 「放弃修改？」first (a decision card, docs/DESIGN.md「浮层」), and while a save is in flight it
 * stays. `null`: nothing to lose (no input, or every edit is kept as it is made), it closes. A
 * panel's close key, backdrop, Escape and drag use it, a subpage's back key and Escape too, and a
 * form's own cancel key calls it. `page` names the panel or subpage in the log.
 */
export function closeUnlessUnsaved(
  page: string,
  unsavedChanges: UnsavedChanges | null,
  close: () => void,
) {
  if (unsavedChanges === null || !holdsClose(unsavedChanges)) {
    close();
    return;
  }
  if (unsavedChanges.isSubmitting) {
    panelLog.debug('Kept a page open while its save is in flight', { page });
    return;
  }
  showAlert('放弃修改？', '还没有保存此次修改。', {
    kind: 'confirm',
    danger: false,
    confirm: { label: '确定', onPress: close },
    dismiss: CANCEL_KEY,
  });
}

/** A panel's own form and the drafts declared in it, combined; `heldBy` names what holds the close. */
interface CombinedUnsavedChanges extends UnsavedChanges {
  readonly heldBy: readonly string[];
}

function combineUnsavedChanges(
  own: UnsavedChanges | null,
  declared: DeclaredUnsavedChanges,
): CombinedUnsavedChanges {
  const ownHolds = own !== null && holdsClose(own);
  return {
    isDirty: declared.isDirty || (own !== null && own.isDirty),
    isSubmitting: declared.isSubmitting || (own !== null && own.isSubmitting),
    heldBy: ownHolds ? [OWN_FORM, ...declared.declaredBy] : declared.declaredBy,
  };
}

function usePanelHost(caller: string): PanelHost {
  const host = use(PanelHostContext);
  if (host === null) throw new Error(`[FAIL-FAST] ${caller} renders only inside a PanelDialog`);
  return host;
}

/**
 * Declares a draft owned by content deep in a panel's body (the feedback form of「公告与反馈」,
 * the password form of the user settings) to the panel it renders in: while it is dirty the
 * panel's close (close key, backdrop, Escape, drag) asks「放弃修改？」first, and while it saves
 * the panel stays, as for the panel's own `unsavedChanges`. Withdrawn on unmount. The same content
 * rendered on a page (the settings page) has no panel close to guard, and declares nothing.
 * `label` names the draft in the close log.
 */
export function useDeclareUnsavedChanges(label: string, unsavedChanges: UnsavedChanges) {
  const host = use(PanelHostContext);
  const [owner] = useState(() => ({}));
  const { isDirty, isSubmitting } = unsavedChanges;
  useLayoutEffect(() => {
    if (host === null) return undefined;
    host.unsavedChanges.declare(owner, label, { isDirty, isSubmitting });
    return undefined;
  }, [host, owner, label, isDirty, isSubmitting]);
  useLayoutEffect(() => {
    if (host === null) return undefined;
    return () => host.unsavedChanges.withdraw(owner);
  }, [host, owner]);
}

/**
 * A panel (docs/DESIGN.md「浮层」): long content that scrolls, tabs, or a form, between a fixed
 * heading and an optional fixed footer, on the one sheet shell (`BottomSheet`). Docked to the
 * bottom edge on a phone it is as tall as `height` says; from 600px it is a card. Does not own
 * visibility or permissions: the caller owns `open`, a close from inside calls `onClose` (through
 * `closeUnlessUnsaved`), and the presence plays the exit however it closed.
 *
 * `unsavedChanges` is the panel's own form state at any height, or `null` when the panel has no
 * input or keeps every edit as it is made (notes, user settings). Drafts owned deeper in the body
 * declare themselves (`useDeclareUnsavedChanges`, a `PanelSubpage`'s `unsavedChanges`); a close
 * asks or holds for all of them.
 *
 * `presentation="centered"`: a card at every width, never dragged. For a required step
 * (`onClose: null`, the decrypto team setup), the admin agent form, and a panel whose body has its
 * own drag gesture (the word category manager's drag-to-reorder rows): a docked sheet drags with a
 * press on its content, so on a phone the sheet and the row would claim the same press.
 * `presentation="side"`: a record's detail opened from a list (the admin user, agent and
 * word details): from 840px it docks to the inline-end edge at full height beside the list, below
 * it it is the card. Neither is dragged, and neither closes from the backdrop.
 *
 * A panel never opens over a panel: one rendered in a panel's body throws; content opened from both
 * a page and a panel is a `PanelOrSubpage`. A panel's own tabs draw their bar with
 * `PanelDialogTabBar`: it lands in the panel's tab row under the heading, outside the scrolling
 * body, so the bar never scrolls and nothing passes above it. A plain `TabList` in the body fails
 * fast unless it declares `scope="section"`. A step of the panel pushed over its content (a board
 * to pick, the rules after the board) is a `PanelSubpage`.
 */
export function PanelDialog({
  open,
  title,
  titleIllustration,
  subtitle,
  titleTestId,
  testId,
  pageTitle,
  isContentFlush = false,
  height,
  unsavedChanges,
  onClose,
  onExitComplete,
  closeLabel = '关闭详情',
  closeTestId = TESTIDS.roomDialogCloseButton,
  presentation = 'sheet',
  children,
  footer,
  footerInset,
}: {
  readonly open: boolean;
  readonly title: string;
  /** Decorative image before the heading; the title alone still names the panel. */
  readonly titleIllustration?: ActionDrawing;
  /** One line under the title, the panel's accessible description. */
  readonly subtitle?: string;
  readonly titleTestId?: string;
  readonly testId?: string;
  /** Use the screen heading scale when this panel presents a standalone page. */
  readonly pageTitle?: boolean;
  /** Children print edge to edge (a full-bleed page) instead of inside the padded column. */
  readonly isContentFlush?: boolean;
  /** Remove top and side insets, retaining the standard bottom spacing and safe area. */
  readonly footerInset?: 'flush';
  readonly height: SheetHeight;
  /** The panel's own form (see above); `null`: nothing of the panel's own is lost on close. */
  readonly unsavedChanges: UnsavedChanges | null;
  /**
   * Called on the close key, Escape, the backdrop and a drag down (a form asks first, see
   * `closeUnlessUnsaved`). While a save declared in the panel is in flight the close key stays
   * visible but draws held (the look table's held: dimmed, natively disabled) and Escape, the
   * backdrop and a drag down do nothing (`BottomSheet` `held`). `null`: no close key and no
   * dismissal, for a required step the room finishes itself (the decrypto team setup); only a
   * `centered` or `side` panel, which is never dragged.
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
  const outerPanel = use(PanelHostContext);
  if (outerPanel !== null) {
    throw new Error(
      `[FAIL-FAST] PanelDialog「${title}」renders inside the panel「${outerPanel.getTitle()}」: a panel never opens over a panel; push a PanelSubpage (or render a PanelOrSubpage) instead`,
    );
  }
  const [host] = useState(() => createPanelHost(title));
  useLayoutEffect(() => {
    host.retitle(title);
  }, [host, title]);
  const [slots] = useState(createPanelPageSlots);
  const stack = useSyncExternalStore(
    host.subpages.subscribe,
    host.subpages.getStack,
    host.subpages.getStack,
  );
  const declared = useSyncExternalStore(
    host.unsavedChanges.subscribe,
    host.unsavedChanges.getCombined,
    host.unsavedChanges.getCombined,
  );
  useSubpageFocusReturn(stack);
  const combined = combineUnsavedChanges(unsavedChanges, declared);
  const requestClose =
    onClose === null
      ? null
      : (via: SheetCloseVia) => {
          // A save in flight holds the sheet itself (`held`: no close reaches here), so what can
          // hold a close that arrives is edits, named by `heldBy`.
          if (combined.isDirty) {
            panelLog.debug('Close requested with unsaved changes', {
              panel: title,
              heldBy: combined.heldBy,
              via,
            });
          }
          closeUnlessUnsaved(title, combined, onClose);
        };
  return (
    <BottomSheet
      open={open}
      title={title}
      onClose={requestClose}
      onExitComplete={onExitComplete}
      onEscapeKeyDown={(event) => {
        // A handled Escape must not dismiss the page just uncovered by that same keydown.
        if (event.defaultPrevented) return;
        const top = host.subpages.getStack().at(-1);
        if (top === undefined) return;
        event.preventDefault();
        top.subpage.back();
      }}
      testId={testId}
      height={height}
      layout={presentation}
      cardMaxWidth={PANEL_CARD_MAX_WIDTH}
      header={{
        actions: (
          <>
            {titleIllustration !== undefined && (
              <ActionArt name={titleIllustration} className="panel-dialog-title-illustration" />
            )}
            <div className="header-actions" ref={(element) => slots.actions.attach(element)} />
          </>
        ),
        pageTitle,
        description: subtitle ?? null,
        closeLabel: onClose === null ? null : closeLabel,
        closeTestId,
        titleTestId,
      }}
      belowHeader={
        <div
          ref={(element) => slots.tabs.attach(element)}
          className="panel-dialog-tabs ink-divider"
        />
      }
      subpageSlotRef={(element) => host.subpages.slot.attach(element)}
      bodyFlush={isContentFlush}
      footer={
        footer === null ? null : (
          <footer className="panel-dialog-footer" data-inset={footerInset}>
            {footer}
          </footer>
        )
      }
      guarded={holdsClose(combined)}
      held={combined.isSubmitting}
    >
      <PanelPageSlotsContext value={slots}>
        <PanelHostContext value={host}>{children}</PanelHostContext>
      </PanelPageSlotsContext>
    </BottomSheet>
  );
}

/**
 * Back from a subpage, focus returns to the control that opened it, on the page it uncovers. Runs
 * after the stack's change re-renders the panel, once the uncovered page is visible again.
 */
function useSubpageFocusReturn(stack: readonly StackedSubpage[]) {
  const lastStack = useRef(stack);
  useLayoutEffect(() => {
    const left = lastStack.current.filter((entry) => !stack.includes(entry));
    lastStack.current = stack;
    const lowestLeft = left[0];
    if (lowestLeft === undefined || lowestLeft.returnFocusTo === null) return;
    // The opener may have left with the page (a pick that closed the step).
    if (lowestLeft.returnFocusTo.isConnected) lowestLeft.returnFocusTo.focus();
  }, [stack]);
}

type PanelTabBarProps = TabListLook & TabListContent;

/**
 * The current page's fixed slots, never those of a dialog underneath it.
 */
function usePanelPageSlots(component: string) {
  const slots = use(PanelPageSlotsContext);
  if (slots === null) {
    throw new Error(`[FAIL-FAST] ${component} renders only inside a PanelDialog`);
  }
  return slots;
}

/** Keep a page's live actions next to its title, before the panel's own close key. */
export function PanelHeaderActions({ children }: { readonly children: ReactNode }) {
  const { actions } = usePanelPageSlots('PanelHeaderActions');
  const element = useSyncExternalStore(actions.subscribe, actions.getElement, noElementOnServer);
  if (element === null) return null;
  return createPortal(
    <PanelPageSlotsContext value={null}>{children}</PanelPageSlotsContext>,
    element,
  );
}

/**
 * The tab bar of a panel page's own tabs (the tabs that split the whole page content: the update
 * log and feedback, the rounds of a record). Same props as `TabList`; it renders inside the
 * caller's `Tabs` (state stays with the content that owns it) and is placed in the fixed tab row
 * under the heading of the page it renders in, the panel's or a subpage's. Tabs that switch one
 * section of the content (a card's categories, a titled section's views) stay a
 * `TabList scope="section"` in place. Throws outside a panel page, including inside an overlay
 * opened from one.
 */
export function PanelDialogTabBar(props: PanelTabBarProps) {
  const { tabs: row } = usePanelPageSlots('PanelDialogTabBar');
  return (
    <PlacedInTabRow row={row} look={props.variant}>
      <TabList {...props} />
    </PlacedInTabRow>
  );
}

/**
 * The drop-down picking which item a panel page's whole content shows, when the items are too
 * many or too long for a phone row of tabs (the identities being edited, docs/DESIGN.md
 * "Choosing among values"): a `LabeledSelect` in the same fixed row as `PanelDialogTabBar`, so it
 * never scrolls away from the content it switches. Throws outside a panel page.
 */
export function PanelDialogSelectBar<V extends string>(props: LabeledSelectProps<V>) {
  const { tabs: row } = usePanelPageSlots('PanelDialogSelectBar');
  return (
    <PlacedInTabRow row={row} look="select">
      <LabeledSelect {...props} />
    </PlacedInTabRow>
  );
}

function PlacedInTabRow({
  row,
  look,
  children,
}: {
  readonly row: ElementSlot;
  /** The row's padding: a tab look, or `select` for a `PanelDialogSelectBar`. */
  readonly look: PanelTabBarProps['variant'] | 'select';
  readonly children: ReactNode;
}) {
  const element = useSyncExternalStore(row.subscribe, row.getElement, noElementOnServer);
  if (element === null) return null;
  return createPortal(
    <div className="panel-dialog-tab-bar" data-variant={look}>
      <PanelPageSlotsContext value={null}>{children}</PanelPageSlotsContext>
    </div>,
    element,
  );
}

interface PanelSubpageProps {
  readonly title: string;
  /** Match the standalone screen's heading when it is pushed as a step. */
  readonly pageTitle?: boolean | 'centered';
  readonly testId?: string;
  /**
   * What leaving this subpage loses (its own form, a save in flight), or `null`. Back and Escape
   * ask or hold for it (`closeUnlessUnsaved`), and so does the whole panel's close: it is declared
   * to the panel like `useDeclareUnsavedChanges`.
   */
  readonly unsavedChanges: UnsavedChanges | null;
  readonly onBack: () => void;
  readonly footer: ReactNode;
  readonly children: ReactNode;
}

/**
 * A step pushed over a panel's own content, in the same sheet (docs/DESIGN.md「浮层」: a panel
 * never opens a second panel over itself): the board picker from the room settings, the rules
 * after the board, a board's strategy from the board picker. Mount it in the body of the page it
 * continues (the panel's content or a subpage; one per page) to push it, even together with that
 * page; unmount it to go back. It replaces the
 * panel's heading, tabs, body and footer with its own back key, title, tab row
 * (`PanelDialogTabBar` in its body lands there), body and footer while the pages under it stay
 * mounted (their drafts are kept). Back and Escape leave it through `closeUnlessUnsaved`; the
 * backdrop, a drag down and the panel's close still close the whole panel. Throws outside a
 * PanelDialog body.
 */
export function PanelSubpage(props: PanelSubpageProps) {
  const host = usePanelHost('PanelSubpage');
  const parent = use(PanelSubpageParentContext);
  return <PlacedSubpage host={host} parent={parent} {...props} />;
}

function PlacedSubpage({
  host,
  parent,
  title,
  pageTitle,
  testId,
  unsavedChanges,
  onBack,
  footer,
  children,
}: PanelSubpageProps & {
  readonly host: PanelHost;
  readonly parent: ActiveSubpage | null;
}) {
  const backRef = useRef<HTMLButtonElement>(null);
  const latest = useRef({ title, unsavedChanges, onBack });
  useLayoutEffect(() => {
    latest.current = { title, unsavedChanges, onBack };
  });
  const [subpage] = useState<ActiveSubpage>(() => ({
    getTitle: () => latest.current.title,
    back: () =>
      closeUnlessUnsaved(
        latest.current.title,
        latest.current.unsavedChanges,
        latest.current.onBack,
      ),
  }));
  useLayoutEffect(() => {
    const opener = document.activeElement;
    return host.subpages.push(subpage, parent, opener instanceof HTMLElement ? opener : null);
  }, [host, parent, subpage]);
  const isDirty = unsavedChanges !== null && unsavedChanges.isDirty;
  const isSubmitting = unsavedChanges !== null && unsavedChanges.isSubmitting;
  useLayoutEffect(() => {
    host.unsavedChanges.declare(subpage, title, { isDirty, isSubmitting });
  }, [host, subpage, title, isDirty, isSubmitting]);
  useLayoutEffect(() => () => host.unsavedChanges.withdraw(subpage), [host, subpage]);
  const stack = useSyncExternalStore(
    host.subpages.subscribe,
    host.subpages.getStack,
    host.subpages.getStack,
  );
  const isOnTop = stack.at(-1)?.subpage === subpage;
  // Uncovered again (back from a subpage pushed over it) it shows at once, without the push slide.
  const [wasCovered, setWasCovered] = useState(false);
  if (!isOnTop && stack.some((entry) => entry.subpage === subpage) && !wasCovered) {
    setWasCovered(true);
  }
  const [slots] = useState(createPanelPageSlots);
  const element = useSyncExternalStore(
    host.subpages.slot.subscribe,
    host.subpages.slot.getElement,
    noElementOnServer,
  );
  // Pushed, focus moves to the back key once the subpage shows; uncovered, it returns to the
  // control that pushed the subpage above (`useSubpageFocusReturn`).
  const hasShown = useRef(false);
  useLayoutEffect(() => {
    if (element === null || !isOnTop || hasShown.current) return;
    hasShown.current = true;
    const back = backRef.current;
    if (back === null) throw new Error('[FAIL-FAST] The subpage back key is not mounted');
    back.focus();
  }, [element, isOnTop]);
  if (element === null) return null;
  const backKey = {
    ref: backRef,
    label: '返回',
    icon: <InkIcon name="back" />,
    onClick: subpage.back,
    disabled: isSubmitting,
    'data-testid': TESTIDS.panelSubpageBack,
  };
  // A subpage stacks directly under the panel's h1 title, wherever it was pushed from (a nested
  // subpage's React context is its opener's), so its own title is always an h2.
  return createPortal(
    <HeadingsInSurface>
      <section
        className="panel-subpage"
        data-testid={testId}
        hidden={!isOnTop}
        data-uncovered={wasCovered}
      >
        <header
          className={
            pageTitle === 'centered'
              ? 'panel-page-header page-header-layout ink-divider'
              : 'panel-subpage-header ink-divider'
          }
        >
          {pageTitle === 'centered' ? (
            <IconButton {...backKey} variant="plain" size="lg" />
          ) : (
            <IconButton {...backKey} />
          )}
          <PlacedHeading
            className={pageTitle ? 'panel-subpage-title page-heading' : 'panel-subpage-title'}
          >
            {title}
          </PlacedHeading>
          <div className="header-actions" ref={(row) => slots.actions.attach(row)} />
        </header>
        <div ref={(row) => slots.tabs.attach(row)} className="panel-dialog-tabs ink-divider" />
        <PanelPageSlotsContext value={slots}>
          <PanelSubpageParentContext value={subpage}>
            <div className="panel-subpage-body">
              <HeadingsUnderTitle>{children}</HeadingsUnderTitle>
            </div>
          </PanelSubpageParentContext>
        </PanelPageSlotsContext>
        {footer !== null && <footer className="panel-dialog-footer">{footer}</footer>}
      </section>
    </HeadingsInSurface>,
    element,
  );
}

/**
 * Content opened both from a page and from inside a panel (a board's strategy: from the room
 * screen, and from the encyclopedia and board picker that also render in panels; the toolbox
 * identity setup: from the create page, and from the room settings panel): a `PanelDialog` on a
 * page, a `PanelSubpage` pushed over the panel inside one (a panel never opens over a panel). The
 * close key of the panel is the subpage's back key; `onExitComplete` follows the subpage's
 * removal, which has no exit to play. `presentation` stays the panel's: a step of a panel's flow
 * is always a sheet.
 */
export function PanelOrSubpage({
  open,
  title,
  testId,
  height,
  unsavedChanges,
  onClose,
  onExitComplete,
  closeLabel,
  footer,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  /** On the panel, or on the subpage section inside a panel. */
  readonly testId?: string;
  readonly height: SheetHeight;
  readonly unsavedChanges: UnsavedChanges | null;
  readonly onClose: () => void;
  readonly onExitComplete?: () => void;
  readonly closeLabel?: string;
  readonly footer: ReactNode;
  readonly children: ReactNode;
}) {
  const panel = use(PanelHostContext);
  if (panel === null) {
    return (
      <PanelDialog
        open={open}
        title={title}
        testId={testId}
        height={height}
        unsavedChanges={unsavedChanges}
        onClose={onClose}
        onExitComplete={onExitComplete}
        closeLabel={closeLabel}
        footer={footer}
      >
        {children}
      </PanelDialog>
    );
  }
  return (
    <SubpageWhileOpen
      open={open}
      title={title}
      pageTitle={height === 'page' ? 'centered' : undefined}
      testId={testId}
      unsavedChanges={unsavedChanges}
      onBack={onClose}
      onExitComplete={onExitComplete}
      footer={footer}
    >
      {children}
    </SubpageWhileOpen>
  );
}

function SubpageWhileOpen({
  open,
  onExitComplete,
  ...subpage
}: PanelSubpageProps & {
  readonly open: boolean;
  readonly onExitComplete: (() => void) | undefined;
}) {
  // The subpage's removal is its exit (it has none to play): reported once it has been shown and
  // is gone, never for a first mount closed.
  const hasOpened = useRef(open);
  useEffect(() => {
    if (open) {
      hasOpened.current = true;
      return;
    }
    if (!hasOpened.current) return;
    hasOpened.current = false;
    onExitComplete?.();
  }, [open, onExitComplete]);
  if (!open) return null;
  return <PanelSubpage {...subpage} />;
}
