/**
 * The review entry as a room action. Every game renders the same entry —
 * key, label, icon, test id, lookup cell — through this builder for every
 * viewer; no game decides where it stands.
 */

import { TESTIDS } from '@/testids';

import { HOST_ACTION_KEYS } from '../model/hostManagementActions';
import {
  type RoomActionConfirmation,
  type RoomPlayerAction,
  viewActionState,
} from '../model/RoomAction';
import { roomInvariantError, type RoomInvariantScope } from '../model/roomInvariant';
import { reviewSlot } from '../model/roomLookupSlot';
import { REVIEW_TITLE } from './reviewCopy';

const REVIEW_ICON = 'document-text-outline';

/**
 * The review entry for one viewer, in the shape of a room action's
 * availability: enabled with its press, or disabled with the reason the
 * viewer may not read it.
 */
export type RoomReviewEntry =
  | {
      readonly isEnabled: true;
      /** Opens the review. Runs after the viewer agrees when `confirmation` is declared. */
      readonly onPress: () => void;
      /** The game's question before a spoiling review; the surface showing the entry asks it. */
      readonly confirmation?: RoomActionConfirmation;
    }
  | { readonly isEnabled: false; readonly disabledReason: string };

function declaredConfirmation(entry: RoomReviewEntry) {
  return entry.isEnabled && entry.confirmation !== undefined
    ? { confirmation: entry.confirmation }
    : {};
}

/**
 * The review as a room action, for every viewer the host included. A review is public to its
 * readers, so the audience is `anyone`. It is what the viewer looks up, never an awaited move: a key
 * of the action zone's lookup bar, review cell (docs/room-action-zone-design.md §4.3), locked with
 * its reason while the viewer may not read it (用户 2026-12-05).
 */
export function buildReviewBottomButton(entry: RoomReviewEntry): RoomPlayerAction {
  return {
    key: HOST_ACTION_KEYS.review,
    label: REVIEW_TITLE,
    audience: 'anyone',
    icon: REVIEW_ICON,
    category: 'resource',
    testID: TESTIDS.roomReviewOpenButton,
    opensDialog: true,
    ...declaredConfirmation(entry),
    state: entry.isEnabled
      ? viewActionState(entry.onPress)
      : { kind: 'blocked', reason: entry.disabledReason },
    standing: 'available',
    slot: reviewSlot(REVIEW_TITLE),
  };
}

/** Where a review key was required: the room's game and phase, as the invariant names them. */
export type RoomReviewScope = Pick<RoomInvariantScope, 'gameType' | 'phase'>;

/**
 * The review key of a phase that always shows one: every game's ended phase, and werewolf's day
 * (its review unlocks there step by step, docs/room-action-zone-design.md §14.3). Every game's
 * review contribution resolves an entry for every viewer in such a phase, so a missing one is a
 * wiring error and fails fast as a room invariant naming the game and phase.
 */
export function buildRequiredReviewButton(
  entry: RoomReviewEntry | null,
  scope: RoomReviewScope,
): RoomPlayerAction {
  if (entry === null) {
    throw roomInvariantError(
      'Review entry missing in a phase that shows the review',
      { ...scope, step: null },
      'review-entry-required',
      [HOST_ACTION_KEYS.review],
    );
  }
  return buildReviewBottomButton(entry);
}
