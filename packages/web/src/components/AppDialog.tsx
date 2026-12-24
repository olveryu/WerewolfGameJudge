/**
 * The app's only entry to Ark's dialog and drawer primitives (pinned by `PACKAGE_ADAPTERS` in
 * `eslint.config.mjs`). It also owns what every dialog shares around its surface: the backdrop,
 * the positioner's placement and the surface's entrance motion (`AppDialog.css`). Pages build
 * overlays from the shells (`DecisionDialog`, `AlertDialog`, `MediaViewer` on the dialog;
 * `BottomSheet` on the drawer, under `PickerSheet`, `InfoSheet` and `PanelDialog`); only those and
 * the registered primitives (`DIALOG_PRIMITIVES` in `eslint.config.mjs`) import this module.
 *
 * Dialogs in this app hand over to each other (a confirmation opens a reveal, a review or a
 * sheet); none is a child that should close with its parent. zag's layer stack (1.47.0,
 * `@zag-js/dismissable` `layerStack.remove`) instead dismisses every layer above a removed one.
 * A dialog opened from a confirmation mounts while the confirmation is still playing its exit, so
 * removing the confirmation dismissed the new dialog straight away. That parent-removal cascade is
 * the only path into `onRequestDismiss`; Escape and outside interactions call `onDismiss`
 * directly and still follow each dialog's `closeOnEscape` / `closeOnInteractOutside`.
 */
import './AppDialog.css';

import {
  Dialog,
  type DialogBackdropProps,
  type DialogContentProps,
  type DialogPositionerProps,
  type DialogRootProps,
  type DialogTitleProps,
} from '@ark-ui/react/dialog';
import {
  Drawer,
  type DrawerBackdropProps,
  type DrawerContentProps,
  type DrawerRootProps,
  type DrawerTitleProps,
} from '@ark-ui/react/drawer';
import { Portal } from '@ark-ui/react/portal';
import { type ReactNode, useLayoutEffect } from 'react';

import { registerOpenModal } from '@/components/modalPresence';
import { log } from '@/utils/logger';

import { PanelHostContext, PanelPageSlotsContext, PanelSubpageParentContext } from './panelSlots';
import { HeadingsInSurface } from './SectionHeading';

const dialogLog = log.extend('Dialog');

type LayerDismissEvent = Parameters<NonNullable<DialogRootProps['onRequestDismiss']>>[0];

/**
 * Every root is controlled (`open` required, no `defaultOpen`) and named for the log: `logName`
 * identifies which dialog held an arrival notice in debug logs (`modalPresence.ts`).
 */
interface RegisteredRootProps {
  readonly open: boolean;
  readonly logName: string;
}

type AppDialogRootProps = Omit<DialogRootProps, 'onRequestDismiss' | 'open' | 'defaultOpen'> &
  RegisteredRootProps;

type AppDrawerRootProps = Omit<DrawerRootProps, 'onRequestDismiss' | 'open' | 'defaultOpen'> &
  RegisteredRootProps;

/**
 * Names a layer (a dialog's content node) for the log: its test id, else its accessible name
 * (`aria-label`, else the text of the title it is labelled by), else its generated Ark id.
 */
function layerName(node: HTMLElement): string {
  const labelledBy = node.getAttribute('aria-labelledby');
  const title = labelledBy === null ? null : node.ownerDocument.getElementById(labelledBy);
  return node.dataset.testid || node.getAttribute('aria-label') || title?.textContent || node.id;
}

function preventCascadeDismiss(event: LayerDismissEvent) {
  event.preventDefault();
  const { originalLayer, targetLayer } = event.detail;
  // zag types the removed layer as optional, but `layerStack.remove` always passes it.
  if (targetLayer === undefined) {
    throw new Error('[FAIL-FAST] A cascade dismiss arrived without the layer that was removed');
  }
  dialogLog.debug('Kept a dialog open after the layer below it was removed', {
    dialog: layerName(originalLayer),
    removedLayer: layerName(targetLayer),
  });
}

