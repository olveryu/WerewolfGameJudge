import './DecisionDialog.css';

import { Fragment, type Key, type ReactNode } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { DialogKeys, type DialogKeysSpec } from '@/components/DialogKeys';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { type GroupHold, useGroupHold } from '@/components/keyGroup';
import { PINNED_END_ROW_CLASS, trackPinnedEndRow } from '@/components/pinnedEndRow';
import { WholeTermsText } from '@/components/WholeTermsText';
import { TESTIDS } from '@/testids';

/**
 * How a decision ends; every decision states it. `keys`: the keys the user answers with (confirm
 * and its way out, got it), drawn by `DialogKeys` as the card's last row; equal answers and forms
 * go in the children, never in the row. `form`: a short form whose submit key lives inside it, so
 * it can submit on Enter (sign in). `auto`: a result or a status that ends on its own (`reason`
 * says what ends it: a countdown, the work finishing), so the card has no keys.
 */
export type DecisionActions =
  | { readonly kind: 'keys'; readonly keys: DialogKeysSpec }
  | { readonly kind: 'form' }
  | { readonly kind: 'auto'; readonly reason: string };

interface DecisionDialogProps {
  open: boolean;
  /**
   * Called when the user dismisses with Escape or the backdrop. `null`: the app closes the dialog
   * itself (a settlement panel that advances on its own), so the user cannot dismiss it.
   */
  onClose: (() => void) | null;
  /**
   * Work of the enclosing key group whose outcome the dialog shows (its submit key's request):
   * while it holds (`KeyGroup.holds`), leaving would drop that outcome, so the close key stays
   * visible but draws held (the look table's held: dimmed, natively disabled), Escape and the
   * backdrop do nothing, and the row's way out (`dismiss`) draws held the same way.
   * Omitted: the dialog's ways out never wait.
   */
  heldBy?: GroupHold;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  onExitComplete?: () => void;
  /** Dialog heading; also its accessible name. */
  title: ReactNode;
  /** Keeps the heading for assistive technology only (the content shows its own name). */
  titleHidden?: boolean;
  /** Shown above the heading (a banner image, an eyebrow line). */
  beforeTitle?: ReactNode;
  /** Shown after the heading, outside its accessible name. */
  afterTitle?: ReactNode;
  /**
   * `regular`: padded content. `compact`: tighter gaps. `compact-list`: tighter gaps,
   * reduced padding for a scrolling selection list.
   * `flush`: a card that draws to the dialog's edges itself (no padding or gaps, profile-card width).
   */
  density?: 'regular' | 'compact' | 'compact-list' | 'flush';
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
  /**
   * The dialog's name in the log (`modalPresence.ts`): a fixed component name, plus its string
   * title when one component shows different content. `testId` stays for tests only.
   */
  logName: string;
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
  onClose: onCloseProp,
  heldBy,
  onExitComplete,
  title,
  subtitle,
  subtitleTone = 'secondary',
  logName,
  testId,
  positionerTestId,
  titleTestId,
  subtitleTestId,
  closeButtonLabel,
  closeButtonTestId,
  titleHidden = false,
  beforeTitle,
  afterTitle,
  density = 'regular',
  size = 'md',
  role = 'dialog',
  children,
  actions,
  requireConfirmation = false,
  contentKey,
}: DecisionDialogProps) {
  const isHeld = useGroupHold('DecisionDialog', heldBy);
  const onClose = isHeld ? null : onCloseProp;
  const isDismissible = onClose !== null && !requireConfirmation;
  return (
    <AppDialog.Root
      open={open}
      logName={logName}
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
            data-pinned-end-scroller={density === 'flush' ? undefined : true}
            data-size={size}
            data-has-close-button={closeButtonLabel !== undefined && onCloseProp !== null}
            data-testid={testId}
            data-ends={actions.kind}
          >
            <Fragment key={contentKey}>
              {closeButtonLabel !== undefined && onCloseProp !== null && (
                <span className="decision-dialog-close">
                  <IconButton
                    label={closeButtonLabel}
                    icon={<InkIcon name="close" />}
                    onClick={onCloseProp}
                    disabled={isHeld}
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
              {afterTitle}
              {subtitle && (
                <AppDialog.Description
                  className="decision-dialog-subtitle"
                  data-tone={subtitleTone}
                  data-testid={subtitleTestId}
                >
                  <WholeTermsText text={subtitle} />
                </AppDialog.Description>
              )}
              {children}
              {actions.kind === 'keys' && (
                <DialogKeys
                  keys={actions.keys}
                  isDismissHeld={isHeld}
                  testId={TESTIDS.decisionDialogKeys}
                  {...(density === 'flush'
                    ? {}
                    : { className: PINNED_END_ROW_CLASS, ref: trackPinnedEndRow })}
                />
              )}
            </Fragment>
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}
