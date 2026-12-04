import { useState, useSyncExternalStore } from 'react';

import {
  ALERT_TEST_IDS,
  AlertDialog,
  type AlertDialogActions,
  type AlertDialogTestIds,
} from '@/components/AlertDialog';
import type { DialogKey, DialogKeysChoice } from '@/components/DialogKeys';
import { TextField } from '@/components/TextField';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';
import { type AlertConfig, alertStore, CANCEL_KEY, dismissAlert } from '@/utils/alert';

/**
 * The app's single alert dialog, driven by `showAlert`, rendered by `AlertDialog`. A key
 * closes the alert once its `onPress` settles unless a newer alert replaced it meanwhile. A
 * rejected `onPress` keeps the alert open so the press can be retried (the callback presented its
 * own failure).
 *
 * The dialog surface stays mounted while alerts replace each other: the open dialog's dismissable
 * layer marks that node as the one pointer-interactive layer above the inert body, so remounting
 * it would leave the replacement alert unclickable. Only the per-alert state is keyed by
 * generation: the card's content (`contentKey`, with the actions' pending state) and the input's
 * value.
 *
 * Closing keeps the closed alert's content on the card while its exit plays (`useOverlayContent`;
 * the surface stays mounted, so the held alert is simply replaced by the next one), so the card
 * fades out as it was instead of emptying first; the content remounts only for another alert. While it
 * closes, the card holds no open alert: its content drops the alert test ids (the e2e alert driver
 * reads a visible modal with an `alert-title` as an open alert, and one without as an alert
 * closing) and the exiting surface takes no presses (`AppDialog.css`).
 */
/** The closing card: still the alert surface, but no alert's title, message or actions. */
const CLOSING_ALERT_TEST_IDS: AlertDialogTestIds = {
  positioner: ALERT_TEST_IDS.positioner,
  content: ALERT_TEST_IDS.content,
};

export function AlertHost() {
  const alert = useSyncExternalStore(alertStore.subscribe, alertStore.getSnapshot);
  const { content } = useOverlayContent(alert);
  const [input, setInput] = useState<{ readonly generation: number; readonly value: string }>({
    generation: -1,
    value: '',
  });
  const inputValue =
    content?.body.kind !== 'prompt'
      ? ''
      : input.generation === content.generation
        ? input.value
        : content.body.defaultValue;

  const actions: AlertDialogActions =
    content === null
      ? { kind: 'auto', reason: 'The closing card holds no alert.' }
      : { kind: 'keys', keys: { size: 'md', ...closingKeys(content, inputValue) } };

  return (
    <AlertDialog
      open={alert !== null}
      title={content?.title ?? ''}
      message={content?.message}
      actions={actions}
      contentKey={content?.generation}
      testIds={alert === null ? CLOSING_ALERT_TEST_IDS : ALERT_TEST_IDS}
    >
      {content?.body.kind === 'prompt' && (
        <TextField
          value={inputValue}
          placeholder={content.body.placeholder}
          onChange={(event) =>
            setInput({ generation: content.generation, value: event.target.value })
          }
          data-testid={alert === null ? undefined : TESTIDS.alertInput}
        />
      )}
    </AlertDialog>
  );
}

/** The alert's keys, each closing the alert once its press settles; a prompt's are 取消 / 确定. */
function closingKeys(alert: AlertConfig, inputValue: string): DialogKeysChoice {
  const closing = <K extends DialogKey>(key: K): K => ({
    ...key,
    onPress: async () => {
      await key.onPress();
      dismissAlert(alert.generation);
    },
  });
  const { body } = alert;
  if (body.kind === 'prompt') {
    return {
      kind: 'confirm',
      dismiss: closing(CANCEL_KEY),
      confirm: closing({
        label: '确定',
        tone: 'default',
        onPress: () => body.onConfirm(inputValue.trim()),
      }),
    };
  }
  const { keys } = body;
  if (keys.kind === 'dismiss') return { kind: 'dismiss', dismiss: closing(keys.dismiss) };
  return {
    kind: 'confirm',
    confirm: closing(keys.confirm),
    dismiss: keys.dismiss === undefined ? undefined : closing(keys.dismiss),
  };
}
