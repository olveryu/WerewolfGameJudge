import { type KeyPress, resolveKeyPressState } from '@/components/keyPress';

/**
 * A key that submits a room command, bound to the room's single-flight submission
 * (`useReadyRoomSession`): while its own command runs the key is busy (focus kept, presses
 * swallowed), while any other command runs it is held. `key` is handed to `submit` as the
 * `actionKey` it must submit with: one source, so the submission always names the key that started
 * the command (keyPress.ts).
 */
export function commandKeyPress(
  submission: { readonly isSubmitting: boolean; readonly pendingActionKey: string | null },
  key: string,
  submit: (actionKey: string) => Promise<unknown>,
): KeyPress {
  return {
    ...resolveKeyPressState(
      { inFlight: submission.isSubmitting, pendingKey: submission.pendingActionKey },
      key,
    ),
    // The submission reports its own failures; a rejection here is a bug and surfaces as an
    // unhandled rejection (Sentry), never swallowed.
    onClick: () => {
      void submit(key);
    },
  };
}

/**
 * A room key that starts no command of its own (it opens a confirmation, covers the cup, cancels)
 * yet waits while any command runs: the room's counterpart of `keys.step`.
 */
export function commandStepPress(
  submission: { readonly isSubmitting: boolean },
  onClick: () => void,
): KeyPress {
  return { loading: false, disabled: submission.isSubmitting, onClick };
}
