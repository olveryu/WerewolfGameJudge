/**
 * Undercover's viewing phase, defined once for the two modules that read it: the host panel's
 * begin gate (undercoverRoomAdapter) and the host wait line (undercoverActionModels).
 */
import {
  getUndercoverViewingParticipants,
  type UndercoverRound,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';

import {
  projectViewingProgress,
  type ViewingProgress,
} from '@/features/room/model/hostManagementActions';

/** What each seat views: the begin gate, its confirmation, the bot mark and the host wait line all name it. */
export const UNDERCOVER_VIEWED_NOUN = '词卡';

/**
 * Viewing progress for the begin gate and the host wait line: one
 * definition, so the line can never disagree with the gate.
 */
export function getUndercoverViewingProgress(
  state: Extract<UndercoverState, { readonly round: UndercoverRound }>,
): ViewingProgress {
  return projectViewingProgress(
    getUndercoverViewingParticipants(state),
    state.round.confirmedSeats,
  );
}
