import './AlertDialog.css';

import type { ReactNode } from 'react';

import { ActionArt, type ActionDrawing } from '@/components/ActionArt';
import { DecisionDialog } from '@/components/DecisionDialog';
import type { AlertKeysSpec, DialogKey } from '@/components/DialogKeys';
import { TESTIDS } from '@/testids';

/**
 * How an alert ends: its keys (`DialogKeys`, at most one filled key and one way out) or, for a
 * status without keys (a progress), `auto` with what closes it.
 */
export type AlertDialogActions =
  | { readonly kind: 'keys'; readonly keys: AlertKeysSpec }
  | { readonly kind: 'auto'; readonly reason: string };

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

/** Puts the alert's positional test ids on its keys: the way out first, the filled key after it. */
function withKeyTestIds(
  keys: AlertKeysSpec,
  buttonTestId: ((index: number) => string) | undefined,
): AlertKeysSpec {
  if (buttonTestId === undefined) return keys;
  const tag = <K extends DialogKey>(key: K, index: number): K => ({
    ...key,
    'data-testid': buttonTestId(index),
  });
  if (keys.kind === 'dismiss') return { ...keys, dismiss: tag(keys.dismiss, 0) };
  const { dismiss } = keys;
  return dismiss === undefined
    ? { ...keys, confirm: tag(keys.confirm, 0) }
    : { ...keys, dismiss: tag(dismiss, 0), confirm: tag(keys.confirm, 1) };
}

/**
 * Declarative alert dialog (`role="alertdialog"` on `DecisionDialog`): a title, an optional
 * message, optional body content and its keys. The backdrop never dismisses it;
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
  drawing,
  actions,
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
  /** Decorative content between the accessible title and the description. */
  readonly drawing?: ActionDrawing;
  readonly actions: AlertDialogActions;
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
      logName={`AlertDialog「${title}」`}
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
      afterTitle={drawing && <ActionArt name={drawing} className="alert-title-art" />}
      size={size}
      testId={testIds.content}
      positionerTestId={testIds.positioner}
      titleTestId={testIds.title}
      subtitleTestId={testIds.message}
      contentKey={contentKey}
      actions={
        actions.kind === 'keys'
          ? { kind: 'keys', keys: withKeyTestIds(actions.keys, testIds.button) }
          : actions
      }
    >
      {children}
    </DecisionDialog>
  );
}
