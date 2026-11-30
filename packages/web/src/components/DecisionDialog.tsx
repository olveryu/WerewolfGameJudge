import './DecisionDialog.css';

import { Fragment, type Key, type ReactElement, type ReactNode } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { IconButton } from '@/components/IconButton';
import IconClose from '~icons/ion/close';

/**
 * How a decision ends; every decision states it. `buttons`: the keys the user answers with
 * (confirm and cancel, yes and no, got it), drawn as the card's last row. `form`: a short form
 * whose submit key lives inside it, so it can submit on Enter (sign in). `auto`: a result or a
 * status that ends on its own (`reason` says what ends it: a countdown, the work finishing), so
 * the card has no keys.
 */
export type DecisionActions =
  | {
      readonly kind: 'buttons';
      /** The keys; the dialog lays them out as its last row. */
      readonly node: ReactElement;
      /** `stacked`: three or more keys, one per line. `quiet`: only auxiliary keys, centred. */
      readonly layout?: 'row' | 'stacked' | 'quiet';
      /** A caption above the keys (what confirming does). */
      readonly note?: ReactNode;
    }
  | { readonly kind: 'form' }
  | { readonly kind: 'auto'; readonly reason: string };

interface DecisionDialogProps {
  open: boolean;
  /**
   * Called when the user dismisses with Escape or the backdrop. `null`: the app closes the dialog
   * itself (a settlement panel that advances on its own), so the user cannot dismiss it.
   */
  onClose: (() => void) | null;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  onExitComplete?: () => void;
  /** Dialog heading; also its accessible name. */
  title: ReactNode;
  /** Keeps the heading for assistive technology only (the content shows its own name). */
  titleHidden?: boolean;
  /** Shown above the heading (a banner image, an eyebrow line). */
  beforeTitle?: ReactNode;
  /**
   * `regular`: padded content. `compact`: tighter gaps. `flush`: a card that draws to the
   * dialog's edges itself (no padding or gaps, profile-card width).
   */
  density?: 'regular' | 'compact' | 'flush';
  /** `md`: the standard card width. `sm`: a narrow card for a short status (a progress spinner). */
  size?: 'sm' | 'md';
  /**
   * `alertdialog`: a decision or status the user must answer (`AlertDialog`); the backdrop never
   * dismisses it, only Escape does when `onClose` is given.
   */
  role?: 'dialog' | 'alertdialog';
  subtitle?: string;
  /**
   * `secondary`: a muted line that qualifies the heading. `lead`: the dialog's main statement
   * (a result the heading only names), drawn in body color with weight.
   */
  subtitleTone?: 'secondary' | 'lead';
  testId?: string;
  positionerTestId?: string;
  titleTestId?: string;
  subtitleTestId?: string;
  closeButtonLabel?: string;
  closeButtonTestId?: string;
  children: ReactNode;
  /** How the decision ends: required, so no decision card is written without a way out. */
  actions: DecisionActions;
  requireConfirmation?: boolean;
  /**
   * Identity of what the card shows. A new key remounts everything inside the card, so a queue of
   * messages (`AlertHost`) never reuses one message's nodes or pending state for the next.
   */
  contentKey?: Key;
}

/**
 * Overlay class 1, the decision (docs/DESIGN.md「浮层」): a centred card for something the user
 * must answer before going on, something that cannot be undone, a private result to confirm or a
 * short form (sign in, join a room). Optional explicit-confirmation dismissal.
 */
export function DecisionDialog({
  open,
  onClose,
  onExitComplete,
  title,
  subtitle,
  subtitleTone = 'secondary',
  testId,
  positionerTestId,
  titleTestId,
  subtitleTestId,
  closeButtonLabel,
  closeButtonTestId,
  titleHidden = false,
  beforeTitle,
  density = 'regular',
  size = 'md',
  role = 'dialog',
  children,
  actions,
  requireConfirmation = false,
  contentKey,
}: DecisionDialogProps) {
  const isDismissible = onClose !== null && !requireConfirmation;
  return (
    <AppDialog.Root
      open={open}
      role={role}
      closeOnEscape={isDismissible}
      closeOnInteractOutside={isDismissible && role === 'dialog'}
      onOpenChange={(details) => {
        if (!details.open && isDismissible) onClose();
      }}
      onExitComplete={onExitComplete}
      lazyMount
      unmountOnExit
    >
      <AppDialog.Portal>
        <AppDialog.Backdrop tone="scrim" />
        <AppDialog.Positioner placement="center" data-testid={positionerTestId}>
          <AppDialog.Content
            className="decision-dialog"
            motion="pop"
            data-density={density}
            data-size={size}
            data-has-close-button={closeButtonLabel !== undefined && onClose !== null}
            data-testid={testId}
            data-ends={actions.kind}
          >
            <Fragment key={contentKey}>
              {closeButtonLabel !== undefined && onClose !== null && (
                <span className="decision-dialog-close">
                  <IconButton
                    label={closeButtonLabel}
                    icon={<IconClose aria-hidden />}
                    onClick={onClose}
                    data-testid={closeButtonTestId}
                  />
                </span>
              )}
              {beforeTitle}
              <AppDialog.Title
                className={
                  titleHidden ? 'decision-dialog-title visually-hidden' : 'decision-dialog-title'
                }
                data-testid={titleTestId}
              >
                {title}
              </AppDialog.Title>
              {subtitle && (
                <AppDialog.Description
                  className="decision-dialog-subtitle"
                  data-tone={subtitleTone}
                  data-testid={subtitleTestId}
                >
                  {subtitle}
                </AppDialog.Description>
              )}
              {children}
              {actions.kind === 'buttons' && (
                <div className="decision-dialog-footer">
                  {actions.note !== undefined && (
                    <p className="decision-dialog-note">{actions.note}</p>
                  )}
                  <div className="decision-dialog-actions" data-layout={actions.layout ?? 'row'}>
                    {actions.node}
                  </div>
                </div>
              )}
            </Fragment>
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}
