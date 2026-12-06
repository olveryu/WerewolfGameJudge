/**
 * RoomOperationConflictError — a second operation reached a single-flight room lock while
 * another was still in flight.
 *
 * Thrown by two locks: room commands and the seat submission. Each is gated before every call —
 * room submit keys by the room's key group (`components/keyGroup.tsx`: a busy key swallows its
 * press, a held key is disabled, and `pressSubmitKey` fails fast first), the seat confirmation by
 * its own submitting state, the toolbox auto-join effect by the group's `flight.inFlight` — so a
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
