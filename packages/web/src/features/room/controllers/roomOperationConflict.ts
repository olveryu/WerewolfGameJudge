/**
 * RoomOperationConflictError — a second operation reached a single-flight room lock while
 * another was still in flight.
 *
 * Thrown by two locks: room commands and the seat submission. Each is gated before every call —
 * room submit keys by the room's key group (`components/keyGroup.tsx`: a busy key swallows its
 * press, a held key is disabled, and `pressSubmitKey` fails fast first), the seat confirmation by
 * its own submitting state, the toolbox auto-join effect by the group's `holds('any')` — so a
 * conflict is a programming error. The report names the lock, not the private action.
 */

export class RoomOperationConflictError extends Error {
  constructor(lock: 'command' | 'seat') {
    super(`Room ${lock} submission already in progress`);
    this.name = 'RoomOperationConflictError';
  }
}
