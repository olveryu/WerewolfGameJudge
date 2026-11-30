import './AlertDialog.css';

import { type ReactNode, useState } from 'react';

import { Button } from '@/components/Button';
import { DecisionDialog } from '@/components/DecisionDialog';
import { TESTIDS } from '@/testids';
import { log } from '@/utils/logger';

const alertLog = log.extend('Alert');

const BUTTON_VARIANT = { default: 'primary', cancel: 'secondary', destructive: 'danger' } as const;

/** One alert action. A promise keeps the button loading (and the others disabled) until it settles. */
export interface AlertDialogButton {
  readonly text: string;
  readonly style?: 'default' | 'cancel' | 'destructive';
  readonly onPress: () => void | Promise<void>;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  /**
   * An auxiliary action that must not compete with what the dialog reports (cancelling a running
   * share under its progress): drawn as a quiet text button instead of a filled one.
   */
  readonly quiet?: boolean;
  /** Accessible name when the visible text needs its context (「取消」 → 「取消分享」). */
  readonly accessibilityLabel?: string;
}

/** Test ids of the dialog's parts; `ALERT_TEST_IDS` is the app alert's set. */
export interface AlertDialogTestIds {
  readonly positioner?: string;
  readonly content?: string;
  readonly title?: string;
  readonly message?: string;
  readonly button?: (index: number) => string;
}

/** The app alert's test ids (the `showAlert` queue and the alerts driven by room state). */
export const ALERT_TEST_IDS: AlertDialogTestIds = {
  positioner: TESTIDS.alertModalOverlay,
  content: TESTIDS.alertModal,
  title: TESTIDS.alertTitle,
  message: TESTIDS.alertMessage,
  button: TESTIDS.alertButton,
};

/**
 * iOS alert order: two buttons sit in a row with cancel on the left; three or more stack with
 * cancel at the bottom.
 */
function orderButtons(buttons: readonly AlertDialogButton[]): readonly AlertDialogButton[] {
  const cancel = buttons.filter((button) => button.style === 'cancel');
  if (cancel.length === 0) return buttons;
  const rest = buttons.filter((button) => button.style !== 'cancel');
  return buttons.length === 2 ? [...cancel, ...rest] : [...rest, ...cancel];
}

/**
 * Declarative alert dialog (`role="alertdialog"` on `DecisionDialog`): a title, an optional
 * message, optional body content and the ordered actions. The backdrop never dismisses it;
 * Escape calls `onDismiss` when one is given. Closing is the caller's job: it clears `open` once an
 * action has done its work, and keeps the content (`useOverlayContent`) while the exit plays.
 *
 * `contentKey` names the alert being shown: when it changes everything inside the card (title,
 * message, body, actions and their pending state) remounts while the dialog surface stays
 * mounted, so one alert replaces another in place without reusing its nodes.
 */
export function AlertDialog({
  open,
  title,
  titleHidden = false,
  message,
  media,
  buttons,
  onDismiss = null,
  size = 'md',
  contentKey,
  testIds = {},
  onExitComplete,
  children,
}: {
  readonly open: boolean;
  /** Heading; also the accessible name. */
  readonly title: string;
  /** Keeps the heading for assistive technology only (a status whose message says it all). */
  readonly titleHidden?: boolean;
  readonly message?: string;
  /** Centered above the heading (a progress spinner). */
  readonly media?: ReactNode;
  readonly buttons: readonly AlertDialogButton[];
  /** Escape; `null`: the alert can only be answered by its actions. */
  readonly onDismiss?: (() => void) | null;
  readonly size?: 'sm' | 'md';
  readonly contentKey?: string | number;
  readonly testIds?: AlertDialogTestIds;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  /** Between the message and the actions (an input, a progress bar). */
  readonly children?: ReactNode;
}) {
  return (
    <DecisionDialog
      open={open}
      onExitComplete={onExitComplete}
      role="alertdialog"
      onClose={onDismiss}
      title={title}
      titleHidden={titleHidden}
      subtitle={message}
      beforeTitle={
        media === undefined ? undefined : <span className="alert-dialog-media">{media}</span>
      }
      size={size}
      testId={testIds.content}
      positionerTestId={testIds.positioner}
      titleTestId={testIds.title}
      subtitleTestId={testIds.message}
      contentKey={contentKey}
      actions={
        buttons.length > 0
          ? {
              kind: 'buttons',
              node: <AlertDialogActions buttons={buttons} buttonTestId={testIds.button} />,
              layout: buttons.every((button) => button.quiet === true)
                ? 'quiet'
                : buttons.length > 2
                  ? 'stacked'
                  : 'row',
            }
          : { kind: 'auto', reason: 'A status without keys; its caller closes it when done.' }
      }
    >
      {children}
    </DecisionDialog>
  );
}

function AlertDialogActions({
  buttons,
  buttonTestId,
}: {
  readonly buttons: readonly AlertDialogButton[];
  readonly buttonTestId: ((index: number) => string) | undefined;
}) {
  const [pendingIndex, setPendingIndex] = useState<number | null>(null);

  const press = async (button: AlertDialogButton, index: number) => {
    setPendingIndex(index);
    try {
      await button.onPress();
    } catch (error) {
      alertLog.warn(`Alert button "${button.text}" rejected; keeping the alert open`, error);
    } finally {
      setPendingIndex(null);
    }
  };

  return (
    <>
      {orderButtons(buttons).map((button, index) => (
        <Button
          key={button.text}
          variant={button.quiet === true ? 'ghost' : BUTTON_VARIANT[button.style ?? 'default']}
          disabled={button.disabled === true || (pendingIndex !== null && pendingIndex !== index)}
          loading={button.loading === true || pendingIndex === index}
          onClick={() => void press(button, index)}
          aria-label={button.accessibilityLabel}
          data-testid={buttonTestId?.(index)}
        >
          {button.text}
        </Button>
      ))}
    </>
  );
}
