/**
 * The review entry as room actions. Every game renders the same entry —
 * key, label, icon, test ids — through these builders; only the placement
 * (which bottom tier, which host section) stays the game's decision.
 */

import { TESTIDS } from '@/testids';

import { HOST_ACTION_KEYS } from '../model/hostManagementActions';
import type { RoomActionConfirmation, RoomHostAction, RoomPlayerAction } from '../model/RoomAction';
import type { RoomViewer } from '../model/RoomViewer';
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
 * The review as a bottom button. A review is public to its readers, so the audience is `anyone`.
 * It is what the viewer looks up, never an awaited move: it stands in the action zone's reference
 * section for every non-host viewer, locked with its reason while the viewer may not read it
 * (用户 2026-12-05).
 */
export function buildReviewBottomButton(entry: RoomReviewEntry): RoomPlayerAction {
  return {
    key: HOST_ACTION_KEYS.review,
    label: REVIEW_TITLE,
    audience: 'anyone',
    icon: REVIEW_ICON,
    category: 'player',
    testID: TESTIDS.roomReviewOpenButton,
    opensDialog: true,
    ...declaredConfirmation(entry),
    state: entry.isEnabled
      ? { kind: 'ready', onPress: entry.onPress }
      : { kind: 'blocked', reason: entry.disabledReason },
    standing: 'reference',
  };
}

/**
 * The review on the bottom panel for seats and spectators. The host reaches
 * the review through the host task card, and the bottom panel carries no
 * host flow, so the host gets no bottom review button.
 */
export function buildViewerReviewBottomButtons(
  entry: RoomReviewEntry,
  viewer: Pick<RoomViewer, 'isHost'>,
): readonly RoomPlayerAction[] {
  return viewer.isHost ? [] : [buildReviewBottomButton(entry)];
}

/** The review as a host sheet action, referenced by host tasks through `HOST_ACTION_KEYS.review`. */
export function buildReviewHostAction(entry: RoomReviewEntry): RoomHostAction {
  return {
    key: HOST_ACTION_KEYS.review,
    label: REVIEW_TITLE,
    icon: REVIEW_ICON,
    category: 'resource',
    testID: TESTIDS.roomReviewHostAction,
    opensDialog: true,
    ...declaredConfirmation(entry),
    state: entry.isEnabled
      ? { kind: 'ready', onPress: entry.onPress }
      : { kind: 'blocked', reason: entry.disabledReason },
  };
}
