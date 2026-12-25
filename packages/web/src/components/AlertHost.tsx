import { useState, useSyncExternalStore } from 'react';

import { ActionArt } from '@/components/ActionArt';
import {
  ALERT_TEST_IDS,
  AlertDialog,
  type AlertDialogActions,
  type AlertDialogTestIds,
} from '@/components/AlertDialog';
import { TextField } from '@/components/TextField';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';
import {
  type AlertConfig,
  type AlertKey,
  type AlertKeys,
  alertStore,
  CANCEL_KEY,
  dismissAlert,
} from '@/utils/alert';

/**
 * The app's single alert dialog, driven by `showAlert`, rendered by `AlertDialog`. A key answers
 * and closes the alert at once (`AlertKey`: its press is synchronous); work the answer starts runs
 * on the key that asked, which shows it busy and presents its failure.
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
      media={content?.drawing && <ActionArt name={content.drawing} className="alert-drawing" />}
      message={content?.message}
      actions={actions}
      contentKey={content?.generation}
      testIds={alert === null ? CLOSING_ALERT_TEST_IDS : ALERT_TEST_IDS}
    >
      {content?.detail}
      {content?.facts && content.facts.length > 0 && (
        <ReadingRows
          rows={content.facts}
          testId={alert === null ? undefined : TESTIDS.promptFacts}
        />
      )}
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

/** The alert's keys, each answering and closing the alert at once; a prompt's are 取消 / 确定. */
function closingKeys(alert: AlertConfig, inputValue: string): AlertKeys {
  const closing = (key: AlertKey): AlertKey => ({
    ...key,
    onPress: () => {
      key.onPress();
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
        onPress: () => body.onConfirm(inputValue.trim()),
      }),
    };
  }
  const { keys } = body;
  if (keys.kind === 'dismiss') return { kind: 'dismiss', dismiss: closing(keys.dismiss) };
  return {
    ...keys,
    confirm: closing(keys.confirm),
    dismiss: keys.dismiss === undefined ? undefined : closing(keys.dismiss),
  };
}
import { ReadingRows } from '@/components/ReadingRows';
