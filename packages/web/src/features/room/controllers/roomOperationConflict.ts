/**
 * RoomOperationConflictError — a second operation reached a single-flight room lock while
 * another was still in flight.
 *
 * Thrown by three locks: room commands, the seat submission and the profile command. The first
 * two are gated on their own state before every call (gestures through the disabled UI,
 * `isSubmitting` / `pendingActionKey`; the toolbox auto-join effect through `isSubmitting`), so a
 * conflict there is a programming error. The profile lock is not gated: its card closes on submit
 * and another card can be opened and pressed while the command is still in flight. The message
 * names both operations so the report says which one held the lock.
 */

export interface RoomOperationInFlight {
  readonly label: string;
  readonly actionKey: string | null;
}

export class RoomOperationConflictError extends Error {
  constructor(
    readonly requested: string,
    readonly inFlight: RoomOperationInFlight,
  ) {
    super(
      `Room operation "${inFlight.label}" (actionKey ${inFlight.actionKey ?? 'none'}) is in progress while requesting "${requested}"`,
    );
    this.name = 'RoomOperationConflictError';
  }
}
