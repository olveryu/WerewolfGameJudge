import './BottomSheet.css';
import './HeaderSurface.css';

import { createContext, type ReactNode, use, useLayoutEffect, useState } from 'react';

import { AppDrawer, type DrawerPlacement } from '@/components/AppDialog';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { useViewportWidth } from '@/theme/windowClass';
import { log } from '@/utils/logger';

import { isSheetDocked, SIDE_PANEL_MIN_VIEWPORT } from './sheetSize';

const sheetLog = log.extend('BottomSheet');

/**
 * How a sheet learns it has a visible title: a mounted `SheetTitle` registers with the sheet it is
 * in, and the sheet drops its `aria-label` while one is registered (the title names it through
 * `aria-labelledby`). Whether the title is drawn is the one fact; nothing declares it beside it.
 */
interface SheetTitleRegistry {
  /** The sheet's `title`, for errors. */
  readonly sheetName: string;
  /** Called by a mounted `SheetTitle` with `sheetName`; returns its unregistration. */
  readonly register: (sheetName: string) => () => void;
}

const SheetTitleContext = createContext<SheetTitleRegistry | null>(null);

/**
 * The sheet's own visible heading row: the title, an optional line under it, and a close key
 * (`closeLabel: null` when a confirm row below is the sheet's way out).
 */
export interface BottomSheetHeader {
  readonly actions?: ReactNode;
  readonly pageTitle?: boolean;
  readonly description: string | null;
  readonly closeLabel: string | null;
  readonly closeTestId?: string;
  readonly titleTestId?: string;
}

/**
 * How tall a sheet docked to the bottom edge is (docs/DESIGN.md「浮层」). `fit`: as tall as its
 * content (a look, a pick). `expandable`: long content; it opens at three quarters of the screen
 * and is dragged up to full height. `full`: a form; it opens at full height only, its footer
 * pinned to the bottom. `page`: a drill-down that replaces the whole phone view, including
 * its heading, without unmounting the list beneath it.
 * Lifted into a card (from 600px) every sheet is as tall as its content, capped.
 */
export type SheetHeight = 'fit' | 'expandable' | 'full' | 'page';

/**
 * `sheet`: docked to the bottom edge below 600px, a card from there. `centered`: a card at every
 * width, never dragged (a required step). `side`: a record's detail, docked to the inline-end edge
 * from 840px, a card below it.
 */
export type SheetLayout = 'sheet' | 'centered' | 'side';

/**
 * Snap points as zag reads them: a fraction of the viewport height (`@zag-js/drawer` 1.47). An
 * `expandable` sheet opens and rests at three quarters, above iOS's `.medium` detent (about half
 * the screen): under a panel's fixed grabber, heading and tab row, half a phone screen leaves too
 * little body.
 */
const EXPANDABLE_REST_POINT = 0.75;
const FULL_SHEET = 1;
const EXPANDABLE_SNAP_POINTS = [EXPANDABLE_REST_POINT, FULL_SHEET];
const SINGLE_SNAP_POINT = [FULL_SHEET];

function resolvePlacement(layout: SheetLayout, viewportWidth: number): DrawerPlacement {
  if (layout === 'side' && viewportWidth >= SIDE_PANEL_MIN_VIEWPORT) return 'end';
  if (layout === 'sheet' && isSheetDocked(viewportWidth)) return 'bottom';
  return 'center';
}

/**
 * How a close request reached the sheet: its close key, or zag's dismissal (Escape, the backdrop,
 * a drag down). zag 1.47's `OpenChangeDetails` carries only `open`, so the three dismissals are one
 * value here; nothing guesses which it was.
 */
export type SheetCloseVia = 'close-key' | 'dismiss';

/**
 * The sheet's scrolling body: its insets, scroll and overscroll. The sheet draws it under its own
 * heading; a sheet without a heading whose content is a plain scrolling column (the room menu)
 * draws its content in one too, so every sheet body is this one.
 */