/**
 * An overlay's content starts outside any panel (`panelSlots.ts`), even when opened from inside a
 * panel's body: it never reaches the outer panel's tab row, subpages or unsaved changes, and a
 * panel it renders is a panel of its own. Its group headings open at h2 under its h1 title
 * (`HeadingsInSurface`), whatever the level where it was opened from.
 */
function OverlayScope({ children }: { readonly children: ReactNode }) {
  return (
    <PanelPageSlotsContext value={null}>
      <PanelHostContext value={null}>
        <PanelSubpageParentContext value={null}>
          <HeadingsInSurface>{children}</HeadingsInSurface>
        </PanelSubpageParentContext>
      </PanelHostContext>
    </PanelPageSlotsContext>
  );
}

/**
 * Registers the modal while it is open; closing or unmounting unregisters it. Closing counts from
 * `open` turning false, not from the end of the exit (the toaster draws above a leaving dialog).
 * A layout Effect: a commit's layout Effects (cleanups included) all run before its passive
 * Effects, where the toast host releases, so the host reads the commit's settled state. A name
 * that changes while open (a title in the name) logs a closed / opened pair: a rename.
 */
function useRegisterOpenModal(open: boolean, name: string): void {
  useLayoutEffect(() => (open ? registerOpenModal(name) : undefined), [open, name]);
}

/** Ark `Dialog.Root` that never closes because the dialog below it was removed. */
function AppDialogRoot({ logName, ...props }: AppDialogRootProps) {
  useRegisterOpenModal(props.open, logName);
  return <Dialog.Root {...props} onRequestDismiss={preventCascadeDismiss} />;
}

/**
 * Ark `Drawer.Root` that never closes because the layer below it was removed: drawers share
 * zag's layer stack with dialogs (`@zag-js/dismissable`), so the same cascade applies.
 */
function AppDrawerRoot({ logName, ...props }: AppDrawerRootProps) {
  useRegisterOpenModal(props.open, logName);
  return <Drawer.Root {...props} onRequestDismiss={preventCascadeDismiss} />;
}

/**
 * `scrim`: the standard dimmed page. `light`: a lighter dim that keeps the page readable (the
 * werewolf assistant). `media`: an opaque stage for a fullscreen image, above every page layer.
 */
type BackdropTone = 'scrim' | 'light' | 'media';

/**
 * The shared backdrop. Without `tone` it is the bare Ark part, styled by the registered primitive
 * that renders it (the admin drawer's scoped theme).
 */
function AppDialogBackdrop({
  tone,
  className,
  ...rest
}: DialogBackdropProps & { readonly tone?: BackdropTone }) {
  return (
    <Dialog.Backdrop
      {...rest}
      className={tone === undefined ? className : 'app-dialog-backdrop'}
      data-tone={tone}
    />
  );
}

/**
 * `center`: centered inside the screen gutter (modal cards). `fill`: the surface fills the screen
 * (the identity reveal and role introduction, the media viewer, the pack reveal and summary).
 */
type Placement = 'center' | 'fill';

/** The shared positioner; without `placement` a registered primitive lays it out itself. */
function AppDialogPositioner({
  placement,
  className,
  ...rest
}: DialogPositionerProps & { readonly placement?: Placement }) {
  return (
    <Dialog.Positioner
      {...rest}
      className={placement === undefined ? className : 'app-dialog-positioner'}
      data-placement={placement}
    />
  );
}

/**
 * `pop`: scales in from the centre (cards). `pop-exit`: the surface draws its own entrance (the
 * gacha results, by rarity) and leaves like a card.
 */
type Motion = 'pop' | 'pop-exit';

/**
 * The dialog surface; `motion` gives it the shared entrance and exit (the shell's class draws the
 * rest). Every dialog is controlled (`open` on the root, with `lazyMount` and `unmountOnExit`):
 * the root's presence keeps a closing surface mounted until its exit has played, whoever closed
 * it. A caller whose content clears on close holds it with `useOverlayContent`. A dialog starts
 * outside any panel, its headings under its title (`OverlayScope`).
 */
