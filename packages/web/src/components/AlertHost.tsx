import { useState, useSyncExternalStore } from 'react';

import {
  ALERT_TEST_IDS,
  AlertDialog,
  type AlertDialogButton,
  type AlertDialogTestIds,
} from '@/components/AlertDialog';
import { TextField } from '@/components/TextField';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';
import { alertStore, dismissAlert } from '@/utils/alert';

/**
 * The app's single alert dialog, driven by `showAlert`, rendered by `AlertDialog`. A button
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
    content !== null && input.generation === content.generation
      ? input.value
      : (content?.input?.defaultValue ?? '');

  const buttons: readonly AlertDialogButton[] =
    content === null
      ? []
      : content.buttons.map((button) => ({
          text: button.text,
          style: button.style,
          disabled: button.disabled,
          loading: button.loading,
          onPress: async () => {
            await button.onPress?.(content.input ? inputValue.trim() : undefined);
            dismissAlert(content.generation);
          },
        }));

  return (
    <AlertDialog
      open={alert !== null}
      title={content?.title ?? ''}
      message={content?.message}
      buttons={buttons}
      contentKey={content?.generation}
      testIds={alert === null ? CLOSING_ALERT_TEST_IDS : ALERT_TEST_IDS}
    >
      {content?.input && (
        <TextField
          value={inputValue}
          placeholder={content.input.placeholder}
          onChange={(event) =>
            setInput({ generation: content.generation, value: event.target.value })
          }
          data-testid={alert === null ? undefined : TESTIDS.alertInput}
        />
      )}
    </AlertDialog>
  );
}
