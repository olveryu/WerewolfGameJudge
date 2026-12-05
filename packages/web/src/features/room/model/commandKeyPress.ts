import { type KeyPress, resolveKeyPressState } from '@/components/keyPress';

/**
 * A key that submits a room command, bound to the room's single-flight submission
 * (`useReadyRoomSession`): while its own command runs the key is busy (focus kept, presses
 * swallowed), while any other command runs it is held. `key` is the `actionKey` the press
 * submits with, so the submission can tell which key started the command (keyPress.ts).
 */
export function commandKeyPress(
  submission: { readonly isSubmitting: boolean; readonly pendingActionKey: string | null },
  key: string,
  submit: () => Promise<unknown>,
): KeyPress {
  return {
    ...resolveKeyPressState(
      { inFlight: submission.isSubmitting, pendingKey: submission.pendingActionKey },
      key,
    ),
    // The submission reports its own failures; a rejection here is a bug and surfaces as an
    // unhandled rejection (Sentry), never swallowed.
    onClick: () => {
      void submit();
    },
  };
}