function AppDialogContent({
  motion,
  className,
  children,
  ...rest
}: DialogContentProps & { readonly motion?: Motion }) {
  return (
    <Dialog.Content
      {...rest}
      className={motion === undefined ? className : `app-dialog-content ${className ?? ''}`}
      data-motion={motion}
    >
      <OverlayScope>{children}</OverlayScope>
    </Dialog.Content>
  );
}

/** The drawer's backdrop: the standard scrim, fading with the sheet while it is dragged away. */
function AppDrawerBackdrop(props: Omit<DrawerBackdropProps, 'className'>) {
  return <Drawer.Backdrop {...props} className="app-dialog-backdrop" data-tone="scrim" />;
}

/**
 * Where a drawer sits. `bottom`: docked to the bottom edge, dragged by its grabber or content (a
 * phone). `center`: lifted off the edge into a card in the screen gutter (from 600px, or a
 * required step that is never dragged). `end`: docked to the inline-end edge at full height (a
 * record's detail beside its list, from 840px).
 */
export type DrawerPlacement = 'bottom' | 'center' | 'end';

/** The drawer positioner: lays the surface out for its placement (`AppDialog.css`). */
function AppDrawerPositioner({
  placement,
  children,
}: {
  readonly placement: DrawerPlacement;
  readonly children: ReactNode;
}) {
  return (
    <Drawer.Positioner className="app-drawer-positioner" data-placement={placement}>
      {children}
    </Drawer.Positioner>
  );
}

/**
 * The drawer surface, with its placement's entrance and exit (`AppDialog.css`). zag owns its
 * position as an inline `transform` (snap point and drag), which a keyframe animation overrides
 * only while it plays. Like `AppDialogContent` it starts in its own `OverlayScope`.
 */
function AppDrawerContent({
  placement,
  className,
  children,
  ...rest
}: Omit<DrawerContentProps, 'draggable' | 'className'> & {
  readonly placement: DrawerPlacement;
  /** The shell's own class, drawn over the shared placement motion. */
  readonly className: string;
}) {
  return (
    <Drawer.Content
      {...rest}
      draggable={placement === 'bottom'}
      className={`app-drawer-content ${className}`}
      data-placement={placement}
    >
      <OverlayScope>{children}</OverlayScope>
    </Drawer.Content>
  );
}

/**
 * A dialog's main heading: an h1, at one level for every dialog (Modern Web Guidance, dialog),
 * its content's group headings at h2 below it (`OverlayScope`).
 */
function AppDialogTitle({ children, ...rest }: Omit<DialogTitleProps, 'asChild'>) {
  return (
    <Dialog.Title {...rest} asChild>
      <h1>{children}</h1>
    </Dialog.Title>
  );
}

/** A sheet's main heading: an h1, like a dialog's (`AppDialogTitle`). */
function AppDrawerTitle({ children, ...rest }: Omit<DrawerTitleProps, 'asChild'>) {
  return (
    <Drawer.Title {...rest} asChild>
      <h1>{children}</h1>
    </Drawer.Title>
  );
}

/** Drawer parts used by `BottomSheet` (the only shell on it); `Root` is cascade-safe. */
export const AppDrawer = {
  Root: AppDrawerRoot,
  Portal,
  Backdrop: AppDrawerBackdrop,
  Positioner: AppDrawerPositioner,
  Content: AppDrawerContent,
  Grabber: Drawer.Grabber,
  GrabberIndicator: Drawer.GrabberIndicator,
  Title: AppDrawerTitle,
  Description: Drawer.Description,
} as const;

/** Dialog parts used by the app; `Root` is the cascade-safe root above. */
export const AppDialog = {
  Root: AppDialogRoot,
  /** Renders the dialog at the end of the document body, above the page. */
  Portal,
  Backdrop: AppDialogBackdrop,
  Positioner: AppDialogPositioner,
  Content: AppDialogContent,
  Title: AppDialogTitle,
  Description: Dialog.Description,
  CloseTrigger: Dialog.CloseTrigger,
} as const;
