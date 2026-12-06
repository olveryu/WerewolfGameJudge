/**
 * The review entry as a room action. Every game renders the same entry —
 * key, label, icon, test id, lookup cell — through this builder for every
 * viewer; no game decides where it stands.
 */

import { TESTIDS } from '@/testids';

import { HOST_ACTION_KEYS } from '../model/hostManagementActions';
import type { RoomActionConfirmation, RoomPlayerAction } from '../model/RoomAction';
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
      ? { kind: 'ready', onPress: entry.onPress }
      : { kind: 'blocked', reason: entry.disabledReason },
    standing: 'available',
    slot: reviewSlot(REVIEW_TITLE),
  };
}

/** Where an ended room's review key was asked for: the game and its phase, as the error names them. */
export interface RoomReviewScope {
  readonly game: string;
  readonly phase: string;
}

/**
 * The review key of a room whose game has ended. Every game's review contribution resolves an
 * entry for every viewer once the game ended, so an ended room without one is a wiring error and
 * fails fast, naming the game and phase.
 */
export function buildEndedReviewButton(
  entry: RoomReviewEntry | null,
  scope: RoomReviewScope,
): RoomPlayerAction {
  if (entry === null) {
    throw new Error(`[FAIL-FAST] ${scope.game} ${scope.phase} has no review entry`);
  }
  return buildReviewBottomButton(entry);
}
