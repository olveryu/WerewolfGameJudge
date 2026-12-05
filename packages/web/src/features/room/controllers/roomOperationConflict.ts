/**
 * RoomOperationConflictError — a second operation reached a single-flight room lock while
 * another was still in flight.
 *
 * Every caller of a lock that throws it (room commands, the profile command, the seat
 * submission) is gated on the lock's own state first: gestures through the disabled UI
 * (`isSubmitting` / `pendingActionKey`), the toolbox auto-join effect through `isSubmitting`.
 * A conflict is therefore a programming error and fails fast. The message names both
 * operations so the report says which one held the lock.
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
