/**
 * Where a lookup key stands in the action zone's lookup bar (docs/room-action-zone-design.md §4.3):
 * the viewer's own identity card, the round's settled record, the round's review.
 *
 * A slot is branded: only the factories below can make one, and only the shared builders of those
 * keys import them (`buildViewIdentityButton`, `buildRoundRecordAction` /
 * `buildRoundRecordHostAction`, `buildReviewBottomButton`), pinned by the room action contract.
 * No game writes a slot, so no game decides where a key stands.
 */

const LOOKUP_SLOT: unique symbol = Symbol('RoomLookupSlot');

export type RoomLookupSlotKind = 'identity' | 'record' | 'review';

export type RoomLookupSlot = (
  | { readonly kind: 'identity' }
  | {
      readonly kind: 'record';
      /** Whether the round has a publicly settled record to show; the zone shows the key only then. */
      readonly hasSettledRecord: boolean;
    }
  | { readonly kind: 'review' }
) & { readonly [LOOKUP_SLOT]: true };

export function identitySlot(): RoomLookupSlot {
  return { kind: 'identity', [LOOKUP_SLOT]: true };
}

export function recordSlot(hasSettledRecord: boolean): RoomLookupSlot {
  return { kind: 'record', hasSettledRecord, [LOOKUP_SLOT]: true };
}

export function reviewSlot(): RoomLookupSlot {
  return { kind: 'review', [LOOKUP_SLOT]: true };
}
