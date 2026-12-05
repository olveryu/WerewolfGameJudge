/**
 * RoomOperationConflictError — a second operation reached a single-flight room lock while
 * another was still in flight.
 *
 * Thrown by three locks: room commands, the seat submission and the profile command. Each is
 * gated on its own state before every call (gestures through the disabled UI,
 * `isSubmitting` / `pendingActionKey` / the profile card's `pendingCommand`, which holds the card
 * open until its command settles; the toolbox auto-join effect through `isSubmitting`), so a
 * conflict is a programming error. The message names both operations so the report says which
 * one held the lock.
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
