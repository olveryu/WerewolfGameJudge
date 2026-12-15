/** Client-only projections over authoritative Pictionary room state, and the copy they print. */

import {
  isBotOccupant,
  isBotSeat,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { getBotDisplayName } from '@game-judge/game-engine/platform/room/getBotDisplayName';

/** A missed relay leg, as the gallery and the review print it. */
export const PICTIONARY_MISSED_ENTRY_TEXT = '这一棒交了空白';

export function getPictionarySeatDisplayName(state: PictionaryState, seat: number): string {
  if (state.phase !== 'lobby') {
    const participant = state.participants.find((candidate) => candidate.seat === seat);
    if (participant === undefined) throw new Error('Pictionary participant snapshot is missing');
    return participant.displayName;
  }
  const occupant = state.roster[seat];
  if (occupant != null && !isBotOccupant(occupant)) return occupant.profile.displayName;
  if (isBotSeat(state.roster, seat)) return getBotDisplayName(seat);
  throw new Error(`[FAIL-FAST] Pictionary state references empty seat ${seat}`);
}