export function BottomSheetBody({
  flush = false,
  hasFooter = false,
  testId,
  children,
}: {
  readonly flush?: boolean;
  readonly hasFooter?: boolean;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="bottom-sheet-body"
      // The scrolling body's mark, read only by sheetScroll.ts `sheetScrollerOf`.
      data-sheet-scroller
      data-flush={flush}
      data-has-footer={hasFooter}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

/**
 * The one sheet shell (docs/DESIGN.md「浮层」), on Ark's drawer: `PickerSheet`, `InfoSheet` and
 * `PanelDialog` build on it (and the drawing toolbar's tool sheets); pages never use it directly.
 * Below 600px it docks to the bottom edge and is dragged by its grabber or its content (between
 * snap points, or down to close); from 600px it is lifted into a card in the screen gutter and is
 * not dragged (Material 3). The placement follows the viewport on one drawer, so a resize never
 * remounts the content (a form keeps its draft).
 *
 * Controlled: the caller owns `open`; a close from inside (the close key, the backdrop on a
 * `sheet`, Escape, a drag down) calls `onClose` at once, and the presence plays the exit however
 * it closed. `onClose: null` is a required step the room finishes itself (only `centered` or
 * `side`, never dragged): no close key, no dismissal. `guarded`: a close request may be refused (an unsaved form that asks first; `held`
 * implies it). zag 1.47 leaves a controlled drawer where a drag released it when its
 * `onOpenChange` keeps it open (`scheduleSnapBack` runs only without one), so a guarded sheet
 * snaps through its points in order (`snapToSequentialPoints`): a slow drag down settles back on
 * its snap point, and a flick down asks to close (and settles back if the answer is no).
 *
 * With `header` the sheet draws the title row itself and pads and scrolls the children under it
 * (`belowHeader`, then the body, then `footer`, a row that stays put below them); without it the
 * children lay out the whole sheet. Children that draw their own heading row render its title
 * as `SheetTitle`. The header's title is a `SheetTitle` too: a sheet with a mounted `SheetTitle`
 * is named by it, and only a sheet without one (no visible title) has `title` as its `aria-label`.
 * A second `SheetTitle` in one sheet (one beside the header's, or two in the children) fails fast.
 */
export function BottomSheet({
  open,
  title,
  onClose,
  onExitComplete,
  onEscapeKeyDown,
  testId,
  height,
  layout = 'sheet',
  cardMaxWidth,
  header,
  cornerCloseLabel,
  belowHeader,
  subpageSlotRef,
  bodyFlush = false,
  footer,
  held = false,
  guarded = false,
  initialFocus,
  finalFocus,
  children,
}: {
  readonly open: boolean;
  /**
   * The heading with `header`; without one, the `aria-label` unless the children draw a
   * `SheetTitle` (then a name for logs and errors only).
   */
  readonly title: string;
  readonly onClose: ((via: SheetCloseVia) => void) | null;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  /** Escape pressed inside the sheet; `event.preventDefault()` keeps the sheet open. */
  readonly onEscapeKeyDown?: (event: KeyboardEvent) => void;
  readonly testId?: string;
  readonly height: SheetHeight;
  readonly layout?: SheetLayout;
  /** Optional reading cap for a card in a non-compact window, shared with print export. */
  readonly cardMaxWidth?: number;
  readonly header?: BottomSheetHeader;
  /**
   * Without `header`: accessible name of a close key drawn in the sheet's top corner, over
   * content that draws to the sheet's edges itself (a profile card's banner).
   */
  readonly cornerCloseLabel?: string;
  /** A fixed row between the heading and the scrolling body (a panel's tab row). */
  readonly belowHeader?: ReactNode;
  /**
   * Receives the element a pushed step portals into (a panel's `PanelSubpage`): while it has
   * content, it takes the sheet over and the heading, body and footer stay mounted out of view.
   */
  readonly subpageSlotRef?: (element: HTMLDivElement | null) => void;
  /** Children print edge to edge instead of inside the padded column. */
  readonly bodyFlush?: boolean;
  readonly footer?: ReactNode;
  /**
   * An action pressed inside the sheet is in flight: no close of any kind until it settles. The
   * close key stays visible, natively disabled (the key look table's held); Escape and the
   * backdrop are off; a drag down snaps back through its points (`snapToSequentialPoints`) and
   * the dismissal zag still reports for it is dropped.
   */
  readonly held?: boolean;
  /** A close request may be refused (see above). */
  readonly guarded?: boolean;
  /**
   * The element focused on opening (zag's `initialFocusEl`). Omitted: the first focusable element
   * of the sheet. A `null` result falls back to that too.
   */
  readonly initialFocus?: () => HTMLElement | null;
  /**
   * The element focused after closing (zag's `finalFocusEl`), for a sheet opened by a key: iOS
   * WebKit does not focus a tapped button, so the element focused before opening may be the body.
   */
  readonly finalFocus?: () => HTMLElement | null;
  readonly children: ReactNode;
}) {
  if (
    header === undefined &&
    (belowHeader !== undefined || bodyFlush || subpageSlotRef !== undefined)
  ) {
    throw new Error(
      '[FAIL-FAST] BottomSheet lays out belowHeader, bodyFlush and a subpage only under its header',
    );
  }
  const hasCloseKey =
    cornerCloseLabel !== undefined || (header !== undefined && header.closeLabel !== null);
  if (onClose === null && hasCloseKey) {
    throw new Error('[FAIL-FAST] A BottomSheet without onClose cannot draw a close key');
  }
  // zag 1.47 lets a docked drawer be dragged whenever it is open, and with `onOpenChange` set it
  // never snaps a refused close back (`scheduleSnapBack`): a sheet that cannot close would stop
  // where the drag left it. A required step is a `centered` card, a held record a `side` one.
  if (onClose === null && layout === 'sheet') {
    throw new Error(
      `[FAIL-FAST] BottomSheet「${title}」has no onClose with layout "sheet": a sheet docked to the bottom edge is dragged down to close; a step that cannot be dismissed is "centered"`,
    );
  }
  const viewportWidth = useViewportWidth();
  const placement = resolvePlacement(layout, viewportWidth);
  const isWideCard = placement === 'center' && !isSheetDocked(viewportWidth);
  const isExpandable = placement === 'bottom' && height === 'expandable';
  const snapPoints = isExpandable ? EXPANDABLE_SNAP_POINTS : SINGLE_SNAP_POINT;
  const [expandableSnapPoint, setExpandableSnapPoint] = useState<number | string>(
    EXPANDABLE_REST_POINT,
  );
  const close = onClose !== null && !held ? onClose : null;
  const [isTitled, setIsTitled] = useState(false);
  // One registration at a time, read and written only by `register` and its cleanup (called from
  // SheetTitle's layout effect), never during render.
  const [registerTitle] = useState(() => {
    let isRegistered = false;
    return (sheetName: string) => {
      if (isRegistered) {
        throw new Error(
          `[FAIL-FAST] BottomSheet「${sheetName}」draws two titles: a SheetTitle beside the header's title, or two SheetTitle`,
        );
      }
      isRegistered = true;
      setIsTitled(true);
      return () => {
        isRegistered = false;
        setIsTitled(false);
      };
    };
  });
  const titleRegistry: SheetTitleRegistry = {
    sheetName: title,
    register: registerTitle,
  };
  return (
    <AppDrawer.Root
      open={open}
      logName={`BottomSheet「${title}」`}
      onOpenChange={(details) => {
        // zag's drawer reports `open: false` twice for a controlled sheet: once as the close
        // request and again when its exit ends (`closing` → `closed` runs `invokeOnClose`). Only
        // the request, made while the caller still has the sheet open, is forwarded.
        if (!details.open && open) {
          if (close !== null) close('dismiss');
          // Escape and the backdrop are off while held; what still arrives is a drag released
          // past the close point, which settles back on its snap point.
          else if (held) sheetLog.debug('Kept a held sheet open on a dismissal', { sheet: title });
        }
      }}
      onExitComplete={() => {
        setExpandableSnapPoint(EXPANDABLE_REST_POINT);
        onExitComplete?.();
      }}
      onEscapeKeyDown={onEscapeKeyDown}
      closeOnEscape={close !== null}
      closeOnInteractOutside={close !== null && layout === 'sheet'}
      // zag resolves snap points against the content's layout size
      // (patches/@zag-js__drawer@1.47.0.patch; pinned by PanelDialog.test.tsx).
      snapPoints={snapPoints}
      snapPoint={isExpandable ? expandableSnapPoint : FULL_SHEET}
      onSnapPointChange={(details) => {
        // Only a change while open is the user's drag. When an exit ends, zag resets the point to
        // the value its root read on mount (`clearActiveSnapPoint`), which is the full point for a
        // sheet first mounted as a card from 600px; `onExitComplete` sets the rest point instead.
        if (!isExpandable || !open) return;
        if (details.snapPoint === null) {
          throw new Error(`[FAIL-FAST] BottomSheet「${title}」was given no snap point while open`);
        }
        setExpandableSnapPoint(details.snapPoint);
      }}
      snapToSequentialPoints={guarded || held}
      initialFocusEl={initialFocus}
      finalFocusEl={finalFocus}
      lazyMount
      unmountOnExit
    >
      <SheetTitleContext value={titleRegistry}>
        <AppDrawer.Portal>
          <AppDrawer.Backdrop />
          <AppDrawer.Positioner placement={placement}>
            <AppDrawer.Content
              placement={placement}
              className="bottom-sheet"
              // Until a SheetTitle registers (its layout effect, before the first paint) zag already
              // points `aria-labelledby` at the title id (`rendered.title` starts true), which wins
              // over `aria-label`: the name is the visible title from the first commit on.
              aria-label={isTitled ? undefined : title}
              data-height={height}
              data-testid={testId}
              style={{
                '--sheet-card-limit':
                  isWideCard && cardMaxWidth !== undefined ? `${cardMaxWidth}px` : undefined,
              }}
            >
              {placement === 'bottom' && height !== 'page' && (
                <AppDrawer.Grabber className="bottom-sheet-grabber">
                  <AppDrawer.GrabberIndicator className="bottom-sheet-grabber-indicator" />
                </AppDrawer.Grabber>
              )}
              {header === undefined && cornerCloseLabel !== undefined && onClose !== null && (
                <span className="bottom-sheet-corner-close">
                  <IconButton
                    label={cornerCloseLabel}
                    icon={<InkIcon name="close" />}
                    disabled={held}
                    onClick={() => onClose('close-key')}
                  />
                </span>
              )}
              <div className="bottom-sheet-page">
                {header !== undefined && (
                  <header
                    className={
                      height === 'page'
                        ? 'page-header-layout page-header-band ink-divider'
                        : 'bottom-sheet-header ink-divider'
                    }
                  >
                    {height === 'page' && onClose !== null && (
                      <IconButton
                        label="返回"
                        variant="plain"
                        size="lg"
                        icon={<InkIcon name="back" />}
                        disabled={held}
                        onClick={() => onClose('close-key')}
                        data-testid={header.closeTestId}
                      />
                    )}
                    <div className="bottom-sheet-heading">
                      <SheetTitle
                        className={
                          header.pageTitle || height === 'page'
                            ? 'bottom-sheet-title page-heading'
                            : 'bottom-sheet-title'
                        }
                        testId={header.titleTestId}
                      >
                        {title}
                      </SheetTitle>
                      {header.description !== null && (
                        <AppDrawer.Description className="bottom-sheet-description">
                          {header.description}
                        </AppDrawer.Description>
                      )}
                    </div>
                    {header.actions}
                    {height !== 'page' && header.closeLabel !== null && onClose !== null && (
                      <IconButton
                        label={header.closeLabel}
                        icon={<InkIcon name="close" />}
                        disabled={held}
                        onClick={() => onClose('close-key')}
                        data-testid={header.closeTestId}
                      />
                    )}
                  </header>
                )}
                {belowHeader !== undefined && (
                  <div className="bottom-sheet-below-header">{belowHeader}</div>
                )}
                {header === undefined ? (
                  children
                ) : (
                  <BottomSheetBody
                    flush={bodyFlush}
                    hasFooter={footer !== undefined && footer !== null}
                  >
                    {children}
                  </BottomSheetBody>
                )}
                {footer}
              </div>
              {subpageSlotRef !== undefined && (
                <div ref={subpageSlotRef} className="bottom-sheet-subpage" />
              )}
            </AppDrawer.Content>
          </AppDrawer.Positioner>
        </AppDrawer.Portal>
      </SheetTitleContext>
    </AppDrawer.Root>
  );
}

/**
 * A sheet's visible title: its h1, which names it (`aria-labelledby`), styled by the caller's
 * class. The sheet's header draws it; children that draw their own heading row draw it there.
 * Mounted, it registers with its sheet, which then drops its `aria-label`.
 */
export function SheetTitle({
  className,
  testId,
  children,
}: {
  readonly className: string;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  const registry = use(SheetTitleContext);
  if (registry === null) {
    throw new Error('[FAIL-FAST] SheetTitle renders only inside a BottomSheet');
  }
  const { sheetName, register } = registry;
  useLayoutEffect(() => register(sheetName), [register, sheetName]);
  return (
    <AppDrawer.Title className={className} data-testid={testId}>
      {children}
    </AppDrawer.Title>
  );
}
