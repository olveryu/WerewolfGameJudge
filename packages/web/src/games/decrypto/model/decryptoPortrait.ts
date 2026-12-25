import type { DecryptoView } from '@game-judge/game-engine/games/decrypto/public';

import { rosterSeatPlayer } from '@/features/room/model/createRoomSeatDataSource';
import { publicPlayerPortrait } from '@/features/room/model/RoomBoardStatus';

/** Read only public identity data for both the team sheet and the final report. */
export function decryptoPortrait(roster: DecryptoView['roster'], seat: number) {
  const player = roster[seat];
  if (!player) throw new Error(`[FAIL-FAST] Decrypto seat ${seat} has no seated player`);
  return publicPlayerPortrait(rosterSeatPlayer(player, seat));
}
